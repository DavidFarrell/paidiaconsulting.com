"""Bakes the Swiss cheese game's scene from the deck's picture. Run once by hand; the game needs no build step.

    python3 make-scene.py            (writes scene.webp and holes.js next to this file)
    python3 make-scene.py --debug    (also writes debug-mask.png, not shipped, and prints a through-rate check)

Why bake: the deck runs over file://, where a canvas that has drawn a local image cannot read its pixels back.
So the occlusion data (where each slice is, and where its holes are) is worked out here, once, and shipped as JS.

scene.webp   = ../swiss-cheese.webp with the woman, the navy line and the note painted out.
holes.js     = for each slice, per image row: the slice's left and right edge, and the spans that are holes.
"""
import json
import os
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage as ndi

HERE = Path(__file__).resolve().parent
SRC = HERE.parent / 'swiss-cheese.webp'
BG = np.array([254, 243, 238])
TABLE_TOP = 708          # rows from here down are the table; slices end above it

im = np.array(Image.open(SRC).convert('RGB')).astype(np.int32)
H, W, _ = im.shape
lum = im.mean(axis=2)
navy = lum < 140

# ---- 1. the navy line (y ~ 549-555, x ~ 75-640): per column, if the navy run is confined to the band,
# interpolate between the rows just above and below it. Columns where navy runs out of the band are slice or
# hole outlines crossing the line, and are left alone.
B0, B1 = 538, 566
for x in range(60, 645):
    col = navy[B0:B1, x]
    if not col.any() or navy[B0 - 1, x] or navy[B1, x]:
        continue
    rows = np.nonzero(col)[0] + B0
    a, b = rows.min() - 5, rows.max() + 6    # the line has a pale halo a few rows either side: take that too
    top, bot = im[a - 1, x].copy(), im[b, x].copy()
    for y in range(a, b):
        t = (y - a + 1) / (b - a + 1)
        im[y, x] = np.round(top * (1 - t) + bot * t)

# Stubs of the line left beside outlines it crossed: navy bits in the band that touch neither its top nor bottom row.
bandnavy = im[B0:B1, 60:705].mean(axis=2) < 140
bl, bn = ndi.label(bandnavy)
for comp, sl in enumerate(ndi.find_objects(bl), start=1):
    if sl[0].start == 0 or sl[0].stop == B1 - B0:
        continue
    ys, xs = np.nonzero(bl == comp)
    for y, x in zip(ys + B0, xs + 60):
        up, dn = y, y
        while im[up, x].mean() < 170: up -= 1
        while im[dn, x].mean() < 170: dn += 1
        t = (y - up) / (dn - up)
        im[y, x] = np.round(im[up - 1, x] * (1 - t) + im[dn + 1, x] * t)

# ...and one stuck to the inside of the left outline of slice 2's middle hole (x ~ 438-446): trim the outline there
# back to the thickness it has just above and below the line.
def run_at(y, xa, xb):
    d = np.nonzero(im[y, xa:xb].mean(axis=1) < 140)[0]
    if not len(d): return None
    x0 = xa + int(d[0]); x1 = x0
    while im[y, x1 + 1].mean() < 140: x1 += 1
    return x0, x1
ref = [run_at(y, 430, 452) for y in (538, 539, 563, 564)]
L = round(np.mean([b - a + 1 for a, b in ref if a is not None]))
for y in range(540, 563):
    r = run_at(y, 430, 452)
    if r and r[1] - r[0] + 1 > L + 1:
        im[y, r[0] + L:r[1] + 1] = im[y, r[1] + 3]

# The picture leaves the big hole in slice 1 open on its left where the line went in: close its outline again,
# following the edge between the orange and the hole, row by row.
OUTLINE = np.array([20, 31, 72])
for y in range(527, 572):
    row = im[y, 188:240]
    light_px = np.nonzero(row.mean(axis=1) > 235)[0]
    if not len(light_px):
        continue
    bx = 188 + int(light_px[0])
    if (im[y, bx - 6:bx + 1].mean(axis=1) < 140).any():
        continue        # outline already there
    im[y, bx - 2:bx + 2] = OUTLINE
