// HD pipeline: the blast's flames (flames-0). A blast is a row of separate cels (its centre, the middle of each arm,
// the arms' tips) side by side, and drawn one by one, from the 1997 art or by the model, their tongues broke off at
// every cell's edge and the arms changed width from one cel to the next. So the model paints the fire once, from a
// guide (flameGuide: per state of the animation, a row with the blast's centre and its east arm, three middles and a
// tip, the arm nearly as thick as the cell), and this cuts it up so that every cel meets its neighbours:
//   - the arm's middle is one period of the painted jet (a cell long), its two ends joined along the path where the
//     painting and its own continuation differ least (image quilting), so middle follows middle, and the last middle
//     the tip, without a seam;
//   - the tip is the painted jet's end, as it follows that period;
//   - the centre is the painted fireball, scaled to fit its cell, over the four arms' jets, each in step with the
//     arm's first cel at the cell's edge.
// Every arm takes another row (state) of the painting at a time, so that the four do not flicker alike. The vertical
// arms are the jet turned, its period scaled to the cell's height. Every cel is its whole cell (40 x 36 pixels of
// the original), bigger than the 1997 frame, whose arms were thinner (sprites.json carries the box: hdBox). Painted in
// green, which the game turns into the player's colour.
//
// Where a cel sits: anchor = (cell centre x + dx, cell feet y - 18 + dy) and its top left at anchor - hotspot (the
// flames' per-state offsets of the sequence: docs/re/graphics.md), so the cell's top left lies at (-20, -18) from the
// cell's centre, (-20 - dx + hx, -18 - dy + hy) from the frame's top left.

import { SCALE as S, type Manifest } from './lib.ts';
import type { Rgba } from '../lib/cutout.ts';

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

// ---------------------------------------------------------------------------------------------- the guide

/** the guide's size (the model's square picture at the sheets' HD size), its rows and where a row's cell 0 starts */
const GW = 1023, ROW = 190, TOP = 50, LEFT = 210;
/** the guide's arm: its half-thickness and the centre's, per state, and where the tip ends (from the centre's centre) */
const HALF = [14, 15.5, 14.5, 15, 14], BURST = [16, 17.5, 16.5, 17, 16], END = 177;
const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * The guide the model paints the fire from (cache/ref-soft/flames-0.png, plan.ts): per state, a row with the blast's
 * centre (its cell, stubs to its four edges) and its east arm (three middles and a tip) as one soft green beam with a
 * white core, on magenta.
 */
export function flameGuide(): Uint8Array {
  const o = new Uint8Array(GW * GW * 4);
  for (let i = 0; i < GW * GW; i++) o.set([255, 0, 255, 255], i * 4);
  for (let st = 0; st < 5; st++) for (let Y = 0; Y < CELL_H * S; Y++) for (let X = 0; X < 200 * S; X++) {
    const x = -20 + (X + 0.5) / S, y = -18 + (Y + 0.5) / S;
    // 0 at the core, 1 at the edge
    let d = Math.hypot(x, y) / BURST[st];
    if (x >= 0) d = Math.min(d, x > END - HALF[st] ? Math.hypot(x - (END - HALF[st]), y) / HALF[st] : Math.abs(y) / HALF[st]);
    if (x < 20) d = Math.min(d, x < 0 ? Math.abs(y) / HALF[st] : 99, Math.abs(x) / (HALF[st] + 1));
    const a = smooth(1.08, 0.92, d);
    if (!a) continue;
    const core = Math.exp(-3 * d * d);
    const col = [40 + 200 * core, 170 + 85 * core, 50 + 190 * core];
    const q = ((TOP + st * ROW + Y) * GW + LEFT + X) * 4;
    const K = [255, 0, 255];
    for (let c = 0; c < 3; c++) o[q + c] = Math.round(col[c] * a + K[c] * (1 - a));
  }
  return o;
}

// ---------------------------------------------------------------------------------------------- the painting cut up

/** the arm's period along it (a cell, at 3x: across the vertical arms' cells, scaled), the quilting's overlap */
const P = CELL_W * S, PV = CELL_H * S, L = 48;
/** the painted jet's thickness in the cel, against the painting's: the model paints it nearly as thick as the cell,
 * and at that the centre's four stubs filled its whole cell, a square of fire where an arm is blocked */
