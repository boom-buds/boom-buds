// The Angel power-up (Boom Buds' own, docs/DIFFERENCES.md §0c): safe from flames for as long as a disease
// lasts, not from the enclosement; a blue flash; cures a disease and ends with one; four times as frequent as the
// Golden Flame; never in 1997 mode; deterministic and part of the rollback state.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { AnimDB } from '../src/game/sim/anims.ts';
import { FrameCtx, SoundKind } from '../src/game/sim/ctx.ts';
import { createGame, roundStart, step, flattenValues, type MatchConfig } from '../src/game/sim/sim.ts';
import { bombCreate } from '../src/game/sim/bombs.ts';
import { cellCenterX, cellFeetY, MAP_BLANK, MAP_BRICK, MAP_SOLID } from '../src/game/sim/map.ts';
import { angelFlash } from '../src/game/sim/players.ts';
import { P_ANGEL, P_DISEASE, P_GOLDFLAME, P_BOMB, ANGEL_SOUND, powerSpawnVisibleAt, angelDurationMs } from '../src/game/sim/powers.ts';
import { remapOf, flameSet } from '../src/game/sim/flames.ts';
import { cloneState } from '../src/game/sim/clone.ts';
import { BombType, W, type GameState } from '../src/game/sim/types.ts';
import { IN_RIGHT } from '../src/engine/input.ts';
import { createAi } from '../src/game/ai/index.ts';
import { powerValue } from '../src/game/ai/values.ts';
import { profileFor } from '../src/game/ai/profile.ts';
import { getWorld } from '../src/game/ai/world.ts';
import { addBoomBudsSprites, paintBoomBudsSprites, ANGEL_SEQ } from '../src/engine/sprites.ts';
import type { SpriteManifest, TextJson } from '../src/engine/assets.ts';

const sprites: SpriteManifest = JSON.parse(readFileSync('public/data/sprites/sprites.json', 'utf8'));
const text: TextJson = JSON.parse(readFileSync('public/data/text.json', 'utf8'));
addBoomBudsSprites(sprites);
const anims = new AnimDB(sprites.seqs);

function config(seed: number, angel: number, scheme = 'BASIC.SCH', players = 2, ctrl = 2): MatchConfig {
  return {
    slots: Array.from({ length: 10 }, (_, i) => ({ ctrl: i < players ? ctrl : 0, team: -1 })),
    values: flattenValues(text.values),
    scheme: text.schemes.find((x) => x.file === scheme)!,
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
    seed,
    angel,
  };
}

/** Two players on an empty field (no bricks, no power-ups): player 0 at (2,4), player 1 at (12,9). */
function field(angel = 1): { s: GameState; ctx: FrameCtx } {
  const cfg = config(1, angel);
  const s = createGame(cfg);
  roundStart(s, cfg.scheme, cfg.extras);
  for (let i = 0; i < s.map.length; i++) if (s.map[i] === MAP_BRICK) s.map[i] = MAP_BLANK;
  for (const p of s.powers) p.state = 0;
  s.pl.roundFreezeMs = 0;
  s.nextDudTime = 1e9;
  place(s, 0, 2, 4);
  place(s, 1, 12, 9);
  for (const p of s.players) p.startCleared = 1;
  return { s, ctx: new FrameCtx(anims) };
}

function place(s: GameState, pi: number, cx: number, cy: number): void {
  const p = s.players[pi];
  p.x = p.homeX = cellCenterX(cx);
  p.y = p.homeY = cellFeetY(cy);
}

function run(s: GameState, ctx: FrameCtx, ticks: number, input: (t: number) => number[] = () => [], each?: () => void): void {
  const inputs = new Uint8Array(10);
  for (let t = 0; t < ticks; t++) {
    inputs.fill(0);
    input(t).forEach((v, i) => (inputs[i] = v));
    step(s, ctx, inputs);
    each?.();
  }
}

/** Player 0 walks right from (2,4) onto an Angel lying at (3,4). */
function pickAngel(s: GameState, ctx: FrameCtx): boolean {
  powerSpawnVisibleAt(s, 3, 4, P_ANGEL);
  let sound = false;
  run(s, ctx, 40, (t) => [t < 30 ? IN_RIGHT : 0], () => {
    if (ctx.sounds.some((e) => e.kind === SoundKind.ID && e.id === ANGEL_SOUND)) sound = true;
  });
  return sound;
}

function hashState(s: GameState): number {
  const str = JSON.stringify(s);
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
}

