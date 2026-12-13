// Controller vibration (src/app/rumble.ts): what a player's gamepad feels from the simulation's events.
import { describe, it, expect, vi } from 'vitest';
import { Rumble } from '../src/app/rumble.ts';
import { FrameCtx } from '../src/game/sim/ctx.ts';
import { AnimDB } from '../src/game/sim/anims.ts';
import { cellCenterX, cellFeetY } from '../src/game/sim/map.ts';
import type { GameState } from '../src/game/sim/types.ts';

function setup() {
  const effects: { strongMagnitude: number; weakMagnitude: number; duration: number }[] = [];
  const pad = { vibrationActuator: { playEffect: (_t: string, p: { strongMagnitude: number; weakMagnitude: number; duration: number }) => (effects.push(p), Promise.resolve('complete')) } } as unknown as Gamepad;
  const r = new Rumble();
  r.feel = [() => pad, null];
  const players = [0, 1].map((i) => ({ alive: 1, x: cellCenterX(2 + i * 10), y: cellFeetY(2), team: 0 }));
  const s = { players, roundOver: 0, opts: { teamPlay: 0 } } as unknown as GameState;
  const ctx = new FrameCtx(new AnimDB({}));
  return { r, s, ctx, effects };
}

describe('vibration', () => {
  it('shakes hard when the bomber dies, not for the other player of another device', () => {
    const { r, s, ctx, effects } = setup();
    ctx.event('death', 1, 0);
    r.frame(s, ctx);
    expect(effects.length).toBe(1); // the kill of player 0
    ctx.reset(16);
    ctx.event('death', 0, 1);
    vi.spyOn(performance, 'now').mockReturnValue(1e6);
    r.frame(s, ctx);
    expect(effects[1]).toMatchObject({ strongMagnitude: 1, weakMagnitude: 1 });
    vi.restoreAllMocks();
  });

  it('feels a blast more the nearer it is, and nothing four cells away and more', () => {
    const { r, s, ctx, effects } = setup();
    ctx.event('blast', 3 + 16 * 2, 1);
    r.frame(s, ctx);
    const near = effects[0].strongMagnitude;
    r.reset();
    ctx.reset(16);
    ctx.event('blast', 9 + 16 * 2, 1);
    r.frame(s, ctx);
    expect(effects.length).toBe(1);
    r.reset();
    ctx.reset(16);
    ctx.event('blast', 5 + 16 * 2, 1);
    r.frame(s, ctx);
    expect(effects[1].strongMagnitude).toBeLessThan(near);
  });

  it('does nothing when switched off', () => {
    const { r, s, ctx, effects } = setup();
    r.enabled = false;
    ctx.event('death', 0, -1);
    r.frame(s, ctx);
    expect(effects.length).toBe(0);
  });
});
