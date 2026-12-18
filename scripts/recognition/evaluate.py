"""Step 7. Test on the fake photos from photos.py, choose the verdict thresholds and report how often "sure" is right.

    python photos.py        (once; about 20 minutes)
    python evaluate.py [--features]     --features re-runs the networks, otherwise the saved answers are reused

Half of the photos pick the thresholds, the other half are reported. Writes WORK/thresholds.json and WORK/reports/.
"""
import sys
import zlib
from collections import Counter
from concurrent.futures import ThreadPoolExecutor

import cv2
import numpy as np
import torch

import pipeline
from common import CKPT, REPORTS, WORK, load, save
from models import CornerNet, EmbedNet, TextNet

RETRY, NONE = 0.65, 0.6  # below these: look again upside down; call it nothing we know


def nets():
    out = []
    for cls, name in ((CornerNet, 'corners'), (EmbedNet, 'embed'), (TextNet, 'text')):
        n = cls(False)
        n.load_state_dict(torch.load(CKPT / f'{name}.pt', map_location='cpu'))
        out.append(n.cuda().eval())
    return out


def batched(net, arrays):
    out = []
    for i in range(0, len(arrays), 128):
        x = torch.from_numpy(np.stack(arrays[i:i + 128])).permute(0, 3, 1, 2).float().cuda()
        with torch.inference_mode():
            y = net(x)
        out.append([t.float().cpu().numpy() for t in y] if isinstance(y, tuple) else y.float().cpu().numpy())
    return [np.concatenate(p) for p in zip(*out)] if isinstance(out[0], list) else np.concatenate(out)


def card_shaped(q):
    for i in range(4):
        a, b, c = q[i], q[(i + 1) % 4], q[(i + 2) % 4]
        if (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) <= 0:
            return False
    side = lambda i, j: np.hypot(*(q[i] - q[j]))
    w, h = (side(0, 1) + side(2, 3)) / 2, (side(1, 2) + side(3, 0)) / 2
    return w > 40 and 0.45 < w / h < 1.05


def framed(levels):
    h, w = levels[0].shape[:2]
    return np.array([[w / 12, h / 12], [w * 11 / 12, h / 12], [w * 11 / 12, h * 11 / 12], [w / 12, h * 11 / 12]])


def run(rows, refs):
    """Picture and wording vectors, English answers and corner positions for every photo, done as the app does it."""
    corner, embed, text = nets()
    vec, words, english, quads = [], [], [], []
    for i in range(0, len(rows), 512):
        part = rows[i:i + 512]
        with ThreadPoolExecutor(12) as ex:
            levels = list(ex.map(lambda r: pipeline.pyramid(cv2.imread(str(WORK / 'photos' / r['file']))[..., ::-1]), part))
            ms = [pipeline.whole(l) for l in levels]
            c, _ = batched(corner, list(ex.map(pipeline.corner_input, levels, ms)))
            qs = [pipeline.quad_in_picture(x, m) for x, m in zip(c, ms)]
            qs = [q if card_shaped(q) else framed(l) for q, l in zip(qs, levels)]
            v = batched(embed, list(ex.map(pipeline.straighten, levels, qs)))
            best = (v @ refs.T).max(1)
            for other in (lambda k: pipeline.flip(qs[k]), lambda k: framed(levels[k])):
                weak = [k for k in range(len(part)) if best[k] < RETRY]
                if weak:
                    q2 = [other(k) for k in weak]
                    v2 = batched(embed, list(ex.map(pipeline.straighten, [levels[k] for k in weak], q2)))
                    b2 = (v2 @ refs.T).max(1)
                    for n, k in enumerate(weak):
                        if b2[n] > best[k]:
                            best[k], v[k], qs[k] = b2[n], v2[n], q2[n]
            w, e = batched(text, list(ex.map(pipeline.text_strips, levels, qs)))
            words.append(w)
            english.append(e)
        vec.append(v)
        quads += qs
    return np.concatenate(vec), np.concatenate(words), np.concatenate(english), quads


