"""Step 1. Download the card list, card details and card pictures (resumable; everything is cached in WORK).

    python fetch.py

English low-resolution pictures cover every card and become the reference index. A share of the English
high-resolution pictures makes sharper synthetic photos, and cards in other languages teach the language check.
"""
import asyncio
import json
import random
import re

import httpx

from common import REPO, image_path, load, save, WORK

API = 'https://api.tcgdex.net/v2'
HEADERS = {'User-Agent': 'card-price-sync/1.0'}
PARALLEL = 12
OTHER_LANGS = {'ja': 4500, 'zh-tw': 1500, 'fr': 2200, 'de': 1500, 'es': 1500, 'it': 1500, 'pt': 1500}
ENGLISH_HIGH = 30000  # all of them: the language check needs sharp text


def paper(card):
    return card.get('image') and '/tcgp/' not in card['image']


async def get(client, url):
    for attempt in range(5):
        try:
            r = await client.get(url)
            if r.status_code == 404:
                return None
            r.raise_for_status()
            return r
        except httpx.HTTPError:
            await asyncio.sleep(1.5 * 2 ** attempt)
    return None


async def details(client):
    """Name, artist, HP, attacks and so on for every English card, through GraphQL."""
    if (WORK / 'details.json').exists():
        return
    out = {}
    fields = 'id name illustrator hp category rarity stage types attacks{name} effect trainerType energyType'
    for category in ('Pokemon', 'Trainer', 'Energy'):
        page = 1
        while True:
            q = f'{{cards(filters:{{category:"{category}"}},pagination:{{page:{page},itemsPerPage:500}}){{{fields}}}}}'
            for attempt in range(5):
                r = await client.post(f'{API}/graphql', json={'query': q})
                if r.status_code == 200 and (r.json().get('data') or {}).get('cards') is not None:
                    break
                await asyncio.sleep(2 * 2 ** attempt)
            else:
                raise RuntimeError(r.text[:300])
            cards = r.json()['data']['cards']
            out.update({c['id']: c for c in cards})
            print(category, page, len(out), flush=True)
            if len(cards) < 500:
                break
            page += 1
    save('details.json', out)


# Sets with no pictures at TCGdex, and what the pokemontcg.io picture archive calls them.
ARCHIVE = {'sm3.5': 'sm35', 'sm7.5': 'sm75', 'swsh9tg': 'swsh9tg', 'swsh10tg': 'swsh10tg', 'swsh11tg': 'swsh11tg', 'swsh12tg': 'swsh12tg',
           'swsh12.5gg': 'swsh12pt5gg', 'swsh4.5sv': 'swsh45sv', 'svp': 'svp', 'smp': 'smp', 'swshp': 'swshp', 'sve': 'sve', '2011bw': 'mcd11',
           '2012bw': 'mcd12', '2014xy': 'mcd14', '2015xy': 'mcd15', '2016xy': 'mcd16', '2017sm': 'mcd17', '2018sm': 'mcd18', '2019sm': 'mcd19',
           '2021swsh': 'mcd21', '2022swsh': 'mcd22', 'ecard2': 'ecard2', 'ecard3': 'ecard3', 'hgssp': 'hsp', 'xyp': 'xyp', 'bwp': 'bwp',
           'exu': 'exu', 'sm6': 'sm6', 'sm2': 'sm2', 'xy8': 'xy8', 'sm10': 'sm10', 'pl2': 'pl2', 'pop6': 'pop6', 'cel25': 'cel25', 'cel25cc': 'cel25c',
           'mep': 'mep', 'mee': 'mee', 'mfb': 'mfb'}


