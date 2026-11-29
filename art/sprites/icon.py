#!/usr/bin/env python3
"""Website icon: Heron's head as pixel art on the night-teal background, rendered by the mech pipeline at each size.
usage: python3 icon.py out_dir      (writes icon-16/32/64/180.png and favicon.ico)"""
import sys, os, json, copy
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.join(HERE, '..', 'mechkit'))
import mech3
import numpy as np
from PIL import Image, ImageDraw

BG, RIM = (42, 60, 64, 255), (10, 25, 28, 255)       # the editor's stage teal, with the page's dark edge


def head(px):
    """render only the head (no body, so the silhouette reads at 16-32 px), centred and filling most of the icon"""
    import r3d
    S = json.load(open(os.path.join(HERE, '..', 'mechkit', 'specs', 'ac_heron.json')))
    P = S['pose']; P['twist'] = 0; P['lean'] = 0; P['roll'] = 0
    S['camPitch'] = 14; S['lift'] = .35; S['seams'] = False
    # keep only the prims the head slot builds
    slot = r3d.SLOTS3['head'][S['ac']['head']]; build = r3d.build; rng = []
    def only_head(S2, hy): s0 = len(r3d.PR); slot(S2, hy); rng.append((s0, len(r3d.PR)))
    def build_head(S2):
        r3d.SLOTS3['head'][S['ac']['head']] = only_head
        try: build(S2)
        finally: r3d.SLOTS3['head'][S['ac']['head']] = slot
        h0, h1 = rng[-1]; r3d.PR[:] = r3d.PR[h0:h1]
    r3d.build = build_head
    try:
        def shot(sc, W):
            S['scale'] = sc
            return mech3.sprite(S, -50, W=W, H=W, ox=W // 2, oy=int(W / 2 + 52 * sc), ss=4, bg=False)
        probe = np.array(shot(2.0, 120))[..., 3] > 0                       # measure the head at a known scale
        ys, xs = np.where(probe); size = max(np.ptp(xs), np.ptp(ys)) / 2.0      # head size in model units
        sc = px * .8 / size                                                  # fill ~80% of the icon
        im = shot(sc, px * 2)
    finally:
        r3d.build = build
    a = np.array(im)[..., 3] > 0; ys, xs = np.where(a)
    cx, cy = (xs.min() + xs.max()) // 2, (ys.min() + ys.max()) // 2
    return im.crop((cx - px // 2, cy - px // 2, cx - px // 2 + px, cy - px // 2 + px))


def icon(px):
    base = Image.new('RGBA', (px, px), (0, 0, 0, 0))
    r = max(2, px // 6)
    ImageDraw.Draw(base).rounded_rectangle((0, 0, px - 1, px - 1), r, fill=BG, outline=RIM if px >= 32 else None)
    h = head(px)
    mask = Image.new('L', (px, px), 0); ImageDraw.Draw(mask).rounded_rectangle((0, 0, px - 1, px - 1), r, fill=255)
    layer = Image.new('RGBA', (px, px), (0, 0, 0, 0)); layer.paste(h, (0, 0), mask)
    base.alpha_composite(layer)
    return base


if __name__ == '__main__':
    out = sys.argv[1]; os.makedirs(out, exist_ok=True)
    imgs = {px: icon(px) for px in (16, 32, 64, 180)}
    for px, im in imgs.items(): im.save(os.path.join(out, f'icon-{px}.png'))
    imgs[32].save(os.path.join(out, 'favicon.ico'), sizes=[(16, 16), (32, 32)], append_images=[imgs[16]])
    print('wrote', ', '.join(f'icon-{px}.png' for px in imgs), 'and favicon.ico to', out)
