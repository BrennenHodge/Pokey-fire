"""Makes fake phone photos of cards on the GPU, for training. evaluate.py has its own, unrelated renderer (photos.py).

Card coordinates run from -1 to 1 across the printed card, so a 3x3 matrix per sample decides how each output
pixel maps back onto the card.
"""
import math

import torch
import torch.nn.functional as F


def rnd(n, lo, hi, dev, nd=4):
    return (torch.rand(n, device=dev) * (hi - lo) + lo).view(-1, *([1] * (nd - 1)))


def chance(n, p, dev, nd=4):
    return (torch.rand(n, device=dev) < p).float().view(-1, *([1] * (nd - 1)))


def solve_homography(src, dst):
    """3x3 matrices that take src corners to dst corners; both are [B,4,2]."""
    b = src.shape[0]
    x, y = src[..., 0], src[..., 1]
    u, v = dst[..., 0], dst[..., 1]
    o, z = torch.ones_like(x), torch.zeros_like(x)
    top = torch.stack([x, y, o, z, z, z, -u * x, -u * y], -1)
    bot = torch.stack([z, z, z, x, y, o, -v * x, -v * y], -1)
    h = torch.linalg.solve(torch.cat([top, bot], 1).double(), torch.cat([u, v], 1).double().unsqueeze(-1))
    return torch.cat([h.squeeze(-1), torch.ones(b, 1, device=src.device, dtype=torch.double)], 1).view(b, 3, 3).float()


def unit_corners(b, dev):
    return torch.tensor([[-1., -1.], [1., -1.], [1., 1.], [-1., 1.]], device=dev).expand(b, 4, 2)


def pixel_grid(h, w, dev):
    ys = (torch.arange(h, device=dev) + 0.5) / h * 2 - 1
    xs = (torch.arange(w, device=dev) + 0.5) / w * 2 - 1
    yy, xx = torch.meshgrid(ys, xs, indexing='ij')
    return xx, yy


def smooth_noise(b, c, h, w, cells, dev):
    """Soft random field in 0..1."""
    n = torch.rand(b, c, max(2, int(cells * h / w)), cells, device=dev)
    return F.interpolate(n, (h, w), mode='bicubic', align_corners=False).clamp(0, 1)


def backgrounds(b, h, w, cards, dev):
    """Table tops, play mats, cloth, plain colours and other cards."""
    base = torch.rand(b, 3, 1, 1, device=dev)
    grey = torch.rand(b, 1, 1, 1, device=dev)
    base = torch.where(chance(b, 0.5, dev) > 0, grey + (base - grey) * 0.25, base)
    out = base.expand(b, 3, h, w).clone()
    out = out + (smooth_noise(b, 1, h, w, 3, dev) - 0.5) * rnd(b, 0, 0.7, dev)
    out = out + (smooth_noise(b, 3, h, w, 10, dev) - 0.5) * rnd(b, 0, 0.5, dev) * chance(b, 0.5, dev)
    out = out + (torch.rand(b, 1, h, w, device=dev) - 0.5) * rnd(b, 0, 0.4, dev) * chance(b, 0.5, dev)
    xx, yy = pixel_grid(h, w, dev)
    ang = rnd(b, 0, math.pi, dev)
    wobble = (smooth_noise(b, 1, h, w, 5, dev) - 0.5) * rnd(b, 0, 2.5, dev)
    stripes = torch.sin((xx * ang.cos() + yy * ang.sin() + wobble) * rnd(b, 4, 45, dev))
    out = out + stripes * rnd(b, 0, 0.3, dev) * chance(b, 0.4, dev)
    # another card, zoomed in: binder pages, piles of cards, a play mat print
    other = cards[torch.randperm(b, device=dev)]
    zoom = rnd(b, 0.15, 0.9, dev, 3)
    grid = torch.stack([xx, yy], -1).expand(b, h, w, 2) * zoom.unsqueeze(-1) + (torch.rand(b, 1, 1, 2, device=dev) - 0.5)
    other = F.grid_sample(other, grid, padding_mode='reflection', align_corners=False)
    return torch.where(chance(b, 0.22, dev) > 0, other, out).clamp(0, 1)


