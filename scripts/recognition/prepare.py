"""Step 2. Pack the English reference pictures into one array and find "twins": cards that look the same.

    python prepare.py

Two cards are twins when their pictures are the same print apart from small marks (set symbol, number, stamp), or
when one has no picture but its name, artist, HP and attacks match. Twins share one class in training, so the model
never learns to tell them apart by quirks of the scans, and the app never calls one of them "sure".
"""
import re
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor

import cv2
import numpy as np
import torch
import torch.nn.functional as F
from PIL import Image

from common import WORK, image_path, load, save

W, H = 245, 337
NEIGHBOURS = 40
ART_MATCH = 0.40
OLD = {'base', 'gym', 'neo', 'lc', 'ecard', 'ex', 'pop'}


def read(path):
    im = Image.open(path)
    if im.size != (W, H):
        im = im.resize((W, H), Image.LANCZOS)
    return np.asarray(im.convert('RGB')).transpose(2, 0, 1)


def pack():
    details = load('details.json')
    have = [c for c in load('cards_en.json') if image_path('en', c['id'], 'low').exists()]
    with ThreadPoolExecutor(16) as ex:
        pics = np.stack(list(ex.map(lambda c: read(image_path('en', c['id'], 'low')), have)))
    np.save(WORK / 'low.npy', pics)
    rows = []
    for c in have:
        d = details.get(c['id'], {})
        rows.append({'id': c['id'], 'name': c['name'], 'series': c['image'].split('/')[4] if c.get('image') else re.match('[a-z0-9]*[a-z]', c['id'])[0], 'category': d.get('category'),
                     'rarity': d.get('rarity'), 'illustrator': d.get('illustrator'), 'hp': d.get('hp'),
                     'attacks': [a['name'] for a in d.get('attacks') or [] if a], 'high': image_path('en', c['id'], 'high').exists()})
    save('cards.json', rows)
    return pics, rows


@torch.inference_mode()
def coarse_features(pics):
    """Small blurred colour thumbnails plus a general-purpose image model: good enough to shortlist lookalikes."""
    import timm
    model = timm.create_model('vit_small_patch14_dinov2.lvd142m', pretrained=True, num_classes=0, img_size=224).cuda().eval().half()
    mean = torch.tensor([0.485, 0.456, 0.406]).view(1, 3, 1, 1).cuda()
    std = torch.tensor([0.229, 0.224, 0.225]).view(1, 3, 1, 1).cuda()
    out = []
    for i in range(0, len(pics), 256):
        x = torch.from_numpy(pics[i:i + 256]).cuda().float() / 255
        x = F.interpolate(x, (224, 224), mode='bilinear', antialias=True)
        out.append(F.normalize(model(((x - mean) / std).half()).float(), dim=1))
    return torch.cat(out)


def detail(pics):
    """Fine luminance detail with lighting removed, 122x168."""
    out = []
    for i in range(0, len(pics), 512):
        x = torch.from_numpy(pics[i:i + 512]).cuda().float() / 255
        y = F.interpolate(x.mean(1, keepdim=True), (168, 122), mode='bilinear', antialias=True)
        low = F.avg_pool2d(F.pad(y, (7, 7, 7, 7), mode='replicate'), 15, 1)
        d = (y - low)[:, :, 6:-6, 6:-6]
        sd = F.avg_pool2d(F.pad(d * d, (7, 7, 7, 7), mode='replicate'), 15, 1).sqrt()
        out.append((d / (sd + 0.02)).half())
    return torch.cat(out)


@torch.inference_mode()
def correlation(a, b):
    """Best correlation over small shifts, for paired batches [P,1,h,w]."""
    a, b = a.float(), b.float()
    m = 5
    core = a[:, :, m:-m, m:-m]
    core = core - core.mean((2, 3), keepdim=True)
    best = torch.full((a.shape[0],), -1.0, device=a.device)
    for dy in range(-m, m + 1):
        for dx in range(-m, m + 1):
            q = b[:, :, m + dy:b.shape[2] - m + dy, m + dx:b.shape[3] - m + dx]
            q = q - q.mean((2, 3), keepdim=True)
            r = (core * q).sum((1, 2, 3)) / (core.pow(2).sum((1, 2, 3)) * q.pow(2).sum((1, 2, 3))).sqrt()
            best = torch.maximum(best, r)
    return best


@torch.inference_mode()
def art_match(a, b):
    """The same, tile by tile over the illustration only: the score most of the tiles reach."""
    a, b = a.float(), b.float()
    tiles = []
    for y in range(18, 78, 15):
        for x in range(12, 96, 17):
            t = a[:, :, y:y + 15, x:x + 17]
            t = t - t.mean((2, 3), keepdim=True)
            best = torch.full((a.shape[0],), -1.0, device=a.device)
            for dy in range(-4, 5):
                for dx in range(-4, 5):
                    q = b[:, :, y + dy:y + dy + 15, x + dx:x + dx + 17]
                    q = q - q.mean((2, 3), keepdim=True)
                    best = torch.maximum(best, (t * q).sum((1, 2, 3)) / (t.pow(2).sum((1, 2, 3)) * q.pow(2).sum((1, 2, 3)) + 1e-3).sqrt())
            tiles.append(best)
    return torch.stack(tiles, 1).quantile(0.4, dim=1)


