// Controller vibration (Options > Game > Vibration, on by default): what happens to a player's bomber is felt in their
// gamepad, if it can rumble (the browser's Gamepad API: vibrationActuator, or Firefox's hapticActuators; the TV app's
// gamepads through android/tv/tv.js), or in the phone when they play on its touch screen (navigator.vibrate, one
// strength). Driven by the simulation's events (src/game/sim/ctx.ts FrameCtx.events) after each tick that is played
// for the first time (never again when a network game's rollback plays ticks over).
//
// What is felt, by each player of this device:
//   - their bomber dies: a long, heavy shake; a kill of theirs: a short, firm knock;
//   - a bomb going off: the nearer, the stronger (within four cells; nothing further away);
//   - a power-up picked up: a light tick (a disease: two uneasy pulses);
//   - a bomb landing on their head, the Toy Box's car running into them: a knock;
//   - a closing wall's block landing near them, the closing walls starting: a thud;
//   - a throw from a revenge cart: a light kick;
//   - winning the round: three happy pulses.
// Effects of one tick are merged (the strongest), and a weaker effect never cuts a stronger one short.

import type { GameState } from '../game/sim/types.ts';
import type { FrameCtx } from '../game/sim/ctx.ts';
import { roundWinner } from '../game/sim/sim.ts';
import { MAX_PLAYERS } from '../game/sim/types.ts';
import { pxToCx, pyToCy } from '../game/sim/map.ts';

/** strong: the heavy (left, low) motor; weak: the light (right, high) one; 0..1 */
export interface Buzz {
  strong: number;
  weak: number;
  ms: number;
}

/** what each player of this device plays with: a gamepad (found again at each use), the touch screen, or nothing */
export type Feel = (() => Gamepad | null) | 'touch' | null;

const DISEASES = new Set([2, 11]);

/** One pulse on a gamepad. False: it cannot rumble. */
export function buzzPad(gp: Gamepad, b: Buzz): boolean {
  const act = (gp as Gamepad & { vibrationActuator?: { playEffect?: (t: string, p: object) => Promise<unknown> } }).vibrationActuator;
  if (act?.playEffect) {
    act.playEffect('dual-rumble', { startDelay: 0, duration: b.ms, strongMagnitude: Math.min(1, b.strong), weakMagnitude: Math.min(1, b.weak) }).catch(() => {});
    return true;
  }
  const hap = (gp as Gamepad & { hapticActuators?: { pulse?: (v: number, ms: number) => Promise<unknown> }[] }).hapticActuators?.[0];
  if (hap?.pulse) {
    hap.pulse(Math.min(1, Math.max(b.strong, b.weak)), b.ms).catch(() => {});
    return true;
  }
  return false;
}

/** A gamepad that can rumble. */
export function canRumble(gp: Gamepad | null | undefined): boolean {
  if (!gp) return false;
  const g = gp as Gamepad & { vibrationActuator?: { playEffect?: unknown }; hapticActuators?: { pulse?: unknown }[] };
  return !!g.vibrationActuator?.playEffect || !!g.hapticActuators?.[0]?.pulse;
}

export class Rumble {
  enabled = true;
  /** per player: what they play with on this device (null: not here, or nothing that vibrates) */
  feel: Feel[] = [];
  /** per player: until when the current effect lasts, and how strong it is */
  private until = new Float64Array(MAX_PLAYERS);
  private level = new Float64Array(MAX_PLAYERS);
  private wasOver = 0;
  private timers: ReturnType<typeof setTimeout>[] = [];

  /** A new round: nothing playing. */
  reset(): void {
    this.until.fill(0);
    this.level.fill(0);
    this.wasOver = 0;
    for (const t of this.timers) clearTimeout(t);
    this.timers.length = 0;
  }

