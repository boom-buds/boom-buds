// Boom Buds' own sprites (things the 1997 game does not have), turned into the game's 8-bit palette and packed into a
// page of their own: public/data/sprites/boombuds.bin.gz (indices, 0 = transparent) and boombuds.json (frames and
// sequences, merged into the original's at load time by src/engine/sprites.ts; their frames and sequences come after
// the original's, so every original number stays). The sources are RGBA pictures in tools/brand/sprites/ (original
// artwork made for Boom Buds); each sequence below says which picture, at which sizes, with which hotspot.
// Colours go through the game's own RGB555 table (public/data/lut555.bin), as the original converts its sprites.
//
// It also makes their HD versions (Options > Display > HD artwork), the same frames at 3x from the same sources, in
// palette indices (by error diffusion, tools/hd/colour.ts) and in true colour: tools/hd/cache/cels-own/<frame>.bin and
// cels-own-tc/<frame>.bin, which tools/hd/pack.ts takes.
//
//   node tools/brand/boombuds-sprites.ts
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { readPng } from '../lib/png.ts';
import { packRects } from '../lib/pack.ts';
import { gamePalette, playerIndices } from '../hd/lib.ts';
import { nearestOf, diffuse, encodeTc } from '../hd/colour.ts';

const PAGE = 2048;
const DIR = 'tools/brand/sprites';
const lut = readFileSync('public/data/lut555.bin');

/** One frame: a picture (or a part of one: x, y, w, h in its pixels) scaled to w x h, hotspot (hx, hy). */
interface FrameSpec {
  src: string;
  crop?: [number, number, number, number];
  w: number;
  h: number;
  hx: number;
  hy: number;
  /** multiply the colours (r, g, b): the cardboard warmer and darker, as the game palette has those browns */
  tint?: [number, number, number];
  /** darkened bottom and right edges, lightened top and left ones (bevel()) */
  bevel?: boolean;
  /** a cardboard box torn apart: stage 1..8 of 8 (the "flame brick" animation of an arena) */
  crumble?: number;
  /** colours made this much more vivid (1: as they are): what the palette dulls */
  saturate?: number;
  /** mirrored left to right, upside down */
  flipX?: boolean;
  flipY?: boolean;
}

/** The Toy Box's tiles (arena 12, level 11; its field is built by arena-toybox.ts): 40 x 36 like every cell */
const tile = (src: string, extra: Partial<FrameSpec> = {}): FrameSpec => ({ src, crop: [0, 0, 240, 240], w: 40, h: 36, hx: 20, hy: 35, bevel: true, ...extra });

const BOX_TINT: [number, number, number] = [0.95, 0.72, 0.45];

/** Light top and left edges, dark bottom and right ones: each block stands apart from its neighbours and the floor. */
function bevel(c: Float64Array, w: number, h: number, s = 1): void {
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = (y * w + x) * 4;
    const X = Math.floor(x / s), Y = Math.floor(y / s), Wd = Math.floor(w / s), Hd = Math.floor(h / s);
    const f = X === Wd - 1 || Y === Hd - 1 ? 0.45 : X === Wd - 2 || Y === Hd - 2 ? 0.75 : X === 0 || Y === 0 ? 1.25 : 1;
    for (let k = 0; k < 3; k++) c[o + k] = Math.min(255, c[o + k] * f);
  }
}

/** The regular bomb's sizes, state by state ("bomb regular green": it shrinks and grows back). */
const BOMB_SIZES: [number, number][] = [[36, 37], [35, 35], [34, 33], [32, 32], [30, 30], [28, 28], [26, 26], [25, 25], [24, 23], [22, 22], [24, 23], [25, 25], [26, 26], [28, 28], [30, 30], [32, 32], [34, 33], [35, 35]];