const CROSS = 0.66;
/** the fireball at the centre: its radius in the cel (its billows reach a quarter further, fading out before the
 * cell's edges) */
const BALL = 46;
/** the tip a little shorter than painted, so that its rounded end clears the cell's far edge */
const TIP_K = 1.1;
/** where the painting's tip cell starts (the canvas x of the guide's fifth cell) */
const TIP_X = LEFT + 160 * S, XA = TIP_X - P;
/** the rows each arm takes, from the state's: so that the four do not flicker alike */
const SHIFT: Record<Dir, number> = { east: 0, west: 2, north: 1, south: 3 };

type Px = [number, number, number, number];
const mix = (a: Px, b: Px, t: number): Px => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t];
const over = (t: Px, b: Px): Px => [t[0] + b[0] * (1 - t[3]), t[1] + b[1] * (1 - t[3]), t[2] + b[2] * (1 - t[3]), t[3] + b[3] * (1 - t[3])];

/** The painted fire (a take of flames-0, keyed out, at the guide's size) cut up for the cels. */
export interface Fire {
  /** the arm's middle at u (0..P, outward from the centre) and v (across, from the axis): premultiplied, colour 0..255, alpha 0..1 */
  mid(st: number, u: number, v: number): Px;
  tip(st: number, u: number, v: number): Px;
  /** the centre's fireball at (x, y) from the cell's centre */
  ball(st: number, x: number, y: number): Px;
}

