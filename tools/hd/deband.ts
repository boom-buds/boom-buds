// HD pipeline: smooth gradients. The headings of a few pictures (the results, the bonus game, the draw, a team's
// victory) are 3D letters shaded top to bottom from pink through orange to yellow; in 256 colours the gradient is
// four or five flat stripes with a dithered seam between them, and the model, however asked, drew the stripes again.
// In their reference the letters' faces (their bright, saturated pink to yellow pixels within the heading) are
// blurred along the gradient, mostly up and down, so the model starts from the gradient itself; the letters'
// outlines and bevels, darker, are kept as they are.

/** The pictures with a striped heading, and the heading's rectangle in original pixels: x, y, w, h. */
export const GRADIENTS: Record<string, [number, number, number, number]> = {
  'screen-RESULTS': [100, 10, 465, 80],
  'screen-ROULETTE': [160, 15, 325, 180],
  'screen-DRAW': [200, 35, 245, 170],
  'screen-TEAM0': [165, 35, 360, 80],
};

/** blur of the letters' faces (original pixels): up and down, across */
const SIGMA_Y = 5, SIGMA_X = 1.5;

function face(r: number, g: number, b: number): boolean {
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  if (max < 150 || max - min < 0.35 * max) return false;
  // hue from magenta through red and orange to yellow
  let hue: number;
  if (max === r) hue = (60 * (g - b)) / (max - min);
  else if (max === g) hue = 120 + (60 * (b - r)) / (max - min);
  else hue = 240 + (60 * (r - g)) / (max - min);
  if (hue < 0) hue += 360;
  return hue >= 285 || hue <= 70;
}

/** Smooths the heading's faces of a w x h RGBA picture in place, within rect. */
export function deband(rgba: Uint8Array, w: number, h: number, rect: [number, number, number, number]): void {
  const [x0, y0, rw, rh] = rect;
  const on = new Uint8Array(w * h);
  for (let y = y0; y < Math.min(h, y0 + rh); y++) for (let x = x0; x < Math.min(w, x0 + rw); x++) {
    const i = (y * w + x) * 4;
    on[y * w + x] = +face(rgba[i], rgba[i + 1], rgba[i + 2]);
  }
  const ky = kernel(SIGMA_Y), kx = kernel(SIGMA_X), ry = (ky.length - 1) / 2, rx = (kx.length - 1) / 2;
  const src = rgba.slice();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!on[y * w + x]) continue;
    let s = 0, r = 0, g = 0, b = 0;
    for (let v = -ry; v <= ry; v++) for (let u = -rx; u <= rx; u++) {
      const X = x + u, Y = y + v;
      if (X < 0 || Y < 0 || X >= w || Y >= h || !on[Y * w + X]) continue;
      const k = ky[v + ry] * kx[u + rx], i = (Y * w + X) * 4;
      s += k, r += k * src[i], g += k * src[i + 1], b += k * src[i + 2];
    }
    const i = (y * w + x) * 4;
    rgba[i] = Math.round(r / s), rgba[i + 1] = Math.round(g / s), rgba[i + 2] = Math.round(b / s);
  }
}

function kernel(sigma: number): number[] {
  const r = Math.ceil(sigma * 2.5), k: number[] = [];
  for (let i = -r; i <= r; i++) k.push(Math.exp(-(i * i) / (2 * sigma * sigma)));
  return k;
}
