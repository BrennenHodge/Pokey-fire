"""Builds the two models the live camera runs, from the trained networks:

    find.onnx   camera picture -> where the cards are
    read.onnx   camera picture + where the cards are -> which cards they are

Both take the camera's own bytes and do every bit of picture work inside the model. In the phone apps JavaScript is far
too slow to touch pixels, but ONNX Runtime isn't, and this way the web and the phones run exactly the same thing.

    python live.py          writes them to public/scan and lists them in version.json (export.py does this too)
"""
import datetime
import hashlib
import json

import numpy as np
import onnx
import torch
import torch.nn as nn
import torch.nn.functional as F
from onnx import helper, numpy_helper

from common import CKPT, SHIP
from finder import STRIDE, UNIT, FindNet
from models import CORNER_SIZE, EMBED_DIM, EMBED_SIZE, MARGIN, TEXT_DIM, TEXT_ROWS, TEXT_SIZE, CornerNet, EmbedNet, TextNet

GREY = 128.0
AROUND = 0.2  # the corner network looks at the card with a tenth added on each side
TOP = 60


def square_to_quad(q):
    """[N,4,2] corners -> [N,3,3] matrices taking the unit square to them."""
    x0, x1, x2, x3 = q[:, 0, 0], q[:, 1, 0], q[:, 2, 0], q[:, 3, 0]
    y0, y1, y2, y3 = q[:, 0, 1], q[:, 1, 1], q[:, 2, 1], q[:, 3, 1]
    dx1, dx2, dx3 = x1 - x2, x3 - x2, x0 - x1 + x2 - x3
    dy1, dy2, dy3 = y1 - y2, y3 - y2, y0 - y1 + y2 - y3
    det = dx1 * dy2 - dx2 * dy1
    g = (dx3 * dy2 - dx2 * dy3) / det
    h = (dx1 * dy3 - dx3 * dy1) / det
    return torch.stack([x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0, g, h, torch.ones_like(g)], 1).view(-1, 3, 3)


def warp(frame, order, m, ys, xs, h, w, n, fill):
    """Draws [N,3,h,w] pixels from frame [H,W,C] bytes. m [N,3,3] takes output places to picture pixels. ys and xs are
    the places to look at, n of them for each pixel each way; averaging those shrinks the picture without losing any."""
    height, width = frame.shape[0], frame.shape[1]
    a = m[:, :, 0:1] * xs.view(1, 1, -1)  # [N,3,w*n]
    b = m[:, :, 1:2] * ys.view(1, 1, -1) + m[:, :, 2:3]  # [N,3,h*n]
    d = 1 / (a[:, 2, None, :] + b[:, 2, :, None])
    u = ((a[:, 0, None, :] + b[:, 0, :, None]) * d).floor()
    v = ((a[:, 1, None, :] + b[:, 1, :, None]) * d).floor()
    x = torch.minimum(u.clamp(min=0), torch.tensor(width - 1).float()).int()
    y = torch.minimum(v.clamp(min=0), torch.tensor(height - 1).float()).int()
    at = (y * width + x).view(-1)
    out = frame.view(-1, frame.shape[2])[at].float()
    if fill:
        outside = ((u < 0) | (v < 0) | (u >= width) | (v >= height)).view(-1, 1)
        out = torch.where(outside, torch.tensor(GREY), out)
    out = out.view(-1, h, n, w * n, frame.shape[2]).mean(2).view(-1, h, w, n, frame.shape[2]).mean(3)
    return out[..., order].permute(0, 3, 1, 2)


class Find(nn.Module):
    """frame: [H,W,4] bytes. order: which byte is red, green and blue. m: [3,3], from the network's input pixels to the
    frame's. size: [2], the input's height and width (multiples of 32)."""

    def __init__(self, net):
        super().__init__()
        self.finder = net

    def forward(self, frame, order, m, size):
        h, w = size[0], size[1]
        n = 2
        ys = (torch.arange(h * n).float() + 0.5) / n
        xs = (torch.arange(w * n).float() + 0.5) / n
        height, width = frame.shape[0], frame.shape[1]
        a, b = m[:, 0:1] * xs.view(1, -1), m[:, 1:2] * ys.view(1, -1) + m[:, 2:3]
        u, v = (a[0, None, :] + b[0, :, None]).floor(), (a[1, None, :] + b[1, :, None]).floor()
        x = torch.minimum(u.clamp(min=0), torch.tensor(width - 1).float()).int()
        y = torch.minimum(v.clamp(min=0), torch.tensor(height - 1).float()).int()
        out = frame.view(-1, frame.shape[2])[(y * width + x).view(-1)].float()
        outside = ((u < 0) | (v < 0) | (u >= width) | (v >= height)).view(-1, 1)
        out = torch.where(outside, torch.tensor(GREY), out)
        out = F.avg_pool2d(out.view(1, h * n, w * n, -1).permute(0, 3, 1, 2), n)[:, order]
        heat, corners = self.finder(out)
        p = heat.sigmoid()
        peak = (p == F.max_pool2d(p, 3, 1, 1)).float() * p
        return peak[0, 0], corners[0], out.mean()


