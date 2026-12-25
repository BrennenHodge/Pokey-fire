"""Makes camera pictures of one to a dozen cards on a table, in a hand or in a binder, on the GPU, for train_finder.py."""
import math

import numpy as np
import torch
import torch.nn.functional as F

import render
from render import unit_corners

SLOTS = 12
HALF_W, HALF_H = 0.358, 0.5  # half a card, when a card is one unit tall


def layout(rng):
    """Cards on a flat surface: [(x, y, angle, size)], in card heights, and how they're seen."""
    kind = rng.choice(['one', 'row', 'grid', 'page', 'scatter', 'none'], p=[0.27, 0.12, 0.27, 0.08, 0.2, 0.06])
    turned = rng.random() < 0.3
    lean = rng.normal(0, 4 if rng.random() < 0.6 else 14)
    if kind == 'none':
        return [], kind
    if kind == 'one':
        return [(0, 0, 0, 1)], kind
    if kind == 'scatter':
        n = rng.integers(2, SLOTS + 1)
        spread = 0.5 * math.sqrt(n) * rng.uniform(0.75, 1.5)
        return [(rng.uniform(-spread, spread), rng.uniform(-spread, spread), rng.uniform(0, 360) if turned else rng.normal(0, 18), 1) for _ in range(n)], kind
    if kind == 'row':
        cols, rows = (rng.integers(2, 6), 1) if rng.random() < 0.6 else (1, rng.integers(2, 5))
    elif kind == 'page':
        cols, rows = 3, 3
    else:
        cols, rows = rng.integers(2, 5), rng.integers(2, 4)
    gap = 0.03 + 0.03 * rng.random() if kind == 'page' else rng.uniform(0.02, 0.4)
    loose = 0 if kind == 'page' else rng.uniform(0, 0.12)
    cards = [((c - (cols - 1) / 2) * (0.716 + gap) + rng.normal(0, loose), (r - (rows - 1) / 2) * (1 + gap) + rng.normal(0, loose),
              rng.normal(0, 1 if kind == 'page' else 6) + (rng.choice([0, 90, 180, 270]) if turned and kind != 'page' else 0) + lean * (kind != 'page'), 1)
             for r in range(rows) for c in range(cols) if rng.random() > (0.12 if kind != 'row' else 0)]
    return cards[:SLOTS], kind


def camera(rng, cards, kind, h, w):
    """3x3 matrix from the surface to -1..1 picture coordinates: turned, tilted and at some distance."""
    spin = rng.normal(0, 6) if rng.random() < 0.72 else rng.uniform(0, 360)
    tilt = np.deg2rad(min(48, abs(rng.normal(0, 16))))
    around = rng.uniform(0, 2 * math.pi)
    a = np.deg2rad(spin)
    turn = np.array([[math.cos(a), -math.sin(a), 0], [math.sin(a), math.cos(a), 0], [0, 0, 1]])
    ca, sa = math.cos(around), math.sin(around)
    axis = np.array([[ca, -sa, 0], [sa, ca, 0], [0, 0, 1]])
    lean = axis @ np.array([[1, 0, 0], [0, math.cos(tilt), -math.sin(tilt)], [0, math.sin(tilt), math.cos(tilt)]]) @ axis.T
    r = lean @ turn
    pts = np.array([(x + dx, y + dy) for x, y, *_ in cards for dx in (-0.4, 0.4) for dy in (-0.5, 0.5)]) if cards else np.array([[-1, -1], [1, 1.]])
    mid = (pts.max(0) + pts.min(0)) / 2
    far = rng.uniform(2.2, 5) * max(1, np.abs(pts - mid).max())
    m = np.stack([r[:, 0], r[:, 1], np.array([0, 0, far]) - r[:, :2] @ mid], 1)
    m[2] /= far
    q = np.c_[pts, np.ones(len(pts))] @ m.T
    q = q[:, :2] / q[:, 2:]
    # how much of the picture the cards fill
    room = np.array([w, h]) / 2
    fill = rng.uniform(0.3, 1.08) if kind == 'one' else rng.uniform(0.55, 1.25)
    scale = (room / np.abs(q - (q.max(0) + q.min(0)) / 2).max(0)).min() * fill
    off = (q.max(0) + q.min(0)) / 2 * scale
    slack = np.maximum(room - np.abs(q * scale - off).max(0), room * 0.06)
    shift = rng.uniform(-1, 1, 2) * slack - off
    return np.array([[scale / room[0], 0, shift[0] / room[0]], [0, scale / room[1], shift[1] / room[1]], [0, 0, 1]]) @ m


def place(rng, b, h, w):
    """Corners [B,SLOTS,4,2] in -1..1 and which slots have a card."""
    quads = np.tile(np.array([[-9., -9], [-8, -9], [-8, -8], [-9, -8]]), (b, SLOTS, 1, 1))
    used = np.zeros((b, SLOTS), bool)
    for i in range(b):
        cards, kind = layout(rng)
        m = camera(rng, cards, kind, h, w)
        for k, (x, y, angle, size) in enumerate(cards):
            a = math.radians(angle)
            c = np.array([[-HALF_W, -HALF_H], [HALF_W, -HALF_H], [HALF_W, HALF_H], [-HALF_W, HALF_H]]) * size
            c = c @ np.array([[math.cos(a), math.sin(a)], [-math.sin(a), math.cos(a)]]) + [x, y]
            q = np.c_[c, np.ones(4)] @ m.T
            if (q[:, 2] < 0.2).any():
                continue
            quads[i, k] = q[:, :2] / q[:, 2:]
            used[i, k] = True
    return quads, used


