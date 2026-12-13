// Revenge Carts (a Boom Buds addition; MatchOptions.revengeCarts, the host's choice): a person whose bomber is out of a
// battle round comes back a second later in a hover cart outside the arena, rides round its edge and throws bombs in.
// Left / Right move it along the top and the bottom, Up / Down along the sides, and holding on at a corner takes it
// round. A throw sends a range-2 bomb in from the cart's column or row; the next one can go once that bomb has gone
// off (or left the arena). Carts are not players: they do not count as survivors, and they leave when the closing
// walls start or the round is decided. With Throw & return, a cart bomb that kills an enemy (not a teammate, and not through
// another bomb it set off) brings its owner back in the arena, where the enemy was: one bomb, the shortest flame, and
// two seconds when flames do not hurt (the closing walls still do).
//
// Computer players never get a cart, nor do campaign games. Everything here runs in the deterministic simulation (a
// network game's machines all ride the same carts); no random number is drawn but by the bombs themselves.

import type { FrameCtx } from './ctx.ts';
import type { GameState } from './types.ts';
import { W, H, GRID_X, GRID_Y, CELL_W, CELL_H, MAX_PLAYERS } from './types.ts';
import { IN_UP, IN_RIGHT, IN_DOWN, IN_LEFT, IN_ACT1 } from '../../engine/input.ts';
import { bombCreate, bombPunch, bombAtCell } from './bombs.ts';
import { mapGet, MAP_BLANK } from './map.ts';
import { playerAtCell } from './players.ts';
import { playerCureDiseases } from './diseases.ts';
import { timeRemainingS } from './enclosure.ts';
import { remapOf } from './flames.ts';

export const CARTS_OFF = 0, CARTS_THROW = 1, CARTS_RETURN = 2;

/** sides: 0 top, 1 right, 2 bottom, 3 left (a cart on a side throws towards the arena: down, left, up, right) */
const THROW_DIR = [2, 3, 0, 1];
/** where carts ride: the feet line of the top and bottom carts, the centre line of the side ones */
export const CART_TOP_Y = GRID_Y + 4;
export const CART_BOTTOM_Y = GRID_Y + H * CELL_H + 12;
export const CART_LEFT_X = GRID_X + 4;
export const CART_RIGHT_X = GRID_X + W * CELL_W - 4;
const X0 = GRID_X + CELL_W / 2, X1 = GRID_X + W * CELL_W - CELL_W / 2;
const Y0 = GRID_Y + CELL_H / 2, Y1 = GRID_Y + H * CELL_H - CELL_H / 2;
/** pixels per second, in thousandths of a pixel per millisecond */
const SPEED = 220;
/** how long after the bomber is gone the cart comes */
const COME_MS = 1000;
/** Throw & return: how long flames do not hurt the one who comes back (the Angel's protection, see players.ts) */
const BACK_MS = 2000;

export interface Cart {
  /** 0 none, 1 waiting to come, 2 riding */
  state: number;
  side: number;
  /** position along the side in thousandths of a pixel (x on top / bottom, y on the sides) */
  pos: number;
  waitMs: number;
  /** the bomb in flight or on the ground (-1 none) and its birth frame (a reused slot is another bomb) */
  bomb: number;
  bombBorn: number;
  /** the throw button was down at the last tick (one throw per press) */
  held: number;
  /** this round: no cart any more (the closing walls came, or the player came back with Throw & return) */
  done: number;
}

export function newCart(): Cart {
  return { state: 0, side: 0, pos: 0, waitMs: 0, bomb: -1, bombBorn: 0, held: 0, done: 0 };
}

/** A new round: no carts. */
export function cartsRoundStart(s: GameState): void {
  for (const c of s.carts) Object.assign(c, newCart());
}

/** Where a cart is on the screen (its feet), from its side and position. */
export function cartXY(c: Cart): [number, number] {
  const p = Math.round(c.pos / 1000);
  switch (c.side) {
    case 0: return [p, CART_TOP_Y];
    case 1: return [CART_RIGHT_X, p];
    case 2: return [p, CART_BOTTOM_Y];
    default: return [CART_LEFT_X, p];
  }
}

/** A person's bomber, not a computer player's, in a battle round with carts. */
function canRide(s: GameState, i: number): boolean {
  return s.opts.revengeCarts !== CARTS_OFF && !s.pl.campaign && s.players[i].ctrl === 2;
}

