"""Rebuilds the on-device card recogniser in public/scan. Run this when new sets come out.

    python retrain.py --cards     add new cards to the index without training (about 20 minutes)
    python retrain.py             train everything again (about 3 hours on a recent NVIDIA card)

The recogniser is four small networks and a list of reference vectors, so a new set normally only needs --cards: the
networks turn any card picture into a vector, and the new cards' vectors are added to the list. Train again about twice
a year, when a new card design appears, or when evaluate.py's numbers slip. Run scripts/build-catalogue.mjs first (every
card in the index must be in public/data/catalogue-en.json) and deploy public/scan afterwards; the files carry a
version, so phones pick the new ones up by themselves. The network that finds cards in the camera's picture doesn't care
which cards they are, so it isn't part of this: train_finder.py trains it by itself. Needs Python 3.11 with torch (a CUDA build), timm, onnx, onnxruntime, opencv-python-headless, pillow, scipy,
scikit-image and httpx, about 25 GB of disk for pictures (WORK, see common.py) and 32 GB of memory.
"""
import subprocess
import sys
from pathlib import Path

from common import WORK

ALL = ['fetch', 'prepare', 'train_corners', 'train_embed', 'train_text', 'references', 'photos', 'evaluate', 'export', 'evaluate_live']
CARDS = ['fetch', 'prepare', 'references', 'export']

for name in ('cards_en.json', 'details.json', 'text.npy'):  # last time's list of cards
    (WORK / name).unlink(missing_ok=True)
for step in CARDS if '--cards' in sys.argv else ALL:
    print('---', step, flush=True)
    here = Path(__file__).parent
    subprocess.run([sys.executable, '-X', 'utf8', str(here / f'{step}.py'), *(['--features'] if step == 'evaluate' else [])], check=True)
print('Now run browser.mjs to check the result, then npm test.')
