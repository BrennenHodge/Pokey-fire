"""How a card is cut out of a picture for the networks, in Python: for making the references and for evaluate.py.
live.py does the same thing inside read.onnx, which is what the apps run; keep them in step (evaluate_live.py tells)."""
import cv2
import numpy as np

from models import CORNER_SIZE, EMBED_SIZE, TEXT_ROWS, TEXT_SIZE, MARGIN

GREY = 128


def pyramid(img):
    """The picture and its repeated halvings, so shrinking never skips pixels."""
    levels = [img.astype(np.float32)]
    while min(levels[-1].shape[:2]) >= 64 and len(levels) < 5:
        a = levels[-1]
        h, w = a.shape[0] // 2 * 2, a.shape[1] // 2 * 2
        a = a[:h, :w]
        levels.append((a[0::2, 0::2] + a[1::2, 0::2] + a[0::2, 1::2] + a[1::2, 1::2]) / 4)
    return levels


def sample(levels, m, size, fill=None):
    """Draw size=(h, w) pixels, where the 3x3 matrix m takes output pixels to picture pixels (both at pixel centres)."""
    h, w = size
    y, x = np.mgrid[0:h, 0:w].astype(np.float64) + 0.5
    d = m[2, 0] * x + m[2, 1] * y + m[2, 2]
    u = (m[0, 0] * x + m[0, 1] * y + m[0, 2]) / d
    v = (m[1, 0] * x + m[1, 1] * y + m[1, 2]) / d
    # picture pixels per output pixel, measured across the middle
    cy, cx = h // 2, w // 2
    step = (np.hypot(u[cy, -1] - u[cy, 0], v[cy, -1] - v[cy, 0]) / (w - 1) + np.hypot(u[-1, cx] - u[0, cx], v[-1, cx] - v[0, cx]) / (h - 1)) / 2
    k = int(np.clip(np.floor(np.log2(max(step, 1e-6)) + 0.4), 0, len(levels) - 1))
    s = 1 << k
    out = cv2.remap(levels[k], (u / s - 0.5).astype(np.float32), (v / s - 0.5).astype(np.float32), cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    if fill is not None:
        sh, sw = levels[0].shape[:2]
        out[(u < 0) | (v < 0) | (u >= sw) | (v >= sh)] = fill
    return out


def whole(levels):
    """Matrix that fits the whole picture into the corner finder's input: stretched if it is about card-shaped."""
    h, w = levels[0].shape[:2]
    oh, ow = CORNER_SIZE
    sx, sy = w / ow, h / oh
    if not 0.55 < w / h < 0.95:
        sx = sy = max(sx, sy)
    return np.array([[sx, 0, w / 2 - sx * ow / 2], [0, sy, h / 2 - sy * oh / 2], [0, 0, 1]])


def corner_input(levels, m):
    return sample(levels, m, CORNER_SIZE, GREY)


def quad_in_picture(corners, m):
    """Corner finder output (-1..1) to picture pixels."""
    oh, ow = CORNER_SIZE
    c = corners.reshape(4, 2)
    p = np.stack([(c[:, 0] + 1) * ow / 2, (c[:, 1] + 1) * oh / 2, np.ones(4)], 1) @ m.T
    return p[:, :2] / p[:, 2:]


def square_to_quad(q):
    """Matrix taking the unit square (0,0)-(1,1) to four points, clockwise from the top left."""
    (x0, y0), (x1, y1), (x2, y2), (x3, y3) = q
    dx1, dx2, dx3 = x1 - x2, x3 - x2, x0 - x1 + x2 - x3
    dy1, dy2, dy3 = y1 - y2, y3 - y2, y0 - y1 + y2 - y3
    det = dx1 * dy2 - dx2 * dy1
    g = (dx3 * dy2 - dx2 * dy3) / det
    h = (dx1 * dy3 - dx3 * dy1) / det
    return np.array([[x1 - x0 + g * x1, x3 - x0 + h * x3, x0], [y1 - y0 + g * y1, y3 - y0 + h * y3, y0], [g, h, 1]])


def card_matrix(quad, size, margin=MARGIN):
    """Matrix from the straightened card's pixels to picture pixels."""
    h, w = size
    a = (1 + margin) / w
    b = (1 + margin) / h
    return square_to_quad(quad) @ np.array([[a, 0, -margin / 2], [0, b, -margin / 2], [0, 0, 1]])


def straighten(levels, quad):
    return sample(levels, card_matrix(quad, EMBED_SIZE), EMBED_SIZE)


def text_strips(levels, quad):
    m = card_matrix(quad, TEXT_SIZE)
    parts = []
    for a, b in TEXT_ROWS:
        parts.append(sample(levels, m @ np.array([[1, 0, 0], [0, 1, a], [0, 0, 1]]), (b - a, TEXT_SIZE[1])))
    return np.concatenate(parts, 0)


def flip(quad):
    return quad[[2, 3, 0, 1]]
