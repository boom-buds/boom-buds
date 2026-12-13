// The Toy Box's wind-up car (a Boom Buds addition; the Toy Box is not in 1997 mode). Now and then a toy car is wound
// up at the edge of the arena, at the end of a row or a column, for a second and a half (its ratchet is heard and it
// rocks), then it races across. It shoves every bomb in its way ahead of it, as a kick would; a bomb that cannot move
// stops it, as do a wall and a box, and it tips over. A bomber it runs into is knocked dizzy (the stun of a bomb
// landing on one's head, without losing a power-up) and the car goes on. A flame burns it up. No car comes once the
// closing walls start.
//
// Everything here runs in the deterministic simulation: the lane and the waits come from the game's random numbers,
// drawn only in Toy Box rounds.

import type { FrameCtx } from './ctx.ts';
import type { GameState } from './types.ts';
import { W, H, GRID_X, GRID_Y, CELL_W, CELL_H, DX, DY, MAX_PLAYERS, BombState } from './types.ts';
import { rand } from './rng.ts';
import { mapGet, MAP_BLANK, cellCenterX, cellFeetY, pxToCx, pyToCy } from './map.ts';
import { bombAtCell, bombKick, cellFreeForBomb } from './bombs.ts';
import { flameAt } from './flames.ts';
import { timeRemainingS } from './enclosure.ts';
import { A_STUN, A_TRAMPOLINE, A_WARP_OUT, A_WARP_IN } from './players.ts';

/** the Toy Box (src/game/levels.ts TOY_BOX) */
const TOY_BOX = 11;
/** Boom Buds' own sounds (src/engine/audio.ts OWN_SOUNDS) */
const SND_WIND = 4100, SND_CRASH = 4110, SND_BUMP = 4120;

/** the first car comes this long into a round, the next ones FIRST_MS..+GAP_MS after the last is gone */
const FIRST_MS = 10_000;
const GAP_MS = 14_000, GAP_RANDOM_MS = 6_000;
/** winding up at the edge before it goes */
export const WIND_MS = 1_500;
/** tipped over, before it is gone */
const CRASH_MS = 800;
/** pixels per second, in thousandths of a pixel per millisecond (a bomber walks about 100 px/s) */
const SPEED = 160;
/** half the car's length: its front is this far ahead of its middle */
const HALF = 20;
/** how close (along the lane, across it) a bomber's feet must be to the car's middle to be run into */
const HIT_ALONG = 22, HIT_ACROSS = 14;

export interface ToyCar {
  /** 0 none (waiting for the next), 1 winding up at the edge, 2 driving, 3 tipped over */
  state: number;
  timerMs: number;
  /** 0 up, 1 right, 2 down, 3 left */
  dir: number;
  /** the row (driving right or left) or column (up or down) */
  lane: number;
  /** its middle along the lane, in thousandths of a pixel: x on a row, y (its middle, not its feet) on a column */
  pos: number;
  /** players already run into by this car (bits) */
  hit: number;
  /** the last cell its front was looked at in (x + 16 y; -1 none yet) */
  front: number;
}

export function newToyCar(): ToyCar {
  return { state: 0, timerMs: FIRST_MS, dir: 1, lane: 0, pos: 0, hit: 0, front: -1 };
}

export function toyCarRoundStart(s: GameState): void {
  Object.assign(s.toyCar, newToyCar());
}

/** The car's middle on the screen (x, and y of its feet). */
export function toyCarXY(c: ToyCar): [number, number] {
  const p = Math.round(c.pos / 1000);
  return c.dir === 1 || c.dir === 3 ? [p, cellFeetY(c.lane)] : [cellCenterX(c.lane), p + CELL_H / 2 - 1];
}

/** The cell a point of the lane is in (may be outside the arena). */
function cellAt(c: ToyCar, along: number): [number, number] {
  return c.dir === 1 || c.dir === 3 ? [Math.floor((along - GRID_X) / CELL_W), c.lane] : [c.lane, Math.floor((along - GRID_Y) / CELL_H)];
}