/** The cart starts on the side nearest to where the bomber went out. */
function placeCart(c: Cart, x: number, y: number): void {
  const d = [y - GRID_Y, GRID_X + W * CELL_W - x, GRID_Y + H * CELL_H - y, x - GRID_X];
  let side = 0;
  for (let k = 1; k < 4; k++) if (d[k] < d[side]) side = k;
  c.side = side;
  c.pos = (side & 1 ? Math.max(Y0, Math.min(Y1, y)) : Math.max(X0, Math.min(X1, x))) * 1000;
}

/** Whether `inputs` asks for moving along the side forwards (+1) or backwards (-1). */
function along(side: number, bits: number): number {
  if (side & 1) return (bits & IN_DOWN ? 1 : 0) - (bits & IN_UP ? 1 : 0);
  return (bits & IN_RIGHT ? 1 : 0) - (bits & IN_LEFT ? 1 : 0);
}

/**
 * Ride: along the side; held on past an end, round the corner onto the next side, at its end by that corner
 * (top / bottom: x from left to right; sides: y from top to bottom).
 */
function ride(c: Cart, bits: number, dt: number): void {
  const d = along(c.side, bits);
  if (!d) return;
  const lo = (c.side & 1 ? Y0 : X0) * 1000;
  const hi = (c.side & 1 ? Y1 : X1) * 1000;
  c.pos += d * SPEED * dt;
  if (c.pos >= lo && c.pos <= hi) return;
  const high = c.pos > hi;
  // [next side, at its high end] for each side's low and high end
  const CORNERS: [number, boolean][][] = [
    [[3, false], [1, false]], // top: left side's top end, right side's top end
    [[0, true], [2, true]], // right: top's right end, bottom's right end
    [[3, true], [1, true]], // bottom: left side's bottom end, right side's bottom end
    [[0, false], [2, false]], // left: top's left end, bottom's left end
  ];
  const [next, atHigh] = CORNERS[c.side][high ? 1 : 0];
  c.side = next;
  c.pos = (next & 1 ? (atHigh ? Y1 : Y0) : atHigh ? X1 : X0) * 1000;
}

/** The cart's column (top / bottom) or row (sides) nearest to it. */
function lane(c: Cart): number {
  const p = c.pos / 1000;
  if (c.side & 1) return Math.max(0, Math.min(H - 1, Math.floor((p - GRID_Y) / CELL_H)));
  return Math.max(0, Math.min(W - 1, Math.floor((p - GRID_X) / CELL_W)));
}

function throwBomb(s: GameState, ctx: FrameCtx, c: Cart, i: number): void {
  const p = s.players[i];
  const l = lane(c);
  const [cx, cy] = c.side === 0 ? [l, -1] : c.side === 2 ? [l, H] : c.side === 3 ? [-1, l] : [W, l];
  const b = bombCreate(s, cx, cy, 0, p.colour, p.id, 2, p.fuse, 0);
  if (b < 0) return;
  s.bombs[b].cart = 1;
  bombPunch(s, b, THROW_DIR[c.side]);
  c.bomb = b;
  c.bombBorn = s.bombs[b].born;
  ctx.sound(150, cx * CELL_W + GRID_X);
  ctx.event('cart-throw', i, 0);
}

/** The cart's bomb is still about (on its way, or lying in the arena). */
function bombOut(s: GameState, c: Cart): boolean {
  if (c.bomb < 0) return false;
  const b = s.bombs[c.bomb];
  return !!b.active && b.born === c.bombBorn && b.cart === 1;
}

/** Throw & return: `killer`'s cart bomb took out `victim`: the killer comes back where the victim was. */
export function cartKill(s: GameState, killer: number, victimIndex: number): void {
  if (s.opts.revengeCarts !== CARTS_RETURN || killer < 0 || killer >= MAX_PLAYERS) return;
  const k = s.players.findIndex((q) => q.id === killer);
  if (k < 0 || k === victimIndex) return;
  const c = s.carts[k];
  if (c.state !== 2) return;
  const v = s.players[victimIndex];
  if (s.opts.teamPlay && s.players[k].team === v.team) return;
  c.state = 3; // comes back at the end of this tick (cartsUpdate), where the victim was
  c.waitMs = v.x * 10000 + v.y;
}

