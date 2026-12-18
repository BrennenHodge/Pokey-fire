"""Paths and small helpers shared by the recognition scripts."""
import json
import os
import re
from pathlib import Path

# Images, checkpoints and reports live here, outside the repo. Override with CARD_WORK.
WORK = Path(os.environ.get('CARD_WORK', Path.home() / '.cache' / 'card-recognition'))
REPO = Path(__file__).resolve().parents[2]
SHIP = REPO / 'public' / 'scan'

IMG = WORK / 'images'
CKPT = WORK / 'checkpoints'
REPORTS = WORK / 'reports'
for d in (IMG, CKPT, REPORTS):
    d.mkdir(parents=True, exist_ok=True)


def load(name):
    return json.loads((WORK / name).read_text('utf8'))


def save(name, data):
    (WORK / name).write_text(json.dumps(data, ensure_ascii=False), 'utf8')


def image_path(lang, card_id, quality):
    return IMG / quality / lang / (re.sub(r'[^A-Za-z0-9._-]', lambda m: f'_{ord(m[0]):x}', card_id) + '.webp')