async def archive(client):
    """Fill gaps from pokemontcg.io, matching on number and checking the name."""
    plain = lambda s: re.sub(r'[^a-z0-9]', '', s.lower().replace('basic ', ''))
    short = lambda n: re.sub(r'^([A-Za-z]*)0+(?=\d)', r'', n).upper()
    missing = [c for c in load('cards_en.json') if not c.get('image')]
    jobs = []
    for ours, theirs in ARCHIVE.items():
        mine = [c for c in missing if c['id'].rsplit('-', 1)[0] == ours]
        r = mine and await get(client, f'https://raw.githubusercontent.com/PokemonTCG/pokemon-tcg-data/master/cards/en/{theirs}.json')
        if not r:
            continue
        listed = r.json()
        found = 0
        for c in mine:
            # the Celebrations classics keep their old numbers there, so match those on name alone
            if ours == 'cel25cc':
                hits = [x for x in listed if plain(x['name']) == plain(c['name'])]
            else:
                hits = [x for x in listed if short(x['number']) == short(c['localId']) and plain(x['name']) == plain(c['name'])]
            if len(hits) == 1:
                found += 1
                jobs.append((hits[0]['images']['small'], image_path('en', c['id'], 'low')))
                jobs.append((hits[0]['images']['large'], image_path('en', c['id'], 'high')))
        print('archive', ours, f'{found}/{len(mine)}', flush=True)
    return jobs


def shop(taken):
    """TCGplayer's pictures, for the cards nobody else has one of (see build-catalogue.mjs). Some are small."""
    catalogue = json.loads((REPO / 'public' / 'data' / 'catalogue-en.json').read_text('utf8'))
    jobs = []
    for set_index, number, _name, _rarity, picture, *product in catalogue['cards']:
        card_id = f"{catalogue['sets'][set_index]['id']}-{number}"
        if picture == 2 and image_path('en', card_id, 'low') not in taken:
            url = f'https://tcgplayer-cdn.tcgplayer.com/product/{product[0]}_in_1000x1000.jpg'
            jobs += [(url, image_path('en', card_id, quality)) for quality in ('low', 'high')]
    print('shop', len(jobs) // 2, flush=True)
    return jobs


async def pictures(client, jobs):
    queue = list(jobs)
    total = len(queue)
    done = failed = 0

    async def worker():
        nonlocal done, failed
        while queue:
            url, path = queue.pop()
            if not path.exists():
                r = await get(client, url)
                if r is None or len(r.content) < 500:
                    failed += 1
                else:
                    path.parent.mkdir(parents=True, exist_ok=True)
                    path.write_bytes(r.content)
            done += 1
            if done % 2000 == 0:
                print(f'{done}/{total} failed {failed}', flush=True)

    await asyncio.gather(*(worker() for _ in range(PARALLEL)))
    print(f'done {done} failed {failed}', flush=True)


async def main():
    async with httpx.AsyncClient(headers=HEADERS, timeout=40, limits=httpx.Limits(max_connections=PARALLEL)) as client:
        for lang in ['en', *OTHER_LANGS]:
            if not (WORK / f'cards_{lang}.json').exists():
                save(f'cards_{lang}.json', (await get(client, f'{API}/{lang}/cards')).json())
        await details(client)
        english = [c for c in load('cards_en.json') if paper(c)]
        jobs = [(f"{c['image']}/low.webp", image_path('en', c['id'], 'low')) for c in english]
        rnd = random.Random(1)
        pick = rnd.sample(english, min(ENGLISH_HIGH, len(english)))
        jobs += [(f"{c['image']}/high.webp", image_path('en', c['id'], 'high')) for c in pick]
        for lang, n in OTHER_LANGS.items():
            cards = [c for c in load(f'cards_{lang}.json') if paper(c)]
            pick = rnd.sample(cards, min(n, len(cards)))
            jobs += [(f"{c['image']}/high.webp", image_path(lang, c['id'], 'high')) for c in pick]
        jobs += await archive(client)
        jobs += shop({path for _url, path in jobs})
        jobs.reverse()  # the low-resolution English pictures come first
        await pictures(client, jobs)


asyncio.run(main())
