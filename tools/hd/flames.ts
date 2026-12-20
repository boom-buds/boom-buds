// HD pipeline: the blast's flames (flames-0), drawn by this program, not by the model. A blast is a row of separate
// cels (its centre, the middle of each arm, the arms' tips) side by side; drawn one by one, from the 1997 art or by the
// model, their tongues broke off at every cell's edge and the arms changed width from one cel to the next, and a fire
// the model painted came out a smooth tube, the white player's all white and grey (steam, not fire). So the fire is a
// field of turbulence, as the 1997 cels are drawn: hottest on the arm's axis, cooling across it through the player's
// colour in flat bands (a smooth ramp made a cloud), its tongues long along the jet and thin across, its width swelling
// and narrowing, to a black, charred rim with ragged flicks and specks of soot, a crackling white-hot line along the axis and a
// white star at the centre. Every cel is a window onto it in the arena's coordinates:
//   - along an arm the field repeats once a cell (every middle cel of an arm is one frame), so middle follows middle
//     and the tip follows the last middle without a seam;
//   - the centre is the four arms' starts with a fireball over them; drawn too without each set of its arms, and an
//     arm's middle as its tip, for where the fire does not go on (register.ts: cels-var);
//   - the five states of the animation are five moments of the fire: it streams outward, a fifth of a cell each, and
//     churns, the fifth state leading back to the first; each arm another state at a time, so that the four do not
//     flicker alike.
// The colours are the 1997 cels' own: the body in the bomber's greens (which the game turns into the player's colour),
// the core white and the rim black (which stay white and black for every player, as in 1997). Every cel is its whole
// cell (40 x 36 pixels of the original), bigger than the 1997 frame (sprites.json carries the box: hdBox).
//
// Where a cel sits: anchor = (cell centre x + dx, cell feet y - 18 + dy) and its top left at anchor - hotspot (the
// flames' per-state offsets of the sequence: docs/re/graphics.md), so the cell's top left lies at (-20, -18) from the
// cell's centre, (-20 - dx + hx, -18 - dy + hy) from the frame's top left.

import { SCALE as S, type Manifest } from './lib.ts';

/** the cells' pitch, in the original's pixels */
const CELL_W = 40, CELL_H = 36;
type Dir = 'north' | 'east' | 'south' | 'west';
type Part = { kind: 'center' | 'mid' | 'tip'; dir: Dir | ''; state: number; dx: number; dy: number };

/** the flame part, state and offsets of each frame of the blast */
export function flameFrames(m: Manifest): Map<number, Part> {
  const out = new Map<number, Part>();
  for (const [name, states] of Object.entries(m.seqs)) {
    const k = name.match(/^flame (center|mid|tip)(north|east|south|west)? green$/);
    if (!k) continue;
    (states as unknown as [number, number, number][][]).forEach((st, state) => {
      const [f, dx, dy] = st[0];
      out.set(f, { kind: k[1] as Part['kind'], dir: (k[2] ?? '') as Part['dir'], state, dx, dy });
    });
  }
  return out;
}

/**
 * An HD frame's box, in the original's pixels: its size, and its top left from the original frame's top left. A
 * flame's is its whole cell; any other frame's its own.
 */
export function hdBox(m: Manifest, id: number, flames = flameFrames(m)): { w: number; h: number; ox: number; oy: number } {
  const [, , , w, h, hx, hy] = m.frames[id];
  const p = flames.get(id);
  return p ? { w: CELL_W, h: CELL_H, ox: -CELL_W / 2 - p.dx + hx, oy: -CELL_H / 2 - p.dy + hy } : { w, h, ox: 0, oy: 0 };
}

// ---------------------------------------------------------------------------------------------- the fire