def edge_distance(gx, gy, aspect=0.716):
    """Signed distance (card half-widths) outside a rounded card; negative is inside."""
    r = 0.085
    px = gx.abs() - (1 - r)
    py = (gy.abs() - 1) / aspect + r
    return torch.hypot(px.clamp(min=0), py.clamp(min=0)) + torch.maximum(px, py).clamp(max=0) - r


def compose(cards, to_card, h, w, bend=0.02):
    """Draw each card where to_card says, on a made-up background. Returns the pictures."""
    b, dev = cards.shape[0], cards.device
    xx, yy = pixel_grid(h, w, dev)
    pts = torch.stack([xx, yy, torch.ones_like(xx)], -1).view(1, -1, 3).expand(b, -1, 3)
    q = pts @ to_card.transpose(1, 2)
    q = q[..., :2] / q[..., 2:].clamp(min=1e-3)
    gx, gy = q[..., 0].view(b, h, w), q[..., 1].view(b, h, w)
    # a slightly curled card
    amp = rnd(b, -bend, bend, dev, 3)
    phase = rnd(b, -1, 1, dev, 3)
    gx, gy = gx + amp * torch.cos(1.6 * gy + phase), gy + rnd(b, -bend, bend, dev, 3) * torch.cos(1.6 * gx - phase)
    tex = F.grid_sample(cards, torch.stack([gx, gy], -1), padding_mode='border', align_corners=False)
    d = edge_distance(gx, gy).unsqueeze(1)
    bg = backgrounds(b, h, w, cards, dev)
    # shadow the card throws on the table
    bg = bg * (1 - rnd(b, 0, 0.6, dev) * torch.exp(-d.clamp(min=0) / rnd(b, 0.02, 0.2, dev)))
    # sleeve, top loader or semi-rigid border
    rim = rnd(b, 0.02, 0.14, dev)
    sleeve = (d < rim).float() * chance(b, 0.4, dev)
    tint = torch.where(chance(b, 0.6, dev) > 0, torch.rand(b, 3, 1, 1, device=dev), bg * rnd(b, 0.7, 1.3, dev))
    bg = bg * (1 - sleeve) + (tint * rnd(b, 0.4, 1, dev) + bg * rnd(b, 0, 0.3, dev)).clamp(0, 1) * sleeve
    a = (0.5 - d * w * 0.25).clamp(0, 1)
    return tex * a + bg * (1 - a)


def holo(img):
    b, _, h, w = img.shape
    dev = img.device
    xx, yy = pixel_grid(h, w, dev)
    ang = rnd(b, 0, 2 * math.pi, dev)
    warp = (smooth_noise(b, 1, h, w, 4, dev) - 0.5) * rnd(b, 0, 3, dev)
    phase = (xx * ang.cos() + yy * ang.sin() + warp) * rnd(b, 1, 9, dev) + rnd(b, 0, 6.28, dev)
    off = torch.tensor([0, 2.094, 4.189], device=dev).view(1, 3, 1, 1)
    rainbow = 0.5 + 0.5 * torch.cos(phase + off)
    sparkle = (smooth_noise(b, 1, h, w, 40, dev) > 0.75).float()
    mask = torch.where(chance(b, 0.4, dev) > 0, sparkle, smooth_noise(b, 1, h, w, 3, dev))
    amount = rnd(b, 0.1, 0.6, dev) * mask * chance(b, 0.4, dev)
    screen = 1 - (1 - img) * (1 - rainbow)
    return img * (1 - amount) + screen * amount


def glare(img):
    b, _, h, w = img.shape
    dev = img.device
    xx, yy = pixel_grid(h, w, dev)
    light = torch.zeros(b, 1, h, w, device=dev)
    for _ in range(2):
        a = rnd(b, 0, math.pi, dev)
        dx, dy = xx - rnd(b, -1, 1, dev), (yy - rnd(b, -1, 1, dev)) * 1.4
        u, v = dx * a.cos() + dy * a.sin(), dy * a.cos() - dx * a.sin()
        spot = torch.exp(-(u / rnd(b, 0.08, 0.7, dev)) ** 2 - (v / rnd(b, 0.05, 0.4, dev)) ** 2)
        light = light + spot * rnd(b, 0.15, 1.1, dev) * chance(b, 0.4, dev)
    a = rnd(b, 0, math.pi, dev)
    u = xx * a.cos() + yy * a.sin() - rnd(b, -1, 1, dev)
    width = rnd(b, 0.02, 0.25, dev)
    band = torch.sigmoid((width - u.abs()) / (width * rnd(b, 0.05, 0.6, dev)))
    light = light + band * rnd(b, 0.1, 0.8, dev) * chance(b, 0.3, dev)
    haze = rnd(b, 0, 0.25, dev) * chance(b, 0.4, dev)
    img = img * (1 - haze) + haze * rnd(b, 0.4, 1, dev)
    warm = 1 + (torch.rand(b, 3, 1, 1, device=dev) - 0.5) * 0.3
    return img + (light * warm).clamp(0, 1) * (1 - img * 0.6)


