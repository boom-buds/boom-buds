// The on-screen controls (src/engine/touch.ts), without a page: which layout a screen uses; the "drag anywhere"
// zones (the 8-way stick, the stick that follows the finger, a tap and a second finger as the bomb button); the
// "Keys" layout (the clusters, their size, the round's picture beside or above them, several fingers at once,
// sliding from arrow to arrow).
import { describe, expect, it } from 'vitest';
import { IN_ACT1, IN_ACT2, IN_DOWN, IN_LEFT, IN_RIGHT, IN_UP } from '../src/engine/input.ts';
import {
  DEAD_ZONE, FOLLOW, TAP_MS, TAP_PULSE_MS, TOUCH_LAYOUT_AUTO, TOUCH_LAYOUT_BUTTONS, TOUCH_LAYOUT_KEYS, TOUCH_LAYOUT_ZONES,
  KeyPad, ZoneStick, clusterKeys, followBase, keyAt, keyPitch, keysLayout, pictureRect, stickBits, touchMode, zoneIndex, type KeyRect,
} from '../src/engine/touch.ts';

describe('touch layout', () => {
  it('is the keys on tablets and car screens and the buttons on phones; the setting chooses any of them', () => {
    expect(touchMode(TOUCH_LAYOUT_AUTO, 1024, 640, true)).toBe('keys'); // a car's head unit
    expect(touchMode(TOUCH_LAYOUT_AUTO, 1024, 640, false)).toBe('keys'); // its menus too
    expect(touchMode(TOUCH_LAYOUT_AUTO, 1024, 768, true)).toBe('keys'); // a tablet
    expect(touchMode(TOUCH_LAYOUT_AUTO, 844, 390, true)).toBe('buttons'); // a phone in landscape
    expect(touchMode(TOUCH_LAYOUT_AUTO, 915, 412, false)).toBe('buttons');
    expect(touchMode(TOUCH_LAYOUT_BUTTONS, 1024, 768, true)).toBe('buttons');
    expect(touchMode(TOUCH_LAYOUT_KEYS, 844, 390, true)).toBe('keys');
    // the zones in rounds only: the menus keep the buttons
    expect(touchMode(TOUCH_LAYOUT_ZONES, 844, 390, true)).toBe('zones');
    expect(touchMode(TOUCH_LAYOUT_ZONES, 1024, 640, false)).toBe('buttons');
  });
});