describe('Angel power-up', () => {
  it('is picked up with its sound and lasts as long as a disease (15 s)', () => {
    const { s, ctx } = field();
    expect(angelDurationMs(s)).toBe(15000);
    expect(pickAngel(s, ctx)).toBe(true);
    const p = s.players[0];
    expect(p.angelMs).toBeGreaterThan(15000 - 40 * 17);
    expect(s.powers[4 * W + 3].state).toBe(0);
    // no count: nothing to drop at death or to lose to a bomb on the head
    expect(p.counts[P_ANGEL]).toBe(0);
    run(s, ctx, Math.ceil(p.angelMs / 16.6) + 2);
    expect(p.angelMs).toBe(0);
  });

  it('makes flames harmless: a bomb under the player and one next to it', () => {
    const { s, ctx } = field();
    pickAngel(s, ctx);
    const p = s.players[0];
    const cx = 3, cy = 4;
    bombCreate(s, cx, cy, BombType.REGULAR, 0, 0, 3, 4, 0);
    bombCreate(s, cx + 1, cy, BombType.REGULAR, 1, 1, 3, 8, 0);
    let burned = 0;
    run(s, ctx, 120, () => [], () => {
      if (s.flames[cy * W + cx].state) burned++;
    });
    expect(burned).toBeGreaterThan(10);
    expect(p.dying).toBe(0);
    expect(p.alive).toBe(1);
    expect(s.players[1].kills).toBe(0);
    expect(p.kills).toBe(0);
  });

  it('wears off: the same blast kills once it is over (and credits the bomb owner)', () => {
    const { s, ctx } = field();
    pickAngel(s, ctx);
    const p = s.players[0];
    p.angelMs = 100;
    bombCreate(s, 3, 4, BombType.REGULAR, 1, 1, 3, 6, 0);
    run(s, ctx, 60);
    expect(p.dying).toBe(1);
    expect(s.players[1].kills).toBe(1);
  });

  it('does not protect from the enclosement blocks', () => {
    const { s, ctx } = field();
    pickAngel(s, ctx);
    const p = s.players[0];
    place(s, 0, 0, 0);
    p.x = cellCenterX(0);
    p.y = cellFeetY(0);
    // the enclosement starts when 55 s are left of 151 (VALUELST 101): its first block falls on (0,0)
    s.elapsedMs = 96500;
    expect(p.angelMs).toBeGreaterThan(10000);
    run(s, ctx, 40);
    expect(p.dying).toBe(1);
  });

  it('flashes blue (cyan for the blue bomber), faster in its last 3 s, with no random draw', () => {
    const { s, ctx } = field();
    pickAngel(s, ctx);
    const p = s.players[0];
    const seen = new Set<number>();
    let rng = s.rng.seed;
    run(s, ctx, 60, () => [], () => {
      for (const d of ctx.draws) if (d.who === 0 && d.remap) seen.add(d.remap);
    });
    expect(seen.has(remapOf(3))).toBe(true);
    expect(seen.has(remapOf(p.colour))).toBe(true);
    // the flash itself draws no random numbers: a still round with no AI leaves the generator alone
    rng = s.rng.seed;
    run(s, ctx, 30);
    expect(s.rng.seed).toBe(rng);
    // the blue bomber flashes cyan
    p.colour = 3;
    seen.clear();
    run(s, ctx, 60, () => [], () => {
      for (const d of ctx.draws) if (d.who === 0 && d.remap) seen.add(d.remap);
    });
    expect(seen.has(remapOf(6))).toBe(true);
    // every other 150 ms, then every other 75 ms
    const q = { ...p };
    const toggles = (from: number, ms: number) => {
      let n = 0;
      let prev = (q.angelMs = from, angelFlash(q));
      for (let t = from; t > from - ms; t--) {
        q.angelMs = t;
        const f = angelFlash(q);
        if (f !== prev) n++;
        prev = f;
      }
      return n;
    };
    expect(toggles(9000, 1500)).toBe(10);
    expect(toggles(3000, 1500)).toBe(20);
    // over: back to normal colours
    p.angelMs = 0;
    p.colour = 0;
    seen.clear();
    run(s, ctx, 20, () => [], () => {
      for (const d of ctx.draws) if (d.who === 0 && d.remap) seen.add(d.remap);
    });
    expect([...seen]).toEqual([remapOf(0)]);
  });

  it('cures a disease when picked up while sick', () => {
    const { s, ctx } = field();
    const p = s.players[0];
    p.disease[0] = 1;
    p.diseaseMs = 1;
    p.diseaseLen = 15000;
    pickAngel(s, ctx);
    expect(p.diseaseMs).toBe(0);
    expect(p.disease.every((d) => d === 0)).toBe(true);
    expect(p.angelMs).toBeGreaterThan(14000);
  });

  it('ends when the player picks up a skull, and the disease starts as usual', () => {
    for (let seed = 0; seed < 20; seed++) {
      const { s, ctx } = field();
      s.rng.seed = seed;
      pickAngel(s, ctx);
      const p = s.players[0];
      expect(p.angelMs).toBeGreaterThan(0);
      const x0 = p.x;
      powerSpawnVisibleAt(s, 4, 4, P_DISEASE);
      run(s, ctx, 30, (t) => [t < 25 ? IN_RIGHT : 0]);
      expect(s.powers[4 * W + 4].state).toBe(0);
      expect(p.angelMs).toBe(0);
      // a disease (or the instant swap, which moved the player away)
      expect(p.diseaseMs > 0 || Math.abs(p.x - x0) > 100).toBe(true);
    }
  });

  it('ends when a disease is caught from another player', () => {
    const { s, ctx } = field();
    pickAngel(s, ctx);
    const p = s.players[0];
    const q = s.players[1];
    q.x = p.x + 10;
    q.y = p.y;
    q.disease[0] = 1;
    q.diseaseMs = 1;
    q.diseaseLen = 15000;
    q.diseaseFresh = 0;
    run(s, ctx, 5);
    expect(p.diseaseMs).toBeGreaterThan(0);
    expect(p.angelMs).toBe(0);
  });

  it('a second Angel starts the time again', () => {
    const { s, ctx } = field();
    pickAngel(s, ctx);
    const p = s.players[0];
    run(s, ctx, 300);
    const left = p.angelMs;
    powerSpawnVisibleAt(s, 4, 4, P_ANGEL);
    run(s, ctx, 30, (t) => [t < 25 ? IN_RIGHT : 0]);
    expect(p.angelMs).toBeGreaterThan(left + 4000);
  });

  it('burns like any power-up when a flame reaches it', () => {
    const { s, ctx } = field();
    powerSpawnVisibleAt(s, 7, 4, P_ANGEL);
    bombCreate(s, 6, 4, BombType.REGULAR, 1, 1, 3, 4, 0);
    run(s, ctx, 60);
    expect(s.powers[4 * W + 7].state).toBe(0);
  });

  it('is cleared at the next round', () => {
    const { s, ctx } = field();
    pickAngel(s, ctx);
    roundStart(s, text.schemes.find((x) => x.file === 'BASIC.SCH')!, text.extras);
    expect(s.players[0].angelMs).toBe(0);
  });
});

