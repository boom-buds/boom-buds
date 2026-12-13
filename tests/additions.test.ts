// Boom Buds' additions to the rules: idle animations, poop bombs, Revenge Carts (src/game/sim/carts.ts) and the Toy Box's
// wind-up car (src/game/sim/toycar.ts).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { AnimDB } from '../src/game/sim/anims.ts';
import { FrameCtx } from '../src/game/sim/ctx.ts';
import { createGame, roundStart, step, flattenValues, type MatchConfig } from '../src/game/sim/sim.ts';
import { cellCenterX, cellFeetY, MAP_BLANK, MAP_BRICK } from '../src/game/sim/map.ts';
import { A_IDLE, playerKillAttempt } from '../src/game/sim/players.ts';
import { cartKill } from '../src/game/sim/carts.ts';
import { BombState, type GameState } from '../src/game/sim/types.ts';
import { IN_ACT1, IN_RIGHT } from '../src/engine/input.ts';
import type { TextJson } from '../src/engine/assets.ts';

const sprites = JSON.parse(readFileSync('public/data/sprites/sprites.json', 'utf8'));
const text: TextJson = JSON.parse(readFileSync('public/data/text.json', 'utf8'));
const anims = new AnimDB(sprites.seqs);

function field(extra: Partial<MatchConfig>, ais = 0): { s: GameState; ctx: FrameCtx } {
  const scheme = text.schemes.find((x) => x.file === 'BASIC.SCH')!;
  const cfg: MatchConfig = {
    slots: Array.from({ length: 10 }, (_, i) => ({ ctrl: i < 2 ? (i < ais ? 1 : 2) : i === 2 ? 1 : 0, team: -1 })),
    values: flattenValues(text.values),
    scheme,
    extras: text.extras,
    levelno: 0,
    numToWin: 3,
    winByKills: 0,
    teamPlay: 0,
    randomStart: 0,
    enclosementDepth: 2,
    conveyorSpeed: 1,
    stompedBombsDetonate: 1,
    diseasesDestroyable: 1,
    playtime: 150,
    netMode: 0,
    goldWinner: -1,
    goldPrize: -1,
    attract: 0,
    seed: 1,
    ...extra,
  };
  const s = createGame(cfg);
  roundStart(s, cfg.scheme, cfg.extras);
  for (let i = 0; i < s.map.length; i++) if (s.map[i] === MAP_BRICK) s.map[i] = MAP_BLANK;
  for (const p of s.powers) p.state = 0;
  s.pl.roundFreezeMs = 0;
  s.nextDudTime = 1e9;
  place(s, 0, 0, 10);
  place(s, 1, 14, 10);
  place(s, 2, 14, 0);
  for (const p of s.players) p.startCleared = 1;
  const ctx = new FrameCtx(anims);
  // (the bombers come into the round at the first tick)
  step(s, ctx, new Uint8Array(10));
  return { s, ctx };
}

function place(s: GameState, pi: number, cx: number, cy: number): void {
  const p = s.players[pi];
  p.x = p.homeX = cellCenterX(cx);
  p.y = p.homeY = cellFeetY(cy);
}

function run(s: GameState, ctx: FrameCtx, ticks: number, input: (t: number) => number[] = () => []): void {
  const inputs = new Uint8Array(10);
  for (let t = 0; t < ticks; t++) {
    inputs.fill(0);
    input(t).forEach((v, i) => (inputs[i] = v));
    step(s, ctx, inputs);
  }
}

describe('idle animations', () => {
  it('start after five seconds standing still, and a move ends them', () => {
    const { s, ctx } = field({ idles: 1 });
    run(s, ctx, 60 * 4);
    expect(s.players[0].anim).toBe(0);
    run(s, ctx, 60 * 2);
    expect(s.players[0].anim).toBeGreaterThanOrEqual(A_IDLE);
    run(s, ctx, 2, () => [IN_RIGHT]);
    expect(s.players[0].anim).toBe(0);
  });
  it('never come in 1997 mode (idles 0)', () => {
    const { s, ctx } = field({ idles: 0 });
    run(s, ctx, 60 * 8);
    expect(s.players[0].anim).toBeLessThan(A_IDLE);
  });
});

