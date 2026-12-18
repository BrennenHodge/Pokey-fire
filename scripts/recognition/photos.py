"""Makes the fake phone photos used for TESTING. Deliberately shares no code, backgrounds or settings with render.py
(the training renderer): a pinhole camera, light in linear space, window and lamp reflections, diffraction foil,
drawn fingers, sensor noise with phone-style denoising, and real JPEG files.

    python photos.py                 writes WORK/photos/<kind>/*.jpg and WORK/photos.json

Pictures put by hand in WORK/images/back, other-game and pocket become photos that must never be recognised.
"""
import glob
import random
import zlib
from concurrent.futures import ProcessPoolExecutor

import cv2
import numpy as np
from PIL import Image

from common import WORK, image_path, load, save

cv2.setNumThreads(1)
OUT = WORK / 'photos'
CW, CH = 600, 838
_scenes = None


def scenes():
    """Real photographs for backgrounds: pictures that come with Windows and with scikit-image."""
    global _scenes
    if _scenes is None:
        _scenes = []
        for p in sorted(glob.glob('C:/Windows/Web/**/*.jpg', recursive=True)):
            im = cv2.imread(p)
            if im is not None and min(im.shape[:2]) > 300:
                k = 1400 / max(im.shape[:2])
                _scenes.append(cv2.resize(im, None, fx=k, fy=k, interpolation=cv2.INTER_AREA) if k < 1 else im)
        from skimage import data
        for name in ('astronaut', 'coffee', 'chelsea', 'rocket', 'brick', 'grass', 'gravel'):
            try:
                im = getattr(data, name)()
                im = cv2.cvtColor(im, cv2.COLOR_GRAY2BGR) if im.ndim == 2 else im[..., ::-1].copy()
                _scenes.append(cv2.resize(im, (900, 900)))
            except Exception:
                pass
    return _scenes


def turbulence(r, h, w, base, octaves=4):
    out = np.zeros((h, w), np.float32)
    for o in range(octaves):
        n = r.standard_normal((max(2, int(base * h / w) << o), max(2, base << o))).astype(np.float32)
        out += cv2.resize(n, (w, h), interpolation=cv2.INTER_CUBIC) / (1 << o)
    return out


def background(r, h, w):
    kind = r.choice(['wood', 'weave', 'marble', 'plain', 'photo', 'photo', 'mat'])
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32) / w
    if kind == 'photo':
        s = scenes()
        im = s[r.integers(len(s))]
        sh, sw = im.shape[:2]
        k = r.uniform(0.25, 0.9)
        cw = int(min(sw, sh * w / h) * k)
        ch = min(sh, int(cw * h / w))
        y, x = r.integers(0, sh - ch + 1), r.integers(0, sw - cw + 1)
        return cv2.resize(im[y:y + ch, x:x + cw], (w, h), interpolation=cv2.INTER_LINEAR).astype(np.float32) / 255
    if kind == 'wood':
        g = turbulence(r, h, w, 3)
        ring = np.sin((yy * r.uniform(8, 30) + g * r.uniform(0.3, 1.2) + 0.15 * xx) * 6)
        a, b = np.array([0.18, 0.33, 0.52]), np.array([0.35, 0.55, 0.75])
        t = (0.5 + 0.5 * ring)[..., None]
        return np.clip((a * t + b * (1 - t)) * r.uniform(0.5, 1.2) + r.standard_normal((h, w, 1)) * 0.02, 0, 1).astype(np.float32)
    if kind == 'weave':
        f = r.uniform(120, 420)
        t = 0.5 + 0.25 * np.sin(xx * f) * np.sign(np.sin(yy * f)) + 0.06 * turbulence(r, h, w, 6)
        return np.clip(t[..., None] * r.uniform(0.1, 1, 3) * 1.4, 0, 1).astype(np.float32)
    if kind == 'marble':
        t = np.abs(np.sin((xx + yy) * 4 + turbulence(r, h, w, 3) * 1.5)) ** 0.4
        return np.clip(t[..., None] * (r.uniform(0.5, 0.95) + r.uniform(-0.05, 0.05, 3)), 0, 1).astype(np.float32)
    if kind == 'mat':
        t = turbulence(r, h, w, 2, 2)
        c1, c2 = r.uniform(0, 1, 3), r.uniform(0, 1, 3)
        k = (1 / (1 + np.exp(-4 * t)))[..., None]
        return (c1 * k + c2 * (1 - k)).astype(np.float32)
    return (np.ones((h, w, 1)) * r.uniform(0.03, 0.97, 3) + turbulence(r, h, w, 4, 5)[..., None] * 0.02).clip(0, 1).astype(np.float32)


