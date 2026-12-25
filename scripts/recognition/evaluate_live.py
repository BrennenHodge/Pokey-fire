"""Tests find.onnx and read.onnx together, as the live camera runs them, on made-up 1080 x 1920 camera pictures of cards
that training never saw (WORK/live/high). Has its own way of making pictures, unrelated to training's.

    python evaluate_live.py [pictures]
"""
import json
import sys
import time
from concurrent.futures import ProcessPoolExecutor

import cv2
import numpy as np

from common import SHIP, WORK

W, H = 1080, 1920
FOLDER = WORK / 'live' / 'frames'


def make(i):
    """One picture. Half hold a single card, the rest two to nine of them."""
    path = FOLDER / f'{i}.png'
    note = FOLDER / f'{i}.json'
    if path.exists() and note.exists():
        return json.loads(note.read_text())
    rng = np.random.default_rng(1000 + i)
    names = sorted((WORK / 'live' / 'high').iterdir())
    grounds = sorted((WORK / 'live' / 'bg').iterdir())
    img = cv2.imread(str(grounds[rng.integers(120)]))  # held back from training
    k = max(W / img.shape[1], H / img.shape[0]) * rng.uniform(1, 1.8)
    img = cv2.resize(img, None, fx=k, fy=k, interpolation=cv2.INTER_CUBIC)
    y, x = rng.integers(img.shape[0] - H + 1), rng.integers(img.shape[1] - W + 1)
    img = img[y:y + H, x:x + W].astype(np.float32)
    n = 1 if i % 2 else int(rng.integers(2, 10))
    cols = 1 if n == 1 else 2 if n < 5 else 3
    rows = int(np.ceil(n / cols))
    cell = min(W / cols, H * 0.8 / rows / 1.4)
    truth = []
    for j in range(n):
        width = cell * (rng.uniform(0.55, 0.95) if n == 1 else rng.uniform(0.78, 0.9))
        cx = W / 2 + ((j % cols) - (cols - 1) / 2) * cell + rng.normal(0, cell * 0.03)
        cy = H / 2 + ((j // cols) - (rows - 1) / 2) * cell * 1.4 + rng.normal(0, cell * 0.03)
        a = np.deg2rad(rng.normal(0, 7) if rng.random() < 0.8 else rng.uniform(0, 360) if n == 1 else rng.normal(0, 14))
        c = np.array([[-0.5, -0.698], [0.5, -0.698], [0.5, 0.698], [-0.5, 0.698]]) * width
        c = c @ np.array([[np.cos(a), np.sin(a)], [-np.sin(a), np.cos(a)]])
        c = c / (1 + (c / width) @ rng.normal(0, 0.07, 2))[:, None] + [cx, cy]
        name = names[rng.integers(len(names))]
        card = cv2.imread(str(name))
        h, w = card.shape[:2]
        mask = np.zeros((h, w), np.uint8)
        r = int(w * 0.045)
        cv2.rectangle(mask, (r, 0), (w - r, h), 255, -1)
        cv2.rectangle(mask, (0, r), (w, h - r), 255, -1)
        for p in ((r, r), (w - r, r), (r, h - r), (w - r, h - r)):
            cv2.circle(mask, p, r, 255, -1)
        step = w / width
        if step > 1:
            card = cv2.GaussianBlur(card, (0, 0), step * 0.4)
        m = cv2.getPerspectiveTransform(np.float32([[0, 0], [w, 0], [w, h], [0, h]]), np.float32(c))
        layer = cv2.warpPerspective(card, m, (W, H), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE).astype(np.float32)
        a = cv2.warpPerspective(mask, m, (W, H), flags=cv2.INTER_AREA)[..., None].astype(np.float32) / 255
        dark = cv2.GaussianBlur(a, (0, 0), 12)[..., None] * rng.uniform(0, 0.5)
        img = img * (1 - dark) * (1 - a) + layer * a
        truth.append({'id': name.stem, 'quad': c.tolist()})
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    for _ in range(rng.integers(0, 3)):  # lamps
        gx, gy, sx, sy = rng.uniform(0, W), rng.uniform(0, H), rng.uniform(60, 300), rng.uniform(40, 200)
        spot = np.exp(-((xx - gx) / sx) ** 2 - ((yy - gy) / sy) ** 2)[..., None] * rng.uniform(0.1, 0.55)
        img = img + (255 - img) * spot
    img = img * rng.uniform(0.55, 1.15) * (1 + rng.normal(0, 0.05, 3)) * (1 + (xx / W - 0.5)[..., None] * rng.uniform(-0.4, 0.4))
    if rng.random() < 0.6:
        img = cv2.GaussianBlur(img, (0, 0), rng.uniform(0.5, 1.9))
    if rng.random() < 0.3:  # a moving hand
        s = int(rng.integers(3, 8))
        kernel = np.zeros((s, s), np.float32)
        cv2.line(kernel, (0, int(rng.integers(s))), (s - 1, int(rng.integers(s))), 1)
        img = cv2.filter2D(img, -1, kernel / kernel.sum())
    img = np.clip(img + rng.normal(0, rng.uniform(1, 9), img.shape), 0, 255).astype(np.uint8)
    cv2.imwrite(str(path), img, [cv2.IMWRITE_PNG_COMPRESSION, 1])
    out = {'file': path.name, 'cards': truth}
    note.write_text(json.dumps(out))
    return out


def main():
    import onnxruntime as ort
    count = int(sys.argv[1]) if len(sys.argv) > 1 else 200
    FOLDER.mkdir(exist_ok=True)
    with ProcessPoolExecutor(12) as ex:
        shots = list(ex.map(make, range(count), chunksize=4))
    info = json.loads((SHIP / 'version.json').read_text('utf8'))
    cards = json.loads((SHIP / 'cards.json').read_text('utf8'))
    t = info['thresholds']
    ids = cards['ids']
    family = {i: set(g) for g in cards['twins'] for i in g}
    unsure = set(cards['unsure'])
    o = ort.SessionOptions()
    o.intra_op_num_threads = 4
    find = ort.InferenceSession(str(SHIP / 'find.onnx'), o, providers=['CPUExecutionProvider']) if (SHIP / 'find.onnx').exists() else None
    read = ort.InferenceSession(str(SHIP / 'read.onnx'), o, providers=['CPUExecutionProvider'])
    order = np.array([0, 1, 2])
    total = found = wrong = 0
    slow = {'find': [], 'read': []}
    tally = {'one': np.zeros(5, int), 'many': np.zeros(5, int)}  # cards read, sure, right when sure, right first, right in five
    for shot in shots:
        img = cv2.imread(str(FOLDER / shot['file']))[..., ::-1]
        frame = np.dstack([img, np.full(img.shape[:2], 255, np.uint8)])
        real = [np.array(c['quad']) for c in shot['cards']]
        quads, whose = [], []
        if find:
            w, h = 288, 512
            k = max(W / w, H / h)
            m = np.array([[k, 0, 0], [0, k, 0], [0, 0, 1]], np.float32)
            t0 = time.perf_counter()
            heat, corners, _ = find.run(None, {'frame': frame, 'order': order, 'm': m, 'size': np.array([h, w])})
            slow['find'].append(time.perf_counter() - t0)
            left = set(range(len(real)))
            for y, x in zip(*np.nonzero(heat > 0.4)):
                q = (corners[:, y, x].reshape(4, 2) * info['live']['unit'] + (np.array([x, y]) + 0.5) * info['live']['stride']) * k
                hit = next((j for j in left if np.hypot(*(real[j].mean(0) - q.mean(0))) < np.hypot(*(real[j][1] - real[j][0])) * 0.3), None)
                if hit is None:
                    wrong += 1
                    continue
                left.discard(hit)
                quads.append(q)
                whose.append(hit)
            found += len(whose)
        else:
            rng = np.random.default_rng(1)
            quads = [q + rng.normal(0, 0.02, q.shape) * np.hypot(*(q[1] - q[0])) for q in real]
            whose = list(range(len(real)))
        total += len(real)
        if not quads:
            continue
        t0 = time.perf_counter()
        _, score, card, same, english, *_ = read.run(None, {'frame': frame, 'order': order, 'quads': np.stack(quads).astype(np.float32)})
        slow['read'].append((time.perf_counter() - t0) / len(quads))
        for i, j in enumerate(whose):
            truth = ids.index(shot['cards'][j]['id'])
            alike = family.get(truth, {truth})
            best = int(card[i, 0])
            rival = next((s for s, c in zip(score[i], card[i]) if c != best and c not in family.get(best, ())), 0)
            sure = best not in family and best not in unsure and score[i, 0] >= t['score'] and score[i, 0] - rival >= t['lead'] and same[i] >= t['wording'] and english[i] >= t['english']
            tally['one' if len(real) == 1 else 'many'] += [1, sure, sure and best == truth, best in alike, bool(alike & set(card[i, :5].tolist()))]
    print(f'{len(shots)} pictures, {total} cards: found {found / total * 100:.1f}%, wrong finds {wrong / len(shots):.3f} a picture')
    for kind, (n, sure, right, first, five) in tally.items():
        print(f'  {kind}: sure at the first look {sure / n * 100:.1f}%, right when sure {right / max(1, sure) * 100:.2f}% ({sure - right} wrong), right card first {first / n * 100:.1f}%, in the best five {five / n * 100:.1f}%')
    print('  median ms on 4 threads:', {k: round(float(np.median(v)) * 1000, 1) for k, v in slow.items() if v}, '(read is for each card)')


if __name__ == '__main__':
    main()
