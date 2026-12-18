"""The three small networks. All start from Apache-2.0 ImageNet weights (timm MobileNetV4)."""
import timm
import torch
import torch.nn as nn
import torch.nn.functional as F

CORNER_SIZE = (224, 160)   # height, width of the whole crop, used to find the card's corners
EMBED_SIZE = (288, 208)    # height, width of the straightened card, used to recognise it
TEXT_SIZE = (448, 320)     # height, width of the straightened card the text strips are cut from
TEXT_ROWS = ((0, 64), (256, 448))
EMBED_DIM = 128
TEXT_DIM = 64
# The straightened picture keeps a little of what is around the card, so small corner errors don't cut it.
MARGIN = 0.02

MEAN = (0.485, 0.456, 0.406)
STD = (0.229, 0.224, 0.225)


class Normalise(nn.Module):
    """Takes 0..255 colours, so the app can hand over raw pixels."""

    def __init__(self):
        super().__init__()
        self.register_buffer('mean', torch.tensor(MEAN).view(1, 3, 1, 1) * 255)
        self.register_buffer('scale', 1 / (torch.tensor(STD).view(1, 3, 1, 1) * 255))

    def forward(self, x):
        return (x - self.mean) * self.scale


def backbone(name, pretrained):
    m = timm.create_model(name, pretrained=pretrained, num_classes=0, global_pool='')
    m.conv_head = nn.Identity()
    m.norm_head = nn.Identity()
    m.act2 = nn.Identity()
    return m


class CornerNet(nn.Module):
    """Crop -> 8 corner coordinates (-1..1, clockwise from the card's top left) and "there is a whole card" logit."""

    def __init__(self, pretrained=True):
        super().__init__()
        self.norm = Normalise()
        self.body = backbone('mobilenetv4_conv_small_050.e3000_r224_in1k', pretrained)
        c = self.body.num_features
        self.squeeze = nn.Sequential(nn.Conv2d(c, 64, 1, bias=False), nn.BatchNorm2d(64), nn.ReLU())
        self.fc = nn.Sequential(nn.Linear(64 * 7 * 5, 128), nn.ReLU(), nn.Linear(128, 9))

    def forward(self, x):
        f = self.squeeze(self.body.forward_features(self.norm(x)))
        out = self.fc(f.flatten(1))
        return out[:, :8], out[:, 8]


class EmbedNet(nn.Module):
    """Straightened card -> 128 numbers that mean "this print"."""

    def __init__(self, pretrained=True):
        super().__init__()
        self.norm = Normalise()
        self.body = backbone('mobilenetv4_conv_small.e2400_r224_in1k', pretrained)
        c = self.body.num_features
        self.squeeze = nn.Sequential(nn.Conv2d(c, 160, 1, bias=False), nn.BatchNorm2d(160), nn.ReLU())
        # 9x7 -> 4x3 keeps the layout: what is where matters on a card
        self.pool = nn.AvgPool2d((3, 3), (2, 2))
        self.fc = nn.Linear(160 * 4 * 3, EMBED_DIM, bias=False)
        self.bn = nn.BatchNorm1d(EMBED_DIM)

    def forward(self, x):
        f = self.pool(self.squeeze(self.body.forward_features(self.norm(x))))
        return F.normalize(self.bn(self.fc(f.flatten(1))), dim=1)


class TextNet(nn.Module):
    """Name strip and text box -> 64 numbers that mean "this wording", and a logit that it is in English."""

    def __init__(self, pretrained=True):
        super().__init__()
        self.norm = Normalise()
        self.body = backbone('mobilenetv4_conv_small.e2400_r224_in1k', pretrained)
        c = self.body.num_features
        self.squeeze = nn.Sequential(nn.Conv2d(c, 96, 1, bias=False), nn.BatchNorm2d(96), nn.ReLU())
        # 8x10 -> 4x5 keeps the layout: line lengths give a translation away even when the words are blurred
        self.pool = nn.AvgPool2d(2)
        self.fc = nn.Linear(96 * 4 * 5, TEXT_DIM, bias=False)
        self.bn = nn.BatchNorm1d(TEXT_DIM)
        self.english = nn.Linear(c, 1)

    def forward(self, x):
        f = self.body.forward_features(self.norm(x))
        e = F.normalize(self.bn(self.fc(self.pool(self.squeeze(f)).flatten(1))), dim=1)
        return e, self.english(f.mean((2, 3)))[:, 0]
