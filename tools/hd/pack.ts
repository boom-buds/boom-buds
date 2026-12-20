// HD pipeline, step 4: what the game loads. The HD frames (tools/hd/register.ts for the original's, Boom Buds' own from
// tools/brand/boombuds-sprites.ts) packed into pages of palette indices like the original's atlas, and the HD screens:
// public/data/hd/sprites.json, atlas<n>.bin.gz, screens/<name>.bin.gz (src/engine/gfx.ts setHd); and the same in true
// colour, laid out alike: public/data/hd/tc/atlas<n>.webp (RGBA, tools/hd/colour.ts encodeTc; WebP with its colours
// lossy, a fifth of the size of the same packed losslessly, and its alpha, which marks the player's colour, exact)
// and tc/screens/<name>.webp. A frame whose HD box is not the original's (a flame: its whole cell, flames.ts hdBox)
// carries it: [page, x, y, w, h, ox, oy], its size and its top left from the original's, in the original's pixels.
// An animation is HD
// whole or not at all: when one of its frames has no HD cel yet (its sheet not generated yet), its other
// frames stay original too, so that it never flickers between the two.
//
//   node tools/hd/pack.ts
import { readFileSync, readdirSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { SCALE as S, CACHE, OUT, ensureDir, manifest, jobs } from './lib.ts';
import { writeRgbaPng } from '../lib/png.ts';
import { tmpdir } from 'node:os';
import { packRects } from '../lib/pack.ts';
import { flameFrames, hdBox } from './flames.ts';

const PAGE = 2048;
/** the true-colour screens' and sprites' WebP quality (0..100; their alpha is exact whatever it is) */
const WEBP_QUALITY = 90, WEBP_QUALITY_SPRITES = 95;
const webp = (png: string, out: string, q: number) => execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', png, '-c:v', 'libwebp', '-quality', String(q), '-compression_level', '6', out]);
const m = manifest();
const own = JSON.parse(readFileSync('public/data/sprites/boombuds.json', 'utf8')) as { frames: number[][] };

interface Item { key: string; w: number; h: number; px: Uint8Array; tc: Uint8Array; box?: number[]; variant?: [number, number] }
const FLAMES = flameFrames(m);
const items: Item[] = [];
const dir = (d: string) => (existsSync(join(CACHE, d)) ? readdirSync(join(CACHE, d)).filter((f) => f.endsWith('.bin')) : []);
const have = new Set(dir('cels').map((f) => Number(f.slice(0, -4))));
const planned = new Set(jobs().flatMap((j) => j.cels.map((c) => c.frame)));
const whole = new Set(have);
let partial = 0;
for (const states of Object.values(m.seqs)) {
  const fs = states.flatMap((st) => st.map(([f]) => f)).filter((f) => planned.has(f));
  if (fs.some((f) => !have.has(f)) && fs.some((f) => whole.has(f))) {
    partial++;
    for (const f of fs) whole.delete(f);
  }
}
for (const f of dir('cels')) {
  const id = Number(f.slice(0, -4));
  if (!whole.has(id)) continue;
  const [, , , w, h] = m.frames[id];
  const b = hdBox(m, id, FLAMES);
  const box = b.w !== w || b.h !== h || b.ox || b.oy ? [b.w, b.h, b.ox, b.oy] : undefined;
  items.push({ key: String(id), w: b.w * S, h: b.h * S, px: readFileSync(join(CACHE, 'cels', f)), tc: readFileSync(join(CACHE, 'cels-tc', f)), box });
}
// the versions of a frame the game may ask for instead (the blast's centre by its arms: flames.ts), with the frame
for (const f of dir('cels-var')) {
  const [id, v] = f.slice(0, -4).split('-').map(Number);
  if (!whole.has(id)) continue;
  const b = hdBox(m, id, FLAMES);
  items.push({ key: `v${id}-${v}`, w: b.w * S, h: b.h * S, px: readFileSync(join(CACHE, 'cels-var', f)), tc: readFileSync(join(CACHE, 'cels-var-tc', f)), box: [b.w, b.h, b.ox, b.oy], variant: [id, v] });
}
for (const f of dir('cels-own')) {
  const k = Number(f.slice(0, -4));
  const fr = own.frames[k];
  if (!fr) continue;
  items.push({ key: 'own' + k, w: fr[3] * S, h: fr[4] * S, px: readFileSync(join(CACHE, 'cels-own', f)), tc: readFileSync(join(CACHE, 'cels-own-tc', f)) });
}
for (const it of items) if (it.px.length !== it.w * it.h || it.tc.length !== it.w * it.h * 4) throw new Error(`${it.key}: ${it.px.length} and ${it.tc.length} bytes for ${it.w}x${it.h}`);

// Every frame at even coordinates, with sizes rounded up to even and a gap of 2: lossy WebP keeps one colour (chroma)
// for every 2x2 pixels, and one shared between a frame's edge and the gap or the next frame showed as a line where two
// flame cels meet.
const even = (n: number) => n + (n & 1);
const { placements, pages } = packRects(items.map((it, id) => ({ id, w: even(it.w), h: even(it.h) })), PAGE, PAGE, 2);
if (placements.some((p) => (p.x | p.y) & 1)) throw new Error('a frame was placed at odd coordinates');
const data = Array.from({ length: pages }, () => new Uint8Array(PAGE * PAGE));
const tc = Array.from({ length: pages }, () => new Uint8Array(PAGE * PAGE * 4));
const frames: Record<string, number[]> = {};
const ownFrames: Record<string, [number, number, number]> = {};
const variants: Record<string, (number[] | null)[]> = {};
for (const p of placements) {
  const it = items[p.id];
  const page = p.page;
  for (let y = 0; y < it.h; y++) data[page].set(it.px.subarray(y * it.w, (y + 1) * it.w), (p.y + y) * PAGE + p.x);
  for (let y = 0; y < it.h; y++) tc[page].set(it.tc.subarray(y * it.w * 4, (y + 1) * it.w * 4), ((p.y + y) * PAGE + p.x) * 4);
  if (it.key.startsWith('own')) ownFrames[it.key.slice(3)] = [page, p.x, p.y];
  else if (it.variant) {
    const [id, v] = it.variant;
    const list = (variants[id] ??= []);
    while (list.length <= v) list.push(null);
    list[v] = [page, p.x, p.y, ...it.box!];
  } else frames[it.key] = [page, p.x, p.y, ...(it.box ?? [])];
}

/**
 * The colour of a clear pixel (its coverage, alpha's low 7 bits, 0) next to a frame's pixels: theirs, two pixels out, so
 * that the WebP's shared colours at a frame's outline are its own, not black's.
 */
function fillClear(d: Uint8Array, W: number, H: number): void {
  const set = new Uint8Array(W * H);
  for (let o = 0; o < W * H; o++) if (d[o * 4 + 3] & 127) set[o] = 1;
  for (let pass = 1; pass <= 2; pass++) {
    const add: number[] = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const o = y * W + x;
      if (set[o]) continue;
      let n = 0, r = 0, g = 0, b = 0;
      for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) {
        const X = x + u, Y = y + v;
        if (X < 0 || Y < 0 || X >= W || Y >= H || !set[Y * W + X] || set[Y * W + X] > pass) continue;
        const q = (Y * W + X) * 4;
        r += d[q]; g += d[q + 1]; b += d[q + 2]; n++;
      }
      if (n) add.push(o, Math.round(r / n), Math.round(g / n), Math.round(b / n));
    }
    for (let k = 0; k < add.length; k += 4) d.set(add.slice(k + 1, k + 4), add[k] * 4), (set[add[k]] = pass + 1);
  }
}

