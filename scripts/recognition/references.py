"""Step 6. Turn every reference picture into its two vectors (WORK/refs.npy and text_refs.npy, in the order of cards.json).

    python references.py
"""
import numpy as np
import torch
import torch.nn.functional as F

from common import CKPT, WORK
from models import EmbedNet, TextNet
from train_embed import references
from train_text import english_pictures, view


def main():
    net = EmbedNet(False)
    net.load_state_dict(torch.load(CKPT / 'embed.pt', map_location='cpu'))
    net = net.cuda().eval().to(memory_format=torch.channels_last)
    torch.manual_seed(5)
    out = []
    pics = np.load(WORK / 'low.npy', mmap_mode='r')
    for i in range(0, len(pics), 2048):
        out.append(references(net, torch.from_numpy(pics[i:i + 2048].copy()).cuda(), 8).cpu().numpy())
    np.save(WORK / 'refs.npy', np.concatenate(out))

    net = TextNet(False)
    net.load_state_dict(torch.load(CKPT / 'text.pt', map_location='cpu'))
    net = net.cuda().eval().to(memory_format=torch.channels_last)
    out = []
    pics = english_pictures()
    with torch.inference_mode(), torch.autocast('cuda', dtype=torch.bfloat16):
        for i in range(0, len(pics), 128):
            cards = torch.from_numpy(pics[i:i + 128].copy()).cuda().float() / 255
            e = sum(net((view(cards, False) * 255).contiguous(memory_format=torch.channels_last))[0].float() for _ in range(4))
            out.append(F.normalize(e, dim=1).cpu().numpy())
    np.save(WORK / 'text_refs.npy', np.concatenate(out))


if __name__ == '__main__':
    main()
