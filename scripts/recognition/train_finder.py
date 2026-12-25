"""Trains the network that finds every card in a camera picture (finder.py), on made-up scenes (scenes.py).

    python train_finder.py [steps]      about 15 minutes on a recent NVIDIA card

Needs WORK/live/low (card scans) and WORK/live/bg (photos of rooms, table tops and objects; ours are CC0, from Poly Haven).
"""
import sys
import time
from concurrent.futures import ThreadPoolExecutor

import cv2
import numpy as np
import torch
import torch.nn.functional as F

import scenes
from common import CKPT, WORK
from finder import STRIDE, UNIT, FindNet

BATCH = 48
SHAPES = [(416, 320), (416, 320), (480, 288), (320, 416), (384, 384)]  # height, width


def pictures(folder, h, w):
    cache = WORK / 'live' / f'{folder}-{h}x{w}.npy'
    if not cache.exists():
        def read(p):
            a = cv2.imread(str(p), cv2.IMREAD_COLOR)
            return None if a is None else cv2.resize(a, (w, h), interpolation=cv2.INTER_AREA)[..., ::-1]
        with ThreadPoolExecutor(16) as ex:
            out = [a for a in ex.map(read, sorted((WORK / 'live' / folder).iterdir())) if a is not None]
        np.save(cache, np.stack(out).transpose(0, 3, 1, 2))
    return torch.from_numpy(np.load(cache)).cuda()


def targets(quads, seen, used, h, w):
    """Heat map, corners and what to leave out of the score, on the grid."""
    b, dev = len(quads), quads.device
    gh, gw = h // STRIDE, w // STRIDE
    size = torch.tensor([w, h], device=dev)
    px = (quads + 1) / 2 * size
    centre = px.mean(2)
    width = ((px[:, :, 1] - px[:, :, 0]).norm(dim=-1) + (px[:, :, 2] - px[:, :, 3]).norm(dim=-1)) / 2
    tall = ((px[:, :, 3] - px[:, :, 0]).norm(dim=-1) + (px[:, :, 2] - px[:, :, 1]).norm(dim=-1)) / 2
    inside = (quads.abs() - 1).flatten(2).amax(-1) < 0.03
    good = used & inside & (seen > 0.8) & (width > 14)
    ys, xs = torch.meshgrid(torch.arange(gh, device=dev), torch.arange(gw, device=dev), indexing='ij')
    cells = (torch.stack([xs, ys], -1).float() + 0.5) * STRIDE
    far = (cells[None, None] - centre[:, :, None, None]).norm(dim=-1)
    spread = (torch.minimum(width, tall) * 0.11).clamp(min=5)[..., None, None]
    hill = torch.exp(-0.5 * (far / spread) ** 2)
    # the cell nearest a card's centre is exactly 1
    nearest = far.flatten(2).argmin(-1)
    peak = F.one_hot(nearest, gh * gw).view(b, -1, gh, gw).bool() & good[..., None, None]
    hill = torch.where(peak, torch.ones_like(hill), hill)
    heat, whose = (hill * good[..., None, None]).max(1)
    doubt = ((hill > 0.05) & (used & ~good)[..., None, None]).any(1) & (heat < 0.3)
    mine = px.gather(1, whose.view(b, -1, 1, 1).expand(-1, -1, 4, 2)).view(b, gh, gw, 4, 2)
    offsets = (mine - cells[None, :, :, None]) / UNIT
    scale = width.gather(1, whose.view(b, -1)).view(b, gh, gw) / UNIT
    return heat, doubt, offsets.flatten(3).permute(0, 3, 1, 2), scale


def loss_of(out, want):
    logit, corners = out[0].float()[:, 0], out[1].float()
    heat, doubt, offsets, scale = want
    p = logit.sigmoid().clamp(1e-4, 1 - 1e-4)
    top = heat > 0.999
    n = top.sum().clamp(min=1)
    pos = -((1 - p) ** 2 * p.log())[top].sum()
    neg = -((1 - heat) ** 4 * p ** 2 * (1 - p).log())[~top & ~doubt].sum()
    near = heat > 0.35
    err = (corners - offsets).abs().mean(1) / scale.clamp(min=0.2)  # as a share of the card's width
    fit = F.smooth_l1_loss(err, torch.zeros_like(err), beta=0.03, reduction='none')
    return (pos + neg) / n + 4 * (fit * heat)[near].sum() / heat[near].sum().clamp(min=1), err[top].mean()


