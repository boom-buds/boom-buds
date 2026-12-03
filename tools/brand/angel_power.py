"""Draw the Angel power-up tile (a Boom Buds addition, not in the original game).

Usage: py -I tools/brand/angel_power.py [public/data] [out.png] [out.ts]

A 40x36 tile in the style of the original power-up tiles: the same red frame and cyan background (taken
from the Skate tile), and a shaded picture rendered in RGB with 8x supersampling: a black bomb (the game's
own bomb, smaller) with a golden halo above it and two white feathered wings. The RGB picture is turned into
palette indices through the game's own RGB555 lookup table (COLOR.PAL, public/data/lut555.bin), exactly
like the original converts its sprites at load time, so the tile uses the same palette and shading steps.

Outputs: an 8-bit PNG with the game palette (to look at) and src/engine/angelTile.ts (the indices, which
src/engine/sprites.ts adds to the sprite atlas at load time). Deterministic.
"""
import gzip
import json
import sys

import numpy as np
from PIL import Image

DATA = sys.argv[1] if len(sys.argv) > 1 else 'public/data'
OUT_PNG = sys.argv[2] if len(sys.argv) > 2 else 'tools/brand/POWER_ANGEL.png'
OUT_TS = sys.argv[3] if len(sys.argv) > 3 else 'src/engine/angelTile.ts'

W, H = 40, 36
S = 8  # supersampling

manifest = json.load(open(f'{DATA}/sprites/sprites.json'))
pal6 = np.frombuffer(open(f'{DATA}/palette.bin', 'rb').read(), np.uint8)
pal = ((pal6 & 63).astype(np.int32) << 2).reshape(256, 3)
lut = np.frombuffer(open(f'{DATA}/lut555.bin', 'rb').read(), np.uint8)
pages = {}


def tile(name):
    page, x, y, w, h, _, _ = manifest['frames'][manifest['seqs'][name][0][0][0]]
    if page not in pages:
        pages[page] = np.frombuffer(gzip.open(f'{DATA}/sprites/atlas{page}.bin.gz').read(), np.uint8).reshape(2048, 2048)
    return pages[page][y:y + h, x:x + w].copy()


base = tile('power skate')
FRAME, BG = int(base[0, 0]), int(base[2, 2])
idx = np.full((H, W), BG, np.uint8)
idx[:2, :] = idx[-2:, :] = FRAME
idx[:, :2] = idx[:, -2:] = FRAME

# ---------------------------------------------------------------- RGBA picture, supersampled
hs, ws = H * S, W * S
yy, xx = (np.mgrid[0:hs, 0:ws] + 0.5) / S  # tile pixel coordinates
rgb = np.zeros((hs, ws, 3))
alpha = np.zeros((hs, ws))


def paint(mask, colour):
    m = mask.astype(float) if mask.dtype == bool else mask
    for k in range(3):
        rgb[..., k] = rgb[..., k] * (1 - m) + colour[..., k] * m if np.ndim(colour) == 3 else rgb[..., k] * (1 - m) + colour[k] * m
    alpha[:] = np.maximum(alpha, m)


OUTLINE = np.array([0, 0, 60])  # the dark navy outline of the original icons


def wing(side):
    """A wing of three rounded feathers fanning out from the bomb's side (side -1 left, +1 right)."""
    cx, cy = WX + side * WOFF, WY
    shape = np.zeros((hs, ws), bool)
    shade = np.zeros((hs, ws))
    feathers = FEATHERS
    for ang, length, width in feathers:
        # direction of the feather, mirrored for the left wing
        dx, dy = np.cos(ang) * side, np.sin(ang)
        u = (xx - cx) * dx + (yy - cy) * dy          # along the feather
        v = -(xx - cx) * dy + (yy - cy) * dx         # across
        half = width * np.sqrt(np.clip(1 - ((u - length / 2) / (length / 2)) ** 2, 0, 1))
        f = (u > 0) & (np.abs(v) < half)
        shape |= f
        shade = np.where(f, np.maximum(shade, 0.25 + 0.75 * np.clip(-v * side * dy / max(width, 1) + 0.5, 0, 1)), shade)
    return shape, shade


WX, WY, WOFF = 20.0, 21.0, 5.5
# (angle from the horizontal, upwards negative; length; half width) of each feather, top one first
FEATHERS = [(-1.05, 12.5, 3.2), (-0.62, 13.6, 3.3), (-0.18, 13.0, 3.1), (0.28, 10.5, 2.8)]
SEPARATIONS = [-0.84, -0.40, 0.05]

