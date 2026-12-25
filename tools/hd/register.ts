// HD pipeline, step 3: from each job's generated picture (its latest take, or the one tools/hd/work/pick.json
// names; never one tools/hd/work/reject.json turns down), the HD frames, checked against the original and turned into the game palette.
//
// For every cel of a sheet: the generated picture is brought to the sheet's HD size, the magenta background keyed
// out, and the cel moved by up to 8 pixels each way to where its outline best covers the original's (the model may
// shift things a little); the overlap of the two outlines (IoU) and how far the colours are from the original's
// (the HD cel shrunk back to 1x) decide whether it is kept. A kept cel is cut to the original frame's box at 3x: its
// outline is the generated one inside the original's (grown by 3 pixels), and wherever the original has a pixel and
// the generated picture none, the original's (smoothly enlarged) fills in; a dropped cel is the original smoothly
// enlarged throughout. The colours are pulled back towards the original's, broadly (correct()), so the hues stay the
// original's and the detail the model's; the edges keep the generated picture's soft outline, in the object's own
// colours (bleedEdges). Each pixel is the player's colour when it is over one of the original's player-colour pixels,
// or has the colour of one with one beside it. Then two versions: in true colour (the colours as they are, the
// player's pixels marked, so the game gives them each player's colour), and in palette indices by error diffusion
// (the player's pixels one of the player-colour indices, the others any other one). Fields are enlarged to 3x and corrected the same way, the score box at the top left as it is.
//
// Writes tools/hd/cache/cels/<frame>.bin (indices, 3x the frame's size), cels-tc/<frame>.bin (true colour,
// colour.ts encodeTc), screens/<name>.bin (indices), screens-tc/<name>.png, qa/<job>.png (original | 256 colours |
// true colour, side by side) and qa/report.json.
//
//   node tools/hd/register.ts [--only <job id prefix, or ids with commas>] [--gen <dir> --out <dir>]
// --gen, --out: the takes of another folder (a trial's, from batch.ts --out), everything written under --out (the
// cache's cels and report untouched)
import { existsSync, readFileSync, writeFileSync, unlinkSync, openSync, closeSync, renameSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { SCALE as S, CACHE, WORK, ensureDir, jobs, manifest, frame, gamePalette, playerIndices, screen, type Job } from './lib.ts';
import { keyOut, type Rgba } from '../lib/cutout.ts';
import { nearestOf, diffuse, bleedEdges, encodeTc } from './colour.ts';
import { readPng, writeRgbaPng } from '../lib/png.ts';
import { takes } from './takes.ts';
import { gridScore, GRID_MAX, LINES } from './grid.ts';
import { fringed, isFringe, magenta, unfringe } from './fringe.ts';
import { RECOLOURED } from './prompts.ts';
import { flameFrames, flameCel, flamePlayer, hdBox, ARMS } from './flames.ts';

const argOf = (name: string) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : undefined);
const only = argOf('--only');
const onlyIds = only?.includes(',') ? new Set(only.split(',')) : undefined;
const wanted = (id: string) => !only || (onlyIds ? onlyIds.has(id) : id.startsWith(only));
const OUT = argOf('--out') ?? CACHE;
const m = manifest();
const FLAMES = flameFrames(m);
const pal = gamePalette();
const players = playerIndices();
const GEN = argOf('--gen') ?? join(WORK, 'gen');
const CELS = ensureDir(join(OUT, 'cels'));
const CELS_TC = ensureDir(join(OUT, 'cels-tc'));
/** frames the HD artwork draws in several versions (the blast's centre by its arms: <frame>-<arms>.bin) */
const CELS_VAR = ensureDir(join(OUT, 'cels-var'));
const CELS_VAR_TC = ensureDir(join(OUT, 'cels-var-tc'));
const SCR = ensureDir(join(OUT, 'screens'));
const SCR_TC = ensureDir(join(OUT, 'screens-tc'));
const QA = ensureDir(join(OUT, 'qa'));
const json = (name: string) => (OUT === CACHE && existsSync(join(WORK, name)) ? JSON.parse(readFileSync(join(WORK, name), 'utf8')) : {});
/** the take a job uses ({ "<job>": n }), or, for some of its cels, the take each one comes from, chosen by eye
 *  ({ "<job>": { "take": n, "cels": { "<frame>": n } } }); a cel so chosen must still pass the checks */
const pick: Record<string, number | { take?: number; cels?: Record<string, number> }> = json('pick.json');
const pickedTake = (id: string): number | undefined => { const v = pick[id]; return typeof v === 'number' ? v : v?.take; };
const pickedCel = (id: string, frame: number): number | undefined => { const v = pick[id]; return typeof v === 'object' ? v.cels?.[frame] : undefined; };
/** takes turned down by eye though they pass the checks (a bomber seen from behind drawn with a face, say) */
const reject: Record<string, number[]> = json('reject.json');
const reportPath = join(QA, 'report.json');
/** the jobs this run has registered: saveReport() writes them into the report as it is on disk, so that several
 *  runs on different jobs (--only) can go side by side */
const mine = new Set<string>();
function saveReport(): void {
  const lock = reportPath + '.lock';
  for (let i = 0; ; i++) {
    try { closeSync(openSync(lock, 'wx')); break; } catch (e) {
      if (i > 600) throw new Error(`${lock} held for a minute: remove it if no other register.ts runs`);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    }
  }
  try {
    const now = existsSync(reportPath) ? JSON.parse(readFileSync(reportPath, 'utf8')) : {};
    for (const id of mine) now[id] = report[id];
    writeFileSync(reportPath + '.tmp', JSON.stringify(now, null, 1));
    renameSync(reportPath + '.tmp', reportPath);
  } finally { unlinkSync(lock); }
}
const report: Record<string, { cels: { frame: number; iou: number; tol?: number; core?: number; from?: string; diff: number; filled?: number; grid?: number; rawGrid?: number; cut?: number; dx: number; dy: number; scale?: number; kept: boolean }[]; take: string }> = existsSync(reportPath) ? JSON.parse(readFileSync(reportPath, 'utf8')) : {};

/** keep a cel when its outline covers the original's this well, its colours are this close (0..255), and the
 *  original had to fill in no more than this much of it */
const MIN_IOU = 0.78, MAX_DIFF = 60, MAX_FILLED = 0.04;
// (and a cel must be drawn anew, not the original's blocks copied: grid.ts)
/** a cel takes the generated picture up to REACH pixels (2 original ones) out of the original's outline, fading out over FADE more */
const REACH = 2 * S, FADE = 3;
/** a speck the model drew (a patch of the take's outline of at most SPECK_AREA pixels: dust, sparks, flying chips) is
 *  kept whole when some of it lies within SPECK_REACH of the original's outline, and dropped whole otherwise: cut to
 *  the original's outline, specks the model put a little elsewhere came out as square crumbs */
const SPECK_AREA = 12 * 12, SPECK_REACH = 3 * S;
/** specks of at most TINY pixels (an original pixel or two: a dot that has no shape to redraw, which lands on the
 *  grid wherever the original's did) are left out of the grid check */
const TINY = 2 * S * 2 * S;