const inside = (cx: number, cy: number) => cx >= 0 && cy >= 0 && cx < W && cy < H;

/** How many cells a car starting at an edge can drive before a wall or a box (bombs it may shove). */
function freeRun(s: GameState, dir: number, lane: number): number {
  let cx = dir === 1 ? 0 : dir === 3 ? W - 1 : lane;
  let cy = dir === 2 ? 0 : dir === 0 ? H - 1 : lane;
  let n = 0;
  while (inside(cx, cy) && mapGet(s, cx, cy) === MAP_BLANK) {
    n++;
    cx += DX[dir];
    cy += DY[dir];
  }
  return n;
}

/**
 * Choose a lane and wind the car up just outside it: one of the lanes where it can drive farthest (four cells or
 * more, or the longest there is, while boxes still fill the arena), its first cell free of bombs. False: none now.
 */
function windUp(s: GameState, ctx: FrameCtx): boolean {
  const c = s.toyCar;
  const lanes: number[] = [];
  let best = 0;
  for (let dir = 0; dir < 4; dir++) for (let lane = 0; lane < (dir === 1 || dir === 3 ? H : W); lane++) {
    const run = freeRun(s, dir, lane);
    const cx = dir === 1 ? 0 : dir === 3 ? W - 1 : lane;
    const cy = dir === 2 ? 0 : dir === 0 ? H - 1 : lane;
    if (!run || bombAtCell(s, cx, cy) >= 0) continue;
    const score = Math.min(run, 4);
    if (score > best) { best = score; lanes.length = 0; }
    if (score === best) lanes.push(dir * 16 + lane);
  }
  if (!lanes.length || best < 2) return false;
  const pick = lanes[rand(s.rng) % lanes.length];
  const dir = pick >> 4, lane = pick & 15;
  c.dir = dir;
  c.lane = lane;
  // its middle half a car outside the arena (at the bottom the screen ends sooner)
  c.pos = 1000 * (dir === 1 ? GRID_X - HALF + 4 : dir === 3 ? GRID_X + W * CELL_W + HALF - 4 : dir === 2 ? GRID_Y - CELL_H / 2 + 6 : GRID_Y + H * CELL_H + 4);
  c.state = 1;
  c.timerMs = WIND_MS;
  c.hit = 0;
  c.front = -1;
  ctx.soundId(SND_WIND, dir === 1 || dir === 3 ? Math.round(c.pos / 1000) : cellCenterX(lane));
  return true;
}

function tipOver(s: GameState, ctx: FrameCtx): void {
  const c = s.toyCar;
  c.state = 3;
  c.timerMs = CRASH_MS;
  ctx.soundId(SND_CRASH, toyCarXY(c)[0]);
  ctx.event('toycar-crash', ...toyCarXY(c));
}

/** Each tick, before the players move: the car waits, winds up, drives, or lies tipped over. */
export function toyCarUpdate(s: GameState, ctx: FrameCtx): void {
  if (s.opts.level !== TOY_BOX || s.pl.campaign) return;
  const c = s.toyCar;
  const dt = ctx.dt;
  if (c.state === 0) {
    // no new car once the closing walls are on their way, or the round is decided
    const v101 = s.opts.values[101] ?? 0;
    if (s.roundOver || (s.opts.enclosementDepth > 0 && s.opts.playtime > 0 && timeRemainingS(s) <= v101)) return;
    c.timerMs -= dt;
    if (c.timerMs <= 0 && !windUp(s, ctx)) c.timerMs = 3000;
  } else if (c.state === 1) {
    c.timerMs -= dt;
    if (c.timerMs <= 0) c.state = 2;
  } else if (c.state === 3) {
    c.timerMs -= dt;
    if (c.timerMs <= 0) {
      c.state = 0;
      c.timerMs = GAP_MS + (rand(s.rng) % GAP_RANDOM_MS);
    }
  } else drive(s, ctx);
  if (c.state) drawToyCar(s, ctx);
}

