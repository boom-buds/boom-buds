// HD pipeline: the reference the model is given (cache/ref-soft, tools/hd/plan.ts). The original enlarged SCALE
// times and blurred, so that the model draws every edge and detail itself: given the original's pixels it copies them
// block for block (dust, dithering, grain); given them only a little blurred, it traces its dithered shading as flat
// facets and its grain as a maze of specks. Here the colours are blurred within the outline over INNER pixels (a
// smooth shading the model renders as smooth plastic, metal or stone) and the outline itself only over EDGE (the
// shapes, poses and specks stay where they are), over the magenta background. A full-screen picture (no background)
// is blurred over INNER throughout. In a job with dust (dust.ts), its loose pixels are drawn as crisp grains instead.
import { SCALE } from './lib.ts';
import { drawGrains } from './dust.ts';

export const INNER = 3.5, EDGE = 1.6;
/** how far (original pixels) a dust pixel looks for the figure around it, to stay part of it (softRef) */
const COVER = 3;
/** Sheets whose fire the model traced with its speckled outline into a ragged haze: blurred more (FIRE_BLUR) and their
 *  gaps filled (fillGaps), it draws the flames itself; given the gaps, it drew them as holes. */
export const FIRE = new Set(['bomber-death-5', 'bomber-death-6']);
export const FIRE_BLUR: [number, number] = [5, 3];

/** a separable Gaussian blur of a w x h plane (edges clamped) */
function blur(a: Float32Array, w: number, h: number, s: number): Float32Array {
  const r = Math.ceil(s * 3), k = new Float32Array(2 * r + 1);
  let t = 0;
  for (let i = -r; i <= r; i++) t += k[i + r] = Math.exp(-(i * i) / (2 * s * s));
  for (let i = 0; i < k.length; i++) k[i] /= t;
  const tmp = new Float32Array(w * h), o = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v = 0;
    for (let i = -r; i <= r; i++) v += a[y * w + Math.min(w - 1, Math.max(0, x + i))] * k[i + r];
    tmp[y * w + x] = v;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v = 0;
    for (let i = -r; i <= r; i++) v += tmp[Math.min(h - 1, Math.max(0, y + i)) * w + x] * k[i + r];
    o[y * w + x] = v;
  }
  return o;
}

/**
 * The reference of a w x h original (RGBA; `key`, the background colour of a sheet, or none for a picture), SCALE
 * times its size: its pixels repeated, then blurred as above; `dust` (1 for each of its dust pixels, dust.ts) left
 * out of the blur and drawn over it as grains. A dust pixel lying on the figure (solid pixels on three of its four
 * sides within COVER pixels) stays part of it, in the colours around it. Opaque RGBA.
 */
export function softRef(rgba: Uint8Array, w: number, h: number, key?: readonly number[], inner = INNER, edge = EDGE, dust?: Uint8Array): Uint8Array {
  const W = w * SCALE, H = h * SCALE;
  const isKey = (p: number) => !!key && rgba[p * 4] === key[0] && rgba[p * 4 + 1] === key[1] && rgba[p * 4 + 2] === key[2];
  const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && !isKey(y * w + x) && !dust?.[y * w + x];
  const covered = new Uint8Array(w * h);
  if (dust) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!dust[y * w + x]) continue;
    let sides = 0;
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      let hit = false;
      for (let d = 1; d <= COVER && !hit; d++) hit = solid(x + a * d, y + b * d);
      sides += +hit;
    }
    covered[y * w + x] = +(sides >= 3);
  }
  // M: the figure; P: the pixels whose colours are blurred (the figure but the dust over it)
  const M = new Float32Array(W * H), P = new Float32Array(W * H), ch = [0, 1, 2].map(() => new Float32Array(W * H));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const p = ((y / SCALE) | 0) * w + ((x / SCALE) | 0), o = y * W + x;
    const bg = isKey(p) || (!!dust?.[p] && !covered[p]), col = !bg && !dust?.[p];
    M[o] = bg ? 0 : 1;
    P[o] = col ? 1 : 0;
    for (let c = 0; c < 3; c++) ch[c][o] = col ? rgba[p * 4 + c] : 0;
  }
  const Mi = blur(P, W, H, inner), Ci = ch.map((c) => blur(c, W, H, inner));
  const A = key ? blur(M, W, H, edge) : M, Pn = key ? blur(P, W, H, edge) : P, Cn = key ? ch.map((c) => blur(c, W, H, edge)) : Ci;
  const out = new Uint8Array(W * H * 4);
  for (let o = 0; o < W * H; o++) {
    const a = A[o];
    // where the outline is thin (an antenna, a speck), the wide blur has little of it: the narrow one's colours
    const wide = Mi[o] > 0.35;
    for (let c = 0; c < 3; c++) {
      const col = wide ? Ci[c][o] / Mi[o] : Pn[o] > 0.01 ? Cn[c][o] / Pn[o] : 0;
      out[o * 4 + c] = Math.round(Math.min(255, Math.max(0, a * col + (1 - a) * (key ? key[c] : 0))));
    }
    out[o * 4 + 3] = 255;
  }
  if (dust) drawGrains(out, w, h, (i) => (dust[i] ? [rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]] : undefined));
  return out;
}

/**
 * Fills the gaps of a sheet (RGBA, `key` its background): a background pixel with the figure on three of its four
 * sides within `reach` pixels takes the mean colour of the figure's pixels around it. Returns a copy.
 */
export function fillGaps(rgba: Uint8Array, w: number, h: number, key: readonly number[], reach = 3): Uint8Array {
  const out = rgba.slice();
  const bg = (x: number, y: number) => rgba[(y * w + x) * 4] === key[0] && rgba[(y * w + x) * 4 + 1] === key[1] && rgba[(y * w + x) * 4 + 2] === key[2];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!bg(x, y)) continue;
    let sides = 0;
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      let hit = false;
      for (let d = 1; d <= reach && !hit; d++) {
        const u = x + a * d, v = y + b * d;
        hit = u >= 0 && v >= 0 && u < w && v < h && !bg(u, v);
      }
      sides += +hit;
    }
    if (sides < 3) continue;
    const sum = [0, 0, 0];
    let n = 0;
    for (let v = Math.max(0, y - reach); v <= Math.min(h - 1, y + reach); v++) for (let u = Math.max(0, x - reach); u <= Math.min(w - 1, x + reach); u++) {
      if (bg(u, v)) continue;
      for (let c = 0; c < 3; c++) sum[c] += rgba[(v * w + u) * 4 + c];
      n++;
    }
    for (let c = 0; c < 3; c++) out[(y * w + x) * 4 + c] = Math.round(sum[c] / n);
  }
  return out;
}