/** Each pixel's distance (chamfer 3-4, in pixels) to the nearest set one of `m`, up to `max`. */
function distanceTo(m: Uint8Array, w: number, h: number, max: number): Float32Array {
  const big = (max + 2) * 3;
  const d = new Float32Array(w * h).fill(big);
  for (let i = 0; i < w * h; i++) if (m[i]) d[i] = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (x > 0) d[i] = Math.min(d[i], d[i - 1] + 3);
    if (y > 0) {
      d[i] = Math.min(d[i], d[i - w] + 3);
      if (x > 0) d[i] = Math.min(d[i], d[i - w - 1] + 4);
      if (x < w - 1) d[i] = Math.min(d[i], d[i - w + 1] + 4);
    }
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const i = y * w + x;
    if (x < w - 1) d[i] = Math.min(d[i], d[i + 1] + 3);
    if (y < h - 1) {
      d[i] = Math.min(d[i], d[i + w] + 3);
      if (x < w - 1) d[i] = Math.min(d[i], d[i + w + 1] + 4);
      if (x > 0) d[i] = Math.min(d[i], d[i + w - 1] + 4);
    }
  }
  for (let i = 0; i < w * h; i++) d[i] /= 3;
  return d;
}
/**
 * The holes of a cel (clear patches not reaching its sides: the burning pit's ring), their edges rounded: the model
 * drew them in the stair steps of the original's hole. Within a few pixels of one, the alpha is blurred and sharpened
 * again, so that its outline runs smoothly; a pixel it covers more takes its colour from beside it (bleedEdges).
 */
function roundHoles(hd: Uint8Array, w: number, h: number): void {
  const clear = new Uint8Array(w * h), hole = new Uint8Array(w * h);
  for (let o = 0; o < w * h; o++) clear[o] = hd[o * 4 + 3] < 128 ? 1 : 0;
  const seen = new Uint8Array(w * h);
  for (let s0 = 0; s0 < w * h; s0++) {
    if (!clear[s0] || seen[s0]) continue;
    const patch = [s0];
    seen[s0] = 1;
    let edge = false;
    for (let i = 0; i < patch.length; i++) {
      const q = patch[i], x = q % w, y = (q / w) | 0;
      if (!x || !y || x === w - 1 || y === h - 1) edge = true;
      for (const n of [q - 1, q + 1, q - w, q + w]) if (n >= 0 && n < w * h && Math.abs((n % w) - x) <= 1 && clear[n] && !seen[n]) (seen[n] = 1), patch.push(n);
    }
    if (!edge) for (const q of patch) hole[q] = 1;
  }
  const near = distanceTo(hole, w, h, 8);
  // the alpha blurred (a box of 7, three times over: about a Gaussian of 3.5 pixels)
  let a = new Float32Array(w * h), b = new Float32Array(w * h);
  for (let o = 0; o < w * h; o++) a[o] = hd[o * 4 + 3] / 255;
  const R = 3;
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let t = 0, n = 0; for (let k = -R; k <= R; k++) { const X = x + k; if (X >= 0 && X < w) (t += a[y * w + X]), n++; } b[y * w + x] = t / n; }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let t = 0, n = 0; for (let k = -R; k <= R; k++) { const Y = y + k; if (Y >= 0 && Y < h) (t += b[Y * w + x]), n++; } a[y * w + x] = t / n; }
  }
  const old = hd.slice();
  for (let o = 0; o < w * h; o++) {
    if (near[o] > 6) continue;
    const v = Math.max(0, Math.min(1, (a[o] - 0.5) * 2.5 + 0.5)), k = Math.min(1, (6 - near[o]) / 3);
    const na = Math.round((old[o * 4 + 3] / 255) * (1 - k) * 255 + v * k * 255);
    if (na > old[o * 4 + 3] && old[o * 4 + 3] < 250) {
      // covered more: the colour of the nearest solid pixel (within 6), or else left as it was
      const x = o % w, y = (o / w) | 0;
      let best = -1, bd = 99;
      for (let v2 = -6; v2 <= 6; v2++) for (let u = -6; u <= 6; u++) {
        const X = x + u, Y = y + v2, d = u * u + v2 * v2;
        if (X < 0 || Y < 0 || X >= w || Y >= h || d >= bd || old[(Y * w + X) * 4 + 3] < 250) continue;
        (best = Y * w + X), (bd = d);
      }
      if (best < 0) continue;
      hd.set(old.subarray(best * 4, best * 4 + 3), o * 4);
    }
    hd[o * 4 + 3] = na;
  }
}
/** A frame's outline at S times its size (fw by fh), rounded: its mask softened ([1 2 1]) and smoothly enlarged, set
 *  where at least half covered, so that its stair steps become curves and slants. */
function roundOutline(f: { w: number; h: number; px: Uint8Array }, fw: number, fh: number): Uint8Array {
  const on = (x: number, y: number) => (x >= 0 && y >= 0 && x < f.w && y < f.h && f.px[y * f.w + x] ? 1 : 0);
  const soft = new Float32Array(f.w * f.h);
  for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
    let s = 0;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) s += on(x + a, y + b) * (2 - Math.abs(a)) * (2 - Math.abs(b));
    soft[y * f.w + x] = s / 16;
  }
  const at = (x: number, y: number) => soft[Math.min(f.h - 1, Math.max(0, y)) * f.w + Math.min(f.w - 1, Math.max(0, x))];
  const m = new Uint8Array(fw * fh);
  for (let y = 0; y < fh; y++) for (let x = 0; x < fw; x++) {
    const u = (x + 0.5) / S - 0.5, v = (y + 0.5) / S - 0.5, x0 = Math.floor(u), y0 = Math.floor(v), a = u - x0, b = v - y0;
    const s = (at(x0, y0) * (1 - a) + at(x0 + 1, y0) * a) * (1 - b) + (at(x0, y0 + 1) * (1 - a) + at(x0 + 1, y0 + 1) * a) * b;
    m[y * fw + x] = s >= 0.5 ? 1 : 0;
  }
  return m;
}
/** a cel of specks (dust, sparks, flying bits: most of its pixels on an edge), which no redrawing puts back pixel for
 *  pixel, is kept when its specks and the original's lie within one original pixel of each other, both ways, this well */
/** how far inside the original's outline (original pixels) a hole the model left is filled in */
const DEEP = 2;
const SPARSE = 0.6, MIN_TOL = 0.7, CORE_REACH = 1;
/** a figure among specks passes when its solid part overlaps this well (a debris sheet's glove among a hundred
 *  redrawn chips: 0.74 to 0.76 where the whole cel overlapped 0.1 to 0.2) */
const MIN_CORE = 0.72;

/** a generated pixel this magenta, where the original's is not half as much, is the key left between particles */
const STRAY = 48;
/** an arena tile's original pixel tinted by the magenta it was rendered over (fringe.ts): the colours are not pulled
 *  back towards it, a generated pixel that magenta over it is the key, and where the original fills in, it does so
 *  in its neighbours' colours */
const fringe = (v: number) => isFringe(v, pal);

// ---------------------------------------------------------------------------------------------- palette

const all = Array.from({ length: 255 }, (_, i) => i + 1);
/** a sprite's pixel over a player-colour one of the original takes a player-colour index, any other pixel another one */
const nearestSprite = [nearestOf(pal, all.filter((i) => players.has(i))), nearestOf(pal, all.filter((i) => !players.has(i)))];
const nearestAny = nearestOf(pal, all);

// ---------------------------------------------------------------------------------------------- pictures