describe('touch keys', () => {
  const rectOf = (keys: KeyRect[], id: string) => keys.find((r) => r.id === id)!;
  const mid = (r: KeyRect) => [r.x + r.w / 2, r.y + r.h / 2] as const;
  const apart = (a: Rect, b: Rect) => a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
  type Rect = { x: number; y: number; w: number; h: number };
  const LEFT = { left: true, right: false };
  const RIGHT = { left: false, right: true };
  const BOTH = { left: true, right: true };

  it('are the size of a keyboard\'s on a car\'s screen, in proportion elsewhere', () => {
    expect(keyPitch(1024, 640)).toEqual({ p: 59, k: 52, g: 7 });
    expect(keyPitch(1024, 768)).toEqual({ p: 71, k: 62, g: 9 });
    expect(keyPitch(844, 390).p).toBe(56); // (a phone that chose them)
    expect(keyPitch(2560, 1600).p).toBe(88);
  });

  it('make one cluster per player, the same on both sides: B above A and a little to its left, then the arrows', () => {
    for (const side of ['left', 'right'] as const) {
      const keys = clusterKeys(side, 1024, 640);
      const x0 = Math.min(...keys.map((r) => r.x));
      const at = (id: string) => [Math.round((rectOf(keys, id).x - x0) * 100 / 59) / 100, rectOf(keys, id).y];
      expect(at('b')).toEqual([0, 640 - 6 - 52 - 59]);
      expect(at('a')).toEqual([0.25, 640 - 6 - 52]);
      expect(at('left')).toEqual([1.45, 640 - 6 - 52]);
      expect(at('down')).toEqual([2.45, 640 - 6 - 52]);
      expect(at('right')).toEqual([3.45, 640 - 6 - 52]);
      expect(at('up')).toEqual([2.45, 640 - 6 - 52 - 59]);
      for (const r of keys) expect([r.w, r.h]).toEqual([52, 52]);
      // in the bottom corner of its side, 6 px from the edges
      if (side === 'left') expect(x0).toBe(6);
      else expect(Math.max(...keys.map((r) => r.x + r.w))).toBeCloseTo(1024 - 6);
      for (const a of keys) for (const b of keys) if (a !== b) expect(apart(a, b)).toBe(true);
    }
    // a side nobody plays on has no keys
    expect(keysLayout(RIGHT, 1024, 640).keys[0]).toBeNull();
    expect(keysLayout(LEFT, 1024, 640).keys[1]).toBeNull();
  });

  it('leave the round\'s picture as large as it can be with no key under it', () => {
    for (const [vw, vh] of [[1024, 640], [1024, 768], [1280, 800], [844, 390]]) {
      for (const sides of [LEFT, RIGHT, BOTH]) {
        const pic = pictureRect(sides, vw, vh);
        expect(pic.w / pic.h).toBeCloseTo(4 / 3);
        expect(pic.y).toBe(0);
        expect(pic.x).toBeGreaterThanOrEqual(0);
        expect(pic.x + pic.w).toBeLessThanOrEqual(vw + 1e-6);
        expect(pic.h).toBeLessThanOrEqual(vh);
        for (const set of keysLayout(sides, vw, vh).keys) for (const r of set ?? []) expect(apart(r, pic)).toBe(true);
      }
    }
    // a car's screen: a lone player's picture beside their keys, against the other edge; two players', above them
    const one = pictureRect(LEFT, 1024, 640);
    expect(Math.round(one.w)).toBe(756);
    expect(one.x + one.w).toBeCloseTo(1024);
    expect(pictureRect(RIGHT, 1024, 640).x).toBe(0);
    const two = pictureRect(BOTH, 1024, 640);
    expect(Math.round(two.h)).toBe(517);
    expect(two.x + two.w / 2).toBeCloseTo(512);
    // a 4:3 tablet: above the keys is larger, also for a lone player
    expect(pictureRect(LEFT, 1024, 768).x + pictureRect(LEFT, 1024, 768).w / 2).toBeCloseTo(512);
  });

  it('find the key under a finger, and the nearer key in the gap between two', () => {
    const keys = clusterKeys('left', 1024, 640);
    const down = rectOf(keys, 'down');
    expect(keyAt(keys, ...mid(down), 10)).toBe('down');
    // in the gap between A and the left arrow, a little nearer to the arrow
    const a = rectOf(keys, 'a');
    const l = rectOf(keys, 'left');
    expect(keyAt(keys, (a.x + a.w + l.x) / 2 + 1, l.y + 10, 15)).toBe('left');
    expect(keyAt(keys, 500, 100, 10)).toBe(null);
  });

  it('hold a key per finger: walk and bomb at once, two arrows for a diagonal', () => {
    const pad = new KeyPad();
    pad.keys = clusterKeys('left', 1024, 640);
    pad.down(1, ...mid(rectOf(pad.keys, 'right')));
    pad.down(2, ...mid(rectOf(pad.keys, 'a')));
    expect(pad.bits()).toBe(IN_RIGHT | IN_ACT1);
    pad.down(3, ...mid(rectOf(pad.keys, 'up')));
    expect(pad.bits()).toBe(IN_RIGHT | IN_UP | IN_ACT1);
    pad.up(2);
    pad.up(3);
    expect(pad.bits()).toBe(IN_RIGHT);
    pad.down(4, ...mid(rectOf(pad.keys, 'b')));
    expect(pad.bits()).toBe(IN_RIGHT | IN_ACT2);
    pad.reset();
    expect(pad.bits()).toBe(0);
  });

  it('turn when a finger slides from one arrow to the next, without lifting; nothing while it is away', () => {
    const pad = new KeyPad();
    pad.keys = clusterKeys('right', 1024, 640);
    pad.down(1, ...mid(rectOf(pad.keys, 'left')));
    expect(pad.bits()).toBe(IN_LEFT);
    pad.move(1, ...mid(rectOf(pad.keys, 'down')));
    expect(pad.bits()).toBe(IN_DOWN);
    pad.move(1, ...mid(rectOf(pad.keys, 'up')));
    expect(pad.bits()).toBe(IN_UP);
    pad.move(1, ...mid(rectOf(pad.keys, 'right')));
    expect(pad.bits()).toBe(IN_RIGHT);
    pad.move(1, 500, 100);
    expect(pad.bits()).toBe(0);
    pad.move(1, ...mid(rectOf(pad.keys, 'down')));
    expect(pad.bits()).toBe(IN_DOWN);
    // a finger on an arrow never slides onto A or B, and A's finger never turns into an arrow
    pad.move(1, ...mid(rectOf(pad.keys, 'a')));
    expect(pad.bits() & IN_ACT1).toBe(0);
    pad.up(1);
    pad.down(2, ...mid(rectOf(pad.keys, 'a')));
    pad.move(2, ...mid(rectOf(pad.keys, 'down')));
    expect(pad.bits()).toBe(IN_ACT1);
  });
});

