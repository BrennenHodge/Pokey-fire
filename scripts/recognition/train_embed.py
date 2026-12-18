"""Step 4. Train the network that recognises a straightened card.

    python train_embed.py [epochs]

Every print is one class (twins share a class), learned from fake phone photos of its reference picture.
"""
import sys
import time

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F

import render
from common import CKPT, WORK, load
from models import EMBED_DIM, EMBED_SIZE, MARGIN, EmbedNet

BATCH = 384
SCALE, ARC_MARGIN = 40.0, 0.35


def straightened(cards, effects=True):
    """Cards as the app would straighten them: nearly aligned, a little of the background showing."""
    b = cards.shape[0]
    h, w = EMBED_SIZE
    dev = cards.device
    big = torch.where(torch.rand(b, 1, 1, device=dev) < 0.2, 2.5, 1.0)
    c = render.unit_corners(b, dev) * (1 + MARGIN + torch.randn(b, 1, 2, device=dev) * 0.012 * big)
    c = c + torch.randn(b, 1, 2, device=dev) * 0.012 * big + torch.randn(b, 4, 2, device=dev) * 0.009 * big
    a = torch.randn(b, device=dev) * 0.015 * big.view(-1)
    c = c + torch.stack([-c[..., 1] * a[:, None] * 1.4, c[..., 0] * a[:, None] * 0.716], -1)
    img = render.compose(cards, render.solve_homography(render.unit_corners(b, dev), c), h, w, bend=0.012)
    if not effects:
        return img
    clean = torch.rand(b, 1, 1, 1, device=dev) < 0.06
    return torch.where(clean, img, render.photo_effects(img))


class Arc(nn.Module):
    """One direction per print; a photo must point closer to its own print's than to any other's, by a margin."""

    def __init__(self, start):
        super().__init__()
        self.w = nn.Parameter(start.clone())

    def forward(self, e, y, m):
        cos = (e @ F.normalize(self.w, dim=1).T).clamp(-1 + 1e-6, 1 - 1e-6)
        t = cos.gather(1, y[:, None])
        hard = torch.where(t > -np.cos(m), torch.cos(torch.acos(t) + m), t - m * np.sin(m))
        return F.cross_entropy(SCALE * cos.scatter(1, y[:, None], hard), y)


def pairing(a, b, y):
    """Two photos of the same print should match each other better than anything else in the batch."""
    s = a @ b.T / 0.06
    s = s.masked_fill((y[:, None] == y[None]) & ~torch.eye(len(y), dtype=torch.bool, device=y.device), -1e4)
    t = torch.arange(len(y), device=y.device)
    return (F.cross_entropy(s, t) + F.cross_entropy(s.T, t)) / 2


@torch.inference_mode()
def references(net, pics, views=6):
    """One vector per card: the clean picture plus a few slightly misaligned copies."""
    out = []
    for i in range(0, len(pics), 256):
        cards = pics[i:i + 256].float() / 255
        with torch.autocast('cuda', dtype=torch.bfloat16):
            e = sum(net((straightened(cards, effects=False) * 255).contiguous(memory_format=torch.channels_last)).float() for _ in range(views))
        out.append(F.normalize(e, dim=1))
    return torch.cat(out)


@torch.inference_mode()
def quick_check(net, pics, group):
    net.eval()
    ref = references(net, pics, 2)
    hit = total = 0
    for _ in range(12):
        ids = torch.randint(len(pics), (256,), device='cuda')
        with torch.autocast('cuda', dtype=torch.bfloat16):
            e = net((straightened(pics[ids].float() / 255) * 255).contiguous(memory_format=torch.channels_last)).float()
        hit += (group[(e @ ref.T).argmax(1)] == group[ids]).sum().item()
        total += 256
    net.train()
    return hit / total


def main():
    epochs = int(sys.argv[1]) if len(sys.argv) > 1 else 160
    warm = max(2, epochs // 20)  # epochs of learning from pairs only, before the per-print directions mean anything
    torch.backends.cudnn.benchmark = True
    torch.cuda.set_per_process_memory_fraction(0.85)  # Windows would rather swap video memory than say it is full
    pics = torch.from_numpy(np.load(WORK / 'low.npy')).cuda()
    group = torch.tensor(load('groups.json'), device='cuda')
    net = EmbedNet().cuda().to(memory_format=torch.channels_last)
    opt = torch.optim.AdamW(net.parameters(), lr=1e-3, weight_decay=0.03)
    per_epoch = len(pics) // BATCH
    steps = epochs * per_epoch
    arc = arc_opt = None
    t0, step, log = time.time(), 0, []
    for epoch in range(epochs):
        if epoch == warm:
            net.eval()
            refs = references(net, pics, 2).clone()
            net.train()
            start = torch.zeros(int(group.max()) + 1, EMBED_DIM, device='cuda').index_add_(0, group, refs)
            arc = Arc(F.normalize(start, dim=1)).cuda()
            arc_opt = torch.optim.AdamW(arc.parameters(), lr=1e-3, weight_decay=0)
        for idx in torch.randperm(len(pics), device='cuda').split(BATCH):
            if len(idx) < BATCH:
                continue
            p = step / steps
            rate = min(1, step / 300) * (0.5 + 0.5 * np.cos(np.pi * p))
            opt.param_groups[0]['lr'] = 2e-3 * rate
            with torch.no_grad():
                if arc is None:
                    idx = idx[:BATCH // 2].repeat(2)
                img = straightened(pics[idx].float() / 255)
            with torch.autocast('cuda', dtype=torch.bfloat16):
                e = net((img * 255).contiguous(memory_format=torch.channels_last))
            e = e.float()
            if arc is None:
                loss = pairing(e[:BATCH // 2], e[BATCH // 2:], group[idx[:BATCH // 2]])
            else:
                arc_opt.param_groups[0]['lr'] = 1e-3 * rate
                loss = arc(e, group[idx], ARC_MARGIN * min(1, (step - warm * per_epoch) / (steps * 0.4)))
                arc_opt.zero_grad(set_to_none=True)
            opt.zero_grad(set_to_none=True)
            loss.backward()
            torch.nn.utils.clip_grad_norm_(net.parameters(), 5)
            opt.step()
            if arc is not None:
                arc_opt.step()
            step += 1
            log.append(loss.detach())
        extra = f' top-1 {quick_check(net, pics, group):.4f}' if epoch % 5 == 4 or epoch == epochs - 1 else ''
        print(f'epoch {epoch + 1} loss {torch.stack(log).mean().item():.3f} {time.time() - t0:.0f}s{extra}', flush=True)
        log = []
        if epoch % 10 == 9 or epoch == epochs - 1:
            torch.save(net.state_dict(), CKPT / 'embed.pt')


if __name__ == '__main__':
    main()
