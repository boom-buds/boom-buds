// The on-screen controls (src/engine/touch.ts), without a page: which layout a screen uses; the "drag anywhere"
// zones (the 8-way stick, the stick that follows the finger, no bomb but the bomb key's); the panels (the action keys
// left of the arrows or the stick, their size, the round's picture beside or above them, one player upright, the
// corner keys, several fingers at once, sliding from arrow to arrow).
import { describe, expect, it } from 'vitest';
import { IN_ACT1, IN_ACT2, IN_DOWN, IN_LEFT, IN_RIGHT, IN_UP } from '../src/engine/input.ts';
import {
  DEAD_ZONE, FOLLOW, TOUCH_LAYOUT_AUTO, TOUCH_LAYOUT_BUTTONS, TOUCH_LAYOUT_KEYS, TOUCH_LAYOUT_ZONES,
  KeyPad, ZoneStick, aboveRoom, clusterKeys, clusterSize, cornerKeySize, cornerPlace, cornerRect, cssPxPerMm, footFor, keysPlan, pictureBesideCorner, followBase, keyAt, keyPitch, keysLayout, middleFits, panelBox, panelPlan, panelSizes, pictureRect, besideFoot, timerRect, stickBits, touchMode, uprightPlan, zoneIndex, zonesFit, zonesPlan, zonesButton, touchRoom, type KeyRect, type KeySides, type Panel, type PanelMode,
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

  it('is dragging for two players on a phone, whatever is chosen; a small phone has no arrow keys', () => {
    const at = (facts: object, w: number, h: number) => touchRoom({ touch: true, screenWidth: w, screenHeight: h, ...facts });
    const iphone = { userAgent: 'iPhone', pixelRatio: 3 };
    const android = { userAgent: 'Linux; Android 16' };
    // a tablet, a car, a mouse: everything
    for (const room of [at({ userAgent: 'iPad' }, 1180, 820), at(android, 600, 960), at({ carEdition: true }, 1024, 640), at({ touch: false }, 667, 375)]) expect(room).toEqual({ arrows: true, panels: true });
    // a phone as wide and as tall as a 6.3-inch one, whatever its CSS px: arrow keys, for one player
    for (const [facts, w, h] of [[android, 427, 952], [android, 952, 427], [android, 360, 780], [iphone, 393, 852], [iphone, 430, 932], [{ userAgent: 'iPhone', pixelRatio: 2 }, 414, 896]] as const) expect(at(facts, w, h), `${w} x ${h}`).toEqual({ arrows: true, panels: false });
    // a smaller one: none
    for (const [facts, w, h] of [[{ userAgent: 'iPhone', pixelRatio: 2 }, 375, 667], [iphone, 375, 812], [android, 360, 640], [android, 412, 732], [android, 344, 882]] as const) expect(at(facts, w, h), `${w} x ${h}`).toEqual({ arrows: false, panels: false });
    const phone = { arrows: true, panels: false };
    const small = { arrows: false, panels: false };
    for (const pref of [TOUCH_LAYOUT_AUTO, TOUCH_LAYOUT_BUTTONS, TOUCH_LAYOUT_KEYS, TOUCH_LAYOUT_ZONES]) {
      for (const room of [phone, small]) {
        expect(touchMode(pref, 844, 390, true, true, room)).toBe('zones');
        expect(touchMode(pref, 844, 390, false, true, room)).not.toBe('zones'); // the menus: a panel, as always
      }
      expect(touchMode(pref, 1024, 768, true, true)).toBe(touchMode(pref, 1024, 768, true)); // a tablet: as chosen
    }
    expect(touchMode(TOUCH_LAYOUT_KEYS, 844, 390, true, false, phone)).toBe('keys');
    expect(touchMode(TOUCH_LAYOUT_KEYS, 667, 375, true, false, small)).toBe('buttons');
    expect(touchMode(TOUCH_LAYOUT_ZONES, 667, 375, true, false, small)).toBe('zones');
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

  it('offer a middle cluster only where it fits between the left and right ones, their touch margins apart', () => {
    for (const [vw, vh, fits] of [[1024, 640, true], [1280, 800, true], [1024, 768, true], [844, 390, true], [667, 375, false], [768, 1024, false]] as const) {
      expect(middleFits(vw, vh), `${vw} x ${vh}`).toBe(fits);
      if (!fits) continue;
      const [l, r, m] = keysLayout(THREE, vw, vh).keys;
      const m0 = Math.min(...m!.map((k) => k.x));
      const m1 = Math.max(...m!.map((k) => k.x + k.w));
      expect(m0 - Math.max(...l!.map((k) => k.x + k.w))).toBeGreaterThanOrEqual(0.6 * keyPitch(vw, vh).k);
      expect(Math.min(...r!.map((k) => k.x)) - m1).toBeGreaterThanOrEqual(0.6 * keyPitch(vw, vh).k);
    }
  });

  it('are 12.3 mm on a car\'s screen, never larger, in proportion elsewhere', () => {
    expect(keyPitch(1024, 640)).toEqual({ p: 46, k: 38, g: 8, wide: 49, arrows: 57 });
    expect(keyPitch(1024, 640).k / 3.09).toBeCloseTo(64 / (132 / 25.4), 1); // an 11-inch iPad's 64 px
    expect(clusterSize(1024, 640)).toEqual({ w: 187, h: 84 });
    expect(keyPitch(1024, 768).p).toBe(55);
    expect(keyPitch(844, 390).p).toBe(54); // (a phone that chose them: a key of 45 px, about 7 mm, the least)
    expect(keyPitch(2560, 1600).p).toBe(64);
  });

  it('make one cluster per player, the same in every place: B above A, as wide, then the arrows a key gap further, rows aligned', () => {
    for (const place of ['left', 'middle', 'right'] as const) {
      const keys = clusterKeys(place, 1024, 640);
      const x0 = Math.min(...keys.map((r) => r.x));
      const y0 = Math.min(...keys.map((r) => r.y));
      const at = (id: string) => { const r = rectOf(keys, id); return [r.x - x0, r.y - y0, r.w, r.h]; };
      // the spec's positions at 1024 x 640
      expect(at('b')).toEqual([0, 0, 49, 38]);
      expect(at('a')).toEqual([0, 46, 49, 38]);
      expect(at('up')).toEqual([103, 0, 38, 38]);
      expect(at('left')).toEqual([57, 46, 38, 38]);
      expect(at('down')).toEqual([103, 46, 38, 38]);
      expect(at('right')).toEqual([149, 46, 38, 38]);
      // half a key (19 px) from the bottom edge, and as far from the side edge in a corner; centred in the middle
      expect(y0 + 84).toBe(640 - 19);
      if (place === 'left') expect(x0).toBe(19);
      if (place === 'right') expect(x0 + 187).toBe(1024 - 19);
      if (place === 'middle') expect(Math.abs(x0 + 93.5 - 512)).toBeLessThanOrEqual(0.5);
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

  it('have half a key to a key under them, more than half only while the room above is as large, a fifth of a key at least before the picture', () => {
    // footFor: a third of the room the controls leave where that is half a key or more, at most a key
    expect(footFor(300, 48)).toBe(48);
    expect(footFor(120, 48)).toBe(40);
    expect(footFor(44, 48)).toBe(24);
    expect(footFor(30, 48)).toBe(10.8); // (the two gaps of a fifth first)
    for (const [vw, vh] of [[1024, 640], [1024, 768], [1194, 834], [1280, 800], [844, 390], [667, 375], [932, 430], [1920, 1080], [800, 1280]]) {
      const { k } = keyPitch(vw, vh);
      for (const sides of [BOTH, MIDDLE, THREE, LEFT, RIGHT]) {
        const plan = keysPlan(sides, vw, vh);
        const keys = plan.keys.flatMap((set) => set ?? []);
        const bottom = Math.max(...keys.map((r) => r.y + r.h));
        const top = Math.min(...keys.map((r) => r.y));
        const foot = vh - bottom;
        expect(foot, `${vw} x ${vh}`).toBeGreaterThanOrEqual(0.5 * k - 1e-6);
        expect(foot).toBeLessThanOrEqual(k + 1e-6);
        // more than half a key only with as much room above the clusters
        const above = plan.beside ? top : top - (plan.pic.y + plan.pic.h);
        if (foot > 0.5 * k + 1e-6) expect(above).toBeGreaterThanOrEqual(foot - 1e-6);
        // a fifth of a key at least between the clusters and the picture, and as far from the sides as from the foot
        for (const r of keys) expect(apart(r, { x: plan.pic.x - 0.2 * k + 1e-6, y: plan.pic.y, w: plan.pic.w + 0.4 * k - 2e-6, h: plan.pic.h + 0.2 * k - 1e-6 })).toBe(true);
        if (sides.left) expect(Math.min(...plan.keys[0]!.map((r) => r.x))).toBeCloseTo(foot);
        if (sides.right) expect(vw - Math.max(...plan.keys[1]!.map((r) => r.x + r.w))).toBeCloseTo(foot);
      }
    }
    // a car's 1024 x 640, above the clusters: 19 px under them, 16 px above them, the picture at the top
    const room = aboveRoom(1024, 640);
    expect([room.foot, room.gap, room.pic.y, room.pic.h, Math.round(room.pic.w)]).toEqual([19, 16, 0, 521, 695]);
    expect(room.pic.x + room.pic.w / 2).toBeCloseTo(512);
  });

  it('leave the round\'s picture centred above the keys for several players or a lone middle one, at the top until a key is between them', () => {
    for (const [vw, vh] of [[1024, 640], [1024, 768], [1280, 800], [844, 390], [1920, 1080], [800, 1280]]) {
      for (const sides of [BOTH, MIDDLE, THREE]) {
        const pic = pictureRect(sides, vw, vh);
        const plan = keysPlan(sides, vw, vh);
        // (two players on a phone: beside their panels, larger: below)
        if (plan.beside) continue;
        const top = Math.min(...plan.keys.flatMap((s) => s ?? []).map((r) => r.y));
        expect(pic.w / pic.h).toBeCloseTo(4 / 3);
        expect(pic.x + pic.w / 2).toBeCloseTo(vw / 2);
        // at the top; above it only the room beyond a key's between it and the keys, up to as much (the picture at a
        // whole pixel, up)
        const free = top - pic.h;
        expect(pic.y).toBe(Math.floor(Math.max(0, Math.min(free - plan.k, free / 2))));
        expect(top - (pic.y + pic.h)).toBeGreaterThanOrEqual(pic.y);
        for (const set of plan.keys) for (const r of set ?? []) expect(apart(r, pic)).toBe(true);
      }
    }
    // a car's screen, the corner keys' column at the top right: 695 x 521 at (165, 0), clear of the column
    const corner = cornerPlace(BOTH, 'keys', 2, 2, 1024, 640);
    expect(corner).toEqual({ x: 968, y: 0, w: 56, h: 96, row: false });
    const pic = pictureRect(BOTH, 1024, 640, corner);
    expect([Math.round(pic.x), pic.y, Math.round(pic.w), pic.h]).toEqual([165, 0, 695, 521]);
    expect(pic.x + pic.w + 10).toBeLessThanOrEqual(corner.x);
  });

  it('give a lone player on a side the largest picture beside their keys, centred between them and the far edge, or above them', () => {
    // a car's screen: the panel where two players' are, 19 px off the foot and the side, 769.1 x 576.8 beside a left
    // player's keys (19 to 206), in the middle between them and the far edge, under the corner keys' row;
    // mirrored for a right player
    const cl = cornerPlace(LEFT, 'keys', 1, 2, 1024, 640);
    expect(cl).toEqual({ x: 912, y: 0, w: 112, h: 48, row: true });
    const left = pictureRect(LEFT, 1024, 640, cl);
    expect([left.x, left.w, left.h].map((v) => Math.round(v * 10) / 10)).toEqual([230.5, 769.1, 576.8]);
    expect(left.y).toBeGreaterThanOrEqual(48 + 7.6);
    const cr = cornerPlace(RIGHT, 'keys', 1, 2, 1024, 640);
    expect(cr.row).toBe(false);
    const right = pictureRect(RIGHT, 1024, 640, cr);
    expect([right.x, right.y, right.w].map((v) => Math.round(v * 10) / 10)).toEqual([7.6, 19, 802.8]);
    expect(keysPlan(RIGHT, 1024, 640, cr).foot).toBe(19);
    // the stick: as far from the side as two players' keys, its own higher foot
    for (const sides of [LEFT, RIGHT]) {
      const st = panelPlan(sides, 'buttons', 1024, 640);
      const set = st.sets.find((x): x is Panel => !!x)!;
      expect(sides.left ? set.rect.x : 1024 - (set.rect.x + set.rect.w)).toBe(19);
      expect(640 - (set.rect.y + set.rect.h)).toBe(38);
    }
    for (const [vw, vh] of [[1024, 640], [1024, 768], [1280, 800], [844, 390], [667, 375], [1920, 1080], [800, 1280], [2400, 1080]]) {
      for (const sides of [LEFT, RIGHT]) {
        const plan = keysPlan(sides, vw, vh);
        const pic = plan.pic;
        // never smaller than above the keys, never over a key, on the screen
        expect(pic.w).toBeGreaterThanOrEqual(pictureRect(BOTH, vw, vh).w - 1e-6);
        expect(pic.w / pic.h).toBeCloseTo(4 / 3);
        for (const set of plan.keys) for (const r of set ?? []) expect(apart(r, pic)).toBe(true);
        expect(pic.x).toBeGreaterThanOrEqual(0);
        expect(pic.x + pic.w).toBeLessThanOrEqual(vw + 1e-6);
        expect(pic.y + pic.h).toBeLessThanOrEqual(vh + 1e-6);
        if (plan.beside) {
          // the same room on either side of it
          const keys = plan.keys.flatMap((s) => s ?? []);
          const inner = sides.left ? Math.max(...keys.map((r) => r.x + r.w)) : Math.min(...keys.map((r) => r.x));
          if (sides.left) expect(pic.x - inner).toBeCloseTo(vw - (pic.x + pic.w));
          else expect(inner - (pic.x + pic.w)).toBeCloseTo(pic.x);
        }
      }
    }
    // a 4:3 tablet: the cluster leaves too little room beside it; above the keys
    expect(keysPlan(LEFT, 1024, 768).beside).toBe(false);
    // two players on a phone, the picture between their panels: at the top
    for (const [vw, vh] of [[844, 390], [932, 430]]) {
      for (const mode of ['keys', 'buttons'] as PanelMode[]) {
        const plan = panelPlan(BOTH, mode, vw, vh);
        expect(plan.beside).toBe(true);
        expect(plan.pic.y).toBe(0);
      }
    }
  });

  it('lay every player\'s panel out as Boom Buds\' keyboard: the special above the bomb key on the left, then the arrows or the stick, one block', () => {
    const near = (a: Rect, b: Rect) => Math.hypot(Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w), 0), Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h), 0));
    for (const [vw, vh] of [[667, 375], [844, 390], [932, 430], [1024, 768], [1194, 834], [1024, 640]]) {
      const s = panelSizes(keyPitch(vw, vh).p);
      for (const mode of ['keys', 'buttons'] as PanelMode[]) {
        for (const sides of [LEFT, RIGHT, BOTH, { left: true, right: true, middle: true }] as KeySides[]) {
          const plan = panelPlan(sides, mode, vw, vh);
          for (const set of plan.sets.filter((x): x is Panel => !!x)) {
            const b = set.keys.find((r) => r.id === 'b')!;
            const a = set.keys.find((r) => r.id === 'a')!;
            expect(a.x).toBe(b.x);
            expect(a.y - b.y).toBe(s.p);
            expect([a.w, a.h]).toEqual([s.wide, s.k]);
            const move = mode === 'keys' ? set.keys.filter((r) => r.id !== 'a' && r.id !== 'b') : [{ x: set.pad!.cx - set.pad!.s, y: set.pad!.cy - set.pad!.s, w: 2 * set.pad!.s, h: 2 * set.pad!.s }];
            expect(move).toHaveLength(mode === 'keys' ? 4 : 1);
            // the movement control right of the action keys, a key gap away (the stick: Pong Wars' stickGap)
            expect(Math.min(...move.map((r) => r.x)) - (a.x + a.w)).toBeCloseTo(mode === 'keys' ? s.g : s.stickGap, 5);
            // in the middle of the panel's height, as the action keys
            const top = Math.min(...move.map((r) => r.y));
            const bottom = Math.max(...move.map((r) => r.y + r.h));
            expect((top + bottom) / 2).toBeCloseTo((b.y + a.y + a.h) / 2, 5);
            // never over the picture, a fifth of a key away
            for (const r of [...set.keys, ...move]) expect(near(r, plan.pic), `${vw} x ${vh} ${mode}`).toBeGreaterThanOrEqual(0.2 * s.k - 0.01);
          }
        }
      }
    }
  });

  it('play one player upright on a phone or a tablet as Pong Wars: the picture at the top, one panel in the middle under it, Pong Wars\' sizes', () => {
    const phone = 160 / 25.4;
    // a small phone upright: keys of 71 px (Pong Wars' own on it), the picture the whole width (375 x 281)
    const sp = uprightPlan('keys', 375, 667, phone);
    expect(sp.k).toBe(71);
    expect(sp.pic.h).toBe(281);
    expect(sp.pic.y).toBe(79);
    expect(sp.foot).toBe(71);
    for (const [vw, vh, mm] of [[375, 667, phone], [390, 844, phone], [430, 932, phone], [768, 1024, phone], [834, 1194, 132 / 25.4]]) {
      for (const mode of ['keys', 'buttons'] as PanelMode[]) {
        const plan = uprightPlan(mode, vw, vh, mm);
        const [set, none1, none2] = plan.sets;
        expect(none1).toBeNull();
        expect(none2).toBeNull();
        const k = plan.k;
        // Pong Wars' key: 12.3 mm where the width has room, never under 7 mm
        expect(k / mm).toBeGreaterThanOrEqual(7 - 0.2);
        expect(k / mm).toBeLessThanOrEqual(12.3 + 0.2);
        // the panel in the middle of the width, at the foot (half a key to a key under it), the picture above it
        expect(Math.abs(set!.rect.x - (vw - (set!.rect.x + set!.rect.w)))).toBeLessThanOrEqual(1);
        const foot = vh - (set!.rect.y + set!.rect.h);
        expect(foot).toBeGreaterThanOrEqual(0.5 * k - 0.01);
        expect(foot).toBeLessThanOrEqual(k + 0.01);
        expect(set!.rect.y - (plan.pic.y + plan.pic.h)).toBeGreaterThanOrEqual(0.2 * k - 0.01);
        expect(plan.pic.x).toBeCloseTo((vw - plan.pic.w) / 2, 5);
        expect(plan.pic.w / plan.pic.h).toBeCloseTo(4 / 3, 5);
        // a phone: the picture the whole width
        if (vw < 560) expect(plan.pic.w).toBeGreaterThan(vw - 2);
        if (mode === 'buttons') expect(2 * set!.pad!.s).toBeGreaterThanOrEqual(2 * k + Math.round(0.17 * (k / 0.83)) - 1);
      }
    }
    // Pong Wars' iPad: 132 px per inch
    expect(cssPxPerMm({ userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)', touch: true })).toBeCloseTo(132 / 25.4, 5);
  });

  // several players on one tablet, held sideways (panelPlan with the screen's CSS px per mm); a phone's between rounds
  const PHONE = 160 / 25.4;
  const TABLET = 142 / 25.4;
  const IPAD = 132 / 25.4;
  const HELD: [number, number, number][] = [[667, 375, PHONE], [844, 390, PHONE], [932, 430, PHONE], [1024, 768, TABLET], [1280, 800, TABLET], [1180, 820, IPAD], [1366, 1024, IPAD]];

  it('are as large for several players on a tablet, each panel half a key from the side, the players\' hands apart', () => {
    for (const [vw, vh, mm] of HELD) {
      for (const [sides, mode, apartBy] of [[BOTH, 'keys', 2], [BOTH, 'buttons', 2], [THREE, 'keys', 1.25]] as [KeySides, PanelMode, number][]) {
        if (sides === THREE && !middleFits(vw, vh, mm)) continue;
        const where = `${vw} x ${vh} ${mode} ${apartBy}`;
        const plan = panelPlan(sides, mode, vw, vh, null, mm);
        const k = plan.k;
        const s = panelSizes(Math.round(k / 0.83));
        expect(s.k, where).toBe(k);
        const [l, r, m] = plan.sets;
        const row = [l!, ...(m ? [m] : []), r!];
        // 12.3 mm and never larger; on a tablet as large for two, nearly for three; a phone's 7 mm at least
        expect(k / mm, where).toBeLessThanOrEqual(12.4);
        expect(k / mm, where).toBeGreaterThanOrEqual(mm === PHONE ? 7 : sides === THREE ? 11.9 : 12.3);
        // the outer panels half a key from the sides, all of them half a key from the foot
        expect(l!.rect.x, where).toBeCloseTo(k / 2, 0);
        expect(vw - r!.rect.x - r!.rect.w, where).toBeCloseTo(k / 2, 0);
        for (const p of row) expect(vh - p.rect.y - p.rect.h, where).toBeCloseTo(k / 2, 0);
        // the same panel for each, the hands apart
        for (const p of row) expect([p.rect.w, p.rect.h], where).toEqual([l!.rect.w, l!.rect.h]);
        for (let i = 1; i < row.length; i++) expect(row[i].rect.x - row[i - 1].rect.x - row[i - 1].rect.w, where).toBeGreaterThanOrEqual(apartBy * s.p - 1);
        // the picture whole on the screen, a fifth of a key at least from every control
        expect(plan.pic.w / plan.pic.h, where).toBeCloseTo(4 / 3, 5);
        expect(Math.min(plan.pic.x, plan.pic.y, vw - plan.pic.x - plan.pic.w, vh - plan.pic.y - plan.pic.h), where).toBeGreaterThanOrEqual(-1e-6);
        const round = { x: plan.pic.x - 0.2 * k + 0.01, y: plan.pic.y, w: plan.pic.w + 0.4 * k - 0.02, h: plan.pic.h + 0.2 * k - 0.01 };
        for (const p of row) {
          for (const c of [...p.keys, ...(p.pad ? [{ x: p.pad.cx - p.pad.s, y: p.pad.cy - p.pad.s, w: 2 * p.pad.s, h: 2 * p.pad.s }] : [])]) expect(apart(c, round), where).toBe(true);
          // the action keys 1.25 keys wide; no control over another
          for (const id of ['a', 'b']) expect(Math.abs(rectOf(p.keys, id).w - s.wide), where).toBeLessThanOrEqual(1);
          for (const a of p.keys) for (const b of p.keys) if (a !== b) expect(apart(a, b), where).toBe(true);
        }
      }
    }
  });

  it('have the action keys over the left arrow for three on a small tablet, the arrows still an inverted T; never over the stick', () => {
    for (const p of panelPlan(THREE, 'keys', 1024, 768, null, TABLET).sets) {
      const [up, left, down, right, a, b] = ['up', 'left', 'down', 'right', 'a', 'b'].map((id) => rectOf(p!.keys, id));
      expect([up.x, down.y, right.y]).toEqual([down.x, left.y, left.y]);
      expect(up.y).toBeLessThan(down.y);
      // the special, the bomb key beside the up arrow, the left arrow: one column, its right edge in line
      expect(b.x).toBe(a.x);
      expect([b.x + b.w, a.x + a.w]).toEqual([left.x + left.w, left.x + left.w]);
      expect(b.y).toBeLessThan(a.y);
      expect(a.y).toBe(up.y);
    }
    for (const [vw, vh, mm] of HELD) {
      const stick = panelPlan(BOTH, 'buttons', vw, vh, null, mm).sets[0]!;
      const [a, b] = ['a', 'b'].map((id) => rectOf(stick.keys, id));
      expect(b.x).toBe(a.x);
      expect(a.x + a.w).toBeLessThan(stick.pad!.cx - stick.pad!.s);
    }
    // two players have the room for them at the left of the arrows
    const t = panelPlan(BOTH, 'keys', 1180, 820, null, IPAD).sets[0]!;
    expect(rectOf(t.keys, 'a').x + rectOf(t.keys, 'a').w).toBeLessThan(rectOf(t.keys, 'left').x);
    expect(rectOf(t.keys, 'a').y).toBe(rectOf(t.keys, 'left').y);
  });

  it('offer a third player where three panels fit side by side, however the phone or tablet is held', () => {
    for (const [a, b, mm] of HELD) {
      expect(middleFits(a, b, mm), `${a} x ${b}`).toBe(a > 700);
      expect(middleFits(b, a, mm), `${b} x ${a}`).toBe(a > 700);
    }
  });

  it('measure a tablet by its own density (Android\'s 142 px per inch), a tall phone by its width (65.7 mm), an older one by Android\'s 160, an iPhone by its pixels', () => {
    expect(cssPxPerMm({ userAgent: 'Android', touch: true, screenWidth: 1280, screenHeight: 800 })).toBeCloseTo(TABLET, 5);
    expect(cssPxPerMm({ userAgent: 'Android', touch: true, screenWidth: 390, screenHeight: 844 })).toBeCloseTo(390 / 65.7, 5);
    expect(cssPxPerMm({ userAgent: 'Android', touch: true, screenWidth: 412, screenHeight: 732 })).toBeCloseTo(PHONE, 5);
    expect(cssPxPerMm({ userAgent: 'iPhone', touch: true, pixelRatio: 3, screenWidth: 393, screenHeight: 852 })).toBeCloseTo(153 / 25.4, 5);
    expect(cssPxPerMm({ userAgent: 'iPhone', touch: true, pixelRatio: 2, screenWidth: 375, screenHeight: 667 })).toBeCloseTo(163 / 25.4, 5);
    expect(cssPxPerMm({ userAgent: 'Windows', touch: false, screenWidth: 1280, screenHeight: 800 })).toBeNull();
  });

  it('are as large when dragging: the bomb and special keys, 1.25 keys wide, off the picture', () => {
    for (const [vw, vh, mm] of HELD) {
      for (const players of [1, 2] as const) {
        const f = zonesFit(vw, vh, players, BOTH, null, mm);
        const s = panelSizes(f.p);
        const where = `${vw} x ${vh} ${players}`;
        expect(f.b, where).toBe(s.wide);
        expect(s.k / mm, where).toBeGreaterThanOrEqual(vw === 667 ? 10 : 12.2);
        expect(s.k / mm, where).toBeLessThanOrEqual(12.4);
        for (const r of zonesPlan(vw, vh, players, f.b, BOTH, f.p).flat()) expect(apart(r, f.pic), where).toBe(true);
      }
    }
  });

  it('give two players a panel in each bottom corner, the picture above them or beside them, whichever is larger', () => {
    for (const [vw, vh] of [[667, 375], [844, 390], [932, 430], [1024, 768], [1194, 834], [1024, 640]]) {
      for (const mode of ['keys', 'buttons'] as PanelMode[]) {
        const s = panelSizes(keyPitch(vw, vh).p);
        const box = panelBox(mode, s);
        const plan = panelPlan(BOTH, mode, vw, vh);
        const [l, r] = plan.sets;
        // in the bottom corners, as far from the side as from the foot
        expect(l!.rect.x).toBeCloseTo(plan.foot, 5);
        expect(vw - (r!.rect.x + r!.rect.w)).toBeCloseTo(plan.foot, 5);
        expect(vh - (l!.rect.y + l!.rect.h)).toBeCloseTo(plan.foot, 5);
        // never smaller than the picture above them
        expect(plan.pic.w).toBeGreaterThanOrEqual(aboveRoom(vw, vh, box.h).pic.w - 1e-6);
      }
    }
  });

  it('put the drag-anywhere zones\' pause surface (an iPhone\'s or iPad\'s home-screen app) on the round\'s timer, at the bar\'s right end', () => {
    const t = timerRect({ x: 179, y: 0, w: 573.3, h: 430 });
    expect(t.x).toBeCloseTo(179 + (573.3 * 514) / 640, 5);
    expect(t.x + t.w).toBeCloseTo(179 + 573.3, 5);
    expect(t.y).toBe(0);
    expect(t.h).toBeCloseTo((430 * 44) / 480, 5);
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
  it('put the corner keys flush in the top right corner, 56 x 48 each on a car\'s screen', () => {
    // their size: 56 x 48 on a car's screen, in proportion elsewhere, never under 52 x 45
    expect(cornerKeySize(1024, 640)).toEqual({ w: 56, h: 48 });
    expect(cornerKeySize(844, 390)).toEqual({ w: 52, h: 45 });
    expect(cornerKeySize(1920, 1080)).toEqual({ w: 77, h: 66 });
    expect(cornerKeySize(320, 200)).toEqual({ w: 52, h: 45 });
    // flush: no margin to the top or the side
    expect(cornerRect(2, 1024, 640)).toEqual({ x: 968, y: 0, w: 56, h: 96 });
    expect(cornerRect(1, 1024, 640)).toEqual({ x: 968, y: 0, w: 56, h: 48 });
    // a row: the very-corner key in the corner, the pause key beside it, 2 x 56 wide and 48 tall
    expect(cornerRect(2, 1024, 640, true)).toEqual({ x: 912, y: 0, w: 112, h: 48 });
  });

  it('stack the corner keys in a column, or put them in a row where the column would cost the picture or the controls room (measured)', () => {
    const L = { left: true, right: false }, R = { left: false, right: true }, LR = { left: true, right: true };
    const at = (sides: typeof L, mode: 'keys' | 'buttons' | 'zones', players: 1 | 2, vw: number, vh: number) => cornerPlace(sides, mode, players, 2, vw, vh);
    // a car: the column, clear of the picture and every control; a lone left player's keys: the row, over the picture
    // beside the keys (a column would make it smaller), but not the stick's
    for (const mode of ['keys', 'buttons', 'zones'] as const) for (const [s, n] of [[R, 2], [LR, 2]] as const) expect(at(s, mode, n, 1024, 640).row).toBe(false);
    expect(at(L, 'zones', 1, 1024, 640).row).toBe(false);
    expect(at(L, 'keys', 1, 1024, 640).row).toBe(true);
    expect(at(L, 'buttons', 1, 1024, 640).row).toBe(false);
    expect(pictureRect(L, 1024, 640, cornerRect(2, 1024, 640, true)).w).toBeGreaterThan(pictureRect(L, 1024, 640, cornerRect(2, 1024, 640)).w);
    for (const mode of ['keys', 'buttons', 'zones'] as const) {
      for (const [s, n] of [[L, 1], [R, 2], [LR, 2]] as const) {
        const c = at(s, mode, n, 1024, 640);
        const pic = mode === 'zones' ? zonesFit(1024, 640, n, s, c).pic : panelPlan(s, mode, 1024, 640, c).pic;
        expect(apart(pic, c), `${mode} ${n}`).toBe(true);
      }
    }
    // one key (an iPhone's home-screen web app with the drag-anywhere zones: the pause key alone): a column of one
    expect(cornerPlace(L, 'zones', 1, 1, 844, 390)).toEqual({ x: 792, y: 0, w: 52, h: 45, row: false });
  });

  it('keep the zones\' picture where the corner keys stand in a gutter, else beside or under them, a fifth of a key away', () => {
    for (const [vw, vh] of [[1024, 640], [1280, 800], [844, 390], [1920, 1080], [800, 1280]]) expect(pictureBesideCorner(vw, vh, cornerRect(2, vw, vh))).toBeUndefined();
    // a 4:3 tablet: beside them, a fifth of a key (9.2 px) away
    const corner = cornerRect(2, 1024, 768);
    const pic = pictureBesideCorner(1024, 768, corner)!;
    expect(pic.x + pic.w).toBeCloseTo(corner.x - 9.2);
    expect(apart(pic, corner)).toBe(true);
  });

  it('give the stick panels the room they need, the picture giving way, never under them', () => {
    for (const [vw, vh] of [[844, 390], [667, 375], [932, 430], [1024, 768], [1194, 834], [1024, 640]]) {
      const { k } = keyPitch(vw, vh);
      for (const sides of [LEFT, BOTH]) {
        const plan = panelPlan(sides, 'buttons', vw, vh);
        expect(plan.pic.w / plan.pic.h).toBeCloseTo(4 / 3);
        for (const set of plan.sets.filter((x): x is Panel => !!x)) {
          const p = set.pad!;
          const rects = [{ x: p.cx - p.s, y: p.cy - p.s, w: 2 * p.s, h: 2 * p.s }, ...set.keys];
          for (const r of rects) expect(apart(r, plan.pic), `${vw} x ${vh}`).toBe(true);
          // half a key to a key under them
          const foot = vh - Math.max(...rects.map((r) => r.y + r.h));
          expect(foot).toBeGreaterThanOrEqual(0.5 * k - 1e-6);
          expect(foot).toBeLessThanOrEqual(k + 1e-6);
          // the stick at least as high as the arrow keys' block
          expect(2 * p.s).toBeGreaterThanOrEqual(clusterSize(vw, vh).h - 1e-6);
        }
      }
    }
  });
});

describe('touch zones', () => {
  it('give one player the special and the bomb key side by side in the bottom left corner, half a key off the foot and the side (the keys\' own size, colours and order)', () => {
    for (const [vw, vh] of [[667, 375], [844, 390], [932, 430], [1024, 768], [1194, 834], [1024, 640]]) {
      const { k, g, wide } = keyPitch(vw, vh);
      const [set] = zonesPlan(vw, vh, 1);
      const b = set.find((r) => r.id === 'b')!;
      const a = set.find((r) => r.id === 'a')!;
      expect([a.w, a.h, b.w, b.h]).toEqual([wide, k, wide, k]);
      expect(b.y).toBe(a.y); // one row
      expect(b.x).toBeCloseTo(k / 2, 5); // the special in the corner, half a key off the side
      expect(a.x).toBeCloseTo(b.x + wide + g, 5); // the bomb key a key gap to its right
      expect(vh - (a.y + a.h)).toBeCloseTo(k / 2, 5); // half a key off the foot
    }
    // a lone side's player (the car's driver or passenger): one player's row in their own bottom corner, the special
    // on the left and the bomb key to its right on either side (one order everywhere)
    for (const lone of [{ left: true, middle: false, right: false }, { left: false, middle: false, right: true }]) {
      const sets = zonesPlan(1024, 640, 2, undefined, lone);
      const [row] = zonesPlan(1024, 640, 1);
      const mine = lone.left ? sets[0] : sets[1];
      const { k } = keyPitch(1024, 640);
      expect(mine.map((r) => r.y)).toEqual(row.map((r) => r.y));
      const sp = mine.find((r) => r.id === 'b')!;
      const bomb = mine.find((r) => r.id === 'a')!;
      expect(sp.x).toBeLessThan(bomb.x);
      if (!lone.left) expect(1024 - (bomb.x + bomb.w)).toBeCloseTo(row.find((r) => r.id === 'b')!.x, 5); // as far from the side
      const fit = zonesFit(1024, 640, 2, lone, null);
      for (const r of mine) expect(r.x + r.w + 0.2 * k <= fit.pic.x + 1e-6 || fit.pic.x + fit.pic.w + 0.2 * k <= r.x + 1e-6 || r.y >= fit.pic.y + fit.pic.h).toBe(true);
      // the picture as far from the row as the row is from the side, on the far side (mirrored)
      for (const corner of [null, cornerPlace(lone, 'zones', 2, 2, 1024, 640)]) {
        const f = zonesFit(1024, 640, 2, lone, corner);
        const [off, side] = lone.left ? [f.pic.x - (bomb.x + bomb.w), sp.x] : [sp.x - (f.pic.x + f.pic.w), 1024 - (bomb.x + bomb.w)];
        expect(off).toBeGreaterThanOrEqual(side - 1e-6);
        expect(off).toBeLessThan(side + 1); // (at a whole pixel)
      }
    }
    // the car's driver (the car's edition: the row a key off the foot and the side): under the corner keys' row,
    // 779.2 x 584.4 (smaller beside their column)
    const g0 = globalThis as unknown as { window?: unknown };
    const had = 'window' in g0;
    const was = g0.window;
    g0.window = { CarEdition: true };
    try {
      const dc = cornerPlace({ left: true, right: false }, 'zones', 2, 2, 1024, 640);
      expect(dc.row).toBe(true);
      const df = zonesFit(1024, 640, 2, { left: true, right: false }, dc);
      expect(df.pic.y).toBeCloseTo(dc.h + 0.2 * keyPitch(1024, 640).k, 5);
      expect(Math.round(df.pic.w * 10) / 10).toBe(779.2);
      expect(df.pic.x).toBe(182);
    } finally {
      if (had) g0.window = was;
      else delete g0.window;
    }
    // one player on a phone: in the middle of the width between the bomb key and the right edge
    for (const [vw, vh] of [[667, 375], [844, 390], [932, 430]]) {
      const f = zonesFit(vw, vh, 1, { left: true, right: true }, null);
      const bomb = zonesPlan(vw, vh, 1, f.b)[0].find((r) => r.id === 'a')!;
      expect(f.pic.x - (bomb.x + bomb.w)).toBeCloseTo(vw - (f.pic.x + f.pic.w), 0);
      expect(f.pic.x - (bomb.x + bomb.w)).toBeGreaterThanOrEqual(0.2 * keyPitch(vw, vh).k - 0.01);
    }
    // two players: stacked at their half's outer edge, the special above the bomb key, a key gap apart
    const [l, r] = zonesPlan(1024, 768, 2);
    const { g } = keyPitch(1024, 768);
    for (const set of [l, r]) {
      const b = set.find((q) => q.id === 'b')!;
      const a = set.find((q) => q.id === 'a')!;
      expect(a.x).toBe(b.x);
      expect(a.y - (b.y + b.h)).toBeCloseTo(g, 5);
    }
    expect(l[0].x).toBe(6);
    expect(1024 - (r[0].x + r[0].w)).toBe(6);
  });

  it('never put the buttons or the corner keys over the picture, a fifth of a key away; a phone\'s buttons get smaller first', () => {
    const near = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) => {
      const dx = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w), 0);
      const dy = Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h), 0);
      return Math.hypot(dx, dy);
    };
    const all = { left: true, right: true };
    for (const [vw, vh] of [[667, 375], [844, 390], [932, 430], [1024, 768], [1194, 834], [1024, 640]]) {
      const k = keyPitch(vw, vh).k;
      for (const [players, sides] of [[1, all], [2, { left: true, right: false }], [2, { left: false, right: true }], [2, all]] as [1 | 2, KeySides][]) {
        const corner = vw === 1024 && vh === 640 ? cornerPlace(sides, 'zones', players, 2, vw, vh) : null;
        const { pic, b } = zonesFit(vw, vh, players, sides, corner);
        expect(b).toBeGreaterThanOrEqual(k - 0.01);
        const shown = players === 2 ? [sides.left, sides.right] : [true];
        const rects: { x: number; y: number; w: number; h: number }[] = zonesPlan(vw, vh, players, b, sides).flatMap((set, i) => (shown[i] ? set : []));
        if (corner) rects.push(corner);
        for (const r of rects) {
          expect(near(r, pic), JSON.stringify({ vw, vh, players, sides, r, pic })).toBeGreaterThanOrEqual(0.2 * k - 0.01);
          expect(r.x).toBeGreaterThanOrEqual(0);
          expect(r.x + r.w).toBeLessThanOrEqual(vw + 0.01);
        }
      }
    }
    // a small phone, one player: the keys their whole size, half a key off the foot, the picture its whole height
    const s = zonesFit(667, 375, 1, all, null);
    expect(s.b).toBe(zonesButton(667, 375));
    expect(s.pic.h).toBeCloseTo(375, 0);
    // a narrower phone (568 x 320): the action keys narrower (not under a key), the picture its whole height
    const n = zonesFit(568, 320, 1, all, null);
    expect(n.b).toBeLessThan(zonesButton(568, 320));
    expect(n.pic.h).toBeCloseTo(320, 0);
    // a 4:3 tablet: the keys keep their size, the picture gives the room
    const t = zonesFit(1024, 768, 2, all, null);
    expect(t.b).toBe(zonesButton(1024, 768));
    expect(t.pic.w).toBeLessThan(1024);
    // one player on a 4:3 tablet: the picture above the row of keys, larger than beside it (821 x 616), centred, at
    // the top
    const u = zonesFit(1024, 768, 1, all, null);
    const keyTop = Math.min(...zonesPlan(1024, 768, 1, u.b)[0].map((r) => r.y));
    expect(u.pic.h).toBeGreaterThan(660);
    expect(u.pic.y).toBe(0);
    expect(u.pic.y + u.pic.h).toBeLessThanOrEqual(keyTop - 0.2 * keyPitch(1024, 768).k + 1e-6);
    expect(u.pic.x + u.pic.w / 2).toBeCloseTo(512, 5);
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
    z.down(1, 100, 300);
    z.move(1, 400, 300); // far right: the centre is dragged along, 0.6 r behind the finger
    expect(z.bits()).toBe(IN_RIGHT);
    expect(z.base.x).toBeCloseTo(400 - 64 * FOLLOW);
    z.move(1, 345, 300); // 55 px back is left of the dragged centre already
    expect(z.bits()).toBe(IN_LEFT);
    z.up(1);
    expect(z.bits()).toBe(0);
  });

  it('never lay a bomb, neither on a tap nor with a second finger (only the bomb key does)', () => {
    const z = new ZoneStick();
    z.radius = 64;
    expect(z.down(1, 100, 100)).toBe('stick');
    z.up(1); // a quick tap
    expect(z.bits()).toBe(0);
    expect(z.down(2, 100, 100)).toBe('stick');
    z.move(2, 100, 30);
    expect(z.down(3, 400, 500)).toBe('none'); // a second finger
    expect(z.bits() & IN_ACT1).toBe(0);
    z.move(3, 0, 0); // it does not steer
    expect(z.bits()).toBe(IN_UP);
    z.up(3);
    expect(z.bits()).toBe(IN_UP);
    z.reset();
    expect(z.bits()).toBe(0);
  });
});