def shade(img):
    b, _, h, w = img.shape
    dev = img.device
    xx, yy = pixel_grid(h, w, dev)
    a = rnd(b, 0, 2 * math.pi, dev)
    ramp = xx * a.cos() + yy * a.sin()
    img = img * (1 + ramp * rnd(b, 0, 0.45, dev))
    a = rnd(b, 0, 2 * math.pi, dev)
    side = xx * a.cos() + yy * a.sin() + (smooth_noise(b, 1, h, w, 3, dev) - 0.5) * 0.8 - rnd(b, -0.9, 0.9, dev)
    shadow = torch.sigmoid(side / rnd(b, 0.02, 0.4, dev))
    return img * (1 - shadow * rnd(b, 0.1, 0.65, dev) * chance(b, 0.35, dev))


def fingers(img):
    b, _, h, w = img.shape
    dev = img.device
    xx, yy = pixel_grid(h, w, dev)
    for p in (0.18, 0.08):
        a = rnd(b, 0, 2 * math.pi, dev)
        # centre sits just outside the picture edge, pointing inward
        cx, cy = a.cos() * rnd(b, 0.9, 1.5, dev), a.sin() * rnd(b, 0.9, 1.5, dev)
        dx, dy = xx - cx, (yy - cy) * 1.4
        t = a + rnd(b, -0.6, 0.6, dev)
        u, v = dx * t.cos() + dy * t.sin(), dy * t.cos() - dx * t.sin()
        u = torch.where(u > 0, u * 0.2, u)
        r = rnd(b, 0.15, 0.36, dev)
        m = torch.sigmoid((r - torch.hypot(u, v)) / 0.02) * chance(b, p, dev)
        tone = rnd(b, 0.2, 0.95, dev) * torch.tensor([1.0, 0.76, 0.62], device=dev).view(1, 3, 1, 1)
        skin = tone * (1 - 0.5 * (v / r).pow(2)).clamp(0.3, 1)
        img = img * (1 - m) + skin * m
    return img


def colour(img):
    b, dev = img.shape[0], img.device
    img = img.clamp(0.001, 1.5) ** (2 ** rnd(b, -0.6, 0.6, dev))
    img = img * (2 ** rnd(b, -0.9, 0.45, dev))
    img = img * (2 ** (torch.randn(b, 3, 1, 1, device=dev) * 0.16))
    grey = img.mean(1, keepdim=True)
    img = grey + (img - grey) * rnd(b, 0.35, 1.5, dev)
    mean = img.mean((1, 2, 3), keepdim=True)
    img = mean + (img - mean) * rnd(b, 0.6, 1.35, dev)
    mix = torch.eye(3, device=dev) + torch.randn(b, 3, 3, device=dev) * 0.05
    return torch.einsum('bij,bjhw->bihw', mix, img).clamp(0, 1)


def blur(img, strong=1.0):
    """Defocus and motion blur: a random line/spot kernel per picture."""
    b, _, h, w = img.shape
    dev = img.device
    k = 13
    xx, yy = pixel_grid(k, k, dev)
    xx, yy = xx * 6.5, yy * 6.5
    a = rnd(b, 0, math.pi, dev)
    scale = strong * w / 208
    along = torch.where(chance(b, 0.35, dev) > 0, rnd(b, 0.4, 3.2, dev), rnd(b, 0.1, 0.6, dev)) * scale + 0.15
    across = torch.where(chance(b, 0.35, dev) > 0, rnd(b, 0.3, 1.7, dev), rnd(b, 0.05, 0.4, dev)) * scale + 0.15
    u, v = xx * a.cos() + yy * a.sin(), yy * a.cos() - xx * a.sin()
    kern = torch.exp(-0.5 * ((u / along) ** 2 + (v / across) ** 2))
    kern = kern / kern.sum((2, 3), keepdim=True)
    kern = kern.repeat_interleave(3, 0).view(b * 3, 1, k, k)
    x = F.pad(img, (6, 6, 6, 6), mode='replicate').view(1, b * 3, h + 12, w + 12)
    return F.conv2d(x, kern, groups=b * 3).view(b, 3, h, w)


