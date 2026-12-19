// HD pipeline: how much an HD picture is the original's pixels enlarged as blocks. Of all the lightness differences
// between neighbouring pixels inside it (both opaque: an outline is the original's, only moved, so it is left out),
// the share that falls on the original's pixel grid (every SCALE pixels): about a third (1 / SCALE) for a picture
// drawn anew, near 1 for blocks copied one by one, as the model does when it is shown the original's pixels (its
// dust, dithering and grain). It does not see a picture drawn as flat facets: the takes are also looked at, at full
// size (tools/hd/README.md). register.ts turns down a cel over GRID_MAX and reports each screen's; audit.ts lists
// them all.
import { SCALE as S } from './lib.ts';

/** drawn anew: a third or a little over; blocks: 0.6 to 1 */
export const GRID_MAX = 0.5;

/** The share of neighbour differences on the grid (0..1; 0 for a flat picture), of `rgba` (w x h, straight alpha). */
export function gridScore(rgba: Uint8Array, w: number, h: number): number {
  const L = new Float32Array(w * h);
  for (let o = 0; o < w * h; o++) L[o] = 0.3 * rgba[o * 4] + 0.59 * rgba[o * 4 + 1] + 0.11 * rgba[o * 4 + 2];
  const solid = (o: number) => rgba[o * 4 + 3] === 255;
  let on = 0, all = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = y * w + x;
    if (!solid(o)) continue;
    if (x + 1 < w && solid(o + 1)) {
      const e = (L[o + 1] - L[o]) ** 2;
      all += e;
      if (x % S === S - 1) on += e;
    }
    if (y + 1 < h && solid(o + w)) {
      const e = (L[o + w] - L[o]) ** 2;
      all += e;
      if (y % S === S - 1) on += e;
    }
  }
  return all ? on / all : 0;
}

/**
 * Sheets of line drawings (the level editor's tiles: a white frame along each tile's edges, black and white
 * patterns): their straight lines lie on the original's grid by design, so the check does not apply.
 */
export const LINES = new Set(['arena-1-tiles-0']);
