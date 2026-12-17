// HD pipeline, step 3: from each job's generated picture (its latest take, or the one tools/hd/cache/pick.json
// names; never one tools/hd/cache/reject.json turns down), the HD frames, checked against the original and turned into the game palette.
//
// For every cel of a sheet: the generated picture is brought to the sheet's HD size, the magenta background keyed
// out, and the cel moved by up to 8 pixels each way to where its outline best covers the original's (the model may
// shift things a little); the overlap of the two outlines (IoU) and how far the colours are from the original's
// (the HD cel shrunk back to 1x) decide whether it is kept. A kept cel is cut to the original frame's box at 3x: its
// outline is the generated one inside the original's (grown by 3 pixels), and wherever the original has a pixel and
// the generated picture none, the original's (smoothly enlarged) fills in; a dropped cel is the original smoothly
// enlarged throughout. Then every pixel becomes a palette index: over the original's player-colour pixels one of
// the player-colour indices (so the bomber still takes each player's colour), elsewhere any other index; before that, the colours are pulled back towards the original's,
// broadly (correct()), so the hues stay the original's and the detail the model's. Fields are enlarged to 3x,
// corrected and turned into indices the same way, the score box at the top left as it is.
//
// Writes tools/hd/cache/cels/<frame>.bin (indices, 3x the frame's size), tools/hd/cache/screens/<name>.bin,
// tools/hd/cache/qa/<job>.png (original | HD, side by side) and tools/hd/cache/qa/report.json.
//
//   node tools/hd/register.ts [--only <job id prefix>]
import { existsSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { SCALE as S, CACHE, ensureDir, jobs, manifest, frame, gamePalette, playerIndices, screen, type Job } from './lib.ts';
import { decodeImage, keyOut, type Rgba } from '../lib/cutout.ts';
import { readPng, writeRgbaPng } from '../lib/png.ts';
import { takes } from './takes.ts';

const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : undefined;
const m = manifest();
const pal = gamePalette();
const gamePal = pal;
const players = playerIndices();
const GEN = join(CACHE, 'gen');
const CELS = ensureDir(join(CACHE, 'cels'));
const SCR = ensureDir(join(CACHE, 'screens'));
const QA = ensureDir(join(CACHE, 'qa'));
const json = (name: string) => (existsSync(join(CACHE, name)) ? JSON.parse(readFileSync(join(CACHE, name), 'utf8')) : {});
/** the take a job uses ({ "<job>": n }), or, for some of its cels, the take each one comes from, chosen by eye
 *  ({ "<job>": { "take": n, "cels": { "<frame>": n } } }); a cel so chosen must still pass the checks */
const pick: Record<string, number | { take?: number; cels?: Record<string, number> }> = json('pick.json');
const pickedTake = (id: string): number | undefined => { const v = pick[id]; return typeof v === 'number' ? v : v?.take; };
const pickedCel = (id: string, frame: number): number | undefined => { const v = pick[id]; return typeof v === 'object' ? v.cels?.[frame] : undefined; };
/** takes turned down by eye though they pass the checks (a bomber seen from behind drawn with a face, say) */
const reject: Record<string, number[]> = json('reject.json');
const reportPath = join(QA, 'report.json');
const report: Record<string, { cels: { frame: number; iou: number; tol?: number; from?: string; diff: number; dx: number; dy: number; kept: boolean }[]; take: string }> = existsSync(reportPath) ? JSON.parse(readFileSync(reportPath, 'utf8')) : {};

/** keep a cel when its outline covers the original's this well, and its colours are this close (0..255) */
const MIN_IOU = 0.78, MAX_DIFF = 48;
/** a cel of specks (dust, sparks, flying bits: most of its pixels on an edge), which no redrawing puts back pixel for
 *  pixel, is kept when its specks and the original's lie within one original pixel of each other, both ways, this well */
const SPARSE = 0.6, MIN_TOL = 0.8;

/** ordered dithering before the palette, as the original's smooth shading is (without it gradients turn to bands) */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
/** the dithering's spread (0..255) */
const DITHER = 20;

/** how magenta a colour is (red and blue over green, 0..255) */
const magenta = (r: number, g: number, b: number) => Math.min(r, b) - g;
/** a generated pixel this magenta, where the original's is not half as much, is the key left between particles */
const STRAY = 48;

// ---------------------------------------------------------------------------------------------- palette

/** RGB555 -> nearest index among `allowed` (weighted distance, as the eye sees). */
function lutFor(allowed: number[], pal: Uint8Array = gamePal): Uint8Array {
  const lut = new Uint8Array(32768);
  for (let c = 0; c < 32768; c++) {
    const r = ((c >> 10) & 31) * 8 + 4, g = ((c >> 5) & 31) * 8 + 4, b = (c & 31) * 8 + 4;
    let best = allowed[0], bd = Infinity;
    for (const i of allowed) {
      const dr = r - pal[i * 3], dg = g - pal[i * 3 + 1], db = b - pal[i * 3 + 2];
      const rm = (r + pal[i * 3]) / 2;
      const d = (2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db;
      if (d < bd) { bd = d; best = i; }
    }
    lut[c] = best;
  }
  return lut;
}
const all = Array.from({ length: 255 }, (_, i) => i + 1);
const lutPlayer = lutFor(all.filter((i) => players.has(i)));
const lutOther = lutFor(all.filter((i) => !players.has(i)));
const rgb555 = (r: number, g: number, b: number) => ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);

// ---------------------------------------------------------------------------------------------- pictures

function resized(path: string, w: number, h: number): Rgba {
  const tmp = join(tmpdir(), `boombuds-hd-${process.pid}-r.png`);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', path, '-vf', `scale=${w}:${h}:flags=lanczos`, '-pix_fmt', 'rgba', tmp]);
  const img = readPng(readFileSync(tmp));
  unlinkSync(tmp);
  return img;
}

/** the original frame enlarged smoothly (xBR), RGBA, for the holes the model left */
function smoothFrame(f: { w: number; h: number; px: Uint8Array }): Rgba {
  const tmp = join(tmpdir(), `boombuds-hd-${process.pid}-f.png`), tmp2 = join(tmpdir(), `boombuds-hd-${process.pid}-g.png`);
  const rgba = new Uint8Array(f.w * f.h * 4);
  for (let i = 0; i < f.px.length; i++) if (f.px[i]) rgba.set([pal[f.px[i] * 3], pal[f.px[i] * 3 + 1], pal[f.px[i] * 3 + 2], 255], i * 4);
  writeRgbaPng(tmp, f.w, f.h, rgba);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', tmp, '-vf', `xbr=${S}`, '-pix_fmt', 'rgba', tmp2]);
  const out = readPng(readFileSync(tmp2));
  unlinkSync(tmp);
  unlinkSync(tmp2);
  return out;
}

/**
 * The generated colours pulled back towards the original's, broadly: the difference between the HD cel shrunk to 1x
 * and the original, smoothed and enlarged, is taken out (PULL of it), so the model's detail and shading stay but not
 * a drift of hue (a grey slab turned lavender, a white ring turned pink).
 */
const PULL = 0.75;
function correct(hd: Uint8Array, fw: number, fh: number, f: { w: number; h: number; px: Uint8Array }, p: Uint8Array = pal, all = false): void {
  const d = new Float32Array(f.w * f.h * 3);
  const ok = new Uint8Array(f.w * f.h);
  for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
    const v = f.px[y * f.w + x];
    if (!v && !all) continue;
    const sum = [0, 0, 0];
    let cnt = 0;
    for (let b = 0; b < S; b++) for (let a = 0; a < S; a++) {
      const o = ((y * S + b) * fw + x * S + a) * 4;
      if (hd[o + 3]) { sum[0] += hd[o]; sum[1] += hd[o + 1]; sum[2] += hd[o + 2]; cnt++; }
    }
    if (!cnt) continue;
    ok[y * f.w + x] = 1;
    for (let c = 0; c < 3; c++) d[(y * f.w + x) * 3 + c] = sum[c] / cnt - p[v * 3 + c];
  }
  // smoothed over 5x5 at 1x (the original's single pixels are dithering, not detail to restore)
  const sm = new Float32Array(f.w * f.h * 3);
  const has = new Uint8Array(f.w * f.h);
  for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
    const t = [0, 0, 0];
    let cnt = 0;
    for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) {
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
  const qaW = W * 2;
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
    const smooth = smoothFrame(f);
    // a take's cel, checked against the original
    const evaluate = (img: Rgba) => {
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
      for (let dy = -16; dy <= 16; dy += 4) for (let dx = -16; dx <= 16; dx += 4) coarse(dx, dy);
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
      // the HD cel: generated colours inside the original's outline grown by S pixels, the original's where it is empty
      const grown = new Uint8Array(fw * fh);
      for (let y = 0; y < fh; y++) for (let x = 0; x < fw; x++) {
        if (!om[y * fw + x]) continue;
        for (let v = Math.max(0, y - S); v <= Math.min(fh - 1, y + S); v++) for (let u = Math.max(0, x - S); u <= Math.min(fw - 1, x + S); u++) grown[v * fw + u] = 1;
      }
      const hd = new Uint8Array(fw * fh * 4);
      for (let y = 0; y < fh; y++) for (let x = 0; x < fw; x++) {
        const o = y * fw + x;
        const k = at(x, y, best.dx, best.dy);
        const ga = k >= 0 ? img.rgba[k * 4 + 3] : 0;
        // a speck of the key colour left between particles (dust, sparks) where the original has no such colour
        const v1 = f.px[((y / S) | 0) * f.w + ((x / S) | 0)];
        const stray = ga >= 128 && magenta(img.rgba[k * 4], img.rgba[k * 4 + 1], img.rgba[k * 4 + 2]) > STRAY &&
          (!v1 || magenta(pal[v1 * 3], pal[v1 * 3 + 1], pal[v1 * 3 + 2]) < STRAY / 2);
        if (grown[o] && ga >= 128 && !stray) hd.set(img.rgba.subarray(k * 4, k * 4 + 3), o * 4), (hd[o * 4 + 3] = 255);
        else if (om[o]) hd.set(smooth.rgba.subarray(o * 4, o * 4 + 3), o * 4), (hd[o * 4 + 3] = 255);
      }
      // the colours, shrunk back to 1x, against the original's
      let diff = 0, n = 0;
      for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
        const v = f.px[y * f.w + x];
        if (!v) continue;
        const sum = [0, 0, 0];
        let cnt = 0;
        for (let b = 0; b < S; b++) for (let a = 0; a < S; a++) {
          const o = ((y * S + b) * fw + x * S + a) * 4;
          if (hd[o + 3]) { sum[0] += hd[o]; sum[1] += hd[o + 1]; sum[2] += hd[o + 2]; cnt++; }
        }
        if (!cnt) continue;
        diff += (Math.abs(sum[0] / cnt - pal[v * 3]) + Math.abs(sum[1] / cnt - pal[v * 3 + 1]) + Math.abs(sum[2] / cnt - pal[v * 3 + 2])) / 3;
        n++;
      }
      diff = n ? diff / n : 255;
      const kept = (best.iou >= MIN_IOU || (tol ?? 0) >= MIN_TOL) && diff <= MAX_DIFF;
      return { best, tol, diff, kept, hd };
    };
    // the chosen take's cel; where it misses, the same cel of another take of the sheet, newest first, if one passes
    const chosen = pickedCel(j.id, c.frame), chosenPath = chosen === undefined ? undefined : join(GEN, `${j.id}.${chosen}.png`);
    const chosenImg = chosenPath === undefined ? undefined : others().find((o) => o.path === chosenPath)?.img;
    if (chosenPath !== undefined && !chosenImg && chosenPath !== take) throw new Error(`${j.id}: pick.json names take ${chosen} of cel ${c.frame}, which is not there or turned down`);
    let r = evaluate(chosenImg ?? img), from = chosenImg ? chosenPath : take;
    for (const other of r.kept ? [] : others()) {
      const r2 = evaluate(other.img);
      if (r2.kept) { r = r2; from = other.path; break; }
    }
    const { best, tol, diff, kept, hd } = r;
    if (kept) correct(hd, fw, fh, f);
    // a dropped cel: the original smoothly enlarged, so its animation stays HD throughout (and does not flicker)
    else for (let o = 0; o < fw * fh; o++) {
      if (om[o]) hd.set(smooth.rgba.subarray(o * 4, o * 4 + 3), o * 4), (hd[o * 4 + 3] = 255);
      else hd[o * 4 + 3] = 0;
    }
    cels.push({ frame: c.frame, iou: Math.round(best.iou * 1000) / 1000, ...(tol === undefined ? {} : { tol: Math.round(tol * 1000) / 1000 }), ...(from !== take && from ? { from: from.split(/[\\/]/).pop() } : {}), diff: Math.round(diff), dx: best.dx, dy: best.dy, kept });
    // indices
    const idx = new Uint8Array(fw * fh);
    for (let y = 0; y < fh; y++) for (let x = 0; x < fw; x++) {
      const o = y * fw + x;
      if (!hd[o * 4 + 3]) continue;
      // the original's pixel here (or the nearest one: the outline grew)
      let v = f.px[((y / S) | 0) * f.w + ((x / S) | 0)];
      for (let r = 1; !v && r <= 2; r++) {
        for (let b = -r; b <= r && !v; b++) for (let a = -r; a <= r && !v; a++) {
          const X = ((x / S) | 0) + a, Y = ((y / S) | 0) + b;
          if (X >= 0 && Y >= 0 && X < f.w && Y < f.h) v = f.px[Y * f.w + X];
        }
      }
      const t = (BAYER[(y & 3) * 4 + (x & 3)] / 16 - 0.47) * DITHER;
      const ch = (c: number) => Math.max(0, Math.min(255, Math.round(hd[o * 4 + c] + t)));
      const c5 = rgb555(ch(0), ch(1), ch(2));
      idx[o] = (players.has(v) ? lutPlayer : lutOther)[c5];
    }
    writeFileSync(join(CELS, `${c.frame}.bin`), idx);
    // QA: the original (3x, blocky) on the left, the HD frame (as the game will show it) on the right; red box: dropped
    for (let y = 0; y < fh; y++) for (let x = 0; x < fw; x++) {
      const qy = c.y * S + (y - cy * S), qx = c.x * S + (x - cx * S);
      if (qy < 0 || qx < 0 || qy >= H || qx >= W) continue;
      const v = f.px[((y / S) | 0) * f.w + ((x / S) | 0)];
      if (v) qa.set([pal[v * 3], pal[v * 3 + 1], pal[v * 3 + 2], 255], (qy * qaW + qx) * 4);
      const h = idx[y * fw + x];
      if (h) qa.set([pal[h * 3], pal[h * 3 + 1], pal[h * 3 + 2], 255], (qy * qaW + W + qx) * 4);
    }
    if (!kept) for (let x = 0; x < cw * S; x++) for (const y of [0, ch * S - 1]) qa.set([255, 0, 0, 255], ((c.y * S + y) * qaW + W + c.x * S + x) * 4);
  }
  writeRgbaPng(join(QA, `${j.id}.png`), qaW, H, qa);
  report[j.id] = { cels, take: take ?? 'every take turned down' };
  const k = cels.filter((c) => c.kept).length;
  console.log(`${j.id}: ${k}/${cels.length} kept (IoU ${Math.min(...cels.map((c) => c.iou)).toFixed(2)}..${Math.max(...cels.map((c) => c.iou)).toFixed(2)})`);
}

