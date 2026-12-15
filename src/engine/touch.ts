// On-screen controls for phones and tablets.
//
// Two layouts. Fixed buttons (phones; the menus everywhere): in the side bars left and right of the 4:3 game
// picture; one player: the stick on the left, the two action buttons on the right; two players on one device:
// each side bar is one player's controls (special button, stick, bomb button from top to bottom).
//
// Drag anywhere (tablets and other large touch screens, during rounds): the player's zone, the whole screen or
// their half of it, is the stick. The stick's centre is wherever the finger lands and follows the finger when it
// goes further than the stick's reach, so a change of direction is only a short move back. A quick tap in the zone
// lays a bomb, and so does a second finger anywhere in the zone while the first one steers. Big bomb and special
// buttons stay at the zone's outer edge. A finger at arm's length on an upright screen (a car's head unit, a
// tablet on a stand) cannot feel a fixed stick: it drifts off it, and with one hand per player a fixed stick and
// two buttons are too far apart.

import { IN_UP, IN_DOWN, IN_LEFT, IN_RIGHT, IN_ACT1, IN_ACT2 } from './input.ts';

const LONG_PRESS_MS = 700;
/** a press that ends within this time, having moved no further than TAP_SLOP of the stick's radius, is a tap */
export const TAP_MS = 400; // a child's tap lasts 150-300 ms
/** a tap holds the bomb button this long (several ticks: a tick samples the controls once) */
export const TAP_PULSE_MS = 100;
/** the stick's dead zone, as a share of its radius (also how far a tap may move) */
export const DEAD_ZONE = 0.22;
/** how far the finger leads the drag-anywhere stick's centre, as a share of its radius: as far as the fixed stick's
 * knob goes; turning back is this and the dead zone (0.82 r) */
export const FOLLOW = 0.6;
/** "Drag anywhere" by default from this short side (CSS pixels): tablets and car head units, not phones */
export const ZONE_MIN_SIDE = 560;

/** Settings.touchLayout */
export const TOUCH_LAYOUT_AUTO = 0;
export const TOUCH_LAYOUT_BUTTONS = 1;
export const TOUCH_LAYOUT_ZONES = 2;

/** 8-way stick: IN_* direction bits of an offset (dx, dy) from the stick's centre, for a stick of radius r. */
export function stickBits(dx: number, dy: number, r: number): number {
  let bits = 0;
  if (Math.hypot(dx, dy) > r * DEAD_ZONE) {
    // a direction is active when the angle is within 67.5 degrees of its axis
    const deg = (Math.atan2(dy, dx) * 180) / Math.PI;
    if (deg > -67.5 && deg < 67.5) bits |= IN_RIGHT;
    if (deg > 112.5 || deg < -112.5) bits |= IN_LEFT;
    if (deg > 22.5 && deg < 157.5) bits |= IN_DOWN;
    if (deg < -22.5 && deg > -157.5) bits |= IN_UP;
  }
  return bits;
}

/** The centre of a following stick: unchanged while the finger is within reach r, else dragged along behind it. */
export function followBase(base: { x: number; y: number }, x: number, y: number, r: number): { x: number; y: number } {
  const dx = x - base.x;
  const dy = y - base.y;
  const d = Math.hypot(dx, dy);
  if (d <= r) return base;
  return { x: x - (dx / d) * r, y: y - (dy / d) * r };
}

/** Whether a screen this size plays with zones (Settings.touchLayout `pref`), when the controls are in a round. */
export function zonesFor(pref: number, vw: number, vh: number): boolean {
  if (pref === TOUCH_LAYOUT_ZONES) return true;
  if (pref === TOUCH_LAYOUT_BUTTONS) return false;
  return Math.min(vw, vh) >= ZONE_MIN_SIDE;
}

/** Which player's zone a point is in: 0 (one player, or the left half) or 1 (the right half of two players). */
export function zoneIndex(x: number, vw: number, players: 1 | 2): 0 | 1 {
  return players === 2 && x >= vw / 2 ? 1 : 0;
}