function resized(path: string, w: number, h: number): Rgba {
  const tmp = join(tmpdir(), `boombuds-hd-${process.pid}-r.png`);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', path, '-vf', `scale=${w}:${h}:flags=lanczos`, '-pix_fmt', 'rgba', tmp]);
  const img = readPng(readFileSync(tmp));
  unlinkSync(tmp);
  return img;
}

/** the original frame enlarged smoothly (xBR), RGBA, for the holes the model left */
/** The sizes a take's figure may have been drawn at, relative to the original's (tried when it fails as drawn). */
const SCALES = [1.08, 1.16, 1.25, 1.35, 1.45, 0.92];
/** A figure drawn a little larger than the original reaches past its frame's box, where the game cuts it off flat (an
 *  antenna's ball, the soles of the boots): `cut`, how much of the take lies in a CUT_BAND-pixel band outside the box
 *  (within the sheet's gap around the cel) against inside it. Over CUT_MAX, the take is also tried a little smaller
 *  (SHRINK), and the size that passes with the least cut is kept. Not for a cel that fills its box (a tile, a flame). */
const CUT_BAND = 6, CUT_MAX = 0.004, SHRINK = [1.03, 1.06, 1.09, 1.12, 1.15];

/**
 * A copy of a take with only `rect` filled: the take shrunk (scale > 1) or grown about (cx, cy) by 1 / scale,
 * sampled bilinearly with premultiplied alpha.
 */
function scaledAround(im: Rgba, cx: number, cy: number, scale: number, rect: number[]): Rgba {
  const out = new Uint8Array(im.rgba.length);
  const [x0, y0, x1, y1] = [Math.max(0, rect[0]), Math.max(0, rect[1]), Math.min(im.w, rect[2]), Math.min(im.h, rect[3])];
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const u = cx + (x + 0.5 - cx) * scale - 0.5, v = cy + (y + 0.5 - cy) * scale - 0.5;
    const X = Math.floor(u), Y = Math.floor(v), fx = u - X, fy = v - Y;
    const acc = [0, 0, 0, 0];
    for (const [a, b, w] of [[0, 0, (1 - fx) * (1 - fy)], [1, 0, fx * (1 - fy)], [0, 1, (1 - fx) * fy], [1, 1, fx * fy]]) {
      const xx = X + a, yy = Y + b;
      if (xx < 0 || yy < 0 || xx >= im.w || yy >= im.h || !w) continue;
      const q = (yy * im.w + xx) * 4, al = im.rgba[q + 3] * w;
      acc[0] += im.rgba[q] * al; acc[1] += im.rgba[q + 1] * al; acc[2] += im.rgba[q + 2] * al; acc[3] += al;
    }
    const o = (y * im.w + x) * 4;
    if (acc[3] <= 0) continue;
    out[o] = Math.round(acc[0] / acc[3]); out[o + 1] = Math.round(acc[1] / acc[3]); out[o + 2] = Math.round(acc[2] / acc[3]);
    out[o + 3] = Math.round(acc[3]);
  }
  return { w: im.w, h: im.h, rgba: out };
}

function smoothFrame(f: { w: number; h: number; px: Uint8Array }, skip?: (v: number) => boolean): Rgba {
  const tmp = join(tmpdir(), `boombuds-hd-${process.pid}-f.png`), tmp2 = join(tmpdir(), `boombuds-hd-${process.pid}-g.png`);
  const rgba = new Uint8Array(f.w * f.h * 4);
  for (let i = 0; i < f.px.length; i++) if (f.px[i]) rgba.set([pal[f.px[i] * 3], pal[f.px[i] * 3 + 1], pal[f.px[i] * 3 + 2], 255], i * 4);
  // the pixels skip() names (an arena tile's magenta fringe) in the colours of their neighbours (fringe.ts)
  if (skip) unfringe(rgba, f.w, f.h, Uint8Array.from(f.px, (v) => (v && skip(v) ? 1 : 0)), (k) => !!f.px[k]);
  writeRgbaPng(tmp, f.w, f.h, rgba);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', tmp, '-vf', `xbr=${S}`, '-pix_fmt', 'rgba', tmp2]);
  const out = readPng(readFileSync(tmp2));
  unlinkSync(tmp);
  unlinkSync(tmp2);
  return out;
}

/**
 * Frames of flat colour bands with straight edges (the conveyor belts' tiles, their bands shifting frame to frame):
 * the original's pixels enlarged are already their HD look, crisp and exact, and the model, asked to keep them flat,
 * drew them in colours too far off. Taken as they are, without the grid check (their edges lie on it by design).
 */
const FLAT: Record<string, [number, number]> = { 'extras-0': [1429, 1446] };
const isFlat = (id: string, frame: number) => !!FLAT[id] && frame >= FLAT[id][0] && frame <= FLAT[id][1];

/** The original frame's pixels repeated S times, RGBA. */
function blockFrame(f: { w: number; h: number; px: Uint8Array }): Rgba {
  const fw = f.w * S, fh = f.h * S, out = new Uint8Array(fw * fh * 4);
  for (let y = 0; y < fh; y++) for (let x = 0; x < fw; x++) {
    const v = f.px[((y / S) | 0) * f.w + ((x / S) | 0)];
    if (v) out.set([pal[v * 3], pal[v * 3 + 1], pal[v * 3 + 2], 255], (y * fw + x) * 4);
  }
  return { w: fw, h: fh, rgba: out };
}

/**
 * The generated colours pulled back towards the original's, broadly: the difference between the HD cel shrunk to 1x
 * and the original, smoothed over (2 RADIUS + 1) original pixels and enlarged, is taken out (PULL of it), so the
 * model's detail and shading stay but not a drift of hue (a grey slab turned lavender, a white ring turned pink).
 * The original's outline pixels are left out of the difference: they are its anti-aliasing against black (a dark
 * rim the remake rightly has not), and so are those skip() names (an arena tile's magenta fringe).
 */