class Read(nn.Module):
    """frame, order: as above. quads: [N,4,2] cards in frame pixels, clockwise from the card's own top left.
    -> quads (more exact), the best TOP cards and how alike they are, how alike the wording is to the best one's, how
    much it looks like English, and how sharp the picture is, and its vector."""

    def __init__(self, corner, embed, text, vectors, wording):
        super().__init__()
        self.corner, self.embed, self.text = corner, embed, text
        self.register_buffer('vectors', torch.from_numpy(vectors))
        self.register_buffer('wording', torch.from_numpy(wording))
        self.register_buffer('vector_scale', 1 / self.vectors.float().norm(dim=1, keepdim=True))
        self.register_buffer('wording_scale', 1 / self.wording.float().norm(dim=1, keepdim=True))

    @staticmethod
    def places(size, n, rows=None):
        """Where a w x h card's pixels are on the unit square, n looks to a pixel each way."""
        h, w = size
        k = 1 + MARGIN
        rows = rows or ((0, h),)
        ys = torch.cat([torch.arange(a * n, b * n) for a, b in rows]).float()
        xs = torch.arange(w * n).float()
        return ((ys + 0.5) / n / h) * k - MARGIN / 2, ((xs + 0.5) / n / w) * k - MARGIN / 2

    def forward(self, frame, order, quads):
        # the corners, exactly
        h, w = CORNER_SIZE
        n = 3
        ys = ((torch.arange(h * n).float() + 0.5) / n / h) * (1 + AROUND) - AROUND / 2
        xs = ((torch.arange(w * n).float() + 0.5) / n / w) * (1 + AROUND) - AROUND / 2
        m = square_to_quad(quads)
        c, whole = self.corner(warp(frame, order, m, ys, xs, h, w, n, True))
        c = (c.view(-1, 4, 2) + 1) / 2 * (1 + AROUND) - AROUND / 2  # on the unit square, where they should be 0 and 1
        exact = torch.cat([c, torch.ones_like(c[:, :, :1])], 2) @ m.transpose(1, 2)
        exact = exact[:, :, :2] / exact[:, :, 2:]
        off = (c - torch.tensor([[0., 0.], [1., 0.], [1., 1.], [0., 1.]])).abs().flatten(1).amax(1)
        quad = torch.where(((whole > 0) & (off < 0.16)).view(-1, 1, 1), exact, quads)
        m = square_to_quad(quad)
        # the picture
        ys, xs = self.places(EMBED_SIZE, 3)
        picture = warp(frame, order, m, ys, xs, EMBED_SIZE[0], EMBED_SIZE[1], 3, False)
        vector = self.embed(picture)
        alike = vector @ (self.vectors.float() * self.vector_scale).t()
        score, card = alike.topk(TOP, dim=1)
        # the words
        ys, xs = self.places(TEXT_SIZE, 2, TEXT_ROWS)
        rows = sum(b - a for a, b in TEXT_ROWS)
        words, english = self.text(warp(frame, order, m, ys, xs, rows, TEXT_SIZE[1], 2, False))
        best = card[:, 0]
        same = (words * self.wording[best].float() * self.wording_scale[best]).sum(1)
        return quad, score, card.int(), same, english, focus(picture), vector


def focus(pictures):
    """How sharp each [N,3,h,w] picture is: about 1 and up is sharp, under 0.4 is visibly blurred. Contrast and brightness
    cancel out, and the picture is smoothed first because camera noise looks like detail."""
    grey = pictures.mean(1, keepdim=True)
    soft = F.conv2d(grey, torch.tensor([[[[1., 2., 1.], [2., 4., 2.], [1., 2., 1.]]]]) / 16)
    dx = F.conv2d(soft, torch.tensor([[[[0., 0., 0.], [-0.5, 0., 0.5], [0., 0., 0.]]]]))
    dy = F.conv2d(soft, torch.tensor([[[[0., -0.5, 0.], [0., 0., 0.], [0., 0.5, 0.]]]]))
    bend = F.conv2d(soft, torch.tensor([[[[0., 1., 0.], [1., -4., 1.], [0., 1., 0.]]]]))
    slope = dx * dx + dy * dy
    edge = (slope > 64).float()
    enough = (edge.mean((1, 2, 3)) > 0.01).float()
    return (bend * bend * edge).sum((1, 2, 3)) / (slope * edge).sum((1, 2, 3)).clamp(min=1) * enough