  /** After a tick played for the first time. */
  frame(s: GameState, ctx: FrameCtx): void {
    if (!this.enabled || !this.feel.some((f) => f)) return;
    const tick: (Buzz | null)[] = new Array(MAX_PLAYERS).fill(null);
    const add = (i: number, b: Buzz) => {
      if (!this.feel[i]) return;
      const t = tick[i];
      tick[i] = t ? { strong: Math.max(t.strong, b.strong), weak: Math.max(t.weak, b.weak), ms: Math.max(t.ms, b.ms) } : b;
    };
    const near = (i: number, cx: number, cy: number) => {
      const p = s.players[i];
      return Math.hypot(pxToCx(p.x) - cx, pyToCy(p.y) - cy);
    };
    for (const e of ctx.events) {
      switch (e.type) {
        case 'death':
          add(e.a, { strong: 1, weak: 1, ms: 550 });
          if (e.b >= 0 && e.b < MAX_PLAYERS && e.b !== e.a) add(e.b, { strong: 0.55, weak: 0.25, ms: 140 });
          break;
        case 'blast': {
          const cx = e.a % 16, cy = (e.a - cx) / 16;
          for (let i = 0; i < MAX_PLAYERS; i++) {
            if (!this.feel[i] || !s.players[i].alive) continue;
            const d = near(i, cx, cy);
            if (d > 4) continue;
            const m = 1 - d / 5;
            add(i, { strong: 0.75 * m, weak: 0.45 * m, ms: 110 + 90 * m });
          }
          break;
        }
        case 'pickup':
          if (DISEASES.has(e.b)) this.pulses(e.a, { strong: 0.5, weak: 0.1, ms: 90 }, 2, 160);
          else add(e.a, { strong: 0, weak: 0.4, ms: 60 });
          break;
        case 'bonk':
        case 'toycar-hit':
          add(e.a, { strong: 0.7, weak: 0.4, ms: 220 });
          break;
        case 'block':
          for (let i = 0; i < MAX_PLAYERS; i++) if (this.feel[i] && s.players[i].alive && near(i, e.a, e.b) <= 2) add(i, { strong: 0.5, weak: 0.2, ms: 90 });
          break;
        case 'hurry':
          for (let i = 0; i < MAX_PLAYERS; i++) if (this.feel[i] && s.players[i].alive) add(i, { strong: 0.35, weak: 0.35, ms: 250 });
          break;
        case 'cart-throw':
          add(e.a, { strong: 0, weak: 0.35, ms: 70 });
          break;
      }
    }
    // the round is decided: the winners' pads cheer
    if (s.roundOver && !this.wasOver) {
      const w = roundWinner(s);
      if (w >= 0) for (let i = 0; i < MAX_PLAYERS; i++) {
        if (this.feel[i] && (s.opts.teamPlay ? s.players[i].team === w : i === w)) this.pulses(i, { strong: 0.25, weak: 0.6, ms: 110 }, 3, 220);
      }
    }
    this.wasOver = s.roundOver;
    for (let i = 0; i < MAX_PLAYERS; i++) if (tick[i]) this.play(i, tick[i]!);
  }

  private pulses(i: number, b: Buzz, n: number, every: number): void {
    if (!this.feel[i]) return;
    for (let k = 0; k < n; k++) {
      if (!k) this.play(i, b);
      else this.timers.push(setTimeout(() => this.play(i, b, true), k * every));
    }
  }

  private play(i: number, b: Buzz, force = false): void {
    const f = this.feel[i];
    if (!f || !this.enabled) return;
    const now = performance.now();
    const m = Math.max(b.strong, b.weak);
    // a weaker effect does not cut a stronger one short
    if (!force && now < this.until[i] && m < this.level[i]) return;
    this.until[i] = now + b.ms;
    this.level[i] = m;
    if (f === 'touch') {
      // a phone has one strength: the strong effects only, a length that says how strong
      if (m >= 0.5) navigator.vibrate?.(Math.round(b.ms * m * 0.6));
      return;
    }
    const gp = f();
    if (gp) buzzPad(gp, b);
  }
}