/** Bring a Throw & return cart's rider back in the arena at (x, y) or the nearest free cell. */
function comeBack(s: GameState, i: number, x: number, y: number): void {
  const p = s.players[i];
  const cx0 = Math.floor((x - GRID_X) / CELL_W), cy0 = Math.floor((y - GRID_Y) / CELL_H);
  let best: [number, number] | null = null;
  for (let r = 0; r < Math.max(W, H) && !best; r++) {
    for (let dy = -r; dy <= r && !best; dy++) for (let dx = -r; dx <= r && !best; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
      const cx = cx0 + dx, cy = cy0 + dy;
      if (cx < 0 || cy < 0 || cx >= W || cy >= H) continue;
      if (mapGet(s, cx, cy) !== MAP_BLANK || bombAtCell(s, cx, cy) >= 0 || playerAtCell(s, cx, cy) >= 0) continue;
      best = [cx, cy];
    }
  }
  if (!best) return;
  playerCureDiseases(s, p);
  p.alive = 1;
  p.dying = 0;
  p.deathAnim = 0;
  p.deathMs = 0;
  p.walk = 0;
  p.anim = 0;
  p.animFrame = 0;
  p.stun = 0;
  p.held = -1;
  p.wantDir = -1;
  p.tauntRolled = 0;
  p.x = GRID_X + best[0] * CELL_W + CELL_W / 2;
  p.y = GRID_Y + best[1] * CELL_H + CELL_H - 2;
  for (let t = 0; t < p.counts.length; t++) p.counts[t] = 0;
  p.counts[0] = 1;
  p.counts[1] = 1;
  p.triggerUsed = 0;
  p.angelMs = BACK_MS;
}

/** Each tick, after the players: carts come, ride, throw, and leave. `inputs`: the tick's input bits. */
export function cartsUpdate(s: GameState, ctx: FrameCtx, inputs: Uint8Array): void {
  if (s.opts.revengeCarts === CARTS_OFF || s.pl.campaign) return;
  const dt = ctx.dt;
  // the closing walls are coming, or the round is decided: every cart leaves
  const v101 = s.opts.values[101] ?? 0;
  const walls = s.opts.enclosementDepth > 0 && s.opts.playtime > 0 && timeRemainingS(s) <= v101 - 5;
  const over = s.roundOver || s.pl.presentLatched <= 1;
  for (let i = 0; i < MAX_PLAYERS; i++) {
    const c = s.carts[i];
    const p = s.players[i];
    if (c.state === 3) {
      const x = Math.floor(c.waitMs / 10000), y = c.waitMs % 10000;
      Object.assign(c, newCart());
      if (!over) comeBack(s, i, x, y);
      continue;
    }
    if (walls || over || !canRide(s, i) || p.alive) {
      if (c.state && !p.alive) c.done = 1;
      if (c.state || p.alive) {
        c.state = 0;
        c.bomb = -1;
      }
      continue;
    }
    if (c.done) continue;
    if (c.state === 0) {
      c.state = 1;
      c.waitMs = COME_MS;
      placeCart(c, p.x, p.y);
      continue;
    }
    if (c.state === 1) {
      c.waitMs -= dt;
      if (c.waitMs <= 0) c.state = 2;
      continue;
    }
    const bits = inputs[i] ?? 0;
    ride(c, bits, dt);
    const press = (bits & IN_ACT1) !== 0;
    if (press && !c.held && !bombOut(s, c)) throwBomb(s, ctx, c, i);
    c.held = press ? 1 : 0;
  }
  for (let i = 0; i < MAX_PLAYERS; i++) if (s.carts[i].state === 2) drawCart(s, ctx, i);
}

/** the rider faces the arena: down from the top, left from the right side, up from the bottom, right from the left */
const RIDER = ['stand south', 'stand west', 'stand north', 'stand east'];

/** The cart and its rider: the player's own bomber standing in it (the cart's front hides its legs), bobbing. */
function drawCart(s: GameState, ctx: FrameCtx, i: number): void {
  const c = s.carts[i];
  const p = s.players[i];
  const [x, y] = cartXY(c);
  const bob = (s.refFrame >> 2) & 1;
  const cart = ctx.anims.find('revenge cart');
  const rider = ctx.anims.find(RIDER[c.side]);
  if (rider >= 0) ctx.draw(ctx.anims.ref(rider, 0).frame, x, y - 14 - bob, remapOf(p.colour), i);
  if (cart >= 0) ctx.draw(ctx.anims.ref(cart, 0).frame, x, y - bob, remapOf(p.colour));
}

/** A cart of a person is riding (the round is not left to the computer players alone). */
export function cartsRiding(s: GameState): boolean {
  return s.carts.some((c) => c.state === 1 || c.state === 2);
}