def decode(logit, corners, least=0.4):
    """[(score, corners in input pixels)] for one picture, best first."""
    p = logit.sigmoid()
    keep = (p == F.max_pool2d(p[None, None], 3, 1, 1)[0, 0]) & (p > least)
    ys, xs = keep.nonzero(as_tuple=True)
    out = []
    for y, x in zip(ys.tolist(), xs.tolist()):
        q = corners[:, y, x].view(4, 2) * UNIT + torch.tensor([x + 0.5, y + 0.5], device=corners.device) * STRIDE
        out.append((p[y, x].item(), q))
    return sorted(out, key=lambda o: -o[0])


@torch.no_grad()
def check(net, cards, photos, batches=6):
    """Share of cards found, wrong finds per picture, and corner error as a share of the card's width."""
    rng = np.random.default_rng(1)
    state = torch.random.get_rng_state(), torch.cuda.get_rng_state()
    torch.manual_seed(1)
    found = total = wrong = shots = upside = 0
    errors = []
    for i in range(batches):
        h, w = SHAPES[i % len(SHAPES)]
        img, quads, seen, used = scenes.scene(rng, cards, photos, 32, h, w)
        with torch.autocast('cuda', dtype=torch.bfloat16):
            logit, corners = net((img * 255).contiguous(memory_format=torch.channels_last))
        px = (quads + 1) / 2 * torch.tensor([w, h], device='cuda')
        good = used & ((quads.abs() - 1).flatten(2).amax(-1) < 0.03) & (seen > 0.8)
        for k in range(len(img)):
            shots += 1
            left = [j for j in range(scenes.SLOTS) if used[k, j]]
            total += int(good[k].sum())
            for _score, q in decode(logit[k, 0].float(), corners[k].float()):
                width = lambda j: (px[k, j, 1] - px[k, j, 0]).norm()
                hit = next((j for j in left if (px[k, j].mean(0) - q.mean(0)).norm() < width(j) * 0.3), None)
                if hit is None:
                    wrong += 1
                    continue
                left.remove(hit)
                if good[k, hit]:
                    found += 1
                    e = ((q - px[k, hit]).norm(dim=-1).mean() / width(hit)).item()
                    turned = ((q.roll(2, 0) - px[k, hit]).norm(dim=-1).mean() / width(hit)).item()
                    upside += turned < e
                    errors.append(min(e, turned))
    torch.random.set_rng_state(state[0])
    torch.cuda.set_rng_state(state[1])
    errors = np.array(errors or [1])
    return f'found {found / total * 100:.1f}% of {total}, wrong {wrong / shots:.3f} a picture, corners off {np.median(errors) * 100:.1f}% (p95 {np.percentile(errors, 95) * 100:.1f}%), upside down {upside / max(1, found) * 100:.1f}%'


def main():
    steps = int(sys.argv[1]) if len(sys.argv) > 1 else 7000
    cards, photos = pictures('low', 336, 240), pictures('bg', 448, 448)
    held, cards = cards[:400], cards[400:]
    held_photos, photos = photos[:120], photos[120:]
    print(len(cards), 'cards', len(photos), 'backgrounds', flush=True)
    net = FindNet().cuda().to(memory_format=torch.channels_last)
    average = torch.optim.swa_utils.AveragedModel(net, multi_avg_fn=torch.optim.swa_utils.get_ema_multi_avg_fn(0.998), use_buffers=True)
    opt = torch.optim.AdamW(net.parameters(), lr=1e-3, weight_decay=0.02)
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, 2.5e-3, steps, pct_start=0.08)
    rng = np.random.default_rng(7)
    t0, log = time.time(), []
    for step in range(steps):
        h, w = SHAPES[step % len(SHAPES)]
        with torch.no_grad():
            img, quads, seen, used = scenes.scene(rng, cards, photos, BATCH, h, w)
            want = targets(quads, seen, used, h, w)
        with torch.autocast('cuda', dtype=torch.bfloat16):
            out = net((img * 255).contiguous(memory_format=torch.channels_last))
        loss, err = loss_of(out, want)
        opt.zero_grad(set_to_none=True)
        loss.backward()
        torch.nn.utils.clip_grad_norm_(net.parameters(), 5)
        opt.step()
        sched.step()
        average.update_parameters(net)
        log.append(torch.stack([loss.detach(), err.detach()]))
        if step % 500 == 499:
            a, e = torch.stack(log).nanmean(0).tolist()
            log = []
            average.eval()
            print(step + 1, f'loss {a:.3f} corners {e * 100:.1f}% | {check(average, held, held_photos)} | {time.time() - t0:.0f}s', flush=True)
            torch.save(average.module.state_dict(), CKPT / 'finder.pt')


if __name__ == '__main__':
    main()