# and where the line came out on its right: a short diagonal break at x ~ 303-309, y ~ 540-547
for y in range(540, 548):
    x0 = 303 + (y - 540) // 2
    im[y, x0:x0 + 4] = OUTLINE

# ---- 2. the note on slice 3 (a paper icon, x ~ 636-698, y ~ 515-583): fill with the slice's own orange,
# interpolated down each column, with the grain borrowed from the orange a little lower down.
NX0, NX1, NY0, NY1 = 630, 704, 509, 591
rng = np.random.default_rng(3)
for x in range(NX0, NX1):
    top, bot = im[NY0 - 1, x].copy(), im[NY1, x].copy()
    for y in range(NY0, NY1):
        t = (y - NY0 + 1) / (NY1 - NY0 + 1)
        im[y, x] = np.round(top * (1 - t) + bot * t + rng.normal(0, 0.8, 3))

# ---- 3. the woman: everything right of slice 5 above the table, and everything right of the table end.
im[:TABLE_TOP - 1, 1096:] = BG
im[:, 1170:] = BG
im[895:, 1157:] = BG     # the toe of her shoe, just right of the table's foot

out = np.clip(im, 0, 255).astype(np.uint8)
Image.fromarray(out).save(HERE / 'scene.webp', quality=92, method=6)

# ---- 4. the occlusion map, from the cleaned picture
r, g, b = im[..., 0], im[..., 1], im[..., 2]
lum = im.mean(axis=2)
navy = lum < 140
orange = (r > 200) & (g > 130) & (g < 225) & (b < 195) & (r - b > 45)
lilac = (b > r + 4) & ~navy
light = ~orange & ~navy & ~lilac

band = np.zeros_like(orange)
band[300:TABLE_TOP, :1100] = True
body = ndi.binary_dilation(orange & band, iterations=3) & band
body = ndi.binary_fill_holes(body)
lab, n = ndi.label(body)
sizes = ndi.sum(body, lab, range(1, n + 1))
keep = [i + 1 for i in np.argsort(sizes)[::-1][:5]]
keep.sort(key=lambda k: ndi.center_of_mass(lab == k)[1])
slices = [lab == k for k in keep]
print('slice centres x:', [round(ndi.center_of_mass(s)[1]) for s in slices])

# holes: light areas enclosed inside a slice (not touching the outside); notches at the edges are not holes
hl, hn = ndi.label(light)
border = set(np.unique(np.concatenate([hl[0], hl[-1], hl[:, 0], hl[:, -1]])))
holes = [np.zeros_like(orange) for _ in slices]
for comp, sl in enumerate(ndi.find_objects(hl), start=1):
    if comp in border or sl is None:
        continue
    m = hl[sl] == comp
    area = m.sum()
    # thin strips (the light side faces along each slice's edge) are not holes: a hole survives a 4px erosion
    if area < 60 or area > 40000 or not ndi.binary_erosion(m, iterations=4).any():
        continue
    cy, cx = ndi.center_of_mass(m)
    cy, cx = int(cy + sl[0].start), int(cx + sl[1].start)
    for i, s in enumerate(slices):
        if s[cy, cx]:
            # only count it if the whole component sits inside this slice (an enclosed hole)
            full = np.zeros_like(orange); full[sl] = m
            if (full & ~s).sum() <= 2:
                holes[i] |= full
            break
# holes.js keeps the holes as drawn (no grow or shrink). game.js asks for a margin itself when it decides whether a
# shot clears a hole, and uses the solid spans below to hide the beam wherever cheese is in front of it.