/** sequence name -> its states' frames */
const SEQS: Record<string, FrameSpec[]> = {
  // a bomb laid during the Poops diseases (Options > Poop bombs): the poop pulses like the regular bomb, a little
  // narrower than it is tall, standing on the same spot
  'bomb poop': BOMB_SIZES.map(([w, h]) => {
    const pw = Math.round(w * 0.92), ph = Math.round(h * 1.02);
    return { src: 'poop.png', w: pw, h: ph, hx: Math.floor(pw / 2), hy: ph - 2 };
  }),
  // Revenge Carts's hover cart (src/game/sim/carts.ts): the rider is the player's own bomber, drawn standing in it
  'revenge cart': [{ src: 'cart.png', w: 50, h: 29, hx: 25, hy: 27 }],
  // the Toy Box's wind-up car (src/game/sim/toycar.ts): its side (driving right, mirrored for left), front (driving
  // down) and back (up), all three at one scale (they come from one picture, tools/brand/cutout.ts); upside down
  // when it tips over
  ...toyCar(),
  'tile 11 solid': [tile('toybox-block.png')],
  'tile 11 brick': [tile('toybox-box.png', { tint: BOX_TINT })],
  'tile 11 blank': [{ src: 'toybox-floor.png', crop: [0, 0, 80, 80], w: 40, h: 36, hx: 20, hy: 35 }],
  // the box first whole, then torn into pieces that fly apart and burn away
  'flame brick 11': Array.from({ length: 9 }, (_, k) => tile('toybox-box.png', k ? { crumble: k, tint: BOX_TINT } : { tint: BOX_TINT })),
};

function toyCar(): Record<string, FrameSpec[]> {
  // a little longer than a cell on its side
  const K = 0.112;
  const view = (src: string, sw: number, sh: number, extra: Partial<FrameSpec> = {}): FrameSpec => {
    const w = Math.round((sw - 8) * K), h = Math.round((sh - 8) * K);
    return { src, w, h, hx: Math.floor(w / 2), hy: h - 2, saturate: 1.35, ...extra };
  };
  const views: Record<string, FrameSpec> = {
    right: view('toycar-side.png', 390, 292),
    left: view('toycar-side.png', 390, 292, { flipX: true }),
    front: view('toycar-front.png', 270, 304),
    back: view('toycar-back.png', 338, 296),
  };
  const out: Record<string, FrameSpec[]> = {};
  for (const [k, v] of Object.entries(views)) {
    out[`toy car ${k}`] = [v];
    out[`toy car ${k} over`] = [{ ...v, flipY: true, hy: Math.floor(v.h / 2) + 6 }];
  }
  return out;
}

/** Tear a 40 x 36 tile apart (stage k of 8): 3 x 3 pieces pushed out from the middle, scorched, shrinking away. */
function crumble(c: Float64Array, w: number, h: number, k: number, s = 1): Float64Array {
  const out = new Float64Array(c.length);
  const t = k / 8;
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const pw = w / 3, ph = h / 3;
  for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) {
    const cx = (i + 0.5) * pw, cy = (j + 0.5) * ph;
    const dx = (cx - w / 2) * (0.25 + rnd() * 0.5) * t * 1.6, dy = (cy - h / 2) * (0.25 + rnd() * 0.5) * t * 1.6 - t * t * 4 * s;
    const keep = Math.max(0, 1 - Math.pow(t, 1.4) * (0.85 + rnd() * 0.4));
    const hw = (pw / 2) * keep + 0.01, hh = (ph / 2) * keep + 0.01;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const sx = cx + ((x - cx - dx) * (pw / 2)) / hw, sy = cy + ((y - cy - dy) * (ph / 2)) / hh;
      if (Math.abs(x - cx - dx) > hw || Math.abs(y - cy - dy) > hh) continue;
      const xi = Math.min(w - 1, Math.max(0, Math.round(sx))), yi = Math.min(h - 1, Math.max(0, Math.round(sy)));
      const si = (yi * w + xi) * 4, o = (y * w + x) * 4;
      const burn = 1 - 0.75 * t;
      out[o] = c[si] * burn + 40 * t; out[o + 1] = c[si + 1] * burn * (1 - 0.3 * t); out[o + 2] = c[si + 2] * burn * (1 - 0.5 * t);
      out[o + 3] = c[si + 3];
    }
  }
  return out;
}

