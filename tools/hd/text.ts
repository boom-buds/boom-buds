// HD pipeline: the game's text in HD. FONT6 (the only font the game writes with, src/ui/text.ts) and the small
// pictures of the score lines (src/game/render/hudIcons.ts: a trophy, a skull, an arrow, three dots, and their
// outlines) are 1-bit pixel art: each is drawn again at the HD size with smooth outlines, its straight strokes kept
// straight and its stair steps turned into the diagonals and curves they stand for (xBR to 12 times the size, then
// averaged down to 3: 16 samples a pixel), the same letters and widths, so that every line of text keeps its place.
// The coverage of every pixel (0..255) goes into one picture: public/data/hd/text/font6.bin.gz, its layout into
// public/data/hd/text/font6.json (src/engine/gfx.ts loads them with the HD artwork; Gfx.drawText and drawHudIcon):
// each letter's place by its code, each picture's and its outline's places and its size (its outline is a pixel larger
// each way).
//
//   node tools/hd/text.ts
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { gzipSync } from 'node:zlib';
import { SCALE as S, OUT, ensureDir } from './lib.ts';
import { readPng, writeRgbaPng } from '../lib/png.ts';
import { HUD_ICONS, iconOn, iconNear } from '../../src/game/render/hudIcons.ts';

interface Item { key: string; w: number; h: number; on: (x: number, y: number) => boolean; x?: number; y?: number }

const font = (JSON.parse(readFileSync('public/data/fonts.json', 'utf8')) as Record<string, { height: number; glyphs: { w: number; bits: string }[] }>).font6;
const items: Item[] = [];
font.glyphs.forEach((g, code) => {
  if (g.w > 0) items.push({ key: `g${code}`, w: g.w, h: font.height, on: (x, y) => g.bits.charCodeAt(y * g.w + x) === 49 });
});
for (const [name, rows] of Object.entries(HUD_ICONS)) {
  const w = rows[0].length, h = rows.length;
  items.push({ key: `${name}.fill`, w, h, on: (x, y) => iconOn(rows, x, y) });
  items.push({ key: `${name}.outline`, w: w + 2, h: h + 2, on: (x, y) => iconNear(rows, x - 1, y - 1) });
}

// shelves at 1x, PAD pixels apart (so that no smoothing joins two of them)
const PAD = 3, WIDTH = 340;
let x = PAD, y = PAD, row = 0;
for (const it of items) {
  if (x + it.w + PAD > WIDTH) { x = PAD; y += row + PAD; row = 0; }
  it.x = x;
  it.y = y;
  x += it.w + PAD;
  row = Math.max(row, it.h);
}
const W1 = WIDTH, H1 = y + row + PAD;
const rgba = new Uint8Array(W1 * H1 * 4);
for (let i = 0; i < W1 * H1; i++) rgba[i * 4 + 3] = 255;
for (const it of items) for (let v = 0; v < it.h; v++) for (let u = 0; u < it.w; u++) if (it.on(u, v)) rgba.set([255, 255, 255, 255], ((it.y! + v) * W1 + it.x! + u) * 4);
const a = join(tmpdir(), `boombuds-text-${process.pid}-a.png`), b = join(tmpdir(), `boombuds-text-${process.pid}-b.png`);
writeRgbaPng(a, W1, H1, rgba);
execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', a, '-vf', `xbr=4,xbr=${S},scale=iw/4:ih/4:flags=area`, '-pix_fmt', 'rgba', b]);
const hd = readPng(readFileSync(b));
unlinkSync(a);
unlinkSync(b);
if (hd.w !== W1 * S || hd.h !== H1 * S) throw new Error(`smoothed to ${hd.w}x${hd.h}, not ${W1 * S}x${H1 * S}`);
const cov = new Uint8Array(hd.w * hd.h);
for (let i = 0; i < cov.length; i++) cov[i] = hd.rgba[i * 4 + 1];

const glyphs: Record<string, [number, number]> = {};
const icons: Record<string, { fill: [number, number]; outline: [number, number]; w: number; h: number }> = {};
for (const it of items) {
  const at: [number, number] = [it.x! * S, it.y! * S];
  if (it.key.startsWith('g')) glyphs[it.key.slice(1)] = at;
  else {
    const [name, part] = it.key.split('.') as [string, 'fill' | 'outline'];
    const ic = (icons[name] ??= { fill: [0, 0], outline: [0, 0], w: 0, h: 0 });
    ic[part] = at;
    if (part === 'fill') (ic.w = it.w), (ic.h = it.h);
  }
}
const dir = ensureDir(join(OUT, 'text'));
writeFileSync(join(dir, 'font6.bin.gz'), gzipSync(cov, { level: 9 }));
writeFileSync(join(dir, 'font6.json'), JSON.stringify({ scale: S, w: hd.w, h: hd.h, glyphs, icons }));
console.log(`${Object.keys(glyphs).length} letters and ${Object.keys(icons).length} pictures, ${hd.w}x${hd.h}: ${dir}`);