const PULL = 0.5, RADIUS = 3;
function correct(hd: Uint8Array, fw: number, fh: number, f: { w: number; h: number; px: Uint8Array }, p: Uint8Array = pal, all = false, skip?: (v: number) => boolean): void {
  const d = new Float32Array(f.w * f.h * 3);
  const ok = new Uint8Array(f.w * f.h);
  for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
    const v = f.px[y * f.w + x];
    if (!v && !all) continue;
    if (v && skip?.(v)) continue;
    if (!all && (x === 0 || y === 0 || x === f.w - 1 || y === f.h - 1 || !f.px[y * f.w + x - 1] || !f.px[y * f.w + x + 1] || !f.px[(y - 1) * f.w + x] || !f.px[(y + 1) * f.w + x])) continue;
    const sum = [0, 0, 0];
    let cnt = 0;
    for (let b = 0; b < S; b++) for (let a = 0; a < S; a++) {
      const o = ((y * S + b) * fw + x * S + a) * 4;
      if (hd[o + 3] >= 128) { sum[0] += hd[o]; sum[1] += hd[o + 1]; sum[2] += hd[o + 2]; cnt++; }
    }
    if (!cnt) continue;
    ok[y * f.w + x] = 1;
    for (let c = 0; c < 3; c++) d[(y * f.w + x) * 3 + c] = sum[c] / cnt - p[v * 3 + c];
  }
  // smoothed at 1x (the original's single pixels are dithering, not detail to restore)
  const sm = new Float32Array(f.w * f.h * 3);
  const has = new Uint8Array(f.w * f.h);
  for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
    const t = [0, 0, 0];
    let cnt = 0;
    for (let b = -RADIUS; b <= RADIUS; b++) for (let a = -RADIUS; a <= RADIUS; a++) {
      const X = x + a, Y = y + b;
      if (X < 0 || Y < 0 || X >= f.w || Y >= f.h || !ok[Y * f.w + X]) continue;
      for (let c = 0; c < 3; c++) t[c] += d[(Y * f.w + X) * 3 + c];
      cnt++;
    }
    if (!cnt) continue;
    has[y * f.w + x] = 1;
    for (let c = 0; c < 3; c++) sm[(y * f.w + x) * 3 + c] = t[c] / cnt;
  }
  // bilinear at 3x
  for (let y = 0; y < fh; y++) for (let x = 0; x < fw; x++) {
    const o = (y * fw + x) * 4;
    if (!hd[o + 3]) continue;
    const gx = Math.min(f.w - 1, Math.max(0, (x + 0.5) / S - 0.5)), gy = Math.min(f.h - 1, Math.max(0, (y + 0.5) / S - 0.5));
    const x0 = Math.floor(gx), y0 = Math.floor(gy), x1 = Math.min(f.w - 1, x0 + 1), y1 = Math.min(f.h - 1, y0 + 1);
    const fx = gx - x0, fy = gy - y0;
    for (let c = 0; c < 3; c++) {
      let t = 0, wsum = 0;
      for (const [X, Y, w] of [[x0, y0, (1 - fx) * (1 - fy)], [x1, y0, fx * (1 - fy)], [x0, y1, (1 - fx) * fy], [x1, y1, fx * fy]] as const) {
        if (!has[Y * f.w + X] || w <= 0) continue;
        t += sm[(Y * f.w + X) * 3 + c] * w;
        wsum += w;
      }
      if (wsum > 0) hd[o + c] = Math.max(0, Math.min(255, Math.round(hd[o + c] - PULL * (t / wsum))));
    }
  }
}

/** The takes of a job not turned down, oldest first, as paths. */
const takesOf = (j: Job): string[] => takes(GEN, j.id).filter((f) => !(reject[j.id] ?? []).includes(Number(f.split('.').at(-2)))).map((f) => join(GEN, f));

function takeOf(j: Job): string | null {
  const t = takes(GEN, j.id).filter((f) => !(reject[j.id] ?? []).includes(Number(f.split('.').at(-2))));
  if (!t.length) return null;
  const n = pickedTake(j.id);
  return join(GEN, n !== undefined && t.includes(`${j.id}.${n}.png`) ? `${j.id}.${n}.png` : t[t.length - 1]);
}

// ---------------------------------------------------------------------------------------------- sheets

