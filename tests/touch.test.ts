// The on-screen controls' "drag anywhere" zones (src/engine/touch.ts), without a page: which screens use them,
// the 8-way stick, the stick that follows the finger, a tap and a second finger as the bomb button.
import { describe, expect, it } from 'vitest';
import { IN_ACT1, IN_DOWN, IN_LEFT, IN_RIGHT, IN_UP } from '../src/engine/input.ts';
import {
  DEAD_ZONE, FOLLOW, TAP_MS, TAP_PULSE_MS, TOUCH_LAYOUT_AUTO, TOUCH_LAYOUT_BUTTONS, TOUCH_LAYOUT_ZONES,
  ZoneStick, followBase, stickBits, zoneIndex, zonesFor,
} from '../src/engine/touch.ts';

describe('touch zones', () => {
  it('are the default on tablets and car screens, not on phones; the setting chooses either everywhere', () => {
    expect(zonesFor(TOUCH_LAYOUT_AUTO, 1024, 640)).toBe(true); // a car's head unit
    expect(zonesFor(TOUCH_LAYOUT_AUTO, 1024, 768)).toBe(true); // a tablet
    expect(zonesFor(TOUCH_LAYOUT_AUTO, 1180, 820)).toBe(true);
    expect(zonesFor(TOUCH_LAYOUT_AUTO, 844, 390)).toBe(false); // a phone in landscape
    expect(zonesFor(TOUCH_LAYOUT_AUTO, 915, 412)).toBe(false);
    expect(zonesFor(TOUCH_LAYOUT_BUTTONS, 1024, 768)).toBe(false);
    expect(zonesFor(TOUCH_LAYOUT_ZONES, 844, 390)).toBe(true);
  });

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
