// Pictures between two ticks (src/game/render/GameRenderer.ts betweenOffset, src/app/pacing.ts): on a screen that is
// not about 60 Hz a local round's bombers are drawn where they are at the moment of the refresh, so that they walk
// evenly at 50, 100, 120 and 144 Hz too; at 60 Hz the pictures are the ticks themselves, as the original drew them.
// The ticks (their number and their times) are the pacer's alone: the pictures change nothing of the game.
import { describe, expect, it } from 'vitest';
import { Pacer, STEP_MS } from '../src/app/pacing.ts';
import { betweenOffset } from '../src/game/render/GameRenderer.ts';

/** A bomber walking right `speed` pixels a tick, shown at every refresh of a `hz` screen: the x of each picture. */
function shown(hz: number, speed: number, seconds = 4): { at: number; x: number; ticks: number }[] {
  const pacer = new Pacer();
  let x = 100;
  let prev = 100;
  let ticks = 0;
  const out: { at: number; x: number; ticks: number }[] = [];
  for (let k = 1; k * (1000 / hz) < seconds * 1000; k++) {
    const at = 5000 + (k * 1000) / hz;
    const n = pacer.refresh(at);
    for (let i = 0; i < n; i++) {
      prev = x;
      x += speed;
      ticks++;
    }
    const alpha = !pacer.locked && pacer.alpha < 1 ? pacer.alpha : 1;
    out.push({ at, x: x + betweenOffset(prev, 0, x, 0, alpha)[0], ticks });
  }
  return out.slice(Math.floor(hz / 2));
}

describe('pictures between two ticks', () => {
  for (const hz of [50, 100, 120, 144]) {
    it(`${hz} Hz: a bomber walking 2 px a tick moves by the screen's time, to the whole pixel`, () => {
      const pics = shown(hz, 2);
      for (let i = 1; i < pics.length; i++) {
        const expected = ((pics[i].at - pics[i - 1].at) / STEP_MS) * 2;
        expect(Math.abs(pics[i].x - pics[i - 1].x - expected)).toBeLessThanOrEqual(1);
      }
      // (and the game's speed is the ticks': sixty a second)
      const last = pics[pics.length - 1];
      const first = pics[0];
      expect(Math.abs(((last.ticks - first.ticks) * 1000) / (last.at - first.at) / 60 - 1)).toBeLessThan(0.02);
    });
  }

  it('60 Hz: the pictures are the ticks themselves', () => {
    for (const p of shown(60, 2)) expect(p.x).toBe(100 + 2 * p.ticks);
  });

  it('a warp or a trampoline landing is drawn where it lands, not slid', () => {
    expect(betweenOffset(40, 60, 400, 300, 0.5)).toEqual([0, 0]);
    expect(betweenOffset(100, 60, 102, 60, 0.5)).toEqual([-1, 0]);
    expect(betweenOffset(100, 60, 102, 60, 1)).toEqual([0, 0]);
  });
});