function sheet(j: Job, take: string | null): void {
  const W = j.w * S, H = j.h * S;
  // no take (all turned down): an empty picture, so that every cel is dropped
  const img: Rgba = take ? keyOut(resized(take, W, H)) : { w: W, h: H, rgba: new Uint8Array(W * H * 4) };
  const qaW = W * 3;
  const qa = new Uint8Array(qaW * H * 4);
  for (let i = 0; i < qaW * H; i++) qa.set([40, 40, 48, 255], i * 4);
  const cels: (typeof report)[string]['cels'] = [];
  let decoded: { path: string; img: Rgba }[] | undefined;
  const others = () => (decoded ??= takesOf(j).filter((t) => t !== take).reverse().map((path) => ({ path, img: keyOut(resized(path, W, H)) })));
  for (const c of j.cels) {
    const f = frame(m, c.frame);
    const [cx, cy, cw, ch] = c.crop;
    const fw = f.w * S, fh = f.h * S;
    // the original's outline at 3x, in the frame's box
    const om = new Uint8Array(fw * fh);
    for (let y = 0; y < fh; y++) for (let x = 0; x < fw; x++) om[y * fw + x] = f.px[((y / S) | 0) * f.w + ((x / S) | 0)] ? 1 : 0;
    const arena = fringed(j.subject);
    const smooth = smoothFrame(f, arena ? fringe : undefined);
    // (an arena's tiles: the outline rounded, which the generated picture is measured from)
    const round = arena ? roundOutline(f, fw, fh) : undefined;
    // a take's cel, checked against the original
    const evaluate = (img: Rgba, reach = 16) => {
      // the generated cel's alpha at a shift (dx, dy): sheet pixel of frame pixel (x, y)
      const at = (x: number, y: number, dx: number, dy: number) => {
        const sx = c.x * S + (x - cx * S) + dx, sy = c.y * S + (y - cy * S) + dy;
        return sx < 0 || sy < 0 || sx >= W || sy >= H ? -1 : sy * W + sx;
      };
      // where the outlines overlap best
      let best = { iou: -1, dx: 0, dy: 0 };
      const x0 = cx * S, y0 = cy * S, x1 = (cx + cw) * S, y1 = (cy + ch) * S;
      // up to 16 pixels (5 original ones) off, as a model may draw a row a little higher or lower: every 4, then every 2
      const coarse = (dx: number, dy: number) => {
        let inter = 0, uni = 0;
        for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) {
          const k = at(x, y, dx, dy);
          const g = k >= 0 && img.rgba[k * 4 + 3] >= 128 ? 1 : 0;
          const o = om[y * fw + x];
          if (g & o) inter++;
          if (g | o) uni++;
        }
        const iou = uni ? inter / uni : 0;
        if (iou > best.iou) best = { iou, dx, dy };
      };
      for (let dy = -reach; dy <= reach; dy += 4) for (let dx = -reach; dx <= reach; dx += 4) coarse(dx, dy);
      const c4 = best;
      for (let dy = c4.dy - 2; dy <= c4.dy + 2; dy += 2) for (let dx = c4.dx - 2; dx <= c4.dx + 2; dx += 2) coarse(dx, dy);
      // refine to the pixel
      for (let dy = best.dy - 1; dy <= best.dy + 1; dy++) for (let dx = best.dx - 1; dx <= best.dx + 1; dx++) {
        let inter = 0, uni = 0;
        for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
          const k = at(x, y, dx, dy);
          const g = k >= 0 && img.rgba[k * 4 + 3] >= 128 ? 1 : 0;
          const o = om[y * fw + x];
          if (g & o) inter++;
          if (g | o) uni++;
        }
        const iou = uni ? inter / uni : 0;
        if (iou > best.iou) best = { iou, dx, dy };
      }
      // specks: how much of each outline lies within one original pixel (S) of the other's
      let edge = 0, opaque = 0;
      for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
        if (!f.px[y * f.w + x]) continue;
        opaque++;
        if (x === 0 || y === 0 || x === f.w - 1 || y === f.h - 1 || !f.px[y * f.w + x - 1] || !f.px[y * f.w + x + 1] || !f.px[(y - 1) * f.w + x] || !f.px[(y + 1) * f.w + x]) edge++;
      }
      // a figure among specks (dust falling from it): its solid part alone, where the original's pixel has 5 of its 8
      // neighbours or more, compared within CORE_REACH original pixels of it (the specks around it no redrawing puts
      // back pixel for pixel, and they would sink the whole cel's overlap)
      let core: number | undefined;
      if (best.iou < MIN_IOU) {
        const solid = new Uint8Array(f.w * f.h);
        let solids = 0;
        for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
          if (!f.px[y * f.w + x]) continue;
          let nb = 0;
          for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
            const u = x + a, v = y + b;
            if ((a || b) && u >= 0 && v >= 0 && u < f.w && v < f.h && f.px[v * f.w + u]) nb++;
          }
          if (nb >= 5) (solid[y * f.w + x] = 1), solids++;
        }
        if (solids >= 40) {
          const near = new Uint8Array(f.w * f.h);
          for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
            if (!solid[y * f.w + x]) continue;
            for (let b = -CORE_REACH; b <= CORE_REACH; b++) for (let a = -CORE_REACH; a <= CORE_REACH; a++) {
              const u = x + a, v = y + b;
              if (u >= 0 && v >= 0 && u < f.w && v < f.h) near[v * f.w + u] = 1;
            }
          }
          let inter = 0, uni = 0;
          for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
            const X = (x / S) | 0, Y = (y / S) | 0;
            if (!near[Y * f.w + X]) continue;
            const k = at(x, y, best.dx, best.dy);
            const g = k >= 0 && img.rgba[k * 4 + 3] >= 128 ? 1 : 0;
            const o = solid[Y * f.w + X];
            if (g & o) inter++;
            if (g | o) uni++;
          }
          core = uni ? inter / uni : 0;
        }
      }
      let tol: number | undefined;
      if (opaque && edge / opaque > SPARSE) {
        const gm = new Uint8Array(fw * fh);
        for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
          const k = at(x, y, best.dx, best.dy);
          gm[y * fw + x] = k >= 0 && img.rgba[k * 4 + 3] >= 128 ? 1 : 0;
        }
        const near = (m: Uint8Array, x: number, y: number) => {
          for (let v = Math.max(0, y - S); v <= Math.min(fh - 1, y + S); v++) for (let u = Math.max(0, x - S); u <= Math.min(fw - 1, x + S); u++) if (m[v * fw + u]) return true;
          return false;
        };
        let g = 0, gIn = 0, o = 0, oIn = 0;
        for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
          if (gm[y * fw + x]) (g++, near(om, x, y) && gIn++);
          if (om[y * fw + x]) (o++, near(gm, x, y) && oIn++);
        }
        tol = g && o ? Math.min(gIn / g, oIn / o) : 0;
      }
      // the HD cel: the generated picture as it is, its colours and its own soft outline, wherever it lies within
      // REACH of the original's outline (fading out over FADE more, so that nothing is cut off square); the
      // original's blocky outline is not imposed, or its steps and dark rim would come back around the remake. Only
      // where the model left a hole well inside the original's shape (a speck it lost: an original pixel with every
      // pixel within DEEP of it there too), the original smoothly enlarged fills in. Not nearer the outline: where a
      // take drawn a little smaller lies inside it, a fill there showed the original's stair steps around the remake.
      // In an arena's tiles, measured from the outline smoothly enlarged: their holes (the burning pit's ring) were
      // cut in the original's stair steps.
      const dist = distanceTo(round ?? om, fw, fh, REACH + FADE);
      const inner = new Uint8Array(fw * fh);
      for (let y = 0; y < fh; y++) for (let x = 0; x < fw; x++) {
        const X = (x / S) | 0, Y = (y / S) | 0;
        let all = true;
        for (let b = -DEEP; b <= DEEP && all; b++) for (let a = -DEEP; a <= DEEP && all; a++) {
          const u = X + a, v = Y + b;
          all = u >= 0 && v >= 0 && u < f.w && v < f.h && !!f.px[v * f.w + u];
        }
        inner[y * fw + x] = all ? 1 : 0;
      }
      const hd = new Uint8Array(fw * fh * 4);
      let holes = 0, area = 0;
      // the take's alpha in the cel, without stray specks of the key colour left between particles (dust, sparks)
      // where the original has no such colour
      const ta = new Uint8Array(fw * fh);
      for (let y = 0; y < fh; y++) for (let x = 0; x < fw; x++) {
        const k = at(x, y, best.dx, best.dy);
        let ga = k >= 0 ? img.rgba[k * 4 + 3] : 0;
        const v1 = f.px[((y / S) | 0) * f.w + ((x / S) | 0)];
        if (ga >= 128 && magenta(img.rgba[k * 4], img.rgba[k * 4 + 1], img.rgba[k * 4 + 2]) > STRAY &&
          (!v1 || (arena && fringe(v1)) || magenta(pal[v1 * 3], pal[v1 * 3 + 1], pal[v1 * 3 + 2]) < STRAY / 2)) ga = 0;
        ta[y * fw + x] = ga;
      }
      // its specks (patches of any alpha, 8-connected, of at most SPECK_AREA pixels, not touching the cel's edge): 1
      // kept whole, 2 dropped whole
      const speck = new Uint8Array(fw * fh), seen = new Uint8Array(fw * fh);
      for (let s0 = 0; s0 < fw * fh; s0++) {
        if (!ta[s0] || seen[s0]) continue;
        const patch = [s0];
        seen[s0] = 1;
        let edgeTouch = false;
        for (let i = 0; i < patch.length && patch.length <= SPECK_AREA; i++) {
          const p = patch[i], px = p % fw, py = (p / fw) | 0;
          if (px === 0 || py === 0 || px === fw - 1 || py === fh - 1) edgeTouch = true;
          for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
            const u = px + a, v = py + b;
            if (u < 0 || v < 0 || u >= fw || v >= fh) continue;
            const q = v * fw + u;
            if (ta[q] && !seen[q]) (seen[q] = 1), patch.push(q);
          }
        }
        if (patch.length > SPECK_AREA || edgeTouch) continue;
        const near = patch.some((p) => dist[p] <= SPECK_REACH);
        for (const p of patch) speck[p] = near ? (patch.length <= TINY ? 3 : 1) : 2;
      }
      for (let y = 0; y < fh; y++) for (let x = 0; x < fw; x++) {
        const o = y * fw + x;
        if (om[o]) area++;
        const k = at(x, y, best.dx, best.dy);
        let ga = ta[o];
        ga = speck[o] ? (speck[o] !== 2 ? ga : 0) : Math.round(ga * Math.min(1, Math.max(0, (REACH + FADE - dist[o]) / FADE)));
        if (inner[o] && ga < 128) hd.set(smooth.rgba.subarray(o * 4, o * 4 + 3), o * 4), (hd[o * 4 + 3] = 255), holes++;
        else if (ga > 0) hd.set(img.rgba.subarray(k * 4, k * 4 + 3), o * 4), (hd[o * 4 + 3] = ga);
      }
      const filled = area ? holes / area : 0;
      // the colours, shrunk back to 1x, against the original's
      let diff = 0, n = 0;
      for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
        const v = f.px[y * f.w + x];
        if (!v) continue;
        const sum = [0, 0, 0];
        let cnt = 0;
        for (let b = 0; b < S; b++) for (let a = 0; a < S; a++) {
          const o = ((y * S + b) * fw + x * S + a) * 4;
          if (hd[o + 3] >= 128) { sum[0] += hd[o]; sum[1] += hd[o + 1]; sum[2] += hd[o + 2]; cnt++; }
        }
        if (!cnt) continue;
        diff += (Math.abs(sum[0] / cnt - pal[v * 3]) + Math.abs(sum[1] / cnt - pal[v * 3 + 1]) + Math.abs(sum[2] / cnt - pal[v * 3 + 2])) / 3;
        n++;
      }
      diff = n ? diff / n : 255;
      const noTiny = (px: Uint8Array) => {
        const c = px.slice();
        for (let o = 0; o < fw * fh; o++) if (speck[o] === 3) c[o * 4 + 3] = 0;
        return c;
      };
      const grid = gridScore(noTiny(hd), fw, fh);
      // the same of the take's cel as drawn (when it is low and grid high, the blocks come from here, not the model)
      const raw = new Uint8Array(fw * fh * 4);
      for (let o = 0; o < fw * fh; o++) {
        const k = at(o % fw, (o / fw) | 0, best.dx, best.dy);
        if (k >= 0 && ta[o]) raw.set(img.rgba.subarray(k * 4, k * 4 + 3), o * 4), (raw[o * 4 + 3] = ta[o]);
      }
      const rawGrid = gridScore(noTiny(raw), fw, fh);
      const kept = (best.iou >= MIN_IOU || (tol ?? 0) >= MIN_TOL || (core ?? 0) >= MIN_CORE) && diff <= MAX_DIFF && filled <= MAX_FILLED && (grid <= GRID_MAX || LINES.has(j.id));
      // the take beyond the frame's box (within the sheet's gap around the cel, not a neighbour's), against within it
      let inBox = 0, outBox = 0;
      const gx0 = cx * S - CUT_BAND - 1, gy0 = cy * S - CUT_BAND - 1, gx1 = (cx + cw) * S + CUT_BAND + 1, gy1 = (cy + ch) * S + CUT_BAND + 1;
      for (let y = -CUT_BAND; y < fh + CUT_BAND; y++) for (let x = -CUT_BAND; x < fw + CUT_BAND; x++) {
        const k = at(x, y, best.dx, best.dy);
        if (k < 0 || img.rgba[k * 4 + 3] < 128) continue;
        if (x >= 0 && y >= 0 && x < fw && y < fh) inBox++;
        else if (x >= gx0 && y >= gy0 && x < gx1 && y < gy1) outBox++;
      }
      const cut = inBox ? outBox / inBox : 0;
      return { best, tol, core, diff, filled, grid, rawGrid, cut, kept, hd };
    };
    // a take's cel as drawn, or else drawn larger or smaller (the model often draws a sparse sheet's figures up to a
    // third larger, pushed apart): scaled back about the frame's centre and looked for up to 32 pixels off, the one
    // that passes best
    const csx = c.x * S + (fw / 2 - cx * S), csy = c.y * S + (fh / 2 - cy * S);
    const rect = [c.x * S - 48, c.y * S - 48, c.x * S + cw * S + 48, c.y * S + ch * S + 48];
    // a cel that fills its box (half its border or more): a tile, a flame, cut by its box in the original too
    let border = 0, borderOn = 0;
    for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) if (!x || !y || x === f.w - 1 || y === f.h - 1) (border++, f.px[y * f.w + x] && borderOn++);
    const fills = borderOn >= border / 2;
    const fit = (im: Rgba) => {
      let r = evaluate(im), scale = 1;
      if (!r.kept) for (const sc of SCALES) {
        const r2 = evaluate(scaledAround(im, csx, csy, sc, rect), 32);
        if (r2.kept && (!r.kept || r2.best.iou > r.best.iou)) (r = r2), (scale = sc);
      }
      // reaching past its box: a little smaller, the least cut that passes
      if (r.kept && !fills && r.cut > CUT_MAX) for (const sc of SHRINK) {
        const r2 = evaluate(scaledAround(im, csx, csy, sc * scale, rect), 32);
        if (r2.kept && r2.cut < r.cut - CUT_MAX / 2) (r = r2), (scale = sc * scale);
        if (r.cut <= CUT_MAX) break;
      }
      return { ...r, scale };
    };
    // the chosen take's cel; where it misses, the same cel of another take of the sheet, newest first, if one passes
    const chosen = pickedCel(j.id, c.frame), chosenPath = chosen === undefined ? undefined : join(GEN, `${j.id}.${chosen}.png`);
    const chosenImg = chosenPath === undefined ? undefined : others().find((o) => o.path === chosenPath)?.img;
    if (chosenPath !== undefined && !chosenImg && chosenPath !== take) throw new Error(`${j.id}: pick.json names take ${chosen} of cel ${c.frame}, which is not there or turned down`);
    const flat = isFlat(j.id, c.frame);
    const given = flat ? blockFrame(f).rgba : undefined;
    let r = given ? { best: { iou: 1, dx: 0, dy: 0 }, tol: undefined, core: undefined, diff: 0, filled: 0, grid: 0, rawGrid: 0, cut: 0, kept: true, hd: given, scale: 1 } : fit(chosenImg ?? img), from = flat ? 'flat' : chosenImg ? chosenPath : take;
    for (const other of r.kept ? [] : others()) {
      const r2 = fit(other.img);
      if (r2.kept) { r = r2; from = other.path; break; }
    }
    const { best, tol, core, diff, filled, grid, rawGrid, cut, kept, hd, scale } = r;
    const recoloured = RECOLOURED.has(j.id);
    if (kept) { if (!given) { if (arena) roundHoles(hd, fw, fh); bleedEdges(hd, fw, fh); if (!recoloured) correct(hd, fw, fh, f, pal, false, arena ? fringe : undefined); } }
    // a dropped cel: the original smoothly enlarged, so its animation stays HD throughout (and does not flicker)
    else for (let o = 0; o < fw * fh; o++) {
      if (om[o]) hd.set(smooth.rgba.subarray(o * 4, o * 4 + 3), o * 4), (hd[o * 4 + 3] = 255);
      else hd[o * 4 + 3] = 0;
    }
    cels.push({ frame: c.frame, iou: Math.round(best.iou * 1000) / 1000, ...(tol === undefined ? {} : { tol: Math.round(tol * 1000) / 1000 }), ...(core === undefined ? {} : { core: Math.round(core * 1000) / 1000 }), ...(from !== take && from ? { from: from.split(/[\\/]/).pop() } : {}), diff: Math.round(diff), filled: Math.round(filled * 1000) / 1000, grid: Math.round(grid * 100) / 100, rawGrid: Math.round(rawGrid * 100) / 100, ...(cut ? { cut: Math.round(cut * 1000) / 1000 } : {}), dx: best.dx, dy: best.dy, ...(scale !== 1 ? { scale } : {}), kept });
    // the original's pixel under each HD one (or the nearest one: the outline grew)
    const under = new Uint8Array(fw * fh);
    for (let y = 0; y < fh; y++) for (let x = 0; x < fw; x++) {
      const o = y * fw + x;
      if (!hd[o * 4 + 3]) continue;
      let v = f.px[((y / S) | 0) * f.w + ((x / S) | 0)];
      for (let r = 1; !v && r <= 2; r++) {
        for (let b = -r; b <= r && !v; b++) for (let a = -r; a <= r && !v; a++) {
          const X = ((x / S) | 0) + a, Y = ((y / S) | 0) + b;
          if (X >= 0 && Y >= 0 && X < f.w && Y < f.h) v = f.px[Y * f.w + X];
        }
      }
      under[o] = v;
    }
    // the player's colour: over one of the original's player-colour pixels, or the colour of one (its nearest colour is a
    // player-colour index) with one within an original pixel (the HD outline of the bomber's green parts is not the
    // original's pixel for pixel: their edge would stay green on every bomber)
    // (in a RECOLOURED job, only green pixels: its flames, yellow-white at their core, cover the original's green pixels)
    // In the robot's and the bombs' sheets, any greenish pixel too (green over red and blue by 6 or more: the grey
    // coils and rims tinted by the green beside them too), however far from the original's: none of their
    // 1997 frames has a green that is not the player's, and the model's glossy edges and rim lights reach further out
    // than an original pixel (they stayed green fringes on every other bomber).
    const green = (o: number): boolean => { const r = hd[o * 4], g = hd[o * 4 + 1], b = hd[o * 4 + 2], m = Math.max(r, b); return g > m * 1.08 && g - m > 6; };
    const anyGreen = (j.subject.startsWith('bomber') || j.subject === 'bombs') && f.px.some((v) => players.has(v));
    const player = (o: number): boolean => {
      if (recoloured && !(hd[o * 4 + 1] > hd[o * 4] + 8 && hd[o * 4 + 1] > hd[o * 4 + 2] + 8)) return false;
      if (players.has(under[o])) return true;
      if (anyGreen && green(o)) return true;
      if (!players.has(nearestAny(hd[o * 4], hd[o * 4 + 1], hd[o * 4 + 2]))) return false;
      const X = ((o % fw) / S) | 0, Y = ((o / fw / S) | 0);
      for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
        const x = X + a, y = Y + b;
        if (x >= 0 && y >= 0 && x < f.w && y < f.h && players.has(f.px[y * f.w + x])) return true;
      }
      return false;
    };
    const isPlayer = new Uint8Array(fw * fh);
    for (let o = 0; o < fw * fh; o++) if (hd[o * 4 + 3]) isPlayer[o] = player(o) ? 1 : 0;
    // in true colour
    writeFileSync(join(CELS_TC, `${c.frame}.bin`), encodeTc(hd, (o) => !!isPlayer[o]));
    // in indices: the solid pixels (the soft edge's outer half goes)
    const idx = new Uint8Array(fw * fh);
    diffuse(hd, fw, fh, nearestSprite, (o) => (hd[o * 4 + 3] < 128 ? -1 : isPlayer[o] ? 0 : 1), pal, idx);
    writeFileSync(join(CELS, `${c.frame}.bin`), idx);
    // QA: the original (3x, blocky) on the left, the HD frame in 256 colours, then in true colour; red box: dropped
    for (let y = 0; y < fh; y++) for (let x = 0; x < fw; x++) {
      const qy = c.y * S + (y - cy * S), qx = c.x * S + (x - cx * S);
      if (qy < 0 || qx < 0 || qy >= H || qx >= W) continue;
      const v = f.px[((y / S) | 0) * f.w + ((x / S) | 0)];
      if (v) qa.set([pal[v * 3], pal[v * 3 + 1], pal[v * 3 + 2], 255], (qy * qaW + qx) * 4);
      const h = idx[y * fw + x];
      if (h) qa.set([pal[h * 3], pal[h * 3 + 1], pal[h * 3 + 2], 255], (qy * qaW + W + qx) * 4);
      const a = hd[(y * fw + x) * 4 + 3] / 255, q = (qy * qaW + 2 * W + qx) * 4;
      for (let k = 0; k < 3; k++) qa[q + k] = Math.round(hd[(y * fw + x) * 4 + k] * a + qa[q + k] * (1 - a));
    }
    if (!kept) for (let x = 0; x < cw * S; x++) for (const y of [0, ch * S - 1]) qa.set([255, 0, 0, 255], ((c.y * S + y) * qaW + W + c.x * S + x) * 4);
  }
  writeRgbaPng(join(QA, `${j.id}.png`), qaW, H, qa);
  report[j.id] = { cels, take: take ?? 'every take turned down' };
  mine.add(j.id);
  const k = cels.filter((c) => c.kept).length;
  console.log(`${j.id}: ${k}/${cels.length} kept (IoU ${Math.min(...cels.map((c) => c.iou)).toFixed(2)}..${Math.max(...cels.map((c) => c.iou)).toFixed(2)})`);
}