/**
 * One player's zone, without the page: the first finger steers (a following stick), a quick tap of it is a bomb,
 * further fingers hold the bomb button for as long as they are down. Times in ms, positions in CSS pixels.
 */
export class ZoneStick {
  radius = 64;
  stick = -1;
  base = { x: 0, y: 0 };
  pos = { x: 0, y: 0 };
  private start = { x: 0, y: 0 };
  private downAt = 0;
  private travel = 0;
  dirBits = 0;
  readonly extra = new Set<number>();
  private pulseUntil = 0;

  down(id: number, x: number, y: number, t: number): 'stick' | 'bomb' {
    if (this.stick !== -1) {
      this.extra.add(id);
      return 'bomb';
    }
    this.stick = id;
    this.base = { x, y };
    this.pos = { x, y };
    this.start = { x, y };
    this.downAt = t;
    this.travel = 0;
    this.dirBits = 0;
    return 'stick';
  }

  move(id: number, x: number, y: number): void {
    if (id !== this.stick) return;
    this.pos = { x, y };
    this.travel = Math.max(this.travel, Math.hypot(x - this.start.x, y - this.start.y));
    this.base = followBase(this.base, x, y, this.radius * FOLLOW);
    this.dirBits = stickBits(x - this.base.x, y - this.base.y, this.radius);
  }

  /** The end of a press (`cancel`: taken away by the browser, never a tap). True when it was a tap: a bomb. */
  up(id: number, t: number, cancel = false): boolean {
    if (this.extra.delete(id)) return false;
    if (id !== this.stick) return false;
    this.stick = -1;
    this.dirBits = 0;
    const tap = !cancel && t - this.downAt <= TAP_MS && this.travel <= Math.max(8, this.radius * DEAD_ZONE);
    if (tap) this.pulseUntil = t + TAP_PULSE_MS;
    return tap;
  }

  bits(t: number): number {
    return this.dirBits | (this.extra.size || t < this.pulseUntil ? IN_ACT1 : 0);
  }

  reset(): void {
    this.stick = -1;
    this.dirBits = 0;
    this.extra.clear();
    this.pulseUntil = 0;
  }
}

/** One player's stick and buttons. */
class Unit {
  readonly pad: HTMLDivElement;
  readonly knob: HTMLDivElement;
  readonly btnA: HTMLDivElement;
  readonly btnB: HTMLDivElement;
  /** the player's zone in the "drag anywhere" layout (hidden in the other) */
  readonly zone: HTMLDivElement;
  readonly hint: HTMLDivElement;
  readonly zs = new ZoneStick();
  zoneOn = false;
  pointer = -1;
  center = { x: 0, y: 0 };
  radius = 60;
  dirBits = 0;
  aDown = new Set<number>();
  bDown = new Set<number>();