describe('touch zones', () => {
  it('give one player the whole screen and two players a half each', () => {
    expect(zoneIndex(900, 1024, 1)).toBe(0);
    expect(zoneIndex(511, 1024, 2)).toBe(0);
    expect(zoneIndex(512, 1024, 2)).toBe(1);
  });

  it('read the stick in 8 ways with the same dead zone and angles as the fixed stick', () => {
    const r = 64;
    expect(stickBits(r * DEAD_ZONE - 1, 0, r)).toBe(0);
    expect(stickBits(20, 0, r)).toBe(IN_RIGHT);
    expect(stickBits(-20, 0, r)).toBe(IN_LEFT);
    expect(stickBits(0, -20, r)).toBe(IN_UP);
    expect(stickBits(0, 20, r)).toBe(IN_DOWN);
    expect(stickBits(20, 20, r)).toBe(IN_RIGHT | IN_DOWN);
    expect(stickBits(-20, -20, r)).toBe(IN_LEFT | IN_UP);
    // 20 degrees off an axis is still that axis alone
    expect(stickBits(20, Math.tan((20 * Math.PI) / 180) * 20, r)).toBe(IN_RIGHT);
  });

  it('follow a finger that goes beyond the reach, so that turning back is a short move', () => {
    expect(followBase({ x: 0, y: 0 }, 30, 0, 64)).toEqual({ x: 0, y: 0 });
    expect(followBase({ x: 0, y: 0 }, 200, 0, 64)).toEqual({ x: 136, y: 0 });
    const z = new ZoneStick();
    z.radius = 64;
    z.down(1, 100, 300, 0);
    z.move(1, 400, 300); // far right: the centre is dragged along, 0.6 r behind the finger
    expect(z.bits(10)).toBe(IN_RIGHT);
    expect(z.base.x).toBeCloseTo(400 - 64 * FOLLOW);
    z.move(1, 345, 300); // 55 px back is left of the dragged centre already
    expect(z.bits(20)).toBe(IN_LEFT);
    z.up(1, 30);
    expect(z.bits(40)).toBe(0);
  });

  it('lay a bomb on a quick tap, not on a long press or a drag, nor on a press taken away', () => {
    const z = new ZoneStick();
    z.radius = 64;
    z.down(1, 100, 100, 1000);
    expect(z.bits(1050)).toBe(0); // no bomb while the finger may still be steering
    expect(z.up(1, 1120)).toBe(true);
    expect(z.bits(1121) & IN_ACT1).toBeTruthy();
    expect(z.bits(1120 + TAP_PULSE_MS + 1)).toBe(0);

    z.down(2, 100, 100, 2000);
    expect(z.up(2, 2000 + TAP_MS + 50)).toBe(false); // held still too long: nothing

    z.down(3, 100, 100, 3000);
    z.move(3, 160, 100);
    expect(z.up(3, 3100)).toBe(false); // a short drag moves, it does not bomb

    z.down(4, 100, 100, 4000);
    expect(z.up(4, 4050, true)).toBe(false);
  });

  it('hold the bomb button with a second finger while the first one steers', () => {
    const z = new ZoneStick();
    z.radius = 64;
    expect(z.down(1, 100, 100, 0)).toBe('stick');
    z.move(1, 100, 30);
    expect(z.down(2, 400, 500, 100)).toBe('bomb');
    expect(z.bits(110)).toBe(IN_UP | IN_ACT1);
    z.move(2, 0, 0); // the second finger does not steer
    expect(z.bits(120)).toBe(IN_UP | IN_ACT1);
    expect(z.up(2, 130)).toBe(false);
    expect(z.bits(140)).toBe(IN_UP);
    z.reset();
    expect(z.bits(150)).toBe(0);
  });
});