// ---------------------------------------------------------------------------------------------- screens

/** A whole screen: an arena's field, or a picture of the menus or between rounds (`picture`: every pixel of it is
 *  the picture's, index 0 too, in the picture's own palette when it has one). */
function field(j: Job, take: string): void {
  const sc = screen(j.screen!);
  const picture = j.subject !== 'field';
  const W = sc.w * S, H = sc.h * S;
  const img = resized(take, W, H);
  // a field's score box is left out of the colour correction (it is not taken from the picture)
  for (let o = 0; o < W * H; o++) img.rgba[o * 4 + 3] = picture || sc.px[((((o / W) | 0) / S) | 0) * sc.w + (((o % W) / S) | 0)] ? 255 : 0;
  const before = measure();
  correct(img.rgba, W, H, sc, sc.pal, picture);
  // in indices, by error diffusion (the picture's palette often lacks an area's colour: the main menu's navy sky, a
  // neutral black among reds), a field's score box (index 0) as it is: the scores are printed over it
  const idx = new Uint8Array(W * H);
  const box = (o: number) => !picture && !sc.px[((((o / W) | 0) / S) | 0) * sc.w + (((o % W) / S) | 0)];
  diffuse(img.rgba, W, H, [nearestOf(sc.pal, picture ? [0, ...all] : all)], (o) => (box(o) ? -1 : 0), sc.pal, idx);
  // in true colour, the score box black
  const tc = new Uint8Array(W * H * 4);
  for (let o = 0; o < W * H; o++) if (!box(o)) tc.set(img.rgba.subarray(o * 4, o * 4 + 3), o * 4), (tc[o * 4 + 3] = 255);
  else tc[o * 4 + 3] = 255;
  writeRgbaPng(join(SCR_TC, `${j.screen}.png`), W, H, tc);
  const diff = before;
  /** how far the picture's colours are from the original's (0..255, mean per pixel) */
  function measure(): number {
    let t = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const o = y * W + x;
      const v = sc.px[((y / S) | 0) * sc.w + ((x / S) | 0)];
      if (v || picture) t += (Math.abs(img.rgba[o * 4] - sc.pal[v * 3]) + Math.abs(img.rgba[o * 4 + 1] - sc.pal[v * 3 + 1]) + Math.abs(img.rgba[o * 4 + 2] - sc.pal[v * 3 + 2])) / 3;
    }
    return t / (W * H);
  }
  writeFileSync(join(SCR, `${j.screen}.bin`), idx);
  const qa = new Uint8Array(W * H * 4);
  for (let i = 0; i < W * H; i++) qa.set([sc.pal[idx[i] * 3], sc.pal[idx[i] * 3 + 1], sc.pal[idx[i] * 3 + 2], 255], i * 4);
  writeRgbaPng(join(QA, `${j.id}.png`), W, H, qa);
  // (the score box left out: its straight edge lies on the grid)
  const grid = gridScore(tc.map((v, i) => (i % 4 === 3 && box(i >> 2) ? 0 : v)), W, H);
  report[j.id] = { cels: [{ frame: -1, iou: 1, diff: Math.round(diff), grid: Math.round(grid * 100) / 100, dx: 0, dy: 0, kept: true }], take };
  mine.add(j.id);
  console.log(`${j.id}: colour difference ${diff.toFixed(1)} (before the correction), ${measure().toFixed(1)} after; on the pixel grid ${grid.toFixed(2)}${grid > GRID_MAX ? ' (BLOCKS: draw it again)' : ''}`);
}

