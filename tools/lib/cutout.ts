// Cut pictures out of a generated image (Antigravity's are JPEGs on a flat key colour, magenta #FF00FF unless said
// otherwise): the key colour becomes see-through, its spill on the edges and in reflections is taken out, and each
// separate object (left to right, then top to bottom) can be cropped on its own. Used by tools/brand/cutout.ts (Boom
// Buds' own sprites) and the HD pipeline (tools/hd/).
import { execFileSync } from 'node:child_process';

export interface Rgba { w: number; h: number; rgba: Uint8Array }

/** Any picture ffmpeg reads (PNG, JPEG, WebP...), as RGBA. */
export function decodeImage(path: string): Rgba {
  const probe = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', path]).toString().trim();
  const [w, h] = probe.split(',').map(Number);
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', path, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { maxBuffer: 1 << 30 });
  if (raw.length !== w * h * 4) throw new Error(`${path}: ${raw.length} bytes for ${w}x${h}`);
  return { w, h, rgba: new Uint8Array(raw.buffer, raw.byteOffset, raw.length) };
}

/** How much a colour looks like the key (0 not at all .. 1 the key itself). Magenta: red and blue well above green. */
function keyness(r: number, g: number, b: number, key: 'magenta' | 'green'): number {
  if (key === 'green') return Math.max(0, g - Math.max(r, b)) / 255;
  return Math.max(0, Math.min(r, b) - g) / 255;
}

/**
 * The key colour made see-through. A pixel is background when it looks like the key (keyness over `hi`) and is
 * joined to the picture's border by such pixels, so a pink reflection inside an object stays; the edge between
 * fades over keyness `lo`..`hi`. Pixels of the background and those within `reach` pixels of it then lose the key's
 * spill (their keyness), keeping their brightness; further in, colours stay (a purple jelly stays purple), but for holes of nearly pure key colour.
 */
/** keyness over which a pixel enclosed by an object is still background */
const HOLE = 0.6;

export function keyOut(img: Rgba, key: 'magenta' | 'green' = 'magenta', lo = 0.12, hi = 0.45, reach = 3): Rgba {
  const { w, h, rgba } = img;
  const n = w * h;
  const k = new Float32Array(n);
  for (let i = 0; i < n; i++) k[i] = keyness(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2], key);
  // the background: flood from the border through pixels that look like the key at least a little
  const bg = new Uint8Array(n);
  const stack: number[] = [];
  const push = (i: number) => {
    if (!bg[i] && k[i] > lo) { bg[i] = 1; stack.push(i); }
  };
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % w, y = (i - x) / w;
    if (x > 0) push(i - 1);
    if (x < w - 1) push(i + 1);
    if (y > 0) push(i - w);
    if (y < h - 1) push(i + w);
  }
  // where spill can be: the background grown by `reach`
  const near = bg.slice();
  for (let r = 0; r < reach; r++) {
    const prev = near.slice();
    for (let i = 0; i < n; i++) {
      if (prev[i]) continue;
      const x = i % w;
      if ((x > 0 && prev[i - 1]) || (x < w - 1 && prev[i + 1]) || (i >= w && prev[i - w]) || (i < n - w && prev[i + w])) near[i] = 1;
    }
  }
  const out = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    let r = rgba[i * 4], g = rgba[i * 4 + 1], b = rgba[i * 4 + 2];
    let a = 1;
    if (bg[i]) a = 1 - Math.min(1, Math.max(0, (k[i] - lo) / (hi - lo)));
    // a hole of nearly pure key colour inside an object (between a ring's coils, say) is background too
    else if (k[i] > HOLE) a = 0;
    // spill: take the key's share out (magenta: red and blue down to green's level, at most)
    const s = near[i] || k[i] > HOLE ? k[i] * 255 : 0;
    if (s > 0) {
      if (key === 'magenta') { r -= s; b -= s; } else g -= s;
      // keep the brightness the spill gave (a pink highlight becomes a light grey one)
      const add = (s * (key === 'magenta' ? 2 : 1)) / 3;
      r += add; g += add; b += add;
    }
    out[i * 4] = Math.max(0, Math.min(255, Math.round(r)));
    out[i * 4 + 1] = Math.max(0, Math.min(255, Math.round(g)));
    out[i * 4 + 2] = Math.max(0, Math.min(255, Math.round(b)));
    out[i * 4 + 3] = Math.round(a * (rgba[i * 4 + 3] / 255) * 255);
  }
  return { w, h, rgba: out };
}

export interface Box { x: number; y: number; w: number; h: number; area: number }

/**
 * The separate objects of a cut-out picture (alpha over half): their bounds, largest first unless `order` says
 * 'reading' (left to right in rows). Specks under `minShare` of the largest object are left out; objects whose
 * bounds overlap are one (a key sticking out of a car's roof, say).
 */
export function objects(img: Rgba, minShare = 0.02, order: 'size' | 'reading' = 'reading'): Box[] {
  const { w, h, rgba } = img;
  const lab = new Int32Array(w * h).fill(-1);
  const boxes: Box[] = [];
  const stack: number[] = [];
  for (let s = 0; s < w * h; s++) {
    if (lab[s] >= 0 || rgba[s * 4 + 3] < 128) continue;
    const id = boxes.length;
    let x0 = w, y0 = h, x1 = -1, y1 = -1, area = 0;
    lab[s] = id;
    stack.push(s);
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % w, y = (i - x) / w;
      area++;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = ny * w + nx;
        if (lab[j] < 0 && rgba[j * 4 + 3] >= 128) { lab[j] = id; stack.push(j); }
      }
    }
    boxes.push({ x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, area });
  }
  const big = Math.max(0, ...boxes.map((b) => b.area));
  let list = boxes.filter((b) => b.area >= big * minShare);
  // merge overlapping bounds until nothing changes
  for (let merged = true; merged; ) {
    merged = false;
    for (let i = 0; i < list.length && !merged; i++) for (let j = i + 1; j < list.length && !merged; j++) {
      const a = list[i], b = list[j];
      if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) {
        const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
        list[i] = { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y, area: a.area + b.area };
        list.splice(j, 1);
        merged = true;
      }
    }
  }
  if (order === 'size') return list.sort((a, b) => b.area - a.area);
  // rows: objects whose vertical middles are within half the tallest's height of each other
  const tall = Math.max(1, ...list.map((b) => b.h));
  return list.sort((a, b) => {
    const ra = Math.round((a.y + a.h / 2) / tall), rb = Math.round((b.y + b.h / 2) / tall);
    return ra !== rb ? ra - rb : a.x - b.x;
  });
}

/** A part of a picture (outside it: see-through), `pad` pixels added round the box. */
export function crop(img: Rgba, b: { x: number; y: number; w: number; h: number }, pad = 0): Rgba {
  const w = b.w + pad * 2, h = b.h + pad * 2;
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const sx = b.x - pad + x, sy = b.y - pad + y;
    if (sx < 0 || sy < 0 || sx >= img.w || sy >= img.h) continue;
    out.set(img.rgba.subarray((sy * img.w + sx) * 4, (sy * img.w + sx) * 4 + 4), (y * w + x) * 4);
  }
  return { w, h, rgba: out };
}
