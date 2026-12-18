// HD pipeline: dust. Where a figure crumbles into dust, ash or specks (a bomber's death, a tile bursting), the
// original's loose pixels are grains: blurred into the reference with the rest (soft.ts), the model drew a dissolving
// body as a blurred smudge with holes, its grains as blotches. In these jobs the loose pixels are given as grains
// instead, already crisp, round and smoothly shaded, a few for each pixel and off the pixel grid, which the model
// keeps as they are; only the solid parts (a head, eyes, a body still whole) are blurred as everywhere else.
import { SCALE } from './lib.ts';

/**
 * The jobs with dust (tools/hd/plan.ts gives their reference grains, prompts.ts their prompt a line on them), and how
 * their dust is found (dustOf): `open`, 1 where the figure among it is thin (a frame of rods); `all`, where a figure
 * crumbles away whole (a frame mostly dust is dust throughout, the denser patches of it too, which blurred were a
 * smudge again); `ash`, where the ash is grey and what stays whole among it is coloured (a red devil's horns,
 * fork and boots), every black, grey or white pixel of a frame with dust is a grain; `specks`, where specks of a colour (not black, grey or white) lie on the solid part too (green
 * flecks on a white frame, which blurred into it tinted it), those specks are grains as well; `colours`, where all
 * that stays whole is white, grey or black (a white frame among the green body blown off it), every pixel of a colour
 * is a grain, the dense clouds of them too (blurred, they were green smudges); `earth`, where what
 * flies is earth (brown crumbs), every brown pixel is a grain, also in clumps over the figure (blurred, they mottled
 * a green helmet); `shards`, where flat shards fly among the dust (black wedges, white splinters): a loose
 * patch of SHARD pixels or more mostly of one colour is a shard, drawn as it is (as grains it was a cluster).
 */
export interface DustOf { open?: number; all?: boolean; ash?: boolean; specks?: boolean; colours?: boolean; earth?: boolean; shards?: boolean }
export const DUST: Record<string, DustOf> = {
  'bomber-death-0': {}, 'bomber-death-1': { open: 1, colours: true }, 'bomber-death-2': { open: 1, colours: true },
  'bomber-death-7': { shards: true },
  'bomber-death-13': { all: true }, 'bomber-death-14': { all: true }, 'bomber-death-17': { all: true }, 'bomber-death-18': { all: true },
  'bomber-death-19': { all: true }, 'bomber-death-24': {}, 'bomber-death-47': { all: true }, 'bomber-death-48': { ash: true, shards: true }, 'bomber-death-49': {},
  'bomber-death-52': {}, 'bomber-death-53': {},
  'bomber-head-4': { earth: true },
};

/**
 * The dust of a frame: its drawn pixels but the solid part, the pixels whose 5 x 5 neighbourhood is all drawn, grown
 * back by two pixels (an opening), in patches of MIN_SOLID pixels or more, then grown by GROW pixels over drawn ones
 * (a finger, an antenna, the rim of a head). A frame with less than DUST_MIN of its pixels dust has none (a figure
 * still whole, its thin parts not dust); with `all`, one with ALL_MIN or more is dust throughout. 1 dust, 0 not.
 */
const MIN_SOLID = 20, GROW = 2, DUST_MIN = 0.15, ALL_MIN = 0.35;
/** a speck: a pixel with at most SPECK_LIKE pixels of its 5 x 5 neighbourhood within SPECK_NEAR of its colour (RGB) */
const SPECK_LIKE = 2, SPECK_NEAR = 90;
/** a shard: a loose patch of SHARD pixels or more, each 8-connected to one within SPECK_NEAR of its colour, SHARD_ONE of
 *  them within SPECK_NEAR of the patch's middle colour */