/**
 * The blast's flames, drawn by flames.ts (no take): each cel its whole cell (hdBox), its greens of the player's colour,
 * its soot black and its core white. QA: a blast in each state, arms of 3, 2, 2 and 1 cells, on a checkered floor.
 */
function flames(j: Job): void {
  const cel = new Map<number, Uint8Array>();
  /** a cel in true colour and in indices: its greens of the player's colour */
  const write = (hd: Uint8Array, w: number, h: number, tcPath: string, idxPath: string) => {
    const player = (o: number) => flamePlayer(hd[o * 4], hd[o * 4 + 1], hd[o * 4 + 2]);
    writeFileSync(tcPath, encodeTc(hd, player));
    const idx = new Uint8Array(w * S * h * S);
    diffuse(hd, w * S, h * S, nearestSprite, (o) => (hd[o * 4 + 3] < 128 ? -1 : player(o) ? 0 : 1), pal, idx);
    writeFileSync(idxPath, idx);
  };
  for (const c of j.cels) {
    const p = FLAMES.get(c.frame)!;
    const { w, h } = hdBox(m, c.frame, FLAMES);
    const hd = flameCel(p);
    cel.set(c.frame, hd);
    write(hd, w, h, join(CELS_TC, `${c.frame}.bin`), join(CELS, `${c.frame}.bin`));
    // the centre without some of its arms (all four: the frame itself)
    // an arm's middle where nothing burns beyond it (a power-up burnt there, another blast's edge): ended as the tip ends
    if (p.kind === 'mid') write(flameCel({ ...p, kind: 'tip' }), w, h, join(CELS_VAR_TC, `${c.frame}-0.bin`), join(CELS_VAR, `${c.frame}-0.bin`));
    if (p.kind === 'center') for (let arms = 0; arms < ARMS; arms++) write(flameCel(p, arms), w, h, join(CELS_VAR_TC, `${c.frame}-${arms}.bin`), join(CELS_VAR, `${c.frame}-${arms}.bin`));
  }
  const ARM: Record<string, number> = { east: 3, west: 2, north: 2, south: 1 };
  const GX = 9, GY = 7, CX = 4, CY = 3, CW = 40 * S, CH = 36 * S, PW = GX * CW, PH = GY * CH;
  const qa = new Uint8Array(PW * 5 * PH * 4);
  const frameOf = (kind: string, dir: string, st: number) => [...FLAMES.entries()].find(([, p]) => p.kind === kind && p.dir === dir && p.state === st)![0];
  for (let st = 0; st < 5; st++) for (let gy = 0; gy < GY; gy++) for (let gx = 0; gx < GX; gx++) {
    const ex = gx - CX, ey = gy - CY;
    const dir = !ex && !ey ? '' : !ey ? (ex > 0 ? 'east' : 'west') : !ex ? (ey > 0 ? 'south' : 'north') : 'x';
    const k = Math.abs(ex) + Math.abs(ey);
    const hd = dir === 'x' || (dir && k > ARM[dir]) ? undefined : cel.get(frameOf(dir ? (k === ARM[dir] ? 'tip' : 'mid') : 'center', dir, st));
    for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) {
      const o = ((gy * CH + y) * PW * 5 + st * PW + gx * CW + x) * 4;
      const bg = (gx + gy) % 2 ? [190, 160, 112] : [176, 146, 100], a = hd ? hd[(y * CW + x) * 4 + 3] / 255 : 0;
      for (let i = 0; i < 3; i++) qa[o + i] = Math.round((hd ? hd[(y * CW + x) * 4 + i] : 0) * a + bg[i] * (1 - a));
      qa[o + 3] = 255;
    }
  }
  writeRgbaPng(join(QA, `${j.id}.png`), PW * 5, PH, qa);
  report[j.id] = { cels: j.cels.map((c) => ({ frame: c.frame, iou: 1, from: 'flames.ts', diff: 0, dx: 0, dy: 0, kept: true })), take: 'flames.ts' };
  mine.add(j.id);
  console.log(`${j.id}: ${j.cels.length} cels drawn by flames.ts`);
}

