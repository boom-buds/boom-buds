// HD pipeline: the blast's flames (flames-0), drawn here rather than by the model. A blast is a row of separate cels
// (its centre, the middle of each arm, the arms' tips) side by side: drawn one by one, from the 1997 art or by the
// model, their tongues and streaks broke off at every cell's edge, and the arms changed width from one cel to the next.
// Here every cel is a window onto one field, in the arena's coordinates: a beam of plasma along each arm (a white-hot
// core through bright green to a dark green edge, licking tongues along both sides and streaks flowing outwards), the
// tips rounded off, a burst at the centre. Its patterns repeat with the cells (40 x 36 pixels of the original), so a
// cel's edge always meets its neighbour's. Drawn in green, which the game turns into the player's colour.
//
// Where a cel sits: anchor = (cell centre x + dx, cell feet y - 18 + dy) and its top left at anchor - hotspot (the
// flames' per-state offsets of the sequence: docs/re/graphics.md), so a pixel (x, y) of the cel lies at
// (dx - hx + x, dy - hy + y) from the cell's centre.

import { SCALE as S, type Manifest } from './lib.ts';

/** the cells' pitch, in the original's pixels */
const CELL_W = 40, CELL_H = 36;
/** how far the beams' tongues reach out of them, and the room their soft edge takes */
const TONGUE = 1.8, GLOW = 0.3;
/** where the tips end, from the cell's centre (as in the 1997 art) */
const TIP_END = 17;
/** the centre's burst */
const BURST = 13;

type Part = { kind: 'center' | 'mid' | 'tip'; dir: 'north' | 'east' | 'south' | 'west' | '' };

/**
 * Each arm's axis (across it, from the cell's centre) and half-width at each state: the middle of the room its cels
 * (the middle and the tip) leave across it, and that room less the tongues and the soft edge. The 1997 arms are not on one
 * line (the east arm 3 pixels above the west one); the centre's beams go from one arm's to the other's.
 */
export function armShapes(m: Manifest): Record<string, { axis: number; half: number }[]> {
  const out: Record<string, { axis: number; half: number }[]> = {};
  for (const dir of ['north', 'east', 'south', 'west']) {
    const vert = dir === 'north' || dir === 'south';
    const range = (name: string, state: number) => {
      const [f, dx, dy] = (m.seqs[`flame ${name}${dir} green`] as unknown as [number, number, number][][])[state][0];
      const [, , , w, h, hx, hy] = m.frames[f];
      return vert ? [dx - hx, dx - hx + w] : [dy - hy, dy - hy + h];
    };
    out[dir] = [0, 1, 2, 3, 4].map((state) => {
      const a = range('mid', state), b = range('tip', state);
      const lo = Math.max(a[0], b[0]), hi = Math.min(a[1], b[1]);
      return { axis: (lo + hi) / 2, half: (hi - lo) / 2 - TONGUE - GLOW };
    });
  }
  return out;
}