function drive(s: GameState, ctx: FrameCtx): void {
  const c = s.toyCar;
  const sign = c.dir === 1 || c.dir === 2 ? 1 : -1;
  const next = c.pos + sign * SPEED * ctx.dt;
  const [fx, fy] = cellAt(c, next / 1000 + sign * HALF);
  if (inside(fx, fy) && fx + 16 * fy !== c.front) {
    // the front reaches a new cell: a wall or a box stops it, a bomb is shoved ahead (or stops it)
    if (mapGet(s, fx, fy) !== MAP_BLANK) return tipOver(s, ctx);
    const b = bombAtCell(s, fx, fy);
    if (b >= 0) {
      const bomb = s.bombs[b];
      // a bomb already sliding away from it: the car keeps behind it
      if (bomb.state === BombState.SLIDING && bomb.dir === c.dir) return;
      if (bomb.state !== BombState.REST && bomb.state !== BombState.SLIDING) return tipOver(s, ctx);
      if (!cellFreeForBomb(s, fx + DX[c.dir], fy + DY[c.dir])) return tipOver(s, ctx);
      bombKick(s, ctx, b, c.dir);
      ctx.event('toycar-kick', fx, fy);
    }
    c.front = fx + 16 * fy;
  }
  c.pos = next;
  const [x, y] = toyCarXY(c);
  // gone out at the other side
  if (x < GRID_X - 2 * HALF || x > GRID_X + W * CELL_W + 2 * HALF || y < GRID_Y - HALF || y > GRID_Y + H * CELL_H + 2 * HALF + CELL_H / 2) {
    c.state = 0;
    c.timerMs = GAP_MS + (rand(s.rng) % GAP_RANDOM_MS);
    return;
  }
  // a flame where it is burns it up
  const mx = pxToCx(x), my = pyToCy(y);
  if (inside(mx, my) && flameAt(s, mx, my) >= 0) return tipOver(s, ctx);
  // bombers in its way are knocked dizzy, each once
  for (let i = 0; i < MAX_PLAYERS; i++) {
    const p = s.players[i];
    if (!p.alive || p.deathMs || c.hit & (1 << i)) continue;
    if (p.anim === A_TRAMPOLINE || p.anim === A_WARP_OUT || p.anim === A_WARP_IN) continue;
    const along = c.dir === 1 || c.dir === 3 ? p.x - x : p.y - y;
    const across = c.dir === 1 || c.dir === 3 ? p.y - y : p.x - x;
    if (Math.abs(along) > HIT_ALONG || Math.abs(across) > HIT_ACROSS) continue;
    c.hit |= 1 << i;
    p.stun = 16;
    p.anim = A_STUN;
    p.animFrame = 0;
    ctx.soundId(SND_BUMP, p.x);
    ctx.event('toycar-hit', i, 0);
  }
}

/** sprite sequence by direction (up: its back, down: its front; left is the right one mirrored) */
const SEQ = ['toy car back', 'toy car right', 'toy car front', 'toy car left'];

function drawToyCar(s: GameState, ctx: FrameCtx): void {
  const c = s.toyCar;
  let [x, y] = toyCarXY(c);
  let seq = SEQ[c.dir];
  if (c.state === 1) {
    // rocking while it is wound, faster as it gets ready
    const t = WIND_MS - c.timerMs;
    x += ((t / (t > WIND_MS * 0.6 ? 60 : 110)) | 0) & 1 ? 1 : -1;
  } else if (c.state === 2) {
    y -= (s.refFrame & 1);
  } else if (c.state === 3) {
    // tipped over: upside down, a little hop
    seq += ' over';
    const t = CRASH_MS - c.timerMs;
    y -= Math.max(0, Math.round(10 * Math.sin((Math.PI * t) / 400)));
  }
  const n = ctx.anims.find(seq);
  if (n >= 0) ctx.draw(ctx.anims.ref(n, 0).frame, x, y);
}