describe('Angel frequency', () => {
  /** Hidden power-ups of each type right after the power-ups are placed, over many seeded rounds. */
  function census(angel: number, rounds: number, scheme = 'BASIC.SCH'): number[] {
    const n = new Array(15).fill(0);
    for (let seed = 1; seed <= rounds; seed++) {
      const cfg = config(seed * 2654435761, angel, scheme);
      cfg.levelno = seed % 11;
      const s = createGame(cfg);
      roundStart(s, cfg.scheme, cfg.extras);
      for (const p of s.powers) if (p.state) n[p.type]++;
    }
    return n;
  }

  it('hides four times as many Angels as Golden Flames', () => {
    const n = census(1, 3000);
    const ratio = n[P_ANGEL] / n[P_GOLDFLAME];
    // VALUELST 408 = -2: two one-in-ten chances for the Golden Flame, eight for the Angel (~0.2 and ~0.8 a round)
    expect(n[P_GOLDFLAME]).toBeGreaterThan(450);
    expect(n[P_GOLDFLAME]).toBeLessThan(750);
    expect(ratio).toBeGreaterThan(3.5);
    expect(ratio).toBeLessThan(4.5);
  });

  it('follows a scheme that sets the Golden Flame count: none with none', () => {
    const none = text.schemes.find((x) => x.powerups[P_GOLDFLAME]?.hasOverride && x.powerups[P_GOLDFLAME].override === 0);
    if (none) expect(census(1, 50, none.file)[P_ANGEL]).toBe(0);
    const fixed = text.schemes.find((x) => x.powerups[P_GOLDFLAME]?.hasOverride && x.powerups[P_GOLDFLAME].override > 0);
    if (fixed) {
      const n = census(1, 50, fixed.file);
      expect(n[P_ANGEL]).toBeGreaterThan(0);
    }
  });

  it('never appears in 1997 mode, which places the original power-ups exactly as before', () => {
    const off = census(0, 500);
    expect(off[P_ANGEL]).toBe(0);
    // the original's power-ups are placed first: the same ones under the same bricks with or without Angels
    for (let seed = 1; seed <= 200; seed++) {
      const a = createGame(config(seed, 0));
      const b = createGame(config(seed, 1));
      roundStart(a, config(seed, 0).scheme, text.extras);
      roundStart(b, config(seed, 1).scheme, text.extras);
      for (let i = 0; i < a.powers.length; i++) {
        if (b.powers[i].type === P_ANGEL && b.powers[i].state) {
          expect(a.powers[i].state).toBe(0);
          continue;
        }
        expect(b.powers[i]).toEqual(a.powers[i]);
      }
    }
  });

  it('is not given by the Random power-up', () => {
    // P_RANDOM draws among the original twelve (rand % 12): the Angel's number is above them
    expect(P_ANGEL).toBeGreaterThan(12);
  });
});