def judge(vec, refs, groups, skip=None):
    """Best card, score, lead over the best non-twin. skip: card rows to pretend are missing from the index."""
    r = torch.from_numpy(refs).cuda()
    g = torch.from_numpy(groups).cuda()
    best, score, lead = [], [], []
    for i in range(0, len(vec), 512):
        s = torch.from_numpy(vec[i:i + 512]).cuda() @ r.T
        if skip is not None:
            t = torch.from_numpy(skip[i:i + 512]).cuda()
            s[(g[None] == g[t.clamp(min=0)][:, None]) & (t >= 0)[:, None]] = -1
        v, b = s.max(1)
        rival = s.masked_fill(g[None] == g[b][:, None], -1).max(1).values
        best.append(b.cpu().numpy())
        score.append(v.cpu().numpy())
        lead.append((v - rival).cpu().numpy())
    return np.concatenate(best), np.concatenate(score), np.concatenate(lead)


VINTAGE = {'base', 'gym', 'neo', 'lc', 'ecard', 'ex', 'pop'}
FULL_ART = ('illustration', 'ultra', 'secret', 'hyper', 'full', 'mega attack')


def category(c):
    rarity = (c['rarity'] or '').lower()
    if c['category'] == 'Energy':
        return 'energy'
    if c['category'] == 'Trainer':
        return 'trainer'
    if any(k in rarity for k in FULL_ART):
        return 'full art'
    if c['series'] in VINTAGE:
        return 'vintage'
    if 'holo' in rarity or 'double' in rarity or 'shiny' in rarity or 'radiant' in rarity:
        return 'holo'
    if 'promo' in rarity:
        return 'promo'
    return 'modern common'


