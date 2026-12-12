// Boom Buds' own arena, "The Toy Box" (arena 12, level index 11): its field picture, made from original artwork
// (tools/brand/sprites/toybox-walls.png: the box's painted walls; toybox-floor.png: its floorboards) and turned into
// the game's 8-bit palette like every field: public/data/screens/FIELD11.bin.gz, .pal. Its tiles (toy blocks and
// cardboard boxes) are sprites, built by boombuds-sprites.ts.
//
// The picture follows the fields of the 1997 game: the arena's cells from (20, 68) to (620, 464), the walls around
// them, and the box of the scores at the top (index 0, drawn over by the game).
//
//   node tools/brand/arena-toybox.ts
import { readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { readPng } from '../lib/png.ts';

const W = 640, H = 480;
const GRID = { x0: 20, y0: 68, x1: 620, y1: 464 };
const lut = readFileSync('public/data/lut555.bin');
const walls = readPng(readFileSync('tools/brand/sprites/toybox-walls.png'));
const floor = readPng(readFileSync('tools/brand/sprites/toybox-floor.png'));

/** piecewise linear: the walls picture's floor edges (x 54..906, y 60..686 of 960 x 720) land on the cells' edges */
function piece(v: number, from: number[], to: number[]): number {
  for (let i = 1; i < to.length; i++) if (v <= to[i]) return from[i - 1] + ((v - to[i - 1]) * (from[i] - from[i - 1])) / (to[i] - to[i - 1]);
  return from[from.length - 1];
}
const XS = { from: [0, 54, 906, 960], to: [0, GRID.x0, GRID.x1, W] };
const YS = { from: [0, 60, 686, 720], to: [0, GRID.y0, GRID.y1, H] };

function sample(img: { w: number; h: number; rgba: Uint8Array }, x: number, y: number): number[] {
  const xi = Math.min(img.w - 1, Math.max(0, Math.floor(x))), yi = Math.min(img.h - 1, Math.max(0, Math.floor(y)));
  const o = (yi * img.w + xi) * 4;
  return [img.rgba[o], img.rgba[o + 1], img.rgba[o + 2]];
}

/** 4 x 4 samples a pixel */
function pixel(x: number, y: number): number[] {
  const inGrid = x >= GRID.x0 && x < GRID.x1 && y >= GRID.y0 && y < GRID.y1;
  const acc = [0, 0, 0];
  for (let sy = 0; sy < 4; sy++) for (let sx = 0; sx < 4; sx++) {
    const u = x + (sx + 0.5) / 4, v = y + (sy + 0.5) / 4;
    const c = inGrid
      ? sample(floor, ((u - GRID.x0) * floor.w) / (GRID.x1 - GRID.x0), ((v - GRID.y0) * floor.h) / (GRID.y1 - GRID.y0))
      : sample(walls, piece(u, XS.from, XS.to), piece(v, YS.from, YS.to));
    for (let k = 0; k < 3; k++) acc[k] += c[k] / 16;
  }
  if (inGrid) {
    // the walls' shadow on the floor, along the top and the left
    const d = Math.min(x - GRID.x0, (y - GRID.y0) * 1.2);
    const f = d < 10 ? 0.6 + 0.04 * d : 1;
    for (let k = 0; k < 3; k++) acc[k] *= f;
  }
  return acc;
}

// a 4 x 4 ordered dither of a quarter step of RGB555, so that the floor's gradients do not band
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const out = new Uint8Array(W * H);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const c = pixel(x, y);
  const t = (BAYER[(y & 3) * 4 + (x & 3)] / 16 - 0.5) * 4;
  const q = c.map((v) => Math.min(255, Math.max(0, Math.round(v + t))));
  out[y * W + x] = lut[((q[0] >> 3) << 10) | ((q[1] >> 3) << 5) | (q[2] >> 3)] || 1;
}
// the box of the scores (as in FIELD0..10)
for (let y = 5; y <= 41; y++) for (let x = 6; x <= 633; x++) out[y * W + x] = 0;

writeFileSync('public/data/screens/FIELD11.bin.gz', gzipSync(out, { level: 9 }));
// the fields' own palette is not used (the game palette is): the same as the others'
copyFileSync('public/data/screens/FIELD0.pal', 'public/data/screens/FIELD11.pal');
console.log('public/data/screens/FIELD11.*');