interface Img { w: number; h: number; rgba: Uint8Array }
const pictures = new Map<string, Img>();
function picture(name: string): Img {
  let p = pictures.get(name);
  if (!p) {
    p = readPng(readFileSync(join(DIR, name)));
    pictures.set(name, p);
  }
  return p;
}

/** Area-average scaling of a part of a picture (premultiplied alpha), to w x h RGBA. */
function scaled(img: Img, crop: [number, number, number, number], w: number, h: number): Float64Array {
  const [cx, cy, cw, ch] = crop;
  const out = new Float64Array(w * h * 4);
  const sx = cw / w, sy = ch / h;
  for (let y = 0; y < h; y++) {
    const y0 = cy + y * sy, y1 = y0 + sy;
    for (let x = 0; x < w; x++) {
      const x0 = cx + x * sx, x1 = x0 + sx;
      let r = 0, g = 0, b = 0, a = 0, area = 0;
      for (let py = Math.floor(y0); py < Math.ceil(y1); py++) {
        const wy = Math.min(y1, py + 1) - Math.max(y0, py);
        for (let px = Math.floor(x0); px < Math.ceil(x1); px++) {
          const wx = Math.min(x1, px + 1) - Math.max(x0, px);
          const k = wx * wy;
          const o = (py * img.w + px) * 4;
          const al = img.rgba[o + 3] / 255;
          r += img.rgba[o] * al * k; g += img.rgba[o + 1] * al * k; b += img.rgba[o + 2] * al * k; a += al * k; area += k;
        }
      }
      const o = (y * w + x) * 4;
      out[o] = a ? r / a : 0; out[o + 1] = a ? g / a : 0; out[o + 2] = a ? b / a : 0; out[o + 3] = area ? a / area : 0;
    }
  }
  return out;
}

/** The opaque bounds of a picture (its whole extent when nothing is see-through). */
function bounds(img: Img): [number, number, number, number] {
  let x0 = img.w, y0 = img.h, x1 = -1, y1 = -1;
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
    if (img.rgba[(y * img.w + x) * 4 + 3] > 16) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  }
  return x1 < 0 ? [0, 0, img.w, img.h] : [x0, y0, x1 - x0 + 1, y1 - y0 + 1];
}

interface Built { w: number; h: number; hx: number; hy: number; px: Uint8Array }
const frames: Built[] = [];
const seqs: Record<string, [number, number, number][][]> = {};
const HD = 3;
mkdirSync('tools/hd/cache/cels-own', { recursive: true });
mkdirSync('tools/hd/cache/cels-own-tc', { recursive: true });
const pal = gamePalette();
const players = playerIndices();
const nearestAll = [nearestOf(pal, Array.from({ length: 255 }, (_, i) => i + 1))];
for (const [name, specs] of Object.entries(SEQS)) {
  if (specs.some((f) => !existsSync(join(DIR, f.src)))) { console.warn(`skipped ${name}: a source is missing`); continue; }
  seqs[name] = specs.map((f) => {
    const px = build(f, 1);
    frames.push({ w: f.w, h: f.h, hx: f.hx, hy: f.hy, px });
    const hd = { ...f, w: f.w * HD, h: f.h * HD };
    const c = colours(hd, HD);
    // in indices, by error diffusion (the solid pixels)
    const rgba = new Uint8Array(c.length);
    for (let i = 0; i < c.length; i++) rgba[i] = Math.max(0, Math.min(255, Math.round(i % 4 === 3 ? c[i] * 255 : c[i])));
    const idx = new Uint8Array(hd.w * hd.h);
    diffuse(rgba, hd.w, hd.h, nearestAll, (o) => (c[o * 4 + 3] < 0.5 ? -1 : 0), pal, idx);
    writeFileSync(`tools/hd/cache/cels-own/${frames.length - 1}.bin`, idx);
    // in true colour: a pixel whose index is a player colour's takes each player's colour, as in the indices
    writeFileSync(`tools/hd/cache/cels-own-tc/${frames.length - 1}.bin`, encodeTc(rgba, (o) => players.has(lut[((rgba[o * 4] >> 3) << 10) | ((rgba[o * 4 + 1] >> 3) << 5) | (rgba[o * 4 + 2] >> 3)])));
    return [[frames.length - 1, 0, 0]];
  });
}