/** the flame part, state and offsets of each frame of the blast */
export function flameFrames(m: Manifest): Map<number, Part & { state: number; dx: number; dy: number }> {
  const out = new Map<number, Part & { state: number; dx: number; dy: number }>();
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

const TAU = Math.PI * 2;
const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * One side's edge along a beam: how far its tongues reach at `u` (pixels along the beam, repeating with the cell),
 * at a state of the animation; `flow` moves the tongues outwards from the blast's centre.
 */
function tongue(u: number, period: number, state: number, side: number, flow: number): number {
  const p = (TAU * (u - flow * state * 5)) / period;
  const ph = side * 1.7 + state * 0.9;
  return TONGUE * (0.55 * Math.sin(p + ph) + 0.3 * Math.sin(3 * p + 2.1 * ph + 0.5) + 0.15 * Math.sin(5 * p - ph));
}

/** streaks inside the beam, flowing outwards: 0..1 */
function streak(u: number, v: number, period: number, state: number, flow: number): number {
  const p = (TAU * (u - flow * state * 7)) / period;
  return 0.5 + 0.5 * Math.sin(3 * p + v * 1.1 + 0.8 * Math.sin(p + state * 1.4));
}

type Field = { d: number; s: number; c: number };

/**
 * The field of a beam at (u along it, v across it from its axis): its distance d (0 at the axis, 1 at its edge), its
 * streaks s, and c, the distance from its white-hot core (a narrower, wavering line along it: 1 at the core's edge).
 */
function beam(u: number, v: number, half0: number, period: number, state: number, flow: number, taper: number): Field {
  const half = (half0 + tongue(u, period, state, v < 0 ? -1 : 1, flow)) * taper;
  const p = (TAU * (u - flow * state * 6)) / period;
  const core = half0 * taper * (0.34 + 0.07 * Math.sin(2 * p + state) + 0.04 * Math.sin(5 * p - 2 * state));
  const wave = 0.9 * Math.sin(p + 0.7 * state) + 0.4 * Math.sin(3 * p - state);
  return { d: half > 0.01 ? Math.abs(v) / half : 99, s: streak(u, v, period, state, flow), c: core > 0.01 ? Math.abs(v - wave * taper) / core : 99 };
}

/** a tip's rounding: 1 along the beam, falling to 0 over a round cap that ends `end` pixels out along the arm */
function tipTaper(along: number, state: number, half: number): number {
  const end = TIP_END + 0.6 * Math.sin(state * 2.3);
  const out = end - along; // how far inside the end
  if (out <= 0) return 0;
  const r = half + 1.5;
  return out >= r ? 1 : Math.sqrt(1 - ((r - out) / r) ** 2);
}

const mix = (a: number[], b: number[], t: number) => a.map((v, i) => v + (b[i] - v) * t);
/** the flame's greens, from its edge in: dark, deep, bright, pale (the game turns them into the player's colour) */
const EDGE = [0, 92, 18], DEEP = [14, 178, 30], BRIGHT = [70, 240, 70], PALE = [180, 255, 170], WHITE = [246, 255, 242];

/** the colour of the field: RGBA, 0..255 */
function shade({ d, s, c }: Field): [number, number, number, number] {
  let col = mix(EDGE, DEEP, smooth(1.0, 0.78, d));
  col = mix(col, BRIGHT, smooth(0.8, 0.45, d) * (0.55 + 0.45 * s));
  col = mix(col, PALE, smooth(0.6, 0.25, d) * (0.35 + 0.4 * s));
  col = mix(col, WHITE, Math.exp(-1.4 * c * c));
  const a = smooth(1.07, 0.9, d);
  return [col[0], col[1], col[2], a * 255];
}

/** The HD cel (3x) of one frame of the blast. */
export function flameCel(m: Manifest, frameId: number, part: Part & { state: number; dx: number; dy: number }, arms: Record<string, { axis: number; half: number }[]>): Uint8Array {
  const [, , , w, h, hx, hy] = m.frames[frameId];
  const fw = w * S, fh = h * S, out = new Uint8Array(fw * fh * 4);
  const { kind, dir, state, dx, dy } = part;
  const horiz = dir === 'east' || dir === 'west';
  // the cel's own box, from the cell's centre: the edge fades out before its sides across the beam
  const x0 = dx - hx, y0 = dy - hy, x1 = x0 + w, y1 = y0 + h;
  for (let Y = 0; Y < fh; Y++) for (let X = 0; X < fw; X++) {
    const x = x0 + (X + 0.5) / S, y = y0 + (Y + 0.5) / S;
    let best: Field = { d: 99, s: 0, c: 99 };
    const take = (f: Field) => { if (f.d < best.d) best = { ...f, c: Math.min(f.c, best.c) }; else best.c = Math.min(best.c, f.c); };
    // the beams: u along, v across; tongues flow away from the centre (east and south positive)
    // an arm's axis and half-width; across the centre, from one arm's to the other's
    const lerp = (a: { axis: number; half: number }, b: { axis: number; half: number }, t: number) => ({ axis: a.axis + (b.axis - a.axis) * t, half: a.half + (b.half - a.half) * t });
    const hArm = kind === 'center' ? lerp(arms.west[state], arms.east[state], smooth(x0, x0 + CELL_W, x)) : arms[dir][state];
    const vArm = kind === 'center' ? lerp(arms.north[state], arms.south[state], smooth(y0, y0 + CELL_H, y)) : arms[dir][state];
    const hBeam = (taper: number, flow: number) => beam(x, y - hArm.axis, hArm.half, CELL_W, state, flow, taper);
    const vBeam = (taper: number, flow: number) => beam(y, x - vArm.axis, vArm.half, CELL_H, state, flow, taper);
    if (kind === 'center') {
      const cx = vArm.axis, cy = hArm.axis;
      take(hBeam(1, x < cx ? -1 : 1));
      take(vBeam(1, y < cy ? -1 : 1));
      const rx = x - cx, ry = y - cy, r = Math.hypot(rx, ry), th = Math.atan2(ry, rx);
      const rb = BURST + 1.6 * Math.sin(5 * th + state * 1.3) + 0.9 * Math.sin(9 * th - state * 2.1);
      const sb = 0.5 + 0.5 * Math.sin(7 * th + r * 0.5 - state);
      take({ d: r / rb, s: sb, c: r / (rb * 0.62) });
    } else if (horiz) {
      const flow = dir === 'east' ? 1 : -1;
      const taper = kind === 'tip' ? tipTaper(flow * x, state, hArm.half) : 1;
      take(hBeam(taper, flow));
    } else {
      const flow = dir === 'south' ? 1 : -1;
      const taper = kind === 'tip' ? tipTaper(flow * y, state, vArm.half) : 1;
      take(vBeam(taper, flow));
    }
    if (best.d >= 1.07) continue;
    // fade out near the box's sides across the beam (the centre's burst stays inside its box)
    const edge = kind === 'center' ? 99 : horiz ? Math.min(y - y0, y1 - y) : Math.min(x - x0, x1 - x);
    const [r, g, b, a0] = shade(best);
    const a = a0 * smooth(0, 1.5, edge);
    if (a < 1) continue;
    const o = (Y * fw + X) * 4;
    out[o] = Math.round(r); out[o + 1] = Math.round(g); out[o + 2] = Math.round(b); out[o + 3] = Math.round(a);
  }
  return out;
}
