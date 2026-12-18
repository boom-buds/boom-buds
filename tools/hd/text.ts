// HD pipeline: the game's text in HD. FONT6 (the only font the game writes with, src/ui/text.ts) is 1-bit pixel
// art: in HD each letter is the same letter of a real typeface, Saira Bold (tools/hd/fonts, SIL Open Font License),
// drawn by the browser (Playwright) and fitted to the original letter's own pixels (its height, and its width
// unless that would stretch it over a quarter), so that every
// line of text keeps its place and widths. The small pictures of the score lines (src/game/render/hudIcons.ts: a
// trophy, a skull, an arrow, three dots, and their outlines) are drawn again with smooth outlines, their straight
// strokes kept straight and their stair steps turned into the diagonals and curves they stand for (xBR to 12 times
// the size, then averaged down to 3: 16 samples a pixel).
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
import { chromium } from '@playwright/test';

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

// the letters from the typeface: each glyph's ink box (its lit pixels' bounds) at the HD size, and the letter drawn
// stretched to fill it
const letters = items.flatMap((it) => {
  // (codes under 33: the font's own small pictures, not letters: smoothed pixels)
  if (!it.key.startsWith('g') || Number(it.key.slice(1)) < 33) return [];
  let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
  for (let v = 0; v < it.h; v++) for (let u = 0; u < it.w; u++) if (it.on(u, v)) (x0 = Math.min(x0, u)), (y0 = Math.min(y0, v)), (x1 = Math.max(x1, u + 1)), (y1 = Math.max(y1, v + 1));
  if (x1 < 0) return [];
  const ch = String.fromCharCode(Number(it.key.slice(1)));
  return [{ ch, cell: [it.x! * S, it.y! * S, it.w * S, it.h * S], box: [(it.x! + x0) * S, (it.y! + y0) * S, (x1 - x0) * S, (y1 - y0) * S] }];
});
const browser = await chromium.launch();
const page = await browser.newPage();
const typeface = readFileSync('tools/hd/fonts/Saira.ttf').toString('base64');
const drawn: number[] = await page.evaluate(
  async ({ typeface, letters, w, h }) => {
    const face = new FontFace('Saira', `url(data:font/ttf;base64,${typeface})`, { weight: '700' });
    await face.load();
    document.fonts.add(face);
    const FONT = '700 200px Saira';
    // a letter's ink box at 200 px, from its drawn pixels
    const inkOf = (ch: string): number[] | null => {
      const c = new OffscreenCanvas(400, 400), g = c.getContext('2d')!;
      g.font = FONT;
      g.fillStyle = '#fff';
      g.fillText(ch, 100, 300);
      const d = g.getImageData(0, 0, 400, 400).data;
      let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
      for (let y = 0; y < 400; y++) for (let x = 0; x < 400; x++) if (d[(y * 400 + x) * 4 + 3] > 127) (x0 = Math.min(x0, x)), (y0 = Math.min(y0, y)), (x1 = Math.max(x1, x + 1)), (y1 = Math.max(y1, y + 1));
      return x1 < 0 ? null : [x0 - 100, y0 - 300, x1 - 100, y1 - 300];
    };
    const c = new OffscreenCanvas(w, h), g = c.getContext('2d')!;
    g.fillStyle = '#fff';
    const done: number[] = [];
    letters.forEach((l, i) => {
      const v = inkOf(l.ch);
      if (!v) return;
      const [bx, by, bw, bh] = l.box;
      // the height of the original letter; its width too, unless that would stretch the letter over a quarter wider
      // (the dots of a colon): then centred in it
      const sy = bh / (v[3] - v[1]), sx = Math.min(bw / (v[2] - v[0]), sy * 1.25);
      const ox = (bw - (v[2] - v[0]) * sx) / 2;
      g.save();
      g.beginPath();
      g.rect(l.cell[0], l.cell[1], l.cell[2], l.cell[3]);
      g.clip();
      g.translate(bx + ox - v[0] * sx, by - v[1] * sy);
      g.scale(sx, sy);
      g.font = FONT;
      g.fillText(l.ch, 0, 0);
      g.restore();
      done.push(i);
    });
    const d = g.getImageData(0, 0, w, h).data;
    const a: number[] = new Array(w * h);
    for (let i = 0; i < w * h; i++) a[i] = d[i * 4 + 3];
    return [done.length, ...done, ...a];
  },
  { typeface, letters, w: hd.w, h: hd.h },
);
await browser.close();
const nDone = drawn[0];
const alpha = drawn.slice(1 + nDone);
for (const i of drawn.slice(1, 1 + nDone)) {
  const [cx, cy, cw, ch] = letters[i].cell;
  for (let v = cy; v < cy + ch; v++) for (let u = cx; u < cx + cw; u++) cov[v * hd.w + u] = alpha[v * hd.w + u];
}
if (nDone !== letters.length) console.log(`${letters.length - nDone} letters not in the typeface: smoothed pixels`);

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