for (const j of jobs()) {
  if (!wanted(j.id)) continue;
  // the flames are drawn here, not by the model
  if (j.subject === 'flames') {
    flames(j);
    saveReport();
    continue;
  }
  const take = takeOf(j);
  if (!take) {
    // every take turned down: each cel is dropped, the original smoothly enlarged (so its animation stays HD)
    if (j.kind === 'sheet' && takes(GEN, j.id).length) sheet(j, null), saveReport();
    continue;
  }
  if (j.kind === 'sheet') sheet(j, take);
  else field(j, take);
  saveReport();
}

// ---------------------------------------------------------------------------------------------- drawn here

/**
 * The bomber's shadow (sequence "shadow": a solid black ellipse in the original), drawn rather than generated: in
 * true colour a soft shadow that darkens the floor (SHADOW_ALPHA at its middle, fading out towards its rim), in
 * indices the same ellipse solid with a smooth outline at the HD size.
 */
const SHADOW_ALPHA = 0.55;
function shadow(): void {
  const id = m.seqs.shadow[0][0][0];
  const f = frame(m, id);
  const fw = f.w * S, fh = f.h * S;
  const cx = f.w / 2, cy = f.h / 2, rx = f.w / 2, ry = f.h / 2;
  const hd = new Uint8Array(fw * fh * 4), idx = new Uint8Array(fw * fh);
  const black = nearestSprite[1](0, 0, 0);
  for (let y = 0; y < fh; y++) for (let x = 0; x < fw; x++) {
    // 4 x 4 samples a pixel: how much of it the ellipse covers, and how far in its middle is (0 at the rim, 1 at the centre)
    let cover = 0;
    for (let b = 0; b < 4; b++) for (let a = 0; a < 4; a++) {
      const u = ((x + (a + 0.5) / 4) / S - cx) / rx, v = ((y + (b + 0.5) / 4) / S - cy) / ry;
      if (u * u + v * v <= 1) cover++;
    }
    const u = ((x + 0.5) / S - cx) / rx, v = ((y + 0.5) / S - cy) / ry;
    const depth = 1 - Math.sqrt(u * u + v * v);
    const soft = Math.min(1, Math.max(0, depth / 0.35));
    const a = (cover / 16) * SHADOW_ALPHA * soft * soft * (3 - 2 * soft);
    hd[(y * fw + x) * 4 + 3] = Math.round(a * 255);
    if (cover >= 8) idx[y * fw + x] = black;
  }
  writeFileSync(join(CELS_TC, `${id}.bin`), encodeTc(hd, () => false));
  writeFileSync(join(CELS, `${id}.bin`), idx);
  console.log(`shadow (frame ${id}): drawn`);
}
if (wanted('shadow') && OUT === CACHE) shadow();
