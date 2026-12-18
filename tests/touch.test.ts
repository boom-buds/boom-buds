// The on-screen controls (src/engine/touch.ts), without a page: which layout a screen uses; the "drag anywhere"
// zones (the 8-way stick, the stick that follows the finger, a tap and a second finger as the bomb button); the
// "Keys" layout (the clusters, their size, the round's picture beside or above them, several fingers at once,
// sliding from arrow to arrow).
import { describe, expect, it } from 'vitest';
import { IN_ACT1, IN_ACT2, IN_DOWN, IN_LEFT, IN_RIGHT, IN_UP } from '../src/engine/input.ts';
import {
  DEAD_ZONE, FOLLOW, TAP_MS, TAP_PULSE_MS, TOUCH_LAYOUT_AUTO, TOUCH_LAYOUT_BUTTONS, TOUCH_LAYOUT_KEYS, TOUCH_LAYOUT_ZONES,
  KeyPad, ZoneStick, clusterKeys, clusterLift, clusterSize, escCorner, followBase, keyAt, keyPitch, keysLayout, pictureRect, stickBits, touchMode, zoneIndex, type KeyRect,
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

  const MIDDLE = { left: false, middle: true, right: false };
  const THREE = { left: true, middle: true, right: true };

  it('are the size of a laptop keyboard\'s on a car\'s screen, never larger, in proportion elsewhere', () => {
    expect(keyPitch(1024, 640)).toEqual({ p: 58, k: 48, g: 10, wide: 62, arrows: 72 });
    expect(clusterSize(1024, 640)).toEqual({ w: 236, h: 106 });
    expect(keyPitch(1024, 768).p).toBe(70);
    expect(keyPitch(844, 390).p).toBe(54); // (a phone that chose them)
    expect(keyPitch(2560, 1600).p).toBe(80);
  });

  it('make one cluster per player, the same in every place: B above A, as wide, then the arrows a key gap further, rows aligned', () => {
    for (const place of ['left', 'middle', 'right'] as const) {
      const keys = clusterKeys(place, 1024, 640);
      const x0 = Math.min(...keys.map((r) => r.x));
      const y0 = Math.min(...keys.map((r) => r.y));
      const at = (id: string) => { const r = rectOf(keys, id); return [r.x - x0, r.y - y0, r.w, r.h]; };
      // the spec's positions at 1024 x 640
      expect(at('b')).toEqual([0, 0, 62, 48]);
      expect(at('a')).toEqual([0, 58, 62, 48]);
      expect(at('up')).toEqual([130, 0, 48, 48]);
      expect(at('left')).toEqual([72, 58, 48, 48]);
      expect(at('down')).toEqual([130, 58, 48, 48]);
      expect(at('right')).toEqual([188, 58, 48, 48]);
      // 6 px from the bottom edge, and from the side edge in a corner; centred in the middle
      expect(y0 + 106).toBe(640 - 6);
      if (place === 'left') expect(x0).toBe(6);
      if (place === 'right') expect(x0 + 236).toBe(1024 - 6);
      if (place === 'middle') expect(x0 + 118).toBe(512);
      for (const a of keys) for (const b of keys) if (a !== b) expect(apart(a, b)).toBe(true);
    }
    // a place nobody plays at has no keys
    expect(keysLayout(RIGHT, 1024, 640).keys[0]).toBeNull();
    expect(keysLayout(LEFT, 1024, 640).keys[1]).toBeNull();
    expect(keysLayout(LEFT, 1024, 640).keys[2]).toBeNull();
    expect(keysLayout(MIDDLE, 1024, 640).keys[2]).not.toBeNull();
    // three clusters do not touch each other
    const [l, r, m] = keysLayout(THREE, 1024, 640).keys;
    for (const a of m!) for (const b of [...l!, ...r!]) expect(apart(a, b)).toBe(true);
  });

  it('leave the round\'s picture centred above the keys, the same for one, two or three players, with no key under it', () => {
    for (const [vw, vh] of [[1024, 640], [1024, 768], [1280, 800], [844, 390], [1920, 1080], [800, 1280]]) {
      const first = pictureRect(LEFT, vw, vh);
      for (const sides of [LEFT, RIGHT, BOTH, MIDDLE, THREE]) {
        const pic = pictureRect(sides, vw, vh);
        expect(pic).toEqual(first);
        expect(pic.w / pic.h).toBeCloseTo(4 / 3);
        expect(pic.y).toBe(0);
        expect(pic.x + pic.w / 2).toBeCloseTo(vw / 2);
        expect(pic.x + pic.w).toBeLessThanOrEqual(vw + 1e-6);
        for (const set of keysLayout(sides, vw, vh).keys) for (const r of set ?? []) expect(apart(r, pic)).toBe(true);
      }
    }
    // a car's screen: 696 x 522 at (164, 0)
    expect(pictureRect(LEFT, 1024, 640)).toEqual({ x: 164, y: 0, w: 696, h: 522 });
  });

  it('are raised about 1 cm (0.53 of a pitch) off the bottom edge where the round\'s picture leaves room, else not', () => {
    const bottom = (keys: KeyRect[] | null) => Math.max(...keys!.map((r) => r.y + r.h));
    // a car's 1024 x 640: the picture is right above every cluster (it reaches x 164 to 860): none is raised
    for (const place of ['left', 'middle', 'right'] as const) expect(clusterLift(place, 1024, 640)).toBe(0);
    for (const k of keysLayout(THREE, 1024, 640).keys) expect(bottom(k)).toBe(640 - 6);
    // a 16:10 tablet: the same
    for (const place of ['left', 'middle', 'right'] as const) expect(clusterLift(place, 1280, 800)).toBe(0);
    // a 16:9 screen: the corners are beside the picture (31 px at a pitch of 58, 42 at 80): raised; the middle is not
    expect(clusterLift('left', 1920, 1080)).toBe(42);
    expect(clusterLift('right', 1920, 1080)).toBe(42);
    expect(clusterLift('middle', 1920, 1080)).toBe(0);
    const [l, r, m] = keysLayout(THREE, 1920, 1080).keys;
    expect([bottom(l), bottom(r), bottom(m)]).toEqual([1080 - 6 - 42, 1080 - 6 - 42, 1080 - 6]);
    // the rows stay aligned within a cluster
    expect(l!.map((k) => k.y).sort()).toEqual(clusterKeys('left', 1920, 1080).map((k) => k.y - 42).sort());
    // a tablet held upright: the picture is above all of them
    for (const place of ['left', 'middle', 'right'] as const) expect(clusterLift(place, 800, 1280)).toBe(38);
    // (31 px at a car's pitch of 58: about 1 cm)
    expect(Math.round(0.53 * keyPitch(1024, 640).p)).toBe(31);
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
  it('puts ESC in the top corner of a lone player\'s side (the middle: the left), of several players the left if one is on the left', () => {
    const L = { left: true, right: false }, R = { left: false, right: true }, M = { left: false, middle: true, right: false };
    // one player
    expect(escCorner(L)).toBe('left');
    expect(escCorner(R)).toBe('right');
    expect(escCorner(M)).toBe('left');
    // several players
    expect(escCorner({ left: true, right: true })).toBe('left');
    expect(escCorner({ left: true, middle: true, right: false })).toBe('left');
    expect(escCorner({ left: true, middle: true, right: true })).toBe('left');
    expect(escCorner({ left: false, middle: true, right: true })).toBe('right');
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
