// Seamless music loops: finds the tunes that end by playing their opening bars again, and where that repeat starts.
// Looping such a file whole plays those bars twice (with a gap); the modern game loops just the part before the
// repeat instead (src/engine/audio.ts, public/data/audio/loops.json). The opening (2 s from the first sound) is
// compared with every place in the last 40 % of the tune (normalised cross-correlation of a mono 11 kHz copy,
// then refined sample by sample at 22 kHz); a place alike at 0.9 or more is the loop point.
//
//   node tools/music-loops.ts [--src C:/Games/BOMBERMAN]
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
const i = args.indexOf('--src');
const SRC = i >= 0 ? args[i + 1] : 'C:/Games/BOMBERMAN';
const TUNES = ['TITLE', 'MENU', 'WIN', 'LOSE', 'NETWORK', 'DRAW', 'GRNACRES', 'GENERIC', 'HOCKEY', 'PYRAMID', 'MINESHFT', 'BATTLE', 'GIEGER', 'HAUNTED', 'OCEAN', 'SWAMP', 'SEWER'];
const RATE = 22050;

function mono(name: string): Float32Array {
  const b = readFileSync(join(SRC, 'DATA', 'SOUND', `${name}.RSS`));
  const n = Math.floor(b.length / 4);
  const out = new Float32Array(n);
  for (let k = 0; k < n; k++) out[k] = (b.readInt16LE(k * 4) + b.readInt16LE(k * 4 + 2)) / 65536;
  return out;
}

function corr(a: Float32Array, ao: number, b: Float32Array, bo: number, len: number, step = 1): number {
  let ab = 0, aa = 0, bb = 0;
  for (let k = 0; k < len; k += step) {
    const x = a[ao + k], y = b[bo + k];
    ab += x * y; aa += x * x; bb += y * y;
  }
  return aa && bb ? ab / Math.sqrt(aa * bb) : 0;
}

const loops: Record<string, { end: number; start: number; match: number }> = {};
for (const name of TUNES) {
  let pcm: Float32Array;
  try { pcm = mono(name); } catch { continue; }
  let first = 0;
  while (first < pcm.length && Math.abs(pcm[first]) < 0.004) first++;
  const len = 2 * RATE;
  if (first + len > pcm.length * 0.5) continue;
  // coarse search, every 2nd sample of the window, every 4th position
  let best = 0, at = -1;
  for (let p = Math.floor(pcm.length * 0.6); p + len < pcm.length; p += 4) {
    const c = corr(pcm, first, pcm, p, len, 4);
    if (c > best) { best = c; at = p; }
  }
  if (at < 0) continue;
  let fine = best;
  for (let p = at - 8; p <= at + 8; p++) {
    const c = corr(pcm, first, pcm, p, len);
    if (c >= fine) { fine = c; at = p; }
  }
  const secs = (x: number) => +(x / RATE).toFixed(5);
  console.log(`${name.padEnd(9)} ${(pcm.length / RATE).toFixed(2)} s: opening at ${secs(first)} s comes again at ${secs(at)} s, alike ${fine.toFixed(3)}`);
  // the loop runs from the opening to the place it comes again (what plays after the repeat is never heard)
  if (fine >= 0.9) loops[name] = { start: secs(first), end: secs(at), match: +fine.toFixed(3) };
}
writeFileSync('public/data/audio/loops.json', JSON.stringify(loops, null, 1) + '\n');
console.log(`${Object.keys(loops).length} tunes loop before their end: public/data/audio/loops.json`);