def real_backgrounds(photos, b, h, w, dev):
    pick = photos[torch.randint(len(photos), (b,), device=dev)].float() / 255
    a = torch.rand(b, device=dev) * 2 * math.pi
    zoom = torch.rand(b, device=dev) * 0.75 + 0.2
    ratio = w / h
    m = torch.stack([torch.stack([a.cos() * zoom * ratio, -a.sin() * zoom, (torch.rand(b, device=dev) - 0.5)], -1),
                     torch.stack([a.sin() * zoom * ratio, a.cos() * zoom, (torch.rand(b, device=dev) - 0.5)], -1)], 1)
    return F.grid_sample(pick, F.affine_grid(m, (b, 3, h, w), align_corners=False), padding_mode='reflection', align_corners=False)


def draw(img, tex_levels, to_card, px, size, dev, plain=None):
    """Lays one card (or plain rectangle) per picture on top. Returns the picture and where the card is."""
    b, _, h, w = img.shape
    xx, yy = render.pixel_grid(h, w, dev)
    pts = torch.stack([xx, yy, torch.ones_like(xx)], -1).view(1, -1, 3)
    q = pts @ to_card.transpose(1, 2)
    behind = q[..., 2] <= 1e-3
    q = q[..., :2] / q[..., 2:].clamp(min=1e-3)
    q[behind] = 9
    gx, gy = q[..., 0].view(b, h, w), q[..., 1].view(b, h, w)
    grid = torch.stack([gx, gy], -1)
    level = (px < 130).long() + (px < 65).long()  # card width in the picture
    tex = torch.zeros_like(img)
    for n, t in enumerate(tex_levels):
        tex = torch.where((level == n).view(-1, 1, 1, 1), F.grid_sample(t, grid, padding_mode='border', align_corners=False), tex)
    if plain is not None:
        tex = plain
    d = render.edge_distance(gx, gy).unsqueeze(1).clamp(-2, 20)
    img = img * (1 - render.rnd(b, 0, 0.6, dev) * torch.exp(-d.clamp(min=0) / render.rnd(b, 0.02, 0.22, dev)) * size)
    rim = render.rnd(b, 0.02, 0.16, dev)
    sleeve = (d < rim).float() * render.chance(b, 0.35, dev) * size
    tint = torch.where(render.chance(b, 0.6, dev) > 0, torch.rand(b, 3, 1, 1, device=dev), img * render.rnd(b, 0.7, 1.3, dev))
    img = img * (1 - sleeve) + (tint * render.rnd(b, 0.4, 1, dev) + img * render.rnd(b, 0, 0.3, dev)).clamp(0, 1) * sleeve
    a = (0.5 - d * px.view(-1, 1, 1, 1) / 2).clamp(0, 1) * size
    return tex * a + img * (1 - a), a[:, 0] > 0.5


def scene(rng, cards, photos, b, h, w):
    """cards: [N,3,336,240] and photos: [N,3,S,S], both uint8 on the GPU. Returns pictures, corners, visible share, used."""
    dev = cards.device
    quads, used = place(rng, b, h, w)
    quads, used = torch.from_numpy(quads).float().to(dev), torch.from_numpy(used).to(dev)
    some = cards[torch.randint(len(cards), (b,), device=dev)].float() / 255
    img = torch.where(render.chance(b, 0.72, dev) > 0, real_backgrounds(photos, b, h, w, dev), render.backgrounds(b, h, w, some, dev))
    unit = render.unit_corners(b, dev)
    half = torch.tensor([w / 2, h / 2], device=dev)
    # things that are not cards: paper, phones, boxes
    for _ in range(2):
        on = render.chance(b, 0.22, dev)
        c = (torch.rand(b, 1, 2, device=dev) - 0.5) * 1.8
        s = torch.rand(b, 1, 2, device=dev) * 0.6 + 0.1
        ang = torch.rand(b, device=dev) * math.pi
        rot = torch.stack([ang.cos(), -ang.sin(), ang.sin(), ang.cos()], -1).view(b, 2, 2)
        box = (unit * s) @ rot + c
        plain = torch.where(render.chance(b, 0.5, dev) > 0, torch.rand(b, 3, 1, 1, device=dev).expand(b, 3, h, w), real_backgrounds(photos, b, h, w, dev))
        img, _ = draw(img, [some], render.solve_homography(box, unit), torch.full((b,), 80., device=dev), on, dev, plain)
    owner = torch.full((b, h, w), -1, device=dev)
    px = quads * half
    width = ((px[:, :, 1] - px[:, :, 0]).norm(dim=-1) + (px[:, :, 2] - px[:, :, 3]).norm(dim=-1)) / 2
    area = 0.5 * (px[..., 0] * px.roll(-1, 2)[..., 1] - px.roll(-1, 2)[..., 0] * px[..., 1]).sum(-1).abs()
    for k in range(SLOTS):
        at = used[:, k].nonzero()[:, 0]  # only the pictures that have this many cards
        if not len(at):
            continue
        full = cards[torch.randint(len(cards), (len(at),), device=dev)].float() / 255
        levels = [full, F.avg_pool2d(full, 2), F.avg_pool2d(full, 4)]
        there = torch.ones(len(at), 1, 1, 1, device=dev)
        img[at], on = draw(img[at], levels, render.solve_homography(quads[at, k], unit_corners(len(at), dev)), width[at, k].clamp(min=4), there, dev)
        owner[at] = torch.where(on, k, owner[at])
    seen = torch.stack([(owner == k).flatten(1).sum(1) for k in range(SLOTS)], 1) / area.clamp(min=1)
    return render.photo_effects(img.clamp(0, 1), 0.6), quads, seen * used, used
