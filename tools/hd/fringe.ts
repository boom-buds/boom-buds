// HD pipeline: the magenta fringe of the arenas' tiles. The 1997 tiles were rendered over magenta, and some of their
// pixels are tinted by it (palette index 15, 244,0,244; 17, 244,48,252; 8, 232,64,180...), along cracks, at edges,
// among sparks. They are the very colour of the reference's background: told in words that they were flaws, the
// model still drew them as holes or as cracks glowing magenta (pilots W and X, December 2026). So they are given in
// their neighbours' colours: in the reference (plan.ts), in the original where it fills in (register.ts), and the
// colours are not pulled back towards them (register.ts correct()).

/** the subjects whose sprites have the fringe: the arenas' tiles (not the editor's line drawings, arena -1) */
export const fringed = (subject: string) => /^arena\d/.test(subject);

/** how magenta a colour is (red and blue over green, 0..255) */
export const magenta = (r: number, g: number, b: number) => Math.min(r, b) - g;

/** a palette colour this magenta is the fringe */
const FRINGE = 100;
export const isFringe = (v: number, pal: Uint8Array) => magenta(pal[v * 3], pal[v * 3 + 1], pal[v * 3 + 2]) > FRINGE;

/**
 * The pixels `bad` names given the mean colour of their drawn neighbours that are not bad, a ring at a time (up to
 * 8): `drawn` says which pixels are part of the sprite. RGBA in place.
 */
export function unfringe(rgba: Uint8Array, w: number, h: number, bad: Uint8Array, drawn: (i: number) => boolean): void {
  bad = bad.slice();
  for (let pass = 0, left = 1; left && pass < 8; pass++) {
    left = 0;
    const next = bad.slice();
    for (let i = 0; i < w * h; i++) {
      if (!bad[i]) continue;
      const x = i % w, y = (i / w) | 0, sum = [0, 0, 0];
      let n = 0;
      for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
        const u = x + a, v = y + b, k = v * w + u;
        if (u < 0 || v < 0 || u >= w || v >= h || bad[k] || !drawn(k)) continue;
        for (let c = 0; c < 3; c++) sum[c] += rgba[k * 4 + c];
        n++;
      }
      if (n) rgba.set(sum.map((s) => Math.round(s / n)), i * 4), (next[i] = 0);
      else left = 1;
    }
    bad.set(next);
  }
}