// the last pack's files go (one by one: Dropbox may hold the folders)
ensureDir(join(OUT, 'screens'));
ensureDir(join(OUT, 'tc', 'screens'));
for (const d of [OUT, join(OUT, 'screens'), join(OUT, 'tc'), join(OUT, 'tc', 'screens')]) for (const f of readdirSync(d)) if (/\.(gz|json|webp)$/.test(f)) rmSync(join(d, f));
data.forEach((d, i) => writeFileSync(join(OUT, `atlas${i}.bin.gz`), gzipSync(d, { level: 9 })));
tc.forEach((d, i) => {
  fillClear(d, PAGE, PAGE);
  const png = join(tmpdir(), `boombuds-hd-${process.pid}-${i}.png`);
  writeRgbaPng(png, PAGE, PAGE, d);
  webp(png, join(OUT, 'tc', `atlas${i}.webp`), WEBP_QUALITY_SPRITES);
  rmSync(png);
});
const tcScreens: string[] = [];
for (const f of existsSync(join(CACHE, 'screens-tc')) ? readdirSync(join(CACHE, 'screens-tc')).filter((f) => f.endsWith('.png')) : []) {
  const name = f.slice(0, -4);
  webp(join(CACHE, 'screens-tc', f), join(OUT, 'tc', 'screens', `${name}.webp`), WEBP_QUALITY);
  tcScreens.push(name);
}
const screens: string[] = [];
for (const f of dir('screens')) {
  const name = f.slice(0, -4);
  writeFileSync(join(OUT, 'screens', `${name}.bin.gz`), gzipSync(readFileSync(join(CACHE, 'screens', f)), { level: 9 }));
  screens.push(name);
}
// the files' sizes (Options > Display: how much there is to download)
const size = (d: string, re: RegExp) => readdirSync(d).filter((f) => re.test(f)).reduce((t, f) => t + readFileSync(join(d, f)).length, 0);
const bytes = {
  sprites: size(OUT, /^atlas\d+\.bin\.gz$/),
  screens: size(join(OUT, 'screens'), /\.gz$/),
  tcSprites: size(join(OUT, 'tc'), /^atlas\d+\.webp$/),
  tcScreens: size(join(OUT, 'tc', 'screens'), /\.webp$/),
};
writeFileSync(join(OUT, 'sprites.json'), JSON.stringify({ scale: S, pageSize: PAGE, pages, frames, own: ownFrames, variants, screens, tcScreens, bytes }));
console.log(`${partial} animations left original (not every frame HD); ${Object.keys(frames).length} original frames and ${Object.keys(ownFrames).length} of Boom Buds' own on ${pages} pages, ${screens.length} screens: ${OUT}`);