// ---------------------------------------------------------------------------------------------- screens

/**
 * RGBA to palette indices by error diffusion (Floyd-Steinberg, serpentine), for the pictures of the menus and between
 * rounds: their palettes often lack the colour of a large area (the main menu's navy sky, a neutral black in a
 * picture whose palette is all reds), and the nearest colour with an ordered dithering tints or darkens it, where
 * diffusion keeps each area's average colour, as the original's own dithering does.
 */
function diffuse(rgba: Uint8Array, W: number, H: number, p: Uint8Array, out: Uint8Array): void {
  // the nearest colour exactly (a 15-bit table rounds the darks: a black sky came out dark green), remembered
  const near = new Map<number, number>();
  const nearest = (r: number, g: number, b: number): number => {
    const key = (r << 16) | (g << 8) | b;
    let best = near.get(key);
    if (best !== undefined) return best;
    let bd = Infinity;
    best = 0;
    for (let i = 0; i < 256; i++) {
      const dr = r - p[i * 3], dg = g - p[i * 3 + 1], db = b - p[i * 3 + 2];
      const rm = (r + p[i * 3]) / 2;
      const d = (2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db;
      if (d < bd) { bd = d; best = i; }
    }
    near.set(key, best);
    return best;
  };
  let cur = new Float32Array((W + 2) * 3), next = new Float32Array((W + 2) * 3);
  for (let y = 0; y < H; y++) {
    const ltr = (y & 1) === 0;
    for (let k = 0; k < W; k++) {
      const x = ltr ? k : W - 1 - k;
      const o = y * W + x;
      const e = (x + 1) * 3;
      const c = [0, 1, 2].map((ch) => Math.max(0, Math.min(255, rgba[o * 4 + ch] + cur[e + ch])));
      const v = nearest(Math.round(c[0]), Math.round(c[1]), Math.round(c[2]));
      out[o] = v;
      const dir = ltr ? 3 : -3;
      for (let ch = 0; ch < 3; ch++) {
        const err = c[ch] - p[v * 3 + ch];
        cur[e + dir + ch] += (err * 7) / 16;
        next[e - dir + ch] += (err * 3) / 16;
        next[e + ch] += (err * 5) / 16;
        next[e + dir + ch] += err / 16;
      }
    }
    [cur, next] = [next, cur];
    next.fill(0);
  }
}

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
  const idx = new Uint8Array(W * H);
  const lutAll = lutFor(Array.from({ length: 256 }, (_, i) => i), sc.pal);
  if (picture) diffuse(img.rgba, W, H, sc.pal, idx);
  else for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const o = y * W + x;
    // the score box (index 0) stays as it is: the scores are printed over it
    if (!sc.px[((y / S) | 0) * sc.w + ((x / S) | 0)]) continue;
    const t = (BAYER[(y & 3) * 4 + (x & 3)] / 16 - 0.47) * DITHER;
    const ch = (c: number) => Math.max(0, Math.min(255, Math.round(img.rgba[o * 4 + c] + t)));
    idx[o] = lutAll[rgb555(ch(0), ch(1), ch(2))] || 1;
  }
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
  report[j.id] = { cels: [{ frame: -1, iou: 1, diff: Math.round(diff), dx: 0, dy: 0, kept: true }], take };
  console.log(`${j.id}: colour difference ${diff.toFixed(1)} (before the correction), ${measure().toFixed(1)} after`);
}

for (const j of jobs()) {
  if (only && !j.id.startsWith(only)) continue;
  const take = takeOf(j);
  if (!take) {
    // every take turned down: each cel is dropped, the original smoothly enlarged (so its animation stays HD)
    if (j.kind === 'sheet' && takes(GEN, j.id).length) sheet(j, null), writeFileSync(reportPath, JSON.stringify(report, null, 1));
    continue;
  }
  if (j.kind === 'sheet') sheet(j, take);
  else field(j, take);
  writeFileSync(reportPath, JSON.stringify(report, null, 1));
}