const hash = (i: number, j: number, k: number, seed: number) => {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(k, 1440662683) ^ Math.imul(seed, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
};
const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
const mod = (a: number, n: number) => ((a % n) + n) % n;
/** gradient noise in 3D, periodic in x (px lattice cells) and z (pz), about -1..1 */
function pnoise(x: number, y: number, z: number, px: number, pz: number, seed: number): number {
  const x0 = Math.floor(x), y0 = Math.floor(y), z0 = Math.floor(z);
  const fx = x - x0, fy = y - y0, fz = z - z0;
  const g = (i: number, j: number, k: number, dx: number, dy: number, dz: number) => {
    const h = hash(mod(i, px), j, mod(k, pz), seed);
    // a gradient on the unit sphere from the hash
    const th = h * 6.283185, ph = Math.acos(2 * hash(mod(i, px), j, mod(k, pz), seed + 7) - 1);
    return Math.sin(ph) * Math.cos(th) * dx + Math.sin(ph) * Math.sin(th) * dy + Math.cos(ph) * dz;
  };
  const u = fade(fx), v = fade(fy), w = fade(fz);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  return 1.6 * l(
    l(l(g(x0, y0, z0, fx, fy, fz), g(x0 + 1, y0, z0, fx - 1, fy, fz), u), l(g(x0, y0 + 1, z0, fx, fy - 1, fz), g(x0 + 1, y0 + 1, z0, fx - 1, fy - 1, fz), u), v),
    l(l(g(x0, y0, z0 + 1, fx, fy, fz - 1), g(x0 + 1, y0, z0 + 1, fx - 1, fy, fz - 1), u), l(g(x0, y0 + 1, z0 + 1, fx, fy - 1, fz - 1), g(x0 + 1, y0 + 1, z0 + 1, fx - 1, fy - 1, fz - 1), u), v),
    w);
}
/** fbm of pnoise: s in [0,1) periodic along (n lattice cells a period), y in lattice units, t in [0,1) periodic (2 cells) */
function pfbm(s: number, y: number, t: number, n: number, seed: number, oct = 5, gain = 0.5): number {
  let sum = 0, amp = 1, norm = 0, f = 1;
  for (let o = 0; o < oct; o++) {
    sum += amp * pnoise(s * n * f + o * 0.381 + 0.217, y * f + o * 0.613 + 0.29, t * 2 * f + o * 0.47 + 0.13, n * f, 2 * f, seed + o * 131);
    norm += amp; amp *= gain; f *= 2;
  }
  return sum / norm;
}
const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** the fire at a point: how much of it is there (0..1), how hot (0: black soot, 1: the brightest green), and how much
 * of the white-hot core and of its pale glow */
interface Fld { body: number; heat: number; core: number; halo: number }
const NONE: Fld = { body: 0, heat: 0, core: 0, halo: 0 };

/** the fire's measures, in HD pixels: the arm's half-width, the fireball's radius, where the fire stops short of the
 *  cell's sides along an arm; and how strong its turbulence and streaks are, how steeply it cools across, how many cells
 *  it streams over the five states */
const W_IN = 50, CHAR = 0.72, BALL = 44, HOT = 0.7, TURB = 1.4, STREAK = 0.6, CONE = 1.4, FLOW = 1, BANDS = 8;

/**
 * An arm at s (0..1 along one cell, outward; the fire repeats once a cell) and d (across, HD pixels from the axis), in
 * state st; edge: how far the cell reaches across (the fire fades out before it); tipU: in the tip cel, how far into it
 * (0..1), where the arm rounds off.
 */
function arm(s: number, d: number, st: number, seed: number, edge: number, tipU = -1): Fld {
  // the fire streams outward and churns (t: the state, its noise looping over the five)
  const t = st / 5, f = s - t * FLOW;
  // the turbulence pushes the fire about (domain warp), and breaks it up
  const wx = pfbm(f, d / 30, t, 3, seed + 1, 3), wy = pfbm(f, d / 30 + 5.2, t, 3, seed + 2, 3);
  const fs = f + wx * 0.08, dv = d + wy * 12;
  // (half of it long tongues along the jet, thin across: a cloud without them)
  const turb = 0.5 * pfbm(fs, dv / 20, t, 4, seed + 3, 5, 0.55) + 0.5 * pfbm(fs, dv / 8, t, 2, seed + 17, 4, 0.5);
  // each side a little wider or narrower here and there
  let W = W_IN * (1 + 0.22 * pfbm(f, d < 0 ? 11.3 : 17.9, t, 3, seed + 13, 4, 0.6));
  let coreK = 1, tipK = 1;
  if (tipU >= 0) {
    // the tip: rounding off by e, cooler towards its end, its core gone before it
    const e = 0.78, a0 = 0.15;
    W *= Math.max(0.001, tipU <= a0 ? 1 : Math.sqrt(Math.max(0, 1 - ((tipU - a0) / (e - a0)) ** 2)));
    coreK = smooth(e - 0.12, a0 + 0.1, tipU);
    tipK = 0.55 + 0.45 * smooth(e + 0.05, a0, tipU);
  }
  // hottest on the axis, cooling across, the turbulence strongest at the sides; ragged flicks near the edge; faded out
  // before the cell's side
  const q = Math.abs(dv) / W;
  const H = HOT - Math.pow(q, CONE) + turb * TURB * (0.7 + 0.3 * Math.min(1, q)) - smooth(edge - 12, edge, Math.abs(d)) * 1.6 + pfbm(f, d / 4, t, 36, seed + 12, 3) * 0.6 * smooth(0.55, 1, q);
  // specks of soot flying off beyond the edge
  if (H < -0.02) {
    if (H < -0.35) return NONE;
    const sp = smooth(0.3, 0.42, pfbm(f, d / 3, t, 48, seed + 16, 2)) * smooth(-0.35, -0.12, H) * smooth(edge, edge - 6, Math.abs(d));
    return sp ? { body: sp, heat: 0, core: 0, halo: 0 } : NONE;
  }
  // streaks along the jet: ridged noise, long along it and thin across
  const rid = 1 - Math.abs(pfbm(fs + 0.3, dv / 5, t, 2, seed + 14, 4, 0.5)) * 2.2;
  // a charred black rim inside the edge, its inner side jagged too
  const char = smooth(CHAR + 0.06, CHAR - 0.06, q + 0.22 * pfbm(f, d / 4, t, 30, seed + 15, 3) - 0.25 * Math.max(0, H - 0.6));
  const heat = Math.max(0, Math.min(1, (H / 1.05) * (0.8 + STREAK * rid))) * tipK * char;
  // the white-hot core: a crackling line along the axis, flaring and dimming
  const cd = Math.abs(d - pfbm(f, 3.3, t, 3, seed + 8, 4) * 8);
  const brk = 0.6 + 0.4 * smooth(-0.2, 0.2, pfbm(f + wx * 0.1, 6.6, t, 3, seed + 10, 4));
  const cw = 3.2 + (pfbm(f, 5.5, t, 9, seed + 11, 2) + 0.5) * 2.4;
  return {
    body: smooth(-0.02, 0.02, H) * smooth(edge, edge - 6, Math.abs(d)),
    heat,
    core: Math.exp(-((cd / cw) ** 2)) * brk * coreK,
    halo: Math.exp(-((cd / 10) ** 2)) * (0.5 + 0.5 * brk) * coreK,
  };
}

/** heat to colour: black soot, then the 1997 cels' greens from the darkest to the brightest */
const RAMP: [number, number, number, number][] = [
  [0, 0, 0, 0], [0.15, 0, 0, 0], [0.19, 0, 16, 0], [0.22, 12, 32, 0], [0.26, 4, 64, 0], [0.31, 4, 108, 0], [0.4, 4, 168, 0], [0.53, 0, 208, 0], [0.68, 0, 236, 0], [0.85, 0, 252, 0], [1, 48, 252, 48],
];
function ramp(h: number): [number, number, number] {
  for (let i = 1; i < RAMP.length; i++) if (h <= RAMP[i][0]) {
    const a = RAMP[i - 1], b = RAMP[i], t = (h - a[0]) / (b[0] - a[0]);
    return [a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t];
  }
  return [48, 252, 48];
}
/** heat in BANDS steps, each with a narrow soft edge: flat tones as in the 1997 cels, which a smooth ramp made a cloud */
const bands = (h: number) => { const v = h * BANDS, i = Math.floor(v); return Math.min(1, (i + smooth(0.35, 0.65, v - i)) / BANDS); };
/** premultiplied colour and coverage: the core's glow pale green (the player's colour, paler), the core white (white
 *  for every player, as the 1997 cels' index 72) */
function colourOf(F: Fld): [number, number, number, number] {
  if (!F.body) return [0, 0, 0, 0];
  let c = ramp(bands(F.heat));
  const hl = [150, 252, 140], wh = [240, 248, 252];
  const h = Math.min(1, F.halo) * smooth(0.25, 0.6, F.heat), k = Math.min(1, F.core) * smooth(0.3, 0.6, F.heat);
  c = c.map((v, i) => v + (hl[i] - v) * h) as typeof c;
  c = c.map((v, i) => v + (wh[i] - v) * k) as typeof c;
  return [c[0] * F.body, c[1] * F.body, c[2] * F.body, F.body];
}

/** A pixel of the cel takes the player's colour: a green (the soot's black and the core's white stay as they are). */
export function flamePlayer(r: number, g: number, b: number): boolean {
  const m = Math.max(r, b);
  return g > m * 1.08 && g - m > 6;
}

/** each arm a fire of its own, and another state at a time, so that the four do not flicker alike */
const SEED: Record<Dir, number> = { east: 1000, west: 2000, north: 3000, south: 4000 };
const SHIFT: Record<Dir, number> = { east: 0, west: 2, north: 1, south: 3 };
function armAt(d: Dir, u: number, v: number, state: number, tip: boolean): Fld {
  const vert = d === 'north' || d === 'south';
  const P = vert ? CELL_H * S : CELL_W * S, edge = ((vert ? CELL_W : CELL_H) * S) / 2 - 2;
  const st = (state + SHIFT[d]) % 5;
  return arm(tip ? u / P : mod(u, P) / P, v, st, SEED[d], edge, tip ? u / P : -1);
}
const max = (a: Fld, b: Fld): Fld => ({ body: Math.max(a.body, b.body), heat: a.body * a.heat >= b.body * b.heat ? a.heat : b.heat, core: Math.max(a.core, b.core), halo: Math.max(a.halo, b.halo) });

/** the centre's arms (flameCel): north, east, south, west */
export const ARM_N = 1, ARM_E = 2, ARM_S = 4, ARM_W = 8, ARMS = 15;

/**
 * The HD cel (its whole cell, hdBox, at 3x: RGBA, straight colours) of one frame of the blast: the arm's middle or
 * tip, or the centre. The centre with `arms`: those of its four arms that go on into the next cell (the game draws
 * the one without the others where a wall or the arena's edge stops an arm, so that its fire does not end in a
 * straight cut at the cell's side: the 1997 centre always had all four).
 */
export function flameCel(part: Part, arms = ARMS): Uint8Array {
  const { kind, dir, state } = part;
  const CW = CELL_W * S, CH = CELL_H * S;
  const out = new Uint8Array(CW * CH * 4), hw = CW / 2, hh = CH / 2;
  for (let Y = 0; Y < CH; Y++) for (let X = 0; X < CW; X++) {
    const x = X + 0.5 - hw, y = Y + 0.5 - hh;
    let F: Fld;
    if (kind === 'center') {
      const h = x >= 0 ? (arms & ARM_E ? armAt('east', x + hw, y, state, false) : NONE) : arms & ARM_W ? armAt('west', hw - x, y, state, false) : NONE;
      const v = y >= 0 ? (arms & ARM_S ? armAt('south', y + hh, x, state, false) : NONE) : arms & ARM_N ? armAt('north', hh - y, x, state, false) : NONE;
      F = max(h, v);
      // the burst: a ball of the same fire, a white star at its heart
      const r = Math.hypot(x, y), t = state / 5;
      const turb = pfbm(x / 132 + 0.5, y / 22, t, 6, 77, 5, 0.55);
      // (faded out before the cell's sides)
      const fade = smooth(hw - 2, hw - 10, Math.abs(x)) * smooth(hh - 2, hh - 10, Math.abs(y));
      const H = 1 - Math.pow(r / BALL, CONE) + turb * TURB * (0.45 + 0.55 * Math.min(1, r / BALL)) - (1 - fade) * 1.6;
      if (H > -0.02 && fade > 0) {
        const star = Math.max(Math.exp(-((r / 11) ** 2)), Math.exp(-((x / 3.5) ** 2) - (y / 34) ** 2), Math.exp(-((y / 3.5) ** 2) - (x / 38) ** 2));
        const b = smooth(-0.02, 0.02, H) * fade;
        F = max(F, { body: b, heat: Math.max(0, Math.min(1, H / 1.05)), core: star, halo: Math.exp(-((r / 26) ** 2)) });
      }
    } else {
      const d = dir as Dir, horiz = d === 'east' || d === 'west';
      const u = d === 'east' ? x + hw : d === 'west' ? hw - x : d === 'south' ? y + hh : hh - y;
      F = armAt(d, u, horiz ? y : x, state, kind === 'tip');
    }
    const c = colourOf(F);
    if (c[3] < 1 / 255) continue;
    const o = (Y * CW + X) * 4;
    out[o] = Math.round(Math.min(255, c[0] / c[3])); out[o + 1] = Math.round(Math.min(255, c[1] / c[3])); out[o + 2] = Math.round(Math.min(255, c[2] / c[3])); out[o + 3] = Math.round(c[3] * 255);
  }
  return out;
}