def main():
    cards = load('cards.json')
    row_of = {c['id']: i for i, c in enumerate(cards)}
    groups = np.array(load('groups.json'))
    size = np.bincount(groups)[groups]
    alone = size == 1
    alone[load('shadowed.json')] = False
    refs = np.load(WORK / 'refs.npy')
    rows = load('photos.json')
    if '--features' in sys.argv or not (WORK / 'features.npz').exists():
        vec, words, english, quads = run(rows, refs)
        np.savez(WORK / 'features.npz', vec=vec, words=words, english=english, quads=np.array(quads))
    z = np.load(WORK / 'features.npz')
    vec, words, english, quads = z['vec'], z['words'], z['english'], z['quads']
    word_refs = np.load(WORK / 'text_refs.npy')
    kind = np.array([r['kind'] for r in rows])
    truth = np.array([row_of.get(r['id'], -1) for r in rows])
    test = np.array([zlib.crc32(r['file'].encode()) % 2 for r in rows], bool)
    best, score, lead = judge(vec, refs, groups)
    ours = truth >= 0
    right = best == truth
    same_print = np.where(ours, groups[best] == groups[truth.clip(min=0)], False)
    # the same English photos with their card taken out of the index: a card too new for us to know
    ub, us, ul = judge(vec[ours], refs, groups, truth[ours])
    err = [np.abs(q - np.array(r['quad'])).mean() / np.ptp(np.array(r['quad'])[:, 0]) * 100 for q, r, o in zip(quads, rows, ours) if o]
    print(f'corners: median {np.median(err):.2f}%, 90th {np.percentile(err, 90):.2f}%, 99th {np.percentile(err, 99):.2f}% of the card width')

    wording = (words * word_refs[best]).sum(1)
    unknown_wording = (words[ours] * word_refs[ub]).sum(1)
    foreign = np.array([k.startswith('lang-') for k in kind])
    asian = np.isin(kind, ['lang-ja', 'lang-zh-tw'])
    held = np.array([r['id'] is not None and zlib.crc32(r['id'].encode()) % 5 == 0 for r in rows])
    tune = ~test

    def verdict(b, s, l, w, e, t):
        return alone[b] & (s >= t['score']) & (l >= t['lead']) & (w >= t['wording']) & (e >= t['english'])

    # Among settings that keep the tuning half clean, stay within one point of the best recall but be as strict as
    # possible there: real photos are harder than these.
    stray = tune & ~ours & ~foreign & (kind != 'pocket')
    fine = []
    for ts in np.arange(0.60, 0.90, 0.02):
        for tl in np.arange(0.10, 0.42, 0.02):
            for tw in np.arange(0.20, 0.96, 0.02):
                for te in (-2, -1, 0, 1):
                    t = {'score': round(float(ts), 2), 'lead': round(float(tl), 2), 'wording': round(float(tw), 2), 'english': te}
                    sure = verdict(best, score, lead, wording, english, t)
                    wrong = (sure & ~right)[tune & ours].sum() / max(1, sure[tune & ours].sum())
                    if wrong > 0.0005 or sure[stray].any() or sure[tune & asian].mean() > 0.002 or sure[tune & foreign & ~asian].mean() > 0.005:
                        continue
                    if verdict(ub, us, ul, unknown_wording, english[ours], t)[tune[ours]].mean() <= 0.001:
                        fine.append((sure[tune & (kind == 'hard')].mean(), ts / 0.3 + tl / 0.3 + tw / 0.8 + te / 3, t))
    top = max(f[0] for f in fine)
    t = max((f for f in fine if f[0] >= top - 0.01), key=lambda f: f[1])[2]
    t.update(retry=RETRY, none=NONE)
    save('thresholds.json', t)
    print('thresholds', t)
    sure = verdict(best, score, lead, wording, english, t)
    lines = []

    def line(name, m):
        m = m & test
        n, s, ok = m.sum(), (sure & m).sum(), (sure & m & right).sum()
        lines.append(f'{name:24s} photos {n:5d}  top-1 {same_print[m].mean() * 100:5.1f}%  sure {s / max(n, 1) * 100:5.1f}%  right when sure {ok}/{s} ({ok / max(s, 1) * 100:.2f}%)')

    for k in ('hard', 'easy'):
        line(f'ENGLISH {k}', kind == k)
    line('  hard, no look-alike', (kind == 'hard') & alone[truth])
    line('  hard, language unseen', (kind == 'hard') & held)
    cats = np.array([category(cards[x]) if x >= 0 else '' for x in truth])
    for c in sorted(set(cats) - {''}):
        line(f'  hard, {c}', (kind == 'hard') & (cats == c))
    unk = verdict(ub, us, ul, unknown_wording, english[ours], t)
    lines.append(f'cards missing from the index: wrongly sure {unk[test[ours]].sum()}/{test[ours].sum()} ({unk[test[ours]].mean() * 100:.2f}%)')
    for k in sorted(set(kind) - {'hard', 'easy'}):
        m = (kind == k) & test
        nolang = (alone[best] & (score >= t['score']) & (lead >= t['lead']))[m].sum()
        lines.append(f'{k:24s} photos {m.sum():5d}  wrongly sure {sure[m].sum()}  (would be {nolang} without the wording check)  "none" {(score[m] < NONE).mean() * 100:.0f}%')
    text = '\n'.join(lines)
    (REPORTS / 'report.txt').write_text(str(t) + '\n' + text, 'utf8')
    print(text)
    print('English passing the wording check (cards in the held-out fifth):', f"{((wording >= t['wording']) & (english >= t['english']))[held & ours].mean() * 100:.1f}%")
    bad = [(rows[i]['file'], rows[i]['id'], cards[best[i]]['id'], round(float(score[i]), 3), round(float(lead[i]), 3)) for i in np.where(sure & ours & ~right)[0]]
    print('wrong while sure (both halves):', bad)
    print('why hard photos were not sure:', Counter('look-alike' if not alone[truth[i]] else 'wrong' if not right[i] else 'score' if score[i] < t['score'] else 'lead' if lead[i] < t['lead'] else 'wording' for i in np.where((kind == 'hard') & ~sure)[0]))


if __name__ == '__main__':
    main()