const SHARD = 6, SHARD_ONE = 0.75;
export function dustOf(f: { w: number; h: number; px: Uint8Array }, how: DustOf = {}, pal?: ArrayLike<number>): Uint8Array {
  const OPEN = how.open ?? 2;
  const { w, h } = f, on = (i: number) => !!f.px[i];
  const at = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && on(y * w + x);
  const open = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let all = true;
    for (let b = -OPEN; b <= OPEN && all; b++) for (let a = -OPEN; a <= OPEN && all; a++) all = at(x + a, y + b);
    if (all) for (let b = -OPEN; b <= OPEN; b++) for (let a = -OPEN; a <= OPEN; a++) open[(y + b) * w + x + a] = 1;
  }
  const seen = new Uint8Array(w * h), keep = new Uint8Array(w * h);
  for (let s = 0; s < w * h; s++) {
    if (!open[s] || seen[s]) continue;
    const patch = [s];
    seen[s] = 1;
    for (let i = 0; i < patch.length; i++) {
      const p = patch[i], x = p % w, y = (p / w) | 0;
      for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const u = x + a, v = y + b, k = v * w + u;
        if (u >= 0 && v >= 0 && u < w && v < h && open[k] && !seen[k]) (seen[k] = 1), patch.push(k);
      }
    }
    if (patch.length >= MIN_SOLID) for (const p of patch) keep[p] = 1;
  }
  const dust = new Uint8Array(w * h);
  let drawn = 0, loose = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!on(y * w + x)) continue;
    drawn++;
    let near = false;
    for (let b = -GROW; b <= GROW && !near; b++) for (let a = -GROW; a <= GROW && !near; a++) {
      const u = x + a, v = y + b;
      near = u >= 0 && v >= 0 && u < w && v < h && !!keep[v * w + u];
    }
    if (!near) (dust[y * w + x] = 1), loose++;
  }
  // a frame with too little dust has none, whatever is added to it below
  if (loose < DUST_MIN * drawn) return new Uint8Array(w * h);
  if (how.all && loose >= ALL_MIN * drawn) return Uint8Array.from(f.px, (v) => (v ? 1 : 0));
  if (how.ash && pal) for (let i = 0; i < w * h; i++) if (f.px[i] && !colourful(pal, f.px[i])) dust[i] = 1;
  if (how.colours && pal) for (let i = 0; i < w * h; i++) if (f.px[i] && colourful(pal, f.px[i])) dust[i] = 1;
  if (how.earth && pal) for (let i = 0; i < w * h; i++) if (f.px[i] && brown(pal, f.px[i])) dust[i] = 1;
  if (how.specks && pal) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = f.px[y * w + x];
    if (!v || dust[y * w + x] || !colourful(pal, v)) continue;
    let like = 0;
    for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) {
      const u = x + a, t = y + b, q = u >= 0 && t >= 0 && u < w && t < h ? f.px[t * w + u] : 0;
      if ((a || b) && q && Math.hypot(pal[q * 3] - pal[v * 3], pal[q * 3 + 1] - pal[v * 3 + 1], pal[q * 3 + 2] - pal[v * 3 + 2]) < SPECK_NEAR) like++;
    }
    if (like <= SPECK_LIKE) dust[y * w + x] = 1;
  }
  if (how.shards && pal) {
    const near = (a: number, b: number) => Math.hypot(pal[a * 3] - pal[b * 3], pal[a * 3 + 1] - pal[b * 3 + 1], pal[a * 3 + 2] - pal[b * 3 + 2]) < SPECK_NEAR;
    const done = new Uint8Array(w * h);
    for (let s = 0; s < w * h; s++) {
      // with ash, a black, grey or white patch is ash, not a shard
      if (!dust[s] || done[s] || (how.ash && !colourful(pal, f.px[s]))) continue;
      const patch = [s];
      done[s] = 1;
      for (let i = 0; i < patch.length; i++) {
        const p = patch[i], x = p % w, y = (p / w) | 0;
        for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
          const u = x + a, v = y + b, k = v * w + u;
          if (u >= 0 && v >= 0 && u < w && v < h && dust[k] && !done[k] && near(f.px[k], f.px[p]) && !(how.ash && !colourful(pal, f.px[k]))) (done[k] = 1), patch.push(k);
        }
      }
      if (patch.length < SHARD) continue;
      const mid = [0, 1, 2].map((c) => patch.map((p) => pal[f.px[p] * 3 + c]).sort((a, b) => a - b)[patch.length >> 1]);
      const one = patch.filter((p) => Math.hypot(...[0, 1, 2].map((c) => pal[f.px[p] * 3 + c] - mid[c])) < SPECK_NEAR).length;
      if (one >= SHARD_ONE * patch.length) for (const p of patch) dust[p] = 0;
    }
  }
  return dust;
}

/** a colour, not black, grey or white (dark or grey specks on a figure are its shading, not dust) */
function colourful(pal: ArrayLike<number>, v: number): boolean {
  const r = pal[v * 3], g = pal[v * 3 + 1], b = pal[v * 3 + 2], max = Math.max(r, g, b), min = Math.min(r, g, b);
  return max >= 60 && max - min >= Math.max(60, 0.4 * max);
}

/** a brown: an orange hue, dull and not light */
function brown(pal: ArrayLike<number>, v: number): boolean {
  const r = pal[v * 3], g = pal[v * 3 + 1], b = pal[v * 3 + 2], max = Math.max(r, g, b), min = Math.min(r, g, b);
  if (max < 40 || max > 210 || max - min < 0.25 * max || max !== r) return false;
  const hue = (60 * (g - b)) / (max - min);
  return hue >= 15 && hue <= 55;
}

/** a number in [0, 1) from four integers, the same every run */
function hash(a: number, b: number, c: number, d: number): number {
  let h = (Math.imul(a, 374761393) + Math.imul(b, 668265263) + Math.imul(c, 1274126177) + Math.imul(d, 2246822519)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** grains per dust pixel, their radius (SCALE-times pixels) and how far off the pixel's centre (in original pixels) */
const GRAINS = 3, R0 = 1.0, R1 = 1.6, JITTER = 0.9;

/**
 * Draws the dust pixels of a w x h picture (`colour(i)`: RGB of pixel i, or undefined where it is not dust) as grains
 * over `out`, an opaque RGBA picture SCALE times the size: each a round grain, anti-aliased, lit from the top left.
 */
export function drawGrains(out: Uint8Array, w: number, h: number, colour: (i: number) => readonly number[] | undefined, seed = 0): void {
  const W = w * SCALE, H = h * SCALE;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = colour(y * w + x);
    if (!c) continue;
    for (let g = 0; g < GRAINS; g++) {
      const cx = (x + 0.5 + (hash(seed, x, y, g * 3) - 0.5) * JITTER) * SCALE, cy = (y + 0.5 + (hash(seed, x, y, g * 3 + 1) - 0.5) * JITTER) * SCALE;
      const r = R0 + hash(seed, x, y, g * 3 + 2) * (R1 - R0);
      for (let Y = Math.floor(cy - r - 1); Y <= Math.ceil(cy + r); Y++) for (let X = Math.floor(cx - r - 1); X <= Math.ceil(cx + r); X++) {
        if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
        const dx = X + 0.5 - cx, dy = Y + 0.5 - cy, d = Math.hypot(dx, dy), a = Math.min(1, Math.max(0, r + 0.5 - d));
        if (!a) continue;
        const lit = 1 + 0.22 * (-(dx + dy) / (Math.SQRT2 * r)) - 0.12 * (d / r) ** 2;
        const o = (Y * W + X) * 4;
        for (let k = 0; k < 3; k++) out[o + k] = Math.round(out[o + k] * (1 - a) + Math.min(255, Math.max(0, c[k] * lit)) * a);
      }
    }
  }
}