describe('Revenge Carts', () => {
  it('a person out of the round comes back in a cart and throws a bomb into the arena', () => {
    const { s, ctx } = field({ revengeCarts: 1 });
    playerKillAttempt(s, ctx, s.players[0], -1);
    run(s, ctx, 60 * 6);
    expect(s.players[0].alive).toBe(0);
    const c = s.carts[0];
    expect(c.state).toBe(2);
    const before = s.bombs.filter((b) => b.active).length;
    run(s, ctx, 3, (t) => [t === 0 ? IN_ACT1 : 0]);
    const thrown = s.bombs.find((b) => b.active && b.cart);
    expect(thrown).toBeTruthy();
    expect(s.bombs.filter((b) => b.active).length).toBe(before + 1);
    // a second press does nothing while that bomb is about
    run(s, ctx, 3, (t) => [t === 0 ? IN_ACT1 : 0]);
    expect(s.bombs.filter((b) => b.active && b.cart).length).toBe(1);
    // it lands in the arena
    run(s, ctx, 60);
    expect(thrown!.state).toBe(BombState.REST);
    expect(thrown!.flameLen).toBe(2);
  });
  it('computer players get no cart, and Off gives none', () => {
    const a = field({ revengeCarts: 1 }, 1);
    playerKillAttempt(a.s, a.ctx, a.s.players[0], -1);
    run(a.s, a.ctx, 60 * 6);
    expect(a.s.carts[0].state).toBe(0);
    const b = field({ revengeCarts: 0 });
    playerKillAttempt(b.s, b.ctx, b.s.players[0], -1);
    run(b.s, b.ctx, 60 * 6);
    expect(b.s.carts[0].state).toBe(0);
  });
  it('rides round the corners', () => {
    const { s, ctx } = field({ revengeCarts: 1 });
    playerKillAttempt(s, ctx, s.players[0], -1);
    run(s, ctx, 60 * 6);
    const c = s.carts[0];
    const side = c.side;
    // left / right on the top and bottom, down / up on the sides: some side change comes within 8 s of holding
    run(s, ctx, 60 * 8, () => [side & 1 ? 4 : IN_RIGHT]);
    expect(c.side).not.toBe(side);
  });
  it('Throw & return: who kills from the cart comes back where the victim was', () => {
    const { s, ctx } = field({ revengeCarts: 2 });
    playerKillAttempt(s, ctx, s.players[0], -1);
    run(s, ctx, 60 * 6);
    const c = s.carts[0];
    expect(c.state).toBe(2);
    const v = s.players[1];
    cartKill(s, s.players[0].id, 1);
    run(s, ctx, 1);
    expect(s.players[0].alive).toBe(1);
    expect(c.state).not.toBe(2);
    expect(Math.abs(s.players[0].x - v.x)).toBeLessThanOrEqual(40);
    expect(s.players[0].counts[0]).toBe(1);
    expect(s.players[0].counts[1]).toBe(1);
  });
  it('Throw bombs (not Throw & return): a kill from the cart brings nobody back', () => {
    const { s, ctx } = field({ revengeCarts: 1 });
    playerKillAttempt(s, ctx, s.players[0], -1);
    run(s, ctx, 60 * 6);
    cartKill(s, s.players[0].id, 1);
    run(s, ctx, 1);
    expect(s.players[0].alive).toBe(0);
    expect(s.carts[0].state).toBe(2);
  });
});

describe("the Toy Box's wind-up car", () => {
  /** a car about to drive right along row `row` from the left edge */
  function car(s: GameState, row: number): void {
    Object.assign(s.toyCar, { state: 1, timerMs: 1, dir: 1, lane: row, pos: 10_000, hit: 0, front: -1 });
  }

  it('comes on the Toy Box only, ten seconds into a round, wound up before it goes', () => {
    const toy = field({ levelno: 11 });
    run(toy.s, toy.ctx, 60 * 9);
    expect(toy.s.toyCar.state).toBe(0);
    run(toy.s, toy.ctx, 60 * 2);
    expect(toy.s.toyCar.state).toBeGreaterThan(0);
    const other = field({ levelno: 0 });
    run(other.s, other.ctx, 60 * 30);
    expect(other.s.toyCar.state).toBe(0);
  });

  it('shoves a bomb ahead and knocks a bomber dizzy without taking a power-up', () => {
    const { s, ctx } = field({ levelno: 11 });
    place(s, 0, 9, 4);
    s.players[0].counts[1] = 3;
    const b = s.bombs.findIndex((x) => !x.active);
    Object.assign(s.bombs[b], { active: 1, x: cellCenterX(3), y: cellFeetY(4), state: BombState.REST, fuseLen: 1e6, fuseElapsed: 0, flameLen: 1, owner: 2, colour: 2, born: s.frameCounter });
    car(s, 4);
    let kicked = false, stunned = false;
    for (let t = 0; t < 60 * 3; t++) {
      run(s, ctx, 1);
      if (s.bombs[b].state === BombState.SLIDING) kicked = true;
      if (s.players[0].stun) stunned = true;
    }
    expect(kicked).toBe(true);
    expect(stunned).toBe(true);
    expect(s.players[0].counts[1]).toBe(3);
  });

  it('tips over against a wall', () => {
    const { s, ctx } = field({ levelno: 11 });
    // row 5 of the basic scheme has a pillar in its second cell
    car(s, 5);
    run(s, ctx, 30);
    expect(s.toyCar.state).toBe(3);
    run(s, ctx, 60);
    expect(s.toyCar.state).toBe(0);
  });
});
