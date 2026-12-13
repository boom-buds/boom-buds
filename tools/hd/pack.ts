// HD pipeline, step 4: what the game loads. The HD frames (tools/hd/register.ts for the original's, Boom Buds' own from
// tools/brand/boombuds-sprites.ts) packed into pages of palette indices like the original's atlas, and the HD screens:
// public/data/hd/sprites.json, atlas<n>.bin.gz, screens/<name>.bin.gz (src/engine/gfx.ts setHd). An animation is HD
// whole or not at all: when one of its frames has no HD cel yet (its sheet not generated yet), its other
// frames stay original too, so that it never flickers between the two.
//
//   node tools/hd/pack.ts
import { readFileSync, readdirSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { SCALE as S, CACHE, OUT, ensureDir, manifest, jobs } from './lib.ts';
import { packRects } from '../lib/pack.ts';

const PAGE = 2048;
const m = manifest();
const own = JSON.parse(readFileSync('public/data/sprites/boombuds.json', 'utf8')) as { frames: number[][] };

interface Item { key: string; w: number; h: number; px: Uint8Array }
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
  items.push({ key: String(id), w: w * S, h: h * S, px: readFileSync(join(CACHE, 'cels', f)) });
}
for (const f of dir('cels-own')) {
  const k = Number(f.slice(0, -4));
  const fr = own.frames[k];
  if (!fr) continue;
  items.push({ key: 'own' + k, w: fr[3] * S, h: fr[4] * S, px: readFileSync(join(CACHE, 'cels-own', f)) });
}
for (const it of items) if (it.px.length !== it.w * it.h) throw new Error(`${it.key}: ${it.px.length} bytes for ${it.w}x${it.h}`);

const { placements, pages } = packRects(items.map((it, id) => ({ id, w: it.w, h: it.h })), PAGE, PAGE, 1);
const data = Array.from({ length: pages }, () => new Uint8Array(PAGE * PAGE));
const frames: Record<string, [number, number, number]> = {};
const ownFrames: Record<string, [number, number, number]> = {};
for (const p of placements) {
  const it = items[p.id];
  const page = p.page;
  for (let y = 0; y < it.h; y++) data[page].set(it.px.subarray(y * it.w, (y + 1) * it.w), (p.y + y) * PAGE + p.x);
  if (it.key.startsWith('own')) ownFrames[it.key.slice(3)] = [page, p.x, p.y];
  else frames[it.key] = [page, p.x, p.y];
}

// the last pack's files go (one by one: Dropbox may hold the folders)
ensureDir(join(OUT, 'screens'));
for (const d of [OUT, join(OUT, 'screens')]) for (const f of readdirSync(d)) if (f.endsWith('.gz') || f.endsWith('.json')) rmSync(join(d, f));
data.forEach((d, i) => writeFileSync(join(OUT, `atlas${i}.bin.gz`), gzipSync(d, { level: 9 })));
const screens: string[] = [];
for (const f of dir('screens')) {
  const name = f.slice(0, -4);
  writeFileSync(join(OUT, 'screens', `${name}.bin.gz`), gzipSync(readFileSync(join(CACHE, 'screens', f)), { level: 9 }));
  screens.push(name);
}
writeFileSync(join(OUT, 'sprites.json'), JSON.stringify({ scale: S, pageSize: PAGE, pages, frames, own: ownFrames, screens }));
console.log(`${partial} animations left original (not every frame HD); ${Object.keys(frames).length} original frames and ${Object.keys(ownFrames).length} of Boom Buds' own on ${pages} pages, ${screens.length} screens: ${OUT}`);