data = []
for s, h in zip(slices, holes):
    ys = np.nonzero(s.any(axis=1))[0]
    y0, y1 = int(ys.min()), int(ys.max())
    rows, solid = [], []
    for y in range(y0, y1 + 1):
        xs = np.nonzero(s[y])[0]
        if not len(xs):
            rows.append([]); continue
        row = [int(xs.min()), int(xs.max())]
        hx = np.nonzero(h[y])[0]
        if len(hx):
            starts = np.r_[hx[0], hx[1:][np.diff(hx) > 1]]
            ends = np.r_[hx[:-1][np.diff(hx) > 1], hx[-1]]
            for a, e in zip(starts, ends):
                row += [int(a), int(e)]
        rows.append(row)
        # solid: the runs of this row that are cheese (outline included, holes and edge notches left out)
        sol = s[y] & ~h[y]
        sx = np.nonzero(sol)[0]
        runs = []
        if len(sx):
            starts = np.r_[sx[0], sx[1:][np.diff(sx) > 1]]
            ends = np.r_[sx[:-1][np.diff(sx) > 1], sx[-1]]
            for a, e in zip(starts, ends):
                runs += [int(a), int(e)]
        solid.append(runs)
    data.append({'y0': y0, 'rows': rows, 'solid': solid})

js = ('/* Generated by make-scene.py from ../swiss-cheese.webp. Do not edit by hand.\n'
      '   One entry per slice, left to right. rows[i] is image row y0 + i: [left, right, holeStart, holeEnd, ...];\n'
      '   solid[i] is the same row\'s cheese runs [start, end, ...]. Image pixels (1536 x 1024). */\n'
      'window.SWISS_CHEESE_HOLES = ' + json.dumps(data, separators=(',', ':')) + ';\n')
(HERE / 'holes.js').write_text(js)
print('holes.js', len(js) // 1024, 'KB')

if '--debug' in sys.argv:
    dbg = out.copy().astype(np.float32)
    cols = [(255, 0, 0), (0, 160, 0), (0, 0, 255), (200, 0, 200), (0, 170, 170)]
    for (s, h), c in zip(zip(slices, holes), cols):
        dbg[s & ~h] = dbg[s & ~h] * 0.6 + np.array(c) * 0.4
        dbg[h] = np.array(c)
    Image.fromarray(dbg.astype(np.uint8)).save(HERE / 'debug-mask.png')

    # through-rate check: same rule as game.js. A shot passes a slice only if the point where it crosses the slice's
    # centre line is inside a hole with MARGIN px of hole all round it.
    CX = [258, 455, 650, 835, 1012]
    MARGIN = int(os.environ.get('MARGIN', '6'))
    hole_at = lambda h, x, y: 0 <= y < H and 0 <= x < W and h[y, x]
    def shoot(oy, ang, ox=14):
        k = np.tan(ang)
        for i, (s_, h) in enumerate(zip(slices, holes)):
            x = CX[i]; y = int(round(oy + (x - ox) * k))
            if not (0 <= y < H and s_[y, x]):
                return -1          # sails past a slice: game.js re-aims these
            m = MARGIN
            if not all(hole_at(h, x + dx, y + dy) for dx, dy in [(0, 0), (m, 0), (-m, 0), (0, m), (0, -m)]):
                return i
        return 5
    rng = np.random.default_rng(1)
    for lo, hi, spread in [(440, 680, 0.03), (440, 680, 0.05), (440, 680, 0.07), (630, 680, 0.05)]:
        res = [shoot(rng.uniform(lo, hi), rng.uniform(-spread, spread)) for _ in range(20000)]
        miss = res.count(-1)
        res = [v for v in res if v >= 0]
        cnt = np.bincount(res, minlength=6)
        print(f'y {lo}-{hi} spread {spread}: stopped by', [int(c) for c in cnt[:5]], 'through', int(cnt[5]),
              f'({cnt[5] / len(res):.1%}), {miss} would miss a slice')
    # pass map for flat shots
    flat = [shoot(y, 0) for y in range(400, 700, 4)]
    print('flat shots by y:', ''.join(str(v + 1) if v < 5 else '*' for v in flat))