/** A frame's palette indices at `s` times its size (`f.w`, `f.h` already the size wanted). */
function build(f: FrameSpec, s: number): Uint8Array {
    const c = colours(f, s);
    const px = new Uint8Array(f.w * f.h);
    for (let i = 0; i < f.w * f.h; i++) {
      if (c[i * 4 + 3] < 0.5) continue;
      const r = Math.min(255, Math.round(c[i * 4])), g = Math.min(255, Math.round(c[i * 4 + 1])), b = Math.min(255, Math.round(c[i * 4 + 2]));
      px[i] = lut[((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3)] || 1;
    }
    return px;
}

/** A frame's colours (RGB 0..255, alpha 0..1) at `s` times its size. */
function colours(f: FrameSpec, s: number): Float64Array {
    const img = picture(f.src);
    let c = scaled(img, f.crop ?? bounds(img), f.w, f.h);
    if (f.tint) for (let i = 0; i < f.w * f.h; i++) for (let k = 0; k < 3; k++) c[i * 4 + k] = Math.min(255, c[i * 4 + k] * f.tint[k]);
    if (f.bevel) bevel(c, f.w, f.h, s);
    if (f.saturate) for (let i = 0; i < f.w * f.h; i++) {
      const o = i * 4, l = 0.3 * c[o] + 0.59 * c[o + 1] + 0.11 * c[o + 2];
      for (let k = 0; k < 3; k++) c[o + k] = Math.max(0, Math.min(255, l + (c[o + k] - l) * f.saturate));
    }
    if (f.crumble) c = crumble(c, f.w, f.h, f.crumble, s);
    if (f.flipX || f.flipY) {
      const m = new Float64Array(c.length);
      for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
        const sx = f.flipX ? f.w - 1 - x : x, sy = f.flipY ? f.h - 1 - y : y;
        m.set(c.subarray((sy * f.w + sx) * 4, (sy * f.w + sx) * 4 + 4), (y * f.w + x) * 4);
      }
      c = m;
    }
    return c;
}
const { placements, pages } = packRects(frames.map((f, id) => ({ id, w: f.w, h: f.h })), PAGE, PAGE, 1);
if (pages > 1) throw new Error('Boom Buds sprites need more than one page');
const page = new Uint8Array(PAGE * PAGE);
const table: number[][] = frames.map(() => [0, 0, 0, 0, 0, 0, 0]);
for (const p of placements) {
  const f = frames[p.id];
  for (let y = 0; y < f.h; y++) page.set(f.px.subarray(y * f.w, (y + 1) * f.w), (p.y + y) * PAGE + p.x);
  // [page, x, y, w, h, hotX, hotY]: page 0 here, the loader moves it after the original's pages
  table[p.id] = [0, p.x, p.y, f.w, f.h, f.hx, f.hy];
}
writeFileSync('public/data/sprites/boombuds.bin.gz', gzipSync(page, { level: 9 }));
writeFileSync('public/data/sprites/boombuds.json', JSON.stringify({ frames: table, seqs, screens: existsSync('public/data/screens/FIELD11.bin.gz') ? { FIELD11: { w: 640, h: 480, ownPalette: false } } : {} }));
console.log(`${frames.length} frames in ${Object.keys(seqs).length} sequences: public/data/sprites/boombuds.*`);