describe('Angel determinism', () => {
  /** Bots play a round with Angels; a snapshot taken mid-round and played on gives the same state. */
  function play(seed: number) {
    const cfg = config(seed, 1, 'BASIC.SCH', 4, 1);
    cfg.levelno = -1;
    const s = createGame(cfg);
    roundStart(s, cfg.scheme, cfg.extras);
    const ctx = new FrameCtx(anims);
    const ais = [0, 3, 4, 5].map((l, i) => createAi({ level: l as 0 | 3 | 4 | 5, seed: seed * 31 + i }));
    const inputs = new Uint8Array(10);
    let angels = 0;
    const tick = (st: GameState, c: FrameCtx) => {
      for (let i = 0; i < 4; i++) inputs[i] = ais[i].think(st, i);
      step(st, c, inputs);
    };
    for (let t = 0; t < 1500 && !s.roundOver; t++) {
      tick(s, ctx);
      for (const p of s.players) if (p.angelMs) angels++;
    }
    // force an Angel into the state so that the snapshot carries one
    s.players[1].angelMs = 9000;
    return { s, ctx, tick, angels };
  }

  it('the same seed gives the same round on every machine', () => {
    const a = play(5);
    const b = play(5);
    expect(hashState(a.s)).toBe(hashState(b.s));
  });

  it('rollback snapshots carry the Angel time', () => {
    const { s, tick } = play(7);
    const snap = cloneState(s);
    expect(snap.players[1].angelMs).toBe(9000);
    expect(snap.opts.angel).toBe(1);
    const ctx2 = new FrameCtx(anims);
    // bots are stateful, so replay the remaining ticks with fixed inputs on both copies
    const inputs = new Uint8Array(10);
    const c1 = new FrameCtx(anims);
    for (let t = 0; t < 600; t++) {
      inputs.fill(0);
      inputs[t % 4] = 1 << (t % 5);
      step(s, c1, inputs);
      step(snap, ctx2, inputs);
    }
    void tick;
    expect(hashState(snap)).toBe(hashState(s));
  });
});

describe('Angel and the computer players', () => {
  it('bots want it, more when sick', () => {
    const { s } = field();
    const w = getWorld(s);
    const me = w.players[0];
    const prof = profileFor(3);
    expect(powerValue(P_ANGEL, me, prof)).toBeGreaterThan(powerValue(P_BOMB, { ...me, counts: [8, ...me.counts.slice(1)] }, prof));
    expect(powerValue(P_ANGEL, { ...me, diseased: true }, prof)).toBeGreaterThan(powerValue(P_ANGEL, me, prof));
  });

  it('an Angel bot walks through flames to a power-up instead of waiting for them to burn out', () => {
    // a corridor along row 4 from the bot (2,4) to a power-up (7,4); (4,4) keeps burning for 5 s
    const arrive = (angel: boolean) => {
      const { s, ctx } = field();
      s.players[0].ctrl = 1;
      for (let x = 0; x < 10; x++) {
        s.map[3 * W + x] = MAP_SOLID;
        s.map[5 * W + x] = MAP_SOLID;
      }
      s.map[4 * W + 9] = MAP_SOLID;
      s.map[4 * W + 1] = MAP_SOLID;
      if (angel) s.players[0].angelMs = 15000;
      powerSpawnVisibleAt(s, 7, 4, P_BOMB);
      const ai = createAi({ level: 5, seed: 3 });
      const inputs = new Uint8Array(10);
      for (let t = 0; t < 600; t++) {
        if (t < 300) flameSet(s, 4, 4, 8, 1, 1);
        inputs.fill(0);
        inputs[0] = ai.think(s, 0);
        step(s, ctx, inputs);
        if (s.players[0].dying) return -1;
        if (s.players[0].counts[0] > 1) return t;
      }
      return 9999;
    };
    const plain = arrive(false);
    const angel = arrive(true);
    expect(angel).toBeGreaterThan(0);
    expect(angel).toBeLessThan(300);
    expect(plain === -1 || plain >= 300).toBe(true);
  });
});
