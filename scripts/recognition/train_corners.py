"""Step 3. Train the network that finds the card's four corners inside the app's crop.

    python train_corners.py
"""
import time

import numpy as np
import torch
import torch.nn.functional as F

import render
from common import CKPT, WORK
from models import CORNER_SIZE, CornerNet

STEPS, BATCH = 14000, 256


def sample(pics, rng_ids, h, w):
    """One batch of crops with their corners."""
    b = len(rng_ids)
    cards = F.avg_pool2d(pics[rng_ids].float() / 255, 2)
    quads = render.random_quads(b, 'cuda', 0.3)
    to_card = render.solve_homography(quads, render.unit_corners(b, 'cuda'))
    img = render.compose(cards, to_card, h, w)
    img = render.photo_effects(img, 0.8)
    real = torch.ones(b, device='cuda')
    # a few crops with no card in them
    empty = torch.rand(b, device='cuda') < 0.1
    img[empty] = render.photo_effects(render.backgrounds(b, h, w, cards, 'cuda'), 0.8)[empty]
    real[empty] = 0
    # cards mostly outside the crop don't count as whole
    outside = (quads.abs() - 1).clamp(min=0).flatten(1).max(1).values
    real = torch.where(outside > 0.35, torch.zeros_like(real), real)
    return img, quads, real, (real > 0) & (outside < 0.6)


def main():
    h, w = CORNER_SIZE
    pics = torch.from_numpy(np.load(WORK / 'low.npy', mmap_mode='r')[::2].copy()).cuda()
    net = CornerNet().cuda().to(memory_format=torch.channels_last)
    opt = torch.optim.AdamW(net.parameters(), lr=1e-3, weight_decay=0.02)
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, 2e-3, STEPS, pct_start=0.06)
    t0, log = time.time(), []
    for step in range(STEPS):
        with torch.no_grad():
            img, quads, real, use = sample(pics, torch.randint(len(pics), (BATCH,), device='cuda'), h, w)
        with torch.autocast('cuda', dtype=torch.bfloat16):
            q, r = net((img * 255).contiguous(memory_format=torch.channels_last))
            q = q.float().view(-1, 4, 2)
            loss_q = F.smooth_l1_loss(q[use], quads[use], beta=0.03) / 0.03
            loss = loss_q * 0.1 + 0.05 * F.binary_cross_entropy_with_logits(r.float(), real)
        opt.zero_grad(set_to_none=True)
        loss.backward()
        torch.nn.utils.clip_grad_norm_(net.parameters(), 2)
        opt.step()
        sched.step()
        log.append((q[use] - quads[use]).abs().mean().detach())
        if step % 500 == 499:
            print(step + 1, f'corner error {torch.stack(log).mean().item() / 2 * 100:.2f}% of the crop', f'{time.time() - t0:.0f}s', flush=True)
            log = []
    torch.save(net.state_dict(), CKPT / 'corners.pt')


if __name__ == '__main__':
    main()