  constructor(root: HTMLElement, el: (css: string) => HTMLDivElement) {
    this.zone = el('position:absolute;display:none;pointer-events:auto;');
    this.hint = el('position:absolute;left:0;right:0;top:50%;transform:translateY(-50%);text-align:center;color:#fff;font:600 18px/1.5 system-ui;text-shadow:0 1px 3px #000;opacity:0;transition:opacity 0.6s;pointer-events:none;');
    this.zone.appendChild(this.hint);
    this.pad = el('position:absolute;border-radius:50%;background:rgba(255,255,255,0.10);border:2px solid rgba(255,255,255,0.25);pointer-events:auto;');
    this.knob = document.createElement('div');
    this.knob.style.cssText = 'position:absolute;border-radius:50%;background:rgba(255,255,255,0.35);pointer-events:none;';
    this.pad.appendChild(this.knob);
    const btn = (bg: string, label: string) => {
      const b = el(`position:absolute;border-radius:50%;background:${bg};border:2px solid rgba(255,255,255,0.35);pointer-events:auto;color:#fff;font:bold 20px system-ui;display:flex;align-items:center;justify-content:center;user-select:none;`);
      b.textContent = label;
      return b;
    };
    this.btnA = btn('rgba(255,80,60,0.35)', 'A');
    this.btnB = btn('rgba(60,140,255,0.35)', 'B');
    // the zone under everything else: the buttons and ESC take their own presses
    root.prepend(this.zone);
    root.append(this.pad, this.btnA, this.btnB);
    this.pad.addEventListener('pointerdown', (e) => {
      if (this.zoneOn) return;
      e.preventDefault();
      this.pointer = e.pointerId;
      this.pad.setPointerCapture(e.pointerId);
      this.move(e.clientX, e.clientY);
    });
    this.pad.addEventListener('pointermove', (e) => {
      if (e.pointerId === this.pointer) this.move(e.clientX, e.clientY);
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId !== this.pointer) return;
      this.pointer = -1;
      this.dirBits = 0;
      this.knob.style.transform = 'translate(0px, 0px)';
    };
    this.pad.addEventListener('pointerup', end);
    this.pad.addEventListener('pointercancel', end);
    this.button(this.btnA, this.aDown);
    this.button(this.btnB, this.bDown);
    this.zone.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.zone.setPointerCapture(e.pointerId);
      if (this.zs.down(e.pointerId, e.clientX, e.clientY, performance.now()) === 'bomb') navigator.vibrate?.(8);
      this.drawZoneStick();
    });
    this.zone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.zs.stick) return;
      this.zs.move(e.pointerId, e.clientX, e.clientY);
      this.drawZoneStick();
    });
    const zoneEnd = (e: PointerEvent) => {
      if (this.zs.up(e.pointerId, performance.now(), e.type === 'pointercancel')) navigator.vibrate?.(8);
      this.drawZoneStick();
    };
    this.zone.addEventListener('pointerup', zoneEnd);
    this.zone.addEventListener('pointercancel', zoneEnd);
  }

  private button(el: HTMLDivElement, set: Set<number>): void {
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      set.add(e.pointerId);
      el.style.filter = 'brightness(1.8)';
      navigator.vibrate?.(8);
    });
    const up = (e: PointerEvent) => {
      set.delete(e.pointerId);
      if (set.size === 0) el.style.filter = '';
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  }

  private move(cx: number, cy: number): void {
    const dx = cx - this.center.x;
    const dy = cy - this.center.y;
    const dist = Math.hypot(dx, dy);
    const max = this.radius * 0.6;
    const k = dist > max ? max / dist : 1;
    this.knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
    this.dirBits = stickBits(dx, dy, this.radius);
  }

  /** The drag-anywhere stick, drawn faintly where the finger is (nothing while no finger steers). */
  private drawZoneStick(): void {
    if (!this.zoneOn) return;
    const zs = this.zs;
    if (zs.stick === -1) {
      this.pad.style.display = 'none';
      return;
    }
    const r = zs.radius;
    Object.assign(this.pad.style, { display: 'block', left: `${zs.base.x - r}px`, top: `${zs.base.y - r}px` });
    this.knob.style.transform = `translate(${zs.pos.x - zs.base.x}px, ${zs.pos.y - zs.base.y}px)`;
  }

  bits(): number {
    let b = this.zoneOn ? this.zs.bits(performance.now()) : this.dirBits;
    if (this.aDown.size) b |= IN_ACT1;
    if (this.bDown.size) b |= IN_ACT2;
    return b;
  }

  reset(): void {
    this.dirBits = 0;
    this.pointer = -1;
    this.aDown.clear();
    this.bDown.clear();
    this.zs.reset();
    this.knob.style.transform = 'translate(0px, 0px)';
    if (this.zoneOn) this.pad.style.display = 'none';
  }

  placePad(cx: number, cy: number, r: number, opacity: string): void {
    this.radius = r;
    this.center = { x: cx, y: cy };
    Object.assign(this.pad.style, { left: `${cx - r}px`, top: `${cy - r}px`, width: `${2 * r}px`, height: `${2 * r}px`, opacity });
    const kr = r * 0.8;
    Object.assign(this.knob.style, { left: `${r - kr / 2}px`, top: `${r - kr / 2}px`, width: `${kr}px`, height: `${kr}px` });
  }

  /** Switch between the fixed stick and the zone (whose rectangle is given), each time with a clean slate. */
  setZone(rect: { x: number; y: number; w: number; h: number } | null, r: number): void {
    const on = !!rect;
    if (on !== this.zoneOn) {
      this.reset();
      this.zoneOn = on;
    }
    this.zone.style.display = on ? 'block' : 'none';
    // the drawn stick lets presses through to the zone under it
    this.pad.style.pointerEvents = on ? 'none' : 'auto';
    if (!rect) return;
    this.zs.radius = r;
    Object.assign(this.zone.style, { left: `${rect.x}px`, top: `${rect.y}px`, width: `${rect.w}px`, height: `${rect.h}px` });
    this.placePad(rect.x, rect.y, r, '0.6');
    this.drawZoneStick();
    if (this.zs.stick === -1) this.pad.style.display = 'none';
  }

  static placeButton(el: HTMLDivElement, cx: number, cy: number, b: number, opacity: string): void {
    Object.assign(el.style, { left: `${cx - b / 2}px`, top: `${cy - b / 2}px`, width: `${b}px`, height: `${b}px`, opacity, fontSize: `${Math.round(b * 0.36)}px` });
  }

  show(on: boolean): void {
    for (const e of [this.pad, this.btnA, this.btnB]) e.style.display = on ? 'flex' : 'none';
    this.pad.style.display = on && !this.zoneOn ? 'block' : 'none';
    if (!on) this.zone.style.display = 'none';
  }
}