def load_card(path):
    im = Image.open(path)
    rgba = np.asarray(im.convert('RGBA').resize((CW, CH), Image.LANCZOS)).astype(np.float32) / 255
    bgr = rgba[..., [2, 1, 0]]
    mask = np.zeros((CH, CW), np.uint8)
    rad = 26
    cv2.rectangle(mask, (rad, 0), (CW - rad, CH), 255, -1)
    cv2.rectangle(mask, (0, rad), (CW, CH - rad), 255, -1)
    for x in (rad, CW - rad - 1):
        for y in (rad, CH - rad - 1):
            cv2.circle(mask, (x, y), rad, 255, -1)
    # transparent corners in the file take the colour of the nearest border
    a = rgba[..., 3:]
    edge = cv2.resize(bgr[14:-14, 14:-14], (CW, CH))
    return bgr * a + edge * (1 - a), mask.astype(np.float32) / 255


def foil(r, card, where):
    """Rainbow diffraction that follows position and the print's brightness."""
    h, w = card.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32) / w
    cx, cy = r.uniform(-0.5, 1.5), r.uniform(-0.5, 2)
    rad = np.hypot(xx - cx, yy - cy)
    hue = (rad * r.uniform(150, 900) + turbulence(r, h, w, 5, 2) * r.uniform(0, 40)) % 180
    hsv = np.dstack([hue, np.full_like(hue, r.uniform(90, 200)), np.full_like(hue, 255)]).astype(np.uint8)
    rb = cv2.cvtColor(hsv, cv2.COLOR_HSV2BGR).astype(np.float32) / 255
    band = 0.5 + 0.5 * np.sin(rad * r.uniform(8, 40) + r.uniform(0, 6))
    if r.random() < 0.4:
        dots = (cv2.resize(r.random((h // 9, w // 9)).astype(np.float32), (w, h)) > 0.8).astype(np.float32)
        band = band * 0.4 + dots
    lum = card.mean(2)
    k = r.uniform(0.1, 0.65) * band * (0.35 + 0.65 * lum) * where
    return 1 - (1 - card) * (1 - rb * k[..., None])


def reflections(r, h, w, hard):
    """Light reflected by a glossy card or sleeve: windows, tubes, bulbs."""
    out = np.zeros((h, w), np.float32)
    for _ in range(r.integers(1, 4 if hard else 2)):
        layer = np.zeros((h, w), np.float32)
        kind = r.choice(['window', 'tube', 'bulb'])
        cx, cy = r.uniform(0, w), r.uniform(0, h)
        if kind == 'window':
            ww, hh, ang = r.uniform(0.15, 0.5) * w, r.uniform(0.15, 0.6) * h, r.uniform(-40, 40)
            for dx in (-0.26, 0.26):
                for dy in (-0.26, 0.26):
                    t = np.deg2rad(ang)
                    px, py = cx + (dx * ww * np.cos(t) - dy * hh * np.sin(t)), cy + (dx * ww * np.sin(t) + dy * hh * np.cos(t))
                    box = cv2.boxPoints(((px, py), (ww * 0.46, hh * 0.46), ang)).astype(np.int32)
                    cv2.fillPoly(layer, [box], 1.0)
            layer = cv2.GaussianBlur(layer, (0, 0), r.uniform(2, 30))
            layer *= r.uniform(0.1, 0.8 if hard else 0.3)
        elif kind == 'tube':
            ang = r.uniform(0, np.pi)
            d = np.array([np.cos(ang), np.sin(ang)]) * w * 2
            cv2.line(layer, tuple(np.int32([cx, cy] - d)), tuple(np.int32([cx, cy] + d)), 1.0, int(r.uniform(6, 70)))
            layer = cv2.GaussianBlur(layer, (0, 0), r.uniform(3, 25)) * r.uniform(0.1, 0.9 if hard else 0.35)
        else:
            cv2.circle(layer, (int(cx), int(cy)), int(r.uniform(8, 50)), 1.0, -1)
            core = cv2.GaussianBlur(layer, (0, 0), 4)
            bloom = cv2.GaussianBlur(layer, (0, 0), r.uniform(30, 110))
            layer = core * r.uniform(0.3, 1) + bloom / max(bloom.max(), 1e-3) * r.uniform(0.1, 0.6)
        out += layer
    return out


def finger(r, img, quad):
    h, w = img.shape[:2]
    i = r.integers(4)
    t = r.uniform(0, 1)
    p = quad[i] * (1 - t) + quad[(i + 1) % 4] * t
    if r.random() < 0.6:
        p = quad[r.integers(2, 4)]
    centre = quad.mean(0)
    inward = (centre - p) / np.linalg.norm(centre - p)
    scale = np.linalg.norm(quad[1] - quad[0])
    tip = p + inward * scale * r.uniform(0.0, 0.16)
    back = p - inward * scale * 0.8 + r.normal(0, 0.15, 2) * scale
    rad = scale * r.uniform(0.07, 0.13)
    layer = np.zeros((h, w), np.uint8)
    cv2.line(layer, tuple(np.int32(tip)), tuple(np.int32(back)), 255, int(rad * 2), cv2.LINE_AA)
    m = cv2.GaussianBlur(layer, (0, 0), 1.2).astype(np.float32) / 255
    dist = cv2.distanceTransform((layer > 127).astype(np.uint8), cv2.DIST_L2, 3)
    light = np.clip(0.55 + 0.5 * dist / max(rad, 1), 0, 1)
    tone = np.array([0.45, 0.58, 0.86]) * r.uniform(0.35, 1.05)
    skin = tone * light[..., None] * (1 + r.standard_normal((h, w, 1)) * 0.02)
    shadow = cv2.GaussianBlur(m, (0, 0), rad * 0.3) * 0.4
    img = img * (1 - shadow[..., None])
    return (img * (1 - m[..., None]) + skin * m[..., None]).astype(np.float32)


def project(r, hard, px):
    """Corner positions of the card seen by a pinhole camera; px is the card's width in pixels."""
    lim = 1.0 if hard else 0.5
    roll = np.deg2rad(np.clip(r.normal(0, 5 * lim), -12, 12))
    pitch, yaw = np.deg2rad(np.clip(r.normal(0, 9 * lim, 2), -20, 20))
    x, y = 31.5, 44.0
    pts = np.array([[-x, -y, 0], [x, -y, 0], [x, y, 0], [-x, y, 0]])
    rz = np.array([[np.cos(roll), -np.sin(roll), 0], [np.sin(roll), np.cos(roll), 0], [0, 0, 1]])
    rx = np.array([[1, 0, 0], [0, np.cos(pitch), -np.sin(pitch)], [0, np.sin(pitch), np.cos(pitch)]])
    ry = np.array([[np.cos(yaw), 0, np.sin(yaw)], [0, 1, 0], [-np.sin(yaw), 0, np.cos(yaw)]])
    p = pts @ (rx @ ry @ rz).T
    z = r.uniform(150, 320)
    f = px * z / 63
    return p[:, :2] * f / (z + p[:, 2:3])


def make_photo(path, seed, hard=True, holo_rate=0.35, px=None):
    """Returns (BGR uint8 crop, quad in crop pixels)."""
    r = np.random.default_rng(seed)
    card, mask = load_card(path)
    if r.random() < holo_rate:
        where = np.ones((CH, CW), np.float32)
        area = r.choice(['all', 'art', 'body'])
        art = np.zeros_like(where)
        art[int(CH * 0.11):int(CH * 0.5), int(CW * 0.08):int(CW * 0.92)] = 1
        where = {'all': where, 'art': art, 'body': 1 - art}[area]
        card = foil(r, card, where)
    px = px or r.uniform(300 if hard else 420, 780)
    quad = project(r, hard, px)
    size = np.ptp(quad, 0)
    w, h = int(size[0] * 1.7), int(size[1] * 1.6)
    quad = quad - (quad.max(0) + quad.min(0)) / 2 + [w / 2, h / 2]
    bg = background(r, h, w)
    # curl the card a little before projecting
    yy, xx = np.mgrid[0:CH, 0:CW].astype(np.float32)
    k = r.normal(0, 0.006 if hard else 0.003) * CW
    u = (yy / CH - 0.5) * 2
    card = cv2.remap(card, xx + k * (u * u - 0.5), yy, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    src = np.float32([[0, 0], [CW, 0], [CW, CH], [0, CH]])
    M = cv2.getPerspectiveTransform(src, np.float32(quad))
    k = px / CW
    small = cv2.GaussianBlur(card, (0, 0), 0.45 / k) if k < 1 else card
    body = cv2.warpPerspective(small, M, (w, h), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    m = cv2.warpPerspective(mask, M, (w, h), flags=cv2.INTER_LINEAR)
    # contact shadow
    sh = cv2.GaussianBlur(np.roll(m, tuple(r.integers(-8, 9, 2)), (0, 1)), (0, 0), r.uniform(3, 25))
    bg = bg * (1 - r.uniform(0, 0.7) * sh[..., None])
    sleeve = r.random() < 0.4
    if sleeve:
        g = r.uniform(1.03, 1.14)
        pad = np.float32([[-CW * (g - 1) / 2, -CH * (g - 1) / 2], [CW * (g + 1) / 2, -CH * (g - 1) / 2], [CW * (g + 1) / 2, CH * (g + 1) / 2], [-CW * (g - 1) / 2, CH * (g + 1) / 2]])
        outer = cv2.perspectiveTransform(pad[None], M)[0]
        sm = np.zeros((h, w), np.float32)
        cv2.fillConvexPoly(sm, np.int32(outer), 1.0, cv2.LINE_AA)
        tint = r.uniform(0.05, 0.95, 3) if r.random() < 0.5 else None
        ring = bg * 0.75 + 0.2 if tint is None else np.ones_like(bg) * tint
        bg = bg * (1 - sm[..., None]) + ring * sm[..., None]
        cv2.polylines(bg, [np.int32(outer)], True, (0.85, 0.85, 0.85), 1, cv2.LINE_AA)
    img = body * m[..., None] + bg * (1 - m[..., None])
    img = np.clip(img, 0, 1).astype(np.float32) ** 2.2  # linear light
    # one lamp, closer to one side
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    lx, ly, lz = r.uniform(-0.6, 1.6) * w, r.uniform(-0.6, 1.6) * h, r.uniform(0.9, 2.5) * h
    fall = (lz ** 2 / ((xx - lx) ** 2 + (yy - ly) ** 2 + lz ** 2)) ** 1.5
    img = img * (fall / fall.mean())[..., None]
    if r.random() < (0.35 if hard else 0.15):
        # the phone's or an arm's shadow
        a = r.uniform(0, 2 * np.pi)
        edge = (xx - w / 2) * np.cos(a) + (yy - h / 2) * np.sin(a) + r.uniform(-0.4, 0.4) * w
        img = img * (1 - r.uniform(0.2, 0.7) / (1 + np.exp(-edge / r.uniform(3, 60))))[..., None]
    if r.random() < (0.8 if hard else 0.25):
        gloss = reflections(r, h, w, hard) * (m if not sleeve else np.maximum(m, sm))
        img = img + gloss[..., None] * r.uniform(0.8, 1.1, 3)
    if sleeve and r.random() < 0.5:
        img = img * 0.9 + r.uniform(0.01, 0.09)
    img = img.astype(np.float32)
    if r.random() < (0.4 if hard else 0.1):
        for _ in range(r.integers(1, 3)):
            img = finger(r, img ** (1 / 2.2), quad).clip(0, 1) ** 2.2
    # exposure, colour temperature, lens
    stops = r.uniform(-1.8, 0.8) if hard else r.uniform(-0.5, 0.3)
    temp = r.normal(0, 0.22 if hard else 0.07)
    img = img * 2 ** stops * np.array([2 ** -temp, 1, 2 ** temp]) * (1 - r.uniform(0, 0.3) * ((xx / w - 0.5) ** 2 + (yy / h - 0.5) ** 2))[..., None]
    img = img.astype(np.float32)
    if r.random() < 0.6:
        rad = r.uniform(0.4, 3.6 if hard else 1.4) * px / 600
        n = int(rad) * 2 + 3
        c = n // 2
        ky, kx = np.mgrid[0:n, 0:n] - c
        disc = np.clip(rad + 0.5 - np.hypot(kx, ky), 0, 1).astype(np.float32)
        img = cv2.filter2D(img, -1, disc / disc.sum())
    if r.random() < (0.4 if hard else 0.15):
        ln = r.uniform(2, 13 if hard else 5) * px / 600
        n = int(ln) * 2 + 3
        kern = np.zeros((n, n), np.float32)
        a = r.uniform(0, np.pi)
        d = np.array([np.cos(a), np.sin(a)]) * ln / 2
        cv2.line(kern, tuple(np.int32(n / 2 - d)), tuple(np.int32(n / 2 + d)), 1.0, 1, cv2.LINE_AA)
        img = cv2.filter2D(img, -1, kern / max(kern.sum(), 1e-6))
    low = r.random() < (0.25 if hard else 0.05)
    full = r.uniform(250, 900) if low else r.uniform(1500, 8000)
    img = np.clip(img, 0, 1.2)
    img = img + r.standard_normal(img.shape).astype(np.float32) * np.sqrt(img / full + (0.004 if low else 0.0012) ** 2)
    img = (np.clip(img, 0, 1) ** (1 / 2.2) * 255).astype(np.uint8)
    if r.random() < 0.6:
        img = cv2.bilateralFilter(img, 5, 22, 3)
    if r.random() < 0.5:
        img = cv2.addWeighted(img, 1.5, cv2.GaussianBlur(img, (0, 0), 1.2), -0.5, 0)
    # the app's crop: the box it found, up to 5% off on each side, padded 10%
    lo, hi = quad.min(0), quad.max(0)
    mid_l, mid_r = (quad[0, 0] + quad[3, 0]) / 2, (quad[1, 0] + quad[2, 0]) / 2
    mid_t, mid_b = (quad[0, 1] + quad[1, 1]) / 2, (quad[2, 1] + quad[3, 1]) / 2
    t = r.random()
    x0, x1 = lo[0] * t + mid_l * (1 - t), hi[0] * t + mid_r * (1 - t)
    y0, y1 = lo[1] * t + mid_t * (1 - t), hi[1] * t + mid_b * (1 - t)
    bw, bh = x1 - x0, y1 - y0
    j = r.uniform(-0.05, 0.05, 4) if hard else r.uniform(-0.02, 0.02, 4)
    x0, x1 = x0 - bw * (0.1 + j[0]), x1 + bw * (0.1 + j[1])
    y0, y1 = y0 - bh * (0.1 + j[2]), y1 + bh * (0.1 + j[3])
    x0, y0, x1, y1 = [int(v) for v in (max(0, x0), max(0, y0), min(w, x1), min(h, y1))]
    crop = img[y0:y1, x0:x1]
    q = int(r.uniform(60 if hard else 80, 93))
    crop = cv2.imdecode(cv2.imencode('.jpg', crop, [cv2.IMWRITE_JPEG_QUALITY, q])[1], 1)
    return crop, (quad - [x0, y0])


def scene_only(seed):
    r = np.random.default_rng(seed)
    w = int(r.uniform(350, 800))
    h = int(w * 1.396)
    img = background(r, h, w)
    for _ in range(r.integers(0, 4)):
        x, y, ww, hh = r.uniform(0, w), r.uniform(0, h), r.uniform(0.1, 0.8) * w, r.uniform(0.1, 0.8) * h
        box = cv2.boxPoints(((x, y), (ww, hh), r.uniform(0, 90))).astype(np.int32)
        fill = background(r, h, w)
        m = np.zeros((h, w), np.float32)
        cv2.fillPoly(m, [box], 1)
        img = img * (1 - m[..., None]) + fill * m[..., None]
    img = cv2.GaussianBlur(img, (0, 0), r.uniform(0.5, 2)) * 2 ** r.uniform(-1, 0.4) + r.standard_normal(img.shape) * 0.01
    return (np.clip(img, 0, 1) * 255).astype(np.uint8), None


HOLO = ('holo', 'ultra', 'secret', 'illustration', 'double', 'hyper', 'shiny', 'radiant', 'amazing', 'prime', 'lv.x', 'legend', 'ace', 'classic', 'promo')


def job(args):
    kind, i, card_id, path, rarity, hard, seed = args
    try:
        if path is None:
            img, quad = scene_only(seed)
        else:
            img, quad = make_photo(path, seed, hard, 0.75 if any(k in (rarity or '').lower() for k in HOLO) else 0.15)
    except Exception as e:
        print('skip', kind, card_id, repr(e)[:120])
        return None
    f = OUT / kind / f'{i:05d}.jpg'
    f.parent.mkdir(parents=True, exist_ok=True)
    cv2.imwrite(str(f), img, [cv2.IMWRITE_JPEG_QUALITY, 92])
    return {'kind': kind, 'file': f'{kind}/{i:05d}.jpg', 'id': card_id, 'hard': hard, 'quad': None if quad is None else quad.round(1).tolist()}


def main():
    rnd = random.Random(11)
    cards = load('cards.json')
    jobs, seed = [], 500000

    def add(kind, items, hard):
        nonlocal seed
        for i, (cid, path, rarity) in enumerate(items):
            seed += 1
            jobs.append((kind, i, cid, path, rarity, i % 2 == 0 if hard is None else hard, seed))

    def english(c):
        p = image_path('en', c['id'], 'high')
        return c['id'], str(p if p.exists() else image_path('en', c['id'], 'low')), c['rarity']

    high = [c for c in cards if c['high']]
    add('hard', [english(c) for c in rnd.sample(high, 4000)], True)
    add('easy', [english(c) for c in rnd.sample(high, 1500)], False)
    for lang, n in {'ja': 1000, 'zh-tw': 300, 'fr': 300, 'de': 300, 'es': 300, 'it': 300, 'pt': 300}.items():
        files = held_out(lang)
        pick = rnd.sample(files, min(n, len(files)))
        add(f'lang-{lang}', [(None, str(p), 'holo' if rnd.random() < 0.3 else '') for p in pick], None)
    for kind in ('other-game', 'back', 'pocket'):
        files = sorted((WORK / 'images' / kind).glob('*.*'))
        if files:
            add(kind, [(None, str(rnd.choice(files)), '') for _ in range(100 if kind == 'back' else 300)], None)
    add('scene', [(None, None, None)] * 400, True)
    with ProcessPoolExecutor(14) as ex:
        rows = [x for x in ex.map(job, jobs, chunksize=20) if x]
    save('photos.json', rows)
    print(len(rows), 'photos')


def held_out(lang):
    """The one picture in five that train_text.py never sees."""
    return [p for p in sorted((WORK / 'images' / 'high' / lang).glob('*.webp')) if zlib.crc32(p.stem.encode()) % 5 == 0]


if __name__ == '__main__':
    main()
