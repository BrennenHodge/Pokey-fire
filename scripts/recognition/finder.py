"""The network that finds every card in a camera picture, at any place, size and angle.

At each spot on a grid (one per 8 pixels) it says how sure it is that a card is centred there, and where that card's
four corners are, clockwise from its own top left. The other three networks take over from there (live.py).
"""
import timm
import torch
import torch.nn as nn
import torch.nn.functional as F

from models import Normalise

STRIDE = 8
UNIT = 64  # corner offsets are in units of this many input pixels


def mix(c, dilation=1):
    return nn.Sequential(nn.Conv2d(c, c, 3, padding=dilation, dilation=dilation, groups=c, bias=False), nn.BatchNorm2d(c),
                         nn.Conv2d(c, c, 1, bias=False), nn.BatchNorm2d(c), nn.ReLU())


class FindNet(nn.Module):
    """Picture [B,3,H,W] in 0..255 -> card-centre logits [B,1,H/8,W/8] and corner offsets [B,8,H/8,W/8]."""

    def __init__(self, pretrained=True, width=64):
        super().__init__()
        self.norm = Normalise()
        self.body = timm.create_model('mobilenetv4_conv_small_050.e3000_r224_in1k', pretrained=pretrained, features_only=True, out_indices=(2, 3, 4))
        self.side = nn.ModuleList(nn.Sequential(nn.Conv2d(c, width, 1, bias=False), nn.BatchNorm2d(width)) for c in self.body.feature_info.channels())
        self.top = nn.Sequential(nn.ReLU(), mix(width, 1), mix(width, 2))
        self.mid = nn.Sequential(nn.ReLU(), mix(width))
        self.low = nn.Sequential(nn.ReLU(), mix(width), mix(width))
        self.heat = nn.Conv2d(width, 1, 1)
        self.corners = nn.Conv2d(width, 8, 1)
        nn.init.constant_(self.heat.bias, -4)

    def forward(self, x):
        a, b, c = (side(f) for side, f in zip(self.side, self.body(self.norm(x))))
        c = self.top(c)
        b = self.mid(b + F.interpolate(c, scale_factor=2.0, mode='nearest'))
        a = self.low(a + F.interpolate(b, scale_factor=2.0, mode='nearest'))
        return self.heat(a), self.corners(a)