def colour_gap(pics, pairs):
    """How differently two pictures are coloured, area by area, ignoring an overall tint."""
    x = torch.cat([F.interpolate(torch.from_numpy(pics[i:i + 512]).cuda().float() / 255, (14, 10), mode='area') for i in range(0, len(pics), 512)])
    y = x.mean(1)
    uv = torch.stack([x[:, 0] - y, x[:, 2] - y], 1)
    uv = uv - uv.mean((2, 3), keepdim=True)
    p = torch.from_numpy(pairs).cuda()
    return torch.cat([(uv[q[:, 0]] - uv[q[:, 1]]).abs().mean((1, 2, 3)) for q in p.split(20000)]).cpu().numpy()


def plain_name(name):
    return re.sub(r"[\s'’_.-]", '', name.replace('Basic ', '')).lower()


def twins(rows):
    z = np.load(WORK / 'pairs.npz')
    parent = list(range(len(rows)))

    def root(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for (a, b), score, art, tint in zip(z['pairs'], z['score'], z['art'], z['tint']):
        same_name = plain_name(rows[a]['name']) == plain_name(rows[b]['name'])
        if score > 0.95 or (same_name and (score > 0.8 or (score > 0.4 and art > ART_MATCH)) and tint < 0.07):
            parent[root(a)] = root(b)
    # Old holo and plain versions, and the Celebrations classics, differ too much as scans but not in the hand.
    details = load('details.json')
    look = lambda d: (plain_name(d['name']), d['illustrator'], d['hp'], tuple(a['name'] for a in d.get('attacks') or [] if a))
    first = {}
    for i, r in enumerate(rows):
        if r['illustrator'] and r['category'] == 'Pokemon' and r['series'] in OLD:
            parent[root(i)] = root(first.setdefault(look(details[r['id']]), i))
    for i, r in enumerate(rows):
        if r['id'].startswith('cel25cc-'):
            for j, o in enumerate(rows):
                if plain_name(o['name']) == plain_name(r['name']) and o['illustrator'] == r['illustrator'] and o['hp'] == r['hp']:
                    parent[root(i)] = root(j)
    roots = {}
    groups = [roots.setdefault(root(i), len(roots)) for i in range(len(rows))]
    save('groups.json', groups)

    # cards without a picture that must look like one that has a picture
    pictured = {r['id'] for r in rows}
    unseen = {look(details[c['id']]) for c in load('cards_en.json')
              if c['id'] not in pictured and c['id'] in details and '/tcgp/' not in (c.get('image') or '') and not re.match('(P-)?[AB][0-9]*[a-z]?-', c['id'])}
    shadowed = [i for i, r in enumerate(rows) if r['id'] in details and look(details[r['id']]) in unseen]
    save('shadowed.json', shadowed)
    size = np.bincount(groups)[groups]
    print(len(rows), 'cards,', len(roots), 'prints,', int((size > 1).sum()), 'cards with a twin,', len(shadowed), 'with an unpictured twin')


def main():
    pics, rows = pack()
    n = len(rows)
    f = coarse_features(pics)
    pairs = set()
    for i in range(0, n, 1024):
        top = (f[i:i + 1024] @ f.T).topk(NEIGHBOURS + 1).indices.tolist()
        for k, idx in enumerate(top):
            pairs.update((min(i + k, j), max(i + k, j)) for j in idx if j != i + k)
    by_name = defaultdict(list)
    for i, r in enumerate(rows):
        by_name[plain_name(r['name'])].append(i)
    for group in by_name.values():
        for x in range(len(group)):
            pairs.update((group[x], j) for j in group[x + 1:] if rows[group[x]]['illustrator'] == rows[j]['illustrator'])
    pairs = np.array(sorted(pairs))
    print(n, 'cards,', len(pairs), 'pairs to compare', flush=True)
    d = detail(pics)
    score = torch.cat([correlation(d[q[:, 0]], d[q[:, 1]]) for q in torch.from_numpy(pairs).cuda().split(512)]).cpu().numpy()
    pairs, score = pairs[score > 0.3], score[score > 0.3]
    art = torch.cat([art_match(d[q[:, 0]], d[q[:, 1]]) for q in torch.from_numpy(pairs).cuda().split(512)]).cpu().numpy()
    np.savez(WORK / 'pairs.npz', pairs=pairs, score=score, art=art, tint=colour_gap(pics, pairs))
    twins(rows)


if __name__ == '__main__':
    main()
