"""Writes what Python makes of 20 test photos (WORK/parity.json), for browser.mjs to compare with JavaScript."""
import cv2

import pipeline
from common import WORK, load, save
from evaluate import batched, nets


def main():
    corner, embed, text = nets()
    out = []
    for r in load('photos.json')[::len(load('photos.json')) // 20][:20]:
        levels = pipeline.pyramid(cv2.imread(str(WORK / 'photos' / r['file']))[..., ::-1])
        m = pipeline.whole(levels)
        quad = pipeline.quad_in_picture(batched(corner, [pipeline.corner_input(levels, m)])[0][0], m)
        out.append({'file': r['file'], 'vector': batched(embed, [pipeline.straighten(levels, quad)])[0].tolist(),
                    'wording': batched(text, [pipeline.text_strips(levels, quad)])[0][0].tolist()})
    save('parity.json', out)


if __name__ == '__main__':
    main()