export class TouchControls {
  readonly root: HTMLDivElement;
  private units: Unit[];
  /** 1: one player (stick left, buttons right); 2: one player per side bar */
  private players: 1 | 2 = 1;
  visible = false;
  /** Settings.touchLayout: TOUCH_LAYOUT_AUTO (zones on large screens), _BUTTONS or _ZONES */
  pref = TOUCH_LAYOUT_AUTO;
  /** a round is being played (and no pause menu is open): the only time the zones are used */
  private inRound = false;
  /** the zones were shown once on this page: their hint is not shown again */
  private hinted = false;
  private hintTimer = 0;
  private menuBtn: HTMLDivElement;
  /** ESC button: `long` when it was held for LONG_PRESS_MS (quits a round, like Ctrl-Q) */
  onMenu: ((long: boolean) => void) | null = null;
  private menuDownAt = 0;
  private menuTimer = 0;
  private last: { vw: number; vh: number; game: { x: number; y: number; w: number; h: number } } | null = null;

  constructor(parent: HTMLElement) {
    const root = document.createElement('div');
    root.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:10;display:none;touch-action:none;';
    this.root = root;
    const el = (css: string) => {
      const d = document.createElement('div');
      d.style.cssText = css;
      return d;
    };
    this.units = [new Unit(root, el), new Unit(root, el)];
    this.menuBtn = el('position:absolute;border-radius:8px;background:rgba(255,255,255,0.15);border:1px solid rgba(255,255,255,0.3);pointer-events:auto;color:#fff;font:bold 14px system-ui;display:flex;align-items:center;justify-content:center;user-select:none;');
    this.menuBtn.textContent = 'ESC';
    root.append(this.menuBtn);
    parent.appendChild(root);
    this.menuBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.menuBtn.setPointerCapture(e.pointerId);
      this.menuDownAt = performance.now();
      this.menuBtn.style.background = 'rgba(255,255,255,0.4)';
      clearTimeout(this.menuTimer);
      this.menuTimer = window.setTimeout(() => {
        if (!this.menuDownAt) return;
        this.menuDownAt = 0;
        this.menuBtn.style.background = 'rgba(255,80,60,0.6)';
        navigator.vibrate?.(30);
        this.onMenu?.(true);
      }, LONG_PRESS_MS);
    });
    const menuUp = () => {
      clearTimeout(this.menuTimer);
      this.menuBtn.style.background = 'rgba(255,255,255,0.15)';
      if (!this.menuDownAt) return;
      this.menuDownAt = 0;
      this.onMenu?.(false);
    };
    this.menuBtn.addEventListener('pointerup', menuUp);
    this.menuBtn.addEventListener('pointercancel', menuUp);
    this.units[1].show(false);
  }

  /** IN_* bits of the on-screen controls: the whole set (one player) or one side bar (two players). */
  bits(side: 'both' | 'left' | 'right' = 'both'): number {
    if (this.players === 1) return side === 'right' ? 0 : this.units[0].bits();
    return side === 'right' ? this.units[1].bits() : side === 'left' ? this.units[0].bits() : this.units[0].bits() | this.units[1].bits();
  }

  /** One player or two players on this device. */
  setPlayers(n: 1 | 2): void {
    if (this.players === n) return;
    this.players = n;
    this.units[1].show(n === 2);
    for (const u of this.units) u.reset();
    this.relayout();
  }

  show(on: boolean): void {
    this.visible = on;
    this.root.style.display = on ? 'block' : 'none';
    if (!on) {
      for (const u of this.units) u.reset();
      // (back in a round, the round's first frame says so again)
      this.setRound(false);
    }
  }

  /** A round is played now (no pause menu over it): the zones are used, if this screen plays with them. */
  setRound(on: boolean): void {
    if (this.inRound === on) return;
    this.inRound = on;
    this.relayout();
  }

  /** The drag-anywhere zones are in use now. */
  get zones(): boolean {
    return this.inRound && !!this.last && zonesFor(this.pref, this.last.vw, this.last.vh);
  }

  private relayout(): void {
    if (this.last) this.layout(this.last.vw, this.last.vh, this.last.game);
  }

  /**
   * Lay out the controls (CSS pixels): in the side bars left and right of the 4:3 picture when they are
   * wide enough (phones in landscape), otherwise over the bottom corners of the picture (tablets); during rounds
   * on large screens, the zones.
   */
  layout(vw: number, vh: number, game: { x: number; y: number; w: number; h: number }): void {
    this.last = { vw, vh, game };
    const sideL = game.x;
    const sideR = vw - (game.x + game.w);
    const margin = Math.max(8, Math.min(vw, vh) * 0.03);
    const zones = this.zones;
    const m = zones ? 60 : 44; // (a large screen is often reached at arm's length: a bigger ESC)
    Object.assign(this.menuBtn.style, { left: `${vw - m - margin}px`, top: `${margin}px`, width: `${m}px`, height: `${m * 0.7}px` });
    if (zones) {
      this.layoutZones(vw, vh);
      return;
    }
    for (const u of this.units) u.setZone(null, 0);
    this.units[1].show(this.players === 2);
    if (this.players === 2) {
      this.layoutColumn(this.units[0], sideL / 2, sideL, vh, margin, false);
      this.layoutColumn(this.units[1], vw - sideR / 2, sideR, vh, margin, true);
      return;
    }
    const u = this.units[0];
    // stick
    let r = Math.min((sideL - 2 * margin) / 2, vh * 0.3, 110);
    const padOverlay = r < 50;
    if (padOverlay) r = Math.min(vh * 0.17, 90);
    r = Math.max(r, 40);
    u.placePad(padOverlay ? margin + r : sideL / 2, vh - margin - r - vh * 0.04, r, padOverlay ? '0.7' : '1');
    // A (drop bomb) low on the right, B (action) above and to the left of it
    let b = Math.min((sideR - 2 * margin) * 0.62, vh * 0.24, 96);
    const btnOverlay = b < 48;
    if (btnOverlay) b = Math.min(vh * 0.15, 72);
    b = Math.max(b, 44);
    const col = btnOverlay ? vw - margin - b * 0.9 : vw - sideR / 2;
    const aCX = col + (btnOverlay ? 0 : b * 0.18);
    const aCY = vh - margin - b / 2 - vh * 0.06;
    const op = btnOverlay ? '0.7' : '1';
    Unit.placeButton(u.btnA, aCX, aCY, b, op);
    Unit.placeButton(u.btnB, col - b * (btnOverlay ? 1.15 : 0.32), aCY - b * 1.05, b, op);
  }

  /** Two players: one column per side bar, special button on top, the stick, the bomb button below. */
  private layoutColumn(u: Unit, cx: number, width: number, vh: number, margin: number, right: boolean): void {
    const overlay = width < 100;
    const x = overlay ? (right ? cx - 70 : cx + 70) : cx;
    const r = Math.max(36, Math.min((width - margin * 2) / 2, vh * 0.2, 90));
    const b = Math.max(40, Math.min(width - margin * 2, vh * 0.16, 76));
    const op = overlay ? '0.7' : '1';
    u.placePad(x, vh / 2, r, op);
    Unit.placeButton(u.btnB, x, vh / 2 - r - margin - b / 2, b, op);
    Unit.placeButton(u.btnA, x, vh / 2 + r + margin + b / 2, b, op);
  }

  /**
   * Drag anywhere: one player has the whole screen, two players a half each. The buttons are big and at the
   * zone's outer edge, the bomb button (A) below the special one (B); one player has them at the bottom right,
   * where a right thumb rests.
   */
  private layoutZones(vw: number, vh: number): void {
    const short = Math.min(vw, vh);
    const r = Math.max(48, Math.min(short * 0.1, 80));
    const b = Math.max(64, Math.min(vh * 0.15, 110));
    const edge = 6;
    const op = '0.7';
    const zones = this.players === 2 ? [{ x: 0, y: 0, w: vw / 2, h: vh }, { x: vw / 2, y: 0, w: vw / 2, h: vh }] : [{ x: 0, y: 0, w: vw, h: vh }];
    this.units.forEach((u, i) => u.setZone(zones[i] ?? null, r));
    this.units[1].show(this.players === 2);
    if (this.players === 2) {
      const gap = Math.max(8, b * 0.12);
      for (const [i, u] of this.units.entries()) {
        const x = i === 0 ? edge + b / 2 : vw - edge - b / 2;
        Unit.placeButton(u.btnB, x, vh / 2 - gap / 2 - b / 2, b, op);
        Unit.placeButton(u.btnA, x, vh / 2 + gap / 2 + b / 2, b, op);
      }
    } else {
      const u = this.units[0];
      const aX = vw - edge - b / 2 - vw * 0.01;
      const aY = vh - edge - b / 2 - vh * 0.04;
      Unit.placeButton(u.btnA, aX, aY, b, op);
      Unit.placeButton(u.btnB, aX - b * 1.1, aY - b * 0.75, b, op);
    }
    this.showHint();
  }

  /** The first time the zones are up on this page: how they work, for a few seconds. */
  private showHint(): void {
    if (this.hinted || !this.visible) return;
    this.hinted = true;
    const text = 'Drag anywhere to move · tap to drop a bomb';
    const units = this.players === 2 ? this.units : [this.units[0]];
    for (const u of units) {
      u.hint.textContent = text;
      u.hint.style.opacity = '0.85';
    }
    clearTimeout(this.hintTimer);
    this.hintTimer = window.setTimeout(() => {
      for (const u of this.units) u.hint.style.opacity = '0';
    }, 4000);
  }
}

/** A phone or tablet: the primary pointer is a finger and there is no mouse. */
export function isTouchDevice(): boolean {
  return matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches;
}
