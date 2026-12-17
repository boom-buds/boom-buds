// The HD artwork's colours (tools/hd/README.md), shared by register.ts and Boom Buds' own artwork
// (tools/brand/boombuds-sprites.ts, arena-toybox.ts): an HD picture in true colour turned into palette indices (the
// 256-colour HD artwork), and the true-colour HD artwork's own format.

/** The nearest palette colour, exactly (weighted distance, as the eye sees), among `allowed`, remembered by colour. */
export function nearestOf(p: Uint8Array, allowed: readonly number[]): (r: number, g: number, b: number) => number {
  const memo = new Map<number, number>();
  return (r, g, b) => {
    const key = (r << 16) | (g << 8) | b;
    let best = memo.get(key);
    if (best !== undefined) return best;
    let bd = Infinity;
    best = allowed[0];
    for (const i of allowed) {
      const dr = r - p[i * 3], dg = g - p[i * 3 + 1], db = b - p[i * 3 + 2];
      const rm = (r + p[i * 3]) / 2;
      const d = (2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db;
      if (d < bd) { bd = d; best = i; }
    }
    memo.set(key, best);
    return best;
  };
}

/**
 * RGBA to palette indices by error diffusion (Floyd-Steinberg, serpentine), each pixel to the exact nearest colour of
 * the set `setOf(pixel)` gives (-1: the pixel is left alone, 0 written, and no error crosses it). Palettes often lack an
 * area's colour (the main menu's navy sky, a neutral black among reds, the Egypt floor's sand): diffusion keeps each
 * area's average colour, as the original's own dithering does. Until December 2026 sprites and fields had an ordered
 * dithering through a 15-bit table, which stippled smooth areas in a fixed pattern and darkened or tinted the darks
 * (the sewer's black bolt holes came out dark red); a pattern dithering (Knoll's) was tried too: no better than
 * diffusion, with a visible grid.
 */
export function diffuse(
  rgba: Uint8Array,
  W: number,
  H: number,
  nearest: ((r: number, g: number, b: number) => number)[],
  setOf: (o: number) => number,
  p: Uint8Array,
  out: Uint8Array,
): void {
  let cur = new Float32Array((W + 2) * 3), next = new Float32Array((W + 2) * 3);
  for (let y = 0; y < H; y++) {
    const ltr = (y & 1) === 0;
    for (let k = 0; k < W; k++) {
      const x = ltr ? k : W - 1 - k;
      const o = y * W + x;
      const e = (x + 1) * 3;
      const set = setOf(o);
      if (set < 0) continue;
      const c0 = Math.max(0, Math.min(255, rgba[o * 4] + cur[e]));
      const c1 = Math.max(0, Math.min(255, rgba[o * 4 + 1] + cur[e + 1]));
      const c2 = Math.max(0, Math.min(255, rgba[o * 4 + 2] + cur[e + 2]));
      const v = nearest[set](Math.round(c0), Math.round(c1), Math.round(c2));
      out[o] = v;
      const dir = ltr ? 3 : -3;
      const err = [c0 - p[v * 3], c1 - p[v * 3 + 1], c2 - p[v * 3 + 2]];
      for (let ch = 0; ch < 3; ch++) {
        cur[e + dir + ch] += (err[ch] * 7) / 16;
        next[e - dir + ch] += (err[ch] * 3) / 16;
        next[e + ch] += (err[ch] * 5) / 16;
        next[e + dir + ch] += err[ch] / 16;
      }
    }
    [cur, next] = [next, cur];
    next.fill(0);
  }
}

/**
 * Colours of the edge: a pixel the background shows through (alpha under `solid`) takes the colour of the nearest
 * solid pixel (within `reach`), so that its colour is the object's alone; keyed out of magenta, an edge pixel is a mix of
 * both, which the spill removal leaves grey: the dark dotted rim the sprites had.
 */
export function bleedEdges(rgba: Uint8Array, W: number, H: number, solid = 250, reach = 4): void {
  const done = new Uint8Array(W * H);
  for (let o = 0; o < W * H; o++) if (rgba[o * 4 + 3] >= solid) done[o] = 1;
  for (let r = 0; r < reach; r++) {
    const add: number[] = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const o = y * W + x;
      if (done[o] || !rgba[o * 4 + 3]) continue;
      let n = 0, t0 = 0, t1 = 0, t2 = 0;
      for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
        const X = x + a, Y = y + b;
        if (X < 0 || Y < 0 || X >= W || Y >= H || !done[Y * W + X]) continue;
        const q = (Y * W + X) * 4;
        t0 += rgba[q]; t1 += rgba[q + 1]; t2 += rgba[q + 2]; n++;
      }
      if (n) add.push(o, Math.round(t0 / n), Math.round(t1 / n), Math.round(t2 / n));
    }
    if (!add.length) break;
    for (let i = 0; i < add.length; i += 4) {
      const o = add[i];
      rgba[o * 4] = add[i + 1]; rgba[o * 4 + 1] = add[i + 2]; rgba[o * 4 + 2] = add[i + 3];
      done[o] = 1;
    }
  }
}

/**
 * A true-colour HD frame as the game loads it (src/engine/gl/Renderer.ts, SPRITE_TC_FS): RGBA, the colour as it is
 * (not premultiplied), and in the alpha byte the coverage (0..127, 7 bits) plus 128 on a pixel of the player's colour
 * (over one of the original's player-colour indices), which the game turns into each player's colour. 0: see-through.
 */
export function encodeTc(rgba: Uint8Array, player: (o: number) => boolean): Uint8Array {
  const n = rgba.length / 4;
  const out = new Uint8Array(n * 4);
  for (let o = 0; o < n; o++) {
    const a7 = Math.round((rgba[o * 4 + 3] * 127) / 255);
    if (!a7) continue;
    out[o * 4] = rgba[o * 4];
    out[o * 4 + 1] = rgba[o * 4 + 1];
    out[o * 4 + 2] = rgba[o * 4 + 2];
    out[o * 4 + 3] = a7 + (player(o) ? 128 : 0);
  }
  return out;
}

