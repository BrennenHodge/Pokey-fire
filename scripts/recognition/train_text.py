"""Step 5. Train the check that a card is the English print, not the same card in French, Japanese and so on.

    python train_text.py

The same artwork is printed in every language and only the English card may get an English price. From the name strip
and the text box, this network makes a vector that matches the English reference's wording (line lengths and all) but
not a translation's, and a separate yes/no for "this is English". Cards whose id falls in one fifth of a hash are held
out of the foreign training pictures, for evaluate.py.
"""
import time
import zlib
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import torch
import torch.nn.functional as F
from PIL import Image

import render
from common import CKPT, IMG, WORK, image_path, load
from models import MARGIN, TEXT_ROWS, TEXT_SIZE, TextNet

W, H = 360, 496  # size kept in memory
STEPS = 7000
PAIRED, PLAIN, ASIAN = 72, 40, 40  # per batch: English cards with a translation, without one, and Japanese or Chinese cards


def read(p):
    return np.asarray(Image.open(p).convert('RGB').resize((W, H), Image.LANCZOS)).transpose(2, 0, 1)


def read_all(files):
    out = np.empty((len(files), 3, H, W), np.uint8)

    def put(i):
        out[i] = read(files[i])
    with ThreadPoolExecutor(16) as ex:
        list(ex.map(put, range(len(files))))
    return out


def english_files():
    return [p if (p := image_path('en', c['id'], 'high')).exists() else image_path('en', c['id'], 'low') for c in load('cards.json')]


def english_pictures():
    """Every English card at reading size, in the order of cards.json."""
    path = WORK / 'text.npy'
    if not path.exists():
        np.save(path, read_all(english_files()))
    return np.load(path, mmap_mode='r')


def held_out(stem):
    return zlib.crc32(stem.encode()) % 5 == 0


def strips(img):
    return torch.cat([img[:, :, a:b] for a, b in TEXT_ROWS], 2)


def view(cards, photo=True):
    """Name strip and text box of a straightened card, as a fake photo or as a clean reference."""
    b, dev = cards.shape[0], cards.device
    h, w = TEXT_SIZE
    c = render.unit_corners(b, dev) * (1 + MARGIN + torch.randn(b, 1, 2, device=dev) * 0.009)
    c = c + torch.randn(b, 1, 2, device=dev) * 0.009 + torch.randn(b, 4, 2, device=dev) * 0.007
    img = render.compose(cards, render.solve_homography(render.unit_corners(b, dev), c), h, w, bend=0.01)
    return strips(render.photo_effects(img, 0.8) if photo else img)


def main():
    torch.backends.cudnn.benchmark = True
    torch.cuda.set_per_process_memory_fraction(0.85)
    rows = load('cards.json')
    english = torch.from_numpy(np.array(english_pictures()))
    where = {image_path('en', c['id'], 'high').stem: i for i, c in enumerate(rows)}
    latin = [p for lang in ('fr', 'de', 'es', 'it', 'pt') for p in sorted((IMG / 'high' / lang).glob('*.webp')) if not held_out(p.stem)]
    latin_row = torch.tensor([where.get(p.stem, -1) for p in latin])
    latin = [p for p, r in zip(latin, latin_row) if r >= 0]
    latin_row = latin_row[latin_row >= 0]
    asian = [p for lang in ('ja', 'zh-tw') for p in sorted((IMG / 'high' / lang).glob('*.webp')) if not held_out(p.stem)]
    latin_pics, asian_pics = torch.from_numpy(read_all(latin)), torch.from_numpy(read_all(asian))
    group = torch.tensor(load('groups.json'))
    print(len(english), 'English,', len(latin), 'European,', len(asian), 'Asian pictures', flush=True)

    net = TextNet().cuda().to(memory_format=torch.channels_last)
    opt = torch.optim.AdamW(net.parameters(), lr=1e-3, weight_decay=0.03)
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, 2e-3, STEPS, pct_start=0.06)
    t0, log = time.time(), []
    gpu = lambda x: x.cuda(non_blocking=True).float() / 255
    n = PAIRED + PLAIN
    for step in range(STEPS):
        k = torch.randint(len(latin), (PAIRED,))
        own = torch.cat([latin_row[k], torch.randint(len(english), (PLAIN,))])
        cards = gpu(english[own])
        with torch.no_grad():
            img = torch.cat([view(cards), view(cards, False), view(gpu(latin_pics[k])), view(gpu(asian_pics[torch.randint(len(asian), (ASIAN,))]))])
        with torch.autocast('cuda', dtype=torch.bfloat16):
            e, yes = net((img * 255).contiguous(memory_format=torch.channels_last))
        e, yes = e.float(), yes.float()
        photo, ref, other = e[:n], e[n:2 * n], e[2 * n:]
        g = group[own].cuda()
        clash = (g[:, None] == g[None]) & ~torch.eye(n, dtype=torch.bool, device='cuda')
        s = (photo @ ref.T / 0.06).masked_fill(clash, -1e4)
        foreign = ref @ other.T / 0.06
        t = torch.arange(n, device='cuda')
        match = F.cross_entropy(s, t) + F.cross_entropy(torch.cat([s.T, foreign], 1), t)
        # a translation must land well away from the English reference, not just further than the photo does
        apart = F.relu((other[:PAIRED] * ref[:PAIRED]).sum(1) - 0.2).mean() + F.relu(0.8 - (photo * ref).sum(1)).mean()
        y = torch.cat([torch.ones(2 * n), torch.zeros(PAIRED + ASIAN)]).cuda()
        loss = match + apart + F.binary_cross_entropy_with_logits(yes, y * 0.96 + 0.02)
        opt.zero_grad(set_to_none=True)
        loss.backward()
        torch.nn.utils.clip_grad_norm_(net.parameters(), 3)
        opt.step()
        sched.step()
        with torch.no_grad():
            log.append(torch.stack([loss, (photo * ref).sum(1).mean(), (other[:PAIRED] * ref[:PAIRED]).sum(1).mean(), ((yes > 0) == (y > 0)).float().mean()]))
        if step % 250 == 249:
            m = torch.stack(log).mean(0).tolist()
            print(step + 1, f'loss {m[0]:.4f} English match {m[1]:.3f} translation match {m[2]:.3f} language right {m[3]:.4f} {time.time() - t0:.0f}s', flush=True)
            log = []
            torch.save(net.state_dict(), CKPT / 'text.pt')


if __name__ == '__main__':
    main()