# wings: white feathers, shaded towards a cool grey-blue, dark outline
for side in (-1, 1):
    shape, shade = wing(side)
    grown = np.zeros_like(shape)
    r = int(0.9 * S)
    for oy in range(-r, r + 1, 2):
        for ox in range(-r, r + 1, 2):
            if ox * ox + oy * oy <= r * r:
                grown |= np.roll(np.roll(shape, oy, 0), ox, 1)
    paint(grown, OUTLINE)
    lit = np.clip(shade, 0, 1)[..., None]
    white = np.array([255, 255, 255]) * lit + np.array([150, 170, 228]) * (1 - lit)
    paint(shape, white)
    # feather separations: thin grey-blue lines along the fan
    for ang in SEPARATIONS:
        dx, dy = np.cos(ang) * side, np.sin(ang)
        u = (xx - (WX + side * WOFF)) * dx + (yy - WY) * dy
        v = -(xx - (WX + side * WOFF)) * dy + (yy - WY) * dx
        paint(shape & (np.abs(v) < 0.4) & (u > 5.0) & (u < 13.0), np.array([84, 104, 176]))

# bomb: a black sphere with the game bomb's grey rim light and white highlight
bx, by, br = 20.0, 23.5, 8.2
d = np.hypot(xx - bx, yy - by)
ball = d < br
paint(d < br + 0.9, OUTLINE * 0)
nx, ny = (xx - bx) / br, (yy - by) / br
nz = np.sqrt(np.clip(1 - nx * nx - ny * ny, 0, 1))
light = np.clip(-0.55 * nx - 0.6 * ny + 0.58 * nz, 0, 1)
spec = np.clip(-0.5 * nx - 0.55 * ny + 0.67 * nz, 0, 1) ** 24
rim = np.clip(d / br - 0.78, 0, 1) * 3.0 * np.clip(0.4 * nx + 0.5 * ny + 0.2, 0, 1)
level = np.clip(10 + 95 * light ** 2 + 150 * spec + 60 * rim, 0, 255)
paint(ball, np.stack([level, level, level * 1.04], -1))
# fuse cap on top
cap = (np.abs(xx - bx) < 2.4) & (yy > by - br - 1.6) & (yy < by - br + 1.8)
paint(cap, np.stack([np.full_like(xx, 56.0), np.full_like(xx, 56.0), np.full_like(xx, 60.0)], -1))

# halo: a golden ring floating above, seen at an angle, lit from the top left
hx, hy, ha, hb = 20.0, 6.8, 8.2, 3.3
e = np.hypot((xx - hx) / ha, (yy - hy) / hb)
ring = (e > 0.60) & (e < 1.0)
paint((e > 0.45) & (e < 1.16), np.array([110, 64, 0]))
t = np.clip(0.5 - (xx - hx) / (2 * ha) + 0.35 * ((yy - hy) < 0), 0, 1)[..., None]
gold = np.array([255, 248, 150]) * t + np.array([228, 156, 0]) * (1 - t)
paint(ring, gold)

# ---------------------------------------------------------------- down to the tile, through the game's table
cov = alpha.reshape(H, S, W, S).mean(axis=(1, 3))
col = (rgb * alpha[..., None]).reshape(H, S, W, S, 3).sum(axis=(1, 3)) / np.maximum(alpha.reshape(H, S, W, S).sum(axis=(1, 3)), 1e-6)[..., None]
bg = pal[BG].astype(float)
mix = col * cov[..., None] + bg * (1 - cov[..., None])
q = np.clip(mix, 0, 255).astype(np.int32)
ids = lut[((q[..., 0] >> 3) << 10) | ((q[..., 1] >> 3) << 5) | (q[..., 2] >> 3)]
inner = np.zeros((H, W), bool)
inner[2:-2, 2:-2] = True
draw = inner & (cov > 0.2)
idx[draw] = ids[draw]

img = Image.fromarray(idx, 'P')
img.putpalette(pal.astype(np.uint8).flatten().tolist())
img.save(OUT_PNG)

hexrows = [''.join(f'{v:02x}' for v in row) for row in idx]
with open(OUT_TS, 'w', newline='\n') as f:
    f.write('// The Angel power-up tile (a Boom Buds addition): 40x36 game-palette indices, one hex string per row.\n')
    f.write('// Generated by tools/brand/angel_power.py (do not edit by hand); src/engine/sprites.ts adds it to the atlas.\n\n')
    f.write(f'export const ANGEL_TILE_W = {W};\nexport const ANGEL_TILE_H = {H};\n')
    f.write('export const ANGEL_TILE: readonly string[] = [\n')
    for r in hexrows:
        f.write(f"  '{r}',\n")
    f.write('];\n')
print('frame', FRAME, 'background', BG, 'colours', len(np.unique(idx)))
