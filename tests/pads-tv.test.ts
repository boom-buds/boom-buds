// Controllers on a TV box (5 December 2026, a Google TV Streamer with Xbox controllers):
// - a d-pad or a stick moves a bomber exactly as a key does: the same presses, at the same moments, as a key, as
//   the d-pad on the hat axes (an Xbox controller's on Android) and as the left stick, through the TV app's adapter
//   (android/tv/tv.js) and the game's readers (src/engine/input.ts padBits, src/app/controls.ts keyBits): the
//   direction is held for the same ticks. A quick tap is one tick, as a key's (the adapter used to hold a press for
//   60 ms and two display frames: four ticks);
// - a stick that wobbles around half way, or a thumb resting there, is one press held (hysteresis);
// - the input devices a box makes for itself and Android counts as gamepads ("virtual-search", "virtual-remote")
//   are never a player's gamepad: in no list, on no joystick of the 1997 menus.
import { readFileSync } from 'node:fs';
import { describe, it, expect, beforeEach } from 'vitest';
import { IN_RIGHT, Input, connectedPads, forgetPads, padBits, systemPad } from '../src/engine/input.ts';
import { keyBits } from '../src/app/controls.ts';

interface TvPads {
  frame: number;
  input(e: object): number;
  snapshot(): (Gamepad | null)[];
}
function adapter(file = '../android/tv/tv.js'): { Pads: new (now: () => number) => TvPads } {
  const mod = { exports: {} as { Pads: new (now: () => number) => TvPads } };
  new Function('module', readFileSync(new URL(file, import.meta.url), 'utf8'))(mod);
  return mod.exports;
}

const STEP = 1000 / 60;
const device = { id: 9, name: 'Xbox Wireless Controller', remote: false, bridged: true };

/** What the player does to "right" at moments in ms: a value from 0 (let go) to 1 (pushed). */
type Timeline = [number, number][];

/** The ticks (60 a second, one per refresh) in which "right" is held, for a key, the d-pad or the stick. */
function rightTicks(how: 'key' | 'dpad' | 'stick', timeline: Timeline, ms: number, tv = adapter()): number[] {
  let clock = 0;
  const pads = new tv.Pads(() => clock);
  pads.input({ type: 'device', action: 'connected', device });
  // the game's keyboard state, as Input keeps it: held now, or pressed since the last tick took it
  const input = Object.assign(Object.create(Input.prototype) as Input, { down: new Uint8Array(256), latched: new Uint8Array(256) });
  const RIGHT = 0xcd; // DIK_RIGHT
  const keys = ['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft', 'Period', 'Comma'];
  const out: number[] = [];
  let k = 0;
  for (let tick = 0; tick * STEP < ms; tick++) {
    const t = tick * STEP;
    while (k < timeline.length && timeline[k][0] <= t) {
      const [at, v] = timeline[k++];
      clock = at;
      if (how === 'key') {
        if (v >= 0.5) {
          if (!input.down[RIGHT]) input.latched[RIGHT] = 1;
          input.down[RIGHT] = 1;
        } else input.down[RIGHT] = 0;
      } else if (how === 'dpad') pads.input({ type: 'motion', device, axes: { x: 0, y: 0, hatX: v >= 0.5 ? 1 : 0, hatY: 0 }, time: at });
      else pads.input({ type: 'motion', device, axes: { x: v, y: 0, hatX: 0, hatY: 0 }, time: at });
    }
    clock = t;
    pads.frame++;
    const bits = how === 'key' ? keyBits(input, keys) : padBits(pads.snapshot()[0]!);
    input.latched.fill(0);
    if (bits & IN_RIGHT) out.push(tick);
  }
  return out;
}

const TAPS: Timeline = [
  [100, 1], [150, 0], // a tap of 50 ms
  [600, 1], [610, 0], // a tap shorter than a tick
  [1100, 1], [1400, 0], // held 300 ms
];

describe('a gamepad moves a bomber exactly as a key does', () => {
  it('taps and holds: the same ticks for a key, the d-pad and the stick', () => {
    const key = rightTicks('key', TAPS, 1600);
    expect(rightTicks('dpad', TAPS, 1600)).toEqual(key);
    expect(rightTicks('stick', TAPS, 1600)).toEqual(key);
    // a tap shorter than a tick is one tick
    expect(key.filter((t) => t >= 36 && t < 40)).toHaveLength(1);
  });

  it('the old adapter held a quick tap for 60 ms and two display frames: more ticks than the key', () => {
    let old;
    try {
      old = adapter('../tmp/tv-old.js');
    } catch {
      return; // (tmp/tv-old.js: the adapter before 5 December 2026, kept for this comparison when present)
    }
    expect(rightTicks('dpad', TAPS, 1600, old).length).toBeGreaterThan(rightTicks('key', TAPS, 1600).length);
  });

  it('a stick wobbling around half way, or resting there, is one press held (hysteresis)', () => {
    const wobble: Timeline = [[100, 0.55], [120, 0.36], [130, 0.52], [140, 0.4], [160, 0.1], [600, 0.6]];
    for (let t = 610; t < 1200; t += 10) wobble.push([t, t % 20 === 0 ? 0.33 : 0.58]);
    wobble.push([1200, 0.05]);
    expect(rightTicks('stick', wobble, 1600)).toEqual(rightTicks('key', [[100, 1], [160, 0], [600, 1], [1200, 0]], 1600));
  });
});

describe("the box's own input devices are never a player's gamepad", () => {
  let pads: (Gamepad | null)[] = [];
  Object.defineProperty(globalThis.navigator, 'getGamepads', { configurable: true, value: () => pads });
  const pad = (id: string, index: number) => ({ id, index, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: [] }) as unknown as Gamepad;
  beforeEach(async () => {
    forgetPads();
    await new Promise((r) => setTimeout(r, 5));
  });

  it('known names, with or without the numbers browsers add', () => {
    for (const id of ['virtual-search', 'virtual-remote', 'Virtual-Keyboard', 'uinput-fpc', 'HDMI CEC User or Deck Control', 'hdmi_cec_key', 'gpio-keys', 'virtual-search (Vendor: 18d1 Product: 0200)']) {
      expect(systemPad(id), id).toBe(true);
    }
    for (const id of ['TV remote', 'Xbox Wireless Controller', 'Xbox 360 Controller (XInput STANDARD GAMEPAD)', 'DualSense Wireless Controller', 'Virtua Stick']) {
      expect(systemPad(id), id).toBe(false);
    }
  });

  it('left out of the gamepads (the lobby, Controls, and the 1997 menus’ JOY 0, JOY 1)', () => {
    pads = [pad('virtual-search', 0), pad('virtual-remote', 1), pad('Xbox Wireless Controller', 2), pad('Xbox Wireless Controller', 3)];
    expect(connectedPads().map((p) => p.index)).toEqual([2, 3]);
  });
});