export function paintedFire(img: Rgba): Fire {
  if (img.w !== GW || img.h !== GW) throw new Error(`the flames' take is ${img.w}x${img.h}, not ${GW}x${GW}`);
  const get = (x: number, y: number): Px => {
    const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
    const r: Px = [0, 0, 0, 0];
    for (const [dx, dy, wt] of [[0, 0, (1 - fx) * (1 - fy)], [1, 0, fx * (1 - fy)], [0, 1, (1 - fx) * fy], [1, 1, fx * fy]] as const) {
      const X = x0 + dx, Y = y0 + dy;
      if (!wt || X < 0 || Y < 0 || X >= GW || Y >= GW) continue;
      const q = (Y * GW + X) * 4, a = img.rgba[q + 3] / 255;
      r[0] += img.rgba[q] * a * wt; r[1] += img.rgba[q + 1] * a * wt; r[2] += img.rgba[q + 2] * a * wt; r[3] += a * wt;
    }
    return r;
  };
  // per state: the jet's axis (where its period is) and the fireball's centre and radius
  const rows = [0, 1, 2, 3, 4].map((st) => {
    const top = TOP + st * ROW;
    let sy = 0, sa = 0, bx = 0, by = 0, ba = 0;
    for (let y = Math.max(0, top - 40); y < Math.min(GW, top + 148); y++) {
      for (let x = XA; x < TIP_X; x++) { const a = img.rgba[(y * GW + x) * 4 + 3]; sy += y * a; sa += a; }
      for (let x = LEFT - 40; x < LEFT + 110; x++) { const a = img.rgba[(y * GW + x) * 4 + 3]; bx += x * a; by += y * a; ba += a; }
    }
    if (!sa || !ba) throw new Error(`the flames' take has no fire in row ${st}`);
    return { axis: sy / sa, bx: bx / ba, by: by / ba, br: Math.sqrt(ba / 255 / Math.PI) };
  });
  // the seam of each state's period: over u < L, the cell's start (B = the painting at XA + u) and what follows the
  // period's end (A = at XA + P + u); a path down the rows where they differ least, A before it, B after
  const V0 = -64, V1 = 64;
  const cuts = rows.map((r) => {
    const n = V1 - V0, cost: number[][] = [], from: number[][] = [];
    for (let j = 0; j < n; j++) {
      cost.push([]); from.push([]);
      for (let u = 2; u < L - 2; u++) {
        const y = r.axis + (V0 + j) / CROSS, a = get(XA + P + u, y), b = get(XA + u, y);
        const e = (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2 + ((a[3] - b[3]) * 255) ** 2;
        if (!j) { cost[j][u] = e; from[j][u] = u; continue; }
        let best = Infinity, bu = u;
        for (const du of [-1, 0, 1]) { const p = cost[j - 1][u + du]; if (p !== undefined && p < best) (best = p), (bu = u + du); }
        cost[j][u] = e + best; from[j][u] = bu;
      }
    }
    let u = 2, best = Infinity;
    for (let k = 2; k < L - 2; k++) if (cost[n - 1][k] < best) (best = cost[n - 1][k]), (u = k);
    const cut = new Array<number>(n);
    for (let j = n - 1; j >= 0; j--) { cut[j] = u; u = from[j][u]; }
    return cut;
  });
  return {
    mid(st, u, v) {
      const y = rows[st].axis + v / CROSS;
      u = ((u % P) + P) % P;
      if (u >= L) return get(XA + u, y);
      const c = cuts[st][Math.max(0, Math.min(V1 - V0 - 1, Math.round(v) - V0))];
      return mix(get(XA + P + u, y), get(XA + u, y), smooth(c - 1.5, c + 1.5, u));
    },
    tip: (st, u, v) => get(TIP_X + u * TIP_K, rows[st].axis + v / CROSS),
    ball(st, x, y) {
      const r0 = rows[st], sc = r0.br / BALL, sx = x * sc, sy = y * sc, r = Math.hypot(sx, sy);
      if (r > r0.br * 1.25) return [0, 0, 0, 0];
      const c = get(r0.bx + sx, r0.by + sy), f = smooth(r0.br * 1.25, r0.br * 1.05, r);
      return [c[0] * f, c[1] * f, c[2] * f, c[3] * f];
    },
  };
}

/**
 * The HD cel (its whole cell, hdBox, at 3x: RGBA, straight colours) of one frame of the blast: the arm's middle or
 * tip, or the centre (the four arms' jets to its edges, the fireball over them).
 */
export function flameCel(part: Part, fire: Fire): Uint8Array {
  const fw = CELL_W * S, fh = CELL_H * S, hw = fw / 2, hh = fh / 2;
  const out = new Uint8Array(fw * fh * 4);
  const { kind, dir, state } = part;
  /** an arm's jet at u (along, outward, in the cel's pixels from the centre's edge: 0 where its first cel starts) */
  const arm = (d: Dir, u: number, v: number, tip: boolean): Px => {
    const st = (state + SHIFT[d]) % 5;
    const uu = d === 'north' || d === 'south' ? (u * P) / PV : u;
    return tip ? fire.tip(st, uu, v) : fire.mid(st, uu, v);
  };
  for (let Y = 0; Y < fh; Y++) for (let X = 0; X < fw; X++) {
    // from the cell's centre
    const x = X + 0.5 - hw, y = Y + 0.5 - hh;
    let c: Px;
    if (kind === 'center') {
      // the jets in step with the arms' first cels: at the cell's edge the middle's start
      const h = x >= 0 ? arm('east', x + hw, y, false) : arm('west', hw - x, y, false);
      const v = y >= 0 ? arm('south', y + hh, x, false) : arm('north', hh - y, x, false);
      const b = fire.ball(state, x, y), f = smooth(hw, hw - 8, Math.abs(x)) * smooth(hh, hh - 8, Math.abs(y));
      c = over([b[0] * f, b[1] * f, b[2] * f, b[3] * f], over(h, v));
    } else {
      const d = dir as Dir, horiz = d === 'east' || d === 'west';
      const u = d === 'east' ? x + hw : d === 'west' ? hw - x : d === 'south' ? y + hh : hh - y;
      c = arm(d, u, horiz ? y : x, kind === 'tip');
      // its tongues fade before the cell's sides along it, instead of ending in a straight cut
      const f = smooth(0, 5, horiz ? hh - Math.abs(y) : hw - Math.abs(x));
      c = [c[0] * f, c[1] * f, c[2] * f, c[3] * f];
    }
    const a = Math.min(1, c[3]);
    if (a < 1 / 255) continue;
    const o = (Y * fw + X) * 4;
    out[o] = Math.min(255, Math.round(c[0] / a));
    out[o + 1] = Math.min(255, Math.round(c[1] / a));
    out[o + 2] = Math.min(255, Math.round(c[2] / a));
    out[o + 3] = Math.round(a * 255);
  }
  return out;
}
