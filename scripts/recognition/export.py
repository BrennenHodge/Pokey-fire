"""Step 8. Write the files the app downloads into public/scan.

    python export.py

Weights and reference vectors are stored as signed bytes; the runtime turns the weights back into floats when it loads.
The corner network keeps half precision: bytes moved its corners by a third of a percent, enough to blur the wording.
"""
import hashlib
import json
import shutil

import numpy as np
import onnx
import onnxruntime
import torch
from onnx import helper, numpy_helper

import live
from common import REPO, SHIP, WORK, load
from evaluate import nets
from models import CORNER_SIZE, EMBED_DIM, EMBED_SIZE, MARGIN, TEXT_DIM, TEXT_ROWS, TEXT_SIZE

FORMAT = 1
RUNTIME = REPO / 'node_modules' / 'onnxruntime-web' / 'dist'


def shrink(model, half):
    """Store big weights as half-precision floats, or as bytes with one scale per channel: 2x or 4x smaller, same speed."""
    g = model.graph
    extra = []
    for t in list(g.initializer):
        a = numpy_helper.to_array(t)
        if a.dtype != np.float32 or a.size < 500 or a.ndim < 2:
            continue
        name = t.name
        g.initializer.remove(t)
        if half:
            g.initializer.append(numpy_helper.from_array(a.astype(np.float16), name + '_h'))
            extra.append(helper.make_node('Cast', [name + '_h'], [name], to=onnx.TensorProto.FLOAT))
            continue
        axes = tuple(range(1, a.ndim))
        scale = np.abs(a).max(axes, keepdims=True) / 127
        scale[scale == 0] = 1
        q = np.round(a / scale).clip(-127, 127).astype(np.int8)
        g.initializer.append(numpy_helper.from_array(q, name + '_q'))
        g.initializer.append(numpy_helper.from_array(scale.astype(np.float32), name + '_s'))
        extra.append(helper.make_node('Cast', [name + '_q'], [name + '_f'], to=onnx.TensorProto.FLOAT))
        extra.append(helper.make_node('Mul', [name + '_f', name + '_s'], [name]))
    nodes = list(g.node)
    del g.node[:]
    g.node.extend(extra + nodes)
    onnx.checker.check_model(model)
    return model


def export(net, size, outputs, path, half=False):
    net = net.cpu().eval()
    x = torch.rand(1, 3, *size) * 255
    torch.onnx.export(net, x, str(path), input_names=['image'], output_names=outputs, opset_version=17, dynamo=False)
    onnx.save(shrink(onnx.load(str(path)), half), str(path))
    with torch.inference_mode():
        want = net(x)
    want = [w.numpy().ravel() for w in (want if isinstance(want, tuple) else (want,))]
    got = [o.ravel() for o in onnxruntime.InferenceSession(str(path)).run(outputs, {'image': x.numpy()})]
    print(path.name, f'{path.stat().st_size / 1e6:.2f} MB', 'largest difference', [round(float(np.abs(a - b).max()), 4) for a, b in zip(want, got)])


def main():
    SHIP.mkdir(parents=True, exist_ok=True)
    corner, embed, text = nets()
    export(corner, CORNER_SIZE, ['corners', 'whole'], SHIP / 'corners.onnx', half=True)
    export(embed, EMBED_SIZE, ['vector'], SHIP / 'embed.onnx')
    rows = sum(b - a for a, b in TEXT_ROWS)
    export(text, (rows, TEXT_SIZE[1]), ['wording', 'english'], SHIP / 'text.onnx')

    for source, name in (('refs.npy', 'vectors.bin'), ('text_refs.npy', 'wording.bin')):
        refs = np.load(WORK / source)
        np.round(refs / np.abs(refs).max(1, keepdims=True) * 127).astype(np.int8).tofile(SHIP / name)
    groups = load('groups.json')
    lists = {}
    for i, g in enumerate(groups):
        lists.setdefault(g, []).append(i)
    cards = {'ids': [c['id'] for c in load('cards.json')], 'twins': [v for v in lists.values() if len(v) > 1], 'unsure': load('shadowed.json')}
    (SHIP / 'cards.json').write_text(json.dumps(cards, separators=(',', ':')), 'utf8')

    shutil.copy(RUNTIME / 'ort-wasm-simd-threaded.wasm', SHIP / 'ort-wasm-simd-threaded.wasm')
    code = (RUNTIME / 'ort.wasm.bundle.min.mjs').read_text('utf8')
    (SHIP / 'ort.wasm.bundle.min.mjs').write_text(code[:code.rindex('//# sourceMappingURL')], 'utf8', newline='\n')

    names = {'runtime': 'ort-wasm-simd-threaded.wasm', 'corners': 'corners.onnx', 'embed': 'embed.onnx', 'text': 'text.onnx', 'vectors': 'vectors.bin', 'wording': 'wording.bin', 'cards': 'cards.json'}
    entry = lambda n: {'name': n, 'size': (SHIP / n).stat().st_size, 'version': hashlib.sha256((SHIP / n).read_bytes()).hexdigest()[:10]}
    size = lambda s: {'w': s[1], 'h': s[0]}
    info = {'format': FORMAT, 'dim': EMBED_DIM, 'textDim': TEXT_DIM, 'cards': len(cards['ids']), 'margin': MARGIN,
            'corner': size(CORNER_SIZE), 'card': size(EMBED_SIZE), 'text': {**size(TEXT_SIZE), 'rows': TEXT_ROWS}, 'thresholds': load('thresholds.json'),
            'files': {k: entry(n) for k, n in names.items()}}
    (SHIP / 'version.json').write_text(json.dumps(info, indent=1), 'utf8', newline='\n')
    print(sum(f['size'] for f in info['files'].values()) / 1e6, 'MB in all')
    live.main()


if __name__ == '__main__':
    main()
