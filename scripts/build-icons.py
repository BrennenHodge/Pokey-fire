"""Cuts the icon font down to the icons the app uses, so it loads fast. Run after using a new icon
(tests/icons.test.js says when): python scripts/build-icons.py   Needs: pip install fonttools
"""
import json
import re
from pathlib import Path

from fontTools import subset

ROOT = Path(__file__).parent.parent
FULL = ROOT / 'node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons'
OUT = ROOT / 'src/ui/icons'

glyphs = json.loads((FULL / 'glyphmaps/Ionicons.json').read_text())
words = set()
for file in ROOT.glob('src/**/*.js'):
    words.update(re.findall(r"""['"]([a-z0-9-]+)['"]""", file.read_text('utf-8')))
# The tabs add "-outline" to their icon's name.
used = sorted(name for word in words for name in {word, f'{word}-outline'} if name in glyphs)

OUT.mkdir(exist_ok=True)
(OUT / 'icons.json').write_bytes(json.dumps({name: glyphs[name] for name in used}, indent=0).encode())
options = subset.Options(hinting=False, notdef_outline=True)
font = subset.load_font(FULL / 'Fonts/Ionicons.ttf', options, lazy=False)
cut = subset.Subsetter(options)
cut.populate(unicodes=[glyphs[name] for name in used])
cut.subset(font)
font['head'].modified = font['head'].created
subset.save_font(font, OUT / 'icons.ttf', options)
print(len(used), 'icons,', (OUT / 'icons.ttf').stat().st_size, 'bytes')