def shrink(model, half):
    """Stores big weights as half-precision floats (those whose names start with one of `half`), or as bytes with one
    scale per channel. The runtime turns them back into floats when it loads."""
    g = model.graph
    extra = []
    for t in list(g.initializer):
        a = numpy_helper.to_array(t)
        if a.dtype != np.float32 or a.size < 500 or a.ndim < 2 or min(a.shape) == a.size // max(a.shape) == 1:
            continue
        name = t.name
        g.initializer.remove(t)
        if name.startswith(half):
            g.initializer.append(numpy_helper.from_array(a.astype(np.float16), name + '_h'))
            extra.append(helper.make_node('Cast', [name + '_h'], [name], to=onnx.TensorProto.FLOAT))
            continue
        scale = np.abs(a).max(tuple(range(1, a.ndim)), keepdims=True) / 127
        scale[scale == 0] = 1
        g.initializer.append(numpy_helper.from_array(np.round(a / scale).clip(-127, 127).astype(np.int8), name + '_q'))
        g.initializer.append(numpy_helper.from_array(scale.astype(np.float32), name + '_s'))
        extra.append(helper.make_node('Cast', [name + '_q'], [name + '_f'], to=onnx.TensorProto.FLOAT))
        extra.append(helper.make_node('Mul', [name + '_f', name + '_s'], [name]))
    nodes = list(g.node)
    del g.node[:]
    g.node.extend(extra + nodes)
    onnx.checker.check_model(model)
    return model


def load(cls, name):
    net = cls(False)
    net.load_state_dict(torch.load(CKPT / f'{name}.pt', map_location='cpu'))
    return net.eval()


def write(module, args, inputs, outputs, axes, path, half):
    torch.onnx.export(module.eval(), args, str(path), input_names=inputs, output_names=outputs, dynamic_axes=axes, opset_version=17, do_constant_folding=False, dynamo=False)
    onnx.save(shrink(onnx.load(str(path)), half), str(path))
    print(path.name, f'{path.stat().st_size / 1e6:.2f} MB')


def main(which=('find', 'read')):
    frame = torch.randint(0, 255, (720, 1280, 4), dtype=torch.uint8)
    order = torch.tensor([0, 1, 2])
    shape = {'frame': {0: 'height', 1: 'width', 2: 'bytes'}}
    if 'find' in which:
        write(Find(load(FindNet, 'finder')), (frame, order, torch.eye(3), torch.tensor([416, 320])), ['frame', 'order', 'm', 'size'], ['heat', 'corners', 'light'],
              {**shape, 'heat': {0: 'rows', 1: 'columns'}, 'corners': {1: 'rows', 2: 'columns'}}, SHIP / 'find.onnx', ('finder',))
    if 'read' in which:
        vectors = np.fromfile(SHIP / 'vectors.bin', np.int8).reshape(-1, EMBED_DIM)
        wording = np.fromfile(SHIP / 'wording.bin', np.int8).reshape(-1, TEXT_DIM)
        net = Read(load(CornerNet, 'corners'), load(EmbedNet, 'embed'), load(TextNet, 'text'), vectors, wording)
        quads = torch.tensor([[[100., 100.], [400, 110], [390, 520], [95, 500]]]).repeat(2, 1, 1)
        write(net, (frame, order, quads), ['frame', 'order', 'quads'], ['quad', 'score', 'card', 'same', 'english', 'sharp', 'vector'],
              {**shape, **{k: {0: 'cards'} for k in ('quads', 'quad', 'score', 'card', 'same', 'english', 'sharp', 'vector')}}, SHIP / 'read.onnx', ('corner',))
    info = json.loads((SHIP / 'version.json').read_text('utf8'))
    entry = lambda n: {'name': n, 'size': (SHIP / n).stat().st_size, 'version': hashlib.sha256((SHIP / n).read_bytes()).hexdigest()[:10]}
    # The phone apps come with a copy, and use the site's when it's newer.
    info['made'] = datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
    info['live'] = {'stride': STRIDE, 'unit': UNIT, 'top': TOP}
    info['files'].update({k: entry(f'{k}.onnx') for k in ('find', 'read') if (SHIP / f'{k}.onnx').exists()})
    (SHIP / 'version.json').write_text(json.dumps(info, indent=1), 'utf8', newline='\n')


if __name__ == '__main__':
    import sys
    main(sys.argv[1:] or ('find', 'read'))