def lowres(img):
    """Throw away detail the way a small or far-away photo does (one size per batch)."""
    _, _, h, w = img.shape
    s = float(torch.rand(1) * 0.5 + 0.4)
    small = F.interpolate(img, (int(h * s), int(w * s)), mode='bilinear', antialias=True, align_corners=False)
    big = F.interpolate(small, (h, w), mode='bilinear', align_corners=False)
    return torch.where(chance(img.shape[0], 0.35, img.device) > 0, big, img)


def _dct(dev):
    n = torch.arange(8, device=dev).float()
    m = torch.cos((2 * n[None] + 1) * n[:, None] * math.pi / 16) * 0.5
    m[0] *= 1 / math.sqrt(2)
    return m


def jpeg(img):
    """Blocky JPEG loss: quantise 8x8 DCT blocks."""
    b, c, h, w = img.shape
    dev = img.device
    D = _dct(dev)
    x = img.view(b, c, h // 8, 8, w // 8, 8).transpose(3, 4)
    n = torch.arange(8, device=dev).float()
    q = (1 + n[:, None] + n[None]) * rnd(b, 0.002, 0.03, dev, 6)
    f = torch.round(D @ x @ D.T / q) * q
    return (D.T @ f @ D).transpose(3, 4).reshape(b, c, h, w)


def noise(img):
    b, _, h, w = img.shape
    dev = img.device
    level = torch.where(chance(b, 0.25, dev) > 0, rnd(b, 0.03, 0.11, dev), rnd(b, 0, 0.03, dev))
    n = torch.randn_like(img) * 0.6 + torch.randn(b, 1, h, w, device=dev)
    return img + n * level * (0.4 + img.sqrt())


def photo_effects(img, strong=1.0):
    img = shade(holo(img))
    img = fingers(glare(img))
    img = colour(img)
    img = blur(lowres(img), strong)
    img = noise(img).clamp(0, 1)
    n = img.shape[0] * 2 // 5
    return torch.cat([jpeg(img[:n]), img[n:]]).clamp(0, 1)


def random_quads(b, dev, spread):
    """Corners [B,4,2] of a tilted card inside a crop, in -1..1 crop coordinates.

    Mostly the app's own crop (card box padded 10%, off by about 5%); a share is looser or shifted, as when
    someone taps the shutter early or uploads a photo.
    """
    loose = (torch.rand(b, device=dev) < spread).float().view(-1, 1, 1)
    c = unit_corners(b, dev) * torch.tensor([0.716, 1.0], device=dev)
    ang = (torch.randn(b, device=dev) * 4.5).clamp(-14, 14) + loose.view(-1) * (torch.rand(b, device=dev) - 0.5) * 30
    ang = torch.deg2rad(ang)
    rot = torch.stack([ang.cos(), -ang.sin(), ang.sin(), ang.cos()], -1).view(b, 2, 2)
    # tilt away from the camera
    tilt = torch.randn(b, 1, 2, device=dev) * 0.06
    depth = 1 + (c * tilt).sum(-1, keepdim=True)
    q = (c @ rot.transpose(1, 2)) / depth
    q = q / torch.tensor([0.716, 1.0], device=dev)
    # the box around it, as the app would find it, plus padding
    lo, hi = q.min(1, keepdim=True).values, q.max(1, keepdim=True).values
    mix = torch.rand(b, 1, 1, device=dev)  # the app may box the straight middle rather than the far corners
    centre, half = (lo + hi) / 2, (hi - lo) / 2
    half = half * mix + torch.ones_like(half) * (1 - mix)
    size = 1.2 * (1 + torch.randn(b, 1, 2, device=dev) * 0.04) * (1 + loose * torch.rand(b, 1, 1, device=dev) * 1.1)
    shift = torch.randn(b, 1, 2, device=dev) * (0.04 + 0.12 * loose)
    return (q - centre) / (half * size) + shift
