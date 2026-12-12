// A generated picture on a flat key colour (pure magenta by default) to an RGBA PNG: the key becomes see-through,
// edges get partial alpha by their distance from the key, and the key's tint is taken out of them. The result is
// cropped to what is left and scaled down to at most `size` pixels on its longer side (area average).
//
//   node tools/brand/key-out.ts <in.png> <out.png> [size=512] [key=ff00ff]
import { readFileSync } from 'node:fs';
import { readPng, writeRgbaPng } from '../lib/png.ts';

const [src, dst, sizeArg, keyArg] = process.argv.slice(2);
const size = Number(sizeArg ?? 512);
const key = parseInt(keyArg ?? 'ff00ff', 16);
const kr = key >> 16, kg = (key >> 8) & 255, kb = key & 255;
const img = readPng(readFileSync(src));
const { w, h } = img;
const rgba = new Float64Array(w * h * 4);
let x0 = w, y0 = h, x1 = -1, y1 = -1;
for (let i = 0; i < w * h; i++) {
  const r = img.rgba[i * 4], g = img.rgba[i * 4 + 1], b = img.rgba[i * 4 + 2];
  const d = Math.hypot(r - kr, g - kg, b - kb);
  // fully the key under 60, fully the picture over 150
  const a = Math.max(0, Math.min(1, (d - 60) / 90));
  let R = r, G = g, B = b;
  if (a > 0 && a < 1) {
    // un-mix the key: c = a * fg + (1 - a) * key
    R = Math.max(0, Math.min(255, (r - (1 - a) * kr) / a));
    G = Math.max(0, Math.min(255, (g - (1 - a) * kg) / a));
    B = Math.max(0, Math.min(255, (b - (1 - a) * kb) / a));
  }
  rgba.set([R, G, B, a], i * 4);
  if (a > 0.05) {
    const x = i % w, y = (i - x) / w;
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
}
const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
const s = Math.min(1, size / Math.max(cw, ch));
const ow = Math.max(1, Math.round(cw * s)), oh = Math.max(1, Math.round(ch * s));
const out = new Uint8Array(ow * oh * 4);
for (let y = 0; y < oh; y++) {
  const sy0 = y0 + y / s, sy1 = sy0 + 1 / s;
  for (let x = 0; x < ow; x++) {
    const sx0 = x0 + x / s, sx1 = sx0 + 1 / s;
    let r = 0, g = 0, b = 0, a = 0, area = 0;
    for (let py = Math.floor(sy0); py < Math.min(h, Math.ceil(sy1)); py++) {
      const wy = Math.min(sy1, py + 1) - Math.max(sy0, py);
      for (let px = Math.floor(sx0); px < Math.min(w, Math.ceil(sx1)); px++) {
        const k = (Math.min(sx1, px + 1) - Math.max(sx0, px)) * wy;
        const o = (py * w + px) * 4, al = rgba[o + 3];
        r += rgba[o] * al * k; g += rgba[o + 1] * al * k; b += rgba[o + 2] * al * k; a += al * k; area += k;
      }
    }
    const o = (y * ow + x) * 4;
    out[o] = a ? Math.round(r / a) : 0; out[o + 1] = a ? Math.round(g / a) : 0; out[o + 2] = a ? Math.round(b / a) : 0;
    out[o + 3] = Math.round((area ? a / area : 0) * 255);
  }
}
writeRgbaPng(dst, ow, oh, out);
console.log(`${dst}: ${ow} x ${oh}`);
