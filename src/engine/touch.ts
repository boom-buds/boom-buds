// On-screen controls for phones and tablets.
//
// Three layouts. Fixed buttons (phones): in the side bars left and right of the 4:3 game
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
//
// Keys (the default on tablets and car head units, menus included): each player has one cluster of flat keys the
// size of a keyboard's, in a bottom corner of the screen, the side they chose (Touch, left side / right side; a
// lone player takes either, "Touch controls" is the left). The same cluster for every player, never mirrored: a
// keyboard's left hand and arrow keys, the bomb key (A) at the bottom, the special (B) above it and a little to the
// left, then the arrows in an inverted T. A finger holds the key it is on, so a bomb can be laid while walking and
// two players play at once; a finger that slides from one arrow to the next turns without lifting. During a round
// the picture is drawn where no key is (above the clusters, or beside a lone player's: whichever is larger). The
// bombers walk on a grid in four directions, which keys say exactly (directional buttons are the most precise
// on-screen control for movement restricted to a few directions: Baldauf et al., "Investigating On-Screen Gamepad
// Designs for Smartphone-Controlled Video Games"), and they work as they look.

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
/** "Keys" by default from this short side (CSS pixels): tablets and car head units, not phones */
export const ZONE_MIN_SIDE = 560;

/** Settings.touchLayout */
export const TOUCH_LAYOUT_AUTO = 0;
export const TOUCH_LAYOUT_BUTTONS = 1;
export const TOUCH_LAYOUT_ZONES = 2;
export const TOUCH_LAYOUT_KEYS = 3;

export type TouchMode = 'buttons' | 'zones' | 'keys';
/** Where a touch player plays: the whole set, or a side (or, with the keys, the middle) of a shared screen. */
export type TouchSide = 'both' | 'left' | 'middle' | 'right';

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

/**
 * The layout of the on-screen controls (Settings.touchLayout `pref`) on a screen this size: Automatic is the keys on
 * large screens and the buttons on phones; the drag-anywhere zones are only for rounds (the menus keep the buttons).
 */
export function touchMode(pref: number, vw: number, vh: number, inRound: boolean): TouchMode {
  const p = pref === TOUCH_LAYOUT_AUTO ? (Math.min(vw, vh) >= ZONE_MIN_SIDE ? TOUCH_LAYOUT_KEYS : TOUCH_LAYOUT_BUTTONS) : pref;
  if (p === TOUCH_LAYOUT_KEYS) return 'keys';
  if (p === TOUCH_LAYOUT_ZONES && inRound) return 'zones';
  return 'buttons';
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

/** A key of the "Keys" layout. */
export type KeyId = 'up' | 'left' | 'down' | 'right' | 'a' | 'b';
export interface KeyRect {
  id: KeyId;
  x: number;
  y: number;
  w: number;
  h: number;
}
const KEY_BITS: Record<KeyId, number> = { up: IN_UP, left: IN_LEFT, down: IN_DOWN, right: IN_RIGHT, a: IN_ACT1, b: IN_ACT2 };
const ARROWS: KeyId[] = ['up', 'left', 'down', 'right'];

/** The keys' clusters by place: the left one (the driver's in a car), the middle one and the right one. */
export interface KeySides {
  left: boolean;
  middle?: boolean;
  right: boolean;
}
export type KeyPlace = 'left' | 'middle' | 'right';

/** How far the clusters are from the screen's edges, and the picture from the clusters (CSS pixels). */
export const KEY_EDGE = 6;

/**
 * The size of the keys (CSS pixels): a laptop keyboard's on a car's 15.4-inch 1024 x 640 screen (a pitch of 58 px,
 * 18.8 mm; arrows 48 px, 15.6 mm), never larger, and in proportion to the short side elsewhere. `p` the pitch, `k`
 * an arrow key's side, `g` the gap between two keys, `wide` the width of A and B (1.25-unit keys, like Ctrl or Alt)
 * and `arrows` where the left arrow starts.
 */
export function keyPitch(vw: number, vh: number): { p: number; k: number; g: number; wide: number; arrows: number } {
  const p = Math.max(54, Math.min(Math.round(0.0906 * Math.min(vw, vh)), 80));
  const g = Math.round(0.17 * p);
  const arrows = Math.floor(1.25 * p);
  return { p, k: p - g, g, wide: arrows - g, arrows };
}

/** A cluster's width and height (CSS pixels). */
export function clusterSize(vw: number, vh: number): { w: number; h: number } {
  const { p, k, arrows } = keyPitch(vw, vh);
  return { w: arrows + 2 * p + k, h: p + k };
}

/**
 * One player's cluster at the bottom of the screen, at its left edge, in its middle or at its right edge (CSS
 * pixels): a keyboard's left hand and arrow keys, the special (B) above the bomb key (A), both 1.25 keys wide with
 * the same edges, then the arrows in an inverted T one key gap further, the rows strictly aligned.
 */
export function clusterKeys(place: KeyPlace, vw: number, vh: number): KeyRect[] {
  const { p, k, wide, arrows } = keyPitch(vw, vh);
  const { w, h } = clusterSize(vw, vh);
  const x0 = place === 'left' ? KEY_EDGE : place === 'right' ? vw - KEY_EDGE - w : Math.round((vw - w) / 2);
  const top = vh - KEY_EDGE - h;
  const bottom = top + p;
  const key = (id: KeyId, x: number, y: number, kw = k): KeyRect => ({ id, x: x0 + x, y, w: kw, h: k });
  return [key('up', arrows + p, top), key('left', arrows, bottom), key('down', arrows + p, bottom), key('right', arrows + 2 * p, bottom), key('a', 0, bottom, wide), key('b', 0, top, wide)];
}

/**
 * How far a cluster is raised off the screen's bottom edge (CSS pixels): about 1 cm, 0.53 of a pitch (31 px of a
 * car's 58), away from the swipe up from that edge that a car's or a tablet's system answers even in full screen;
 * only when the raised cluster stays clear of the round's picture (the scores are in it too) by the usual gap,
 * else 0 (the picture comes first: on a car's 1024 x 640 it is right above every cluster). The same everywhere.
 */
export function clusterLift(place: KeyPlace, vw: number, vh: number): number {
  const lift = Math.round(0.53 * keyPitch(vw, vh).p);
  const keys = clusterKeys(place, vw, vh);
  const pic = pictureRect({ left: true, right: false }, vw, vh);
  const x0 = Math.min(...keys.map((r) => r.x));
  const x1 = Math.max(...keys.map((r) => r.x + r.w));
  const y0 = Math.min(...keys.map((r) => r.y)) - lift;
  const clear = x1 + KEY_EDGE <= pic.x || x0 >= pic.x + pic.w + KEY_EDGE || y0 >= pic.y + pic.h + KEY_EDGE;
  return clear ? lift : 0;
}

/** The "Keys" layout: the left, right and middle clusters (null for a place nobody plays at; raised where
 * clusterLift says), and a key's side. */
export function keysLayout(sides: KeySides, vw: number, vh: number): { k: number; keys: (KeyRect[] | null)[] } {
  const at = (on: boolean | undefined, place: KeyPlace) => {
    if (!on) return null;
    const up = clusterLift(place, vw, vh);
    return clusterKeys(place, vw, vh).map((r) => ({ ...r, y: r.y - up }));
  };
  return { k: keyPitch(vw, vh).k, keys: [at(sides.left, 'left'), at(sides.right, 'right'), at(sides.middle, 'middle')] };
}

/**
 * The top corner of ESC with the keys: a lone player's own side (a lone player in the middle: the left); several
 * players: the left if one of them is on the left, the right otherwise.
 */
export function escCorner(sides: KeySides): 'left' | 'right' {
  return sides.left || (sides.middle && !sides.right) ? 'left' : 'right';
}

/**
 * Where a round's picture goes with the keys (CSS pixels): the largest 4:3 picture above the clusters, centred, at
 * the top; the same size and place for one, two or three players.
 */
export function pictureRect(_sides: KeySides, vw: number, vh: number): { x: number; y: number; w: number; h: number } {
  const clusterTop = vh - KEY_EDGE - clusterSize(vw, vh).h;
  const h = Math.min(clusterTop - KEY_EDGE, (vw * 3) / 4);
  const w = (h * 4) / 3;
  return { x: (vw - w) / 2, y: 0, w, h };
}

/** The key under (x, y), else the nearest one within `slop` of it (a gap between two keys goes to the nearer). */
export function keyAt(keys: KeyRect[], x: number, y: number, slop: number, only?: KeyId[]): KeyId | null {
  let best: KeyId | null = null;
  let bestD = slop;
  for (const r of keys) {
    if (only && !only.includes(r.id)) continue;
    const d = Math.hypot(Math.max(r.x - x, 0, x - (r.x + r.w)), Math.max(r.y - y, 0, y - (r.y + r.h)));
    if (d < bestD || (d === 0 && best === null)) {
      best = r.id;
      bestD = d;
    }
  }
  return best;
}

/**
 * One player's keys, without the page: each finger holds the key it is on (several keys at once: walk and bomb, or
 * two arrows for a diagonal). A finger that pressed an arrow slides from arrow to arrow, turning without lifting,
 * and holds nothing while it is away from the arrows; A and B stay held by their finger until it lifts.
 */
export class KeyPad {
  keys: KeyRect[] = [];
  /** how far outside a key a press still counts on it */
  slop = 20;
  private held = new Map<number, KeyId | null>();
  private sliding = new Set<number>();

  down(id: number, x: number, y: number): KeyId | null {
    const key = keyAt(this.keys, x, y, this.slop);
    this.held.set(id, key);
    if (key && ARROWS.includes(key)) this.sliding.add(id);
    return key;
  }

  move(id: number, x: number, y: number): void {
    if (this.sliding.has(id)) this.held.set(id, keyAt(this.keys, x, y, this.slop * 2, ARROWS));
  }

  up(id: number): void {
    this.held.delete(id);
    this.sliding.delete(id);
  }

  bits(): number {
    let b = 0;
    for (const k of this.held.values()) if (k) b |= KEY_BITS[k];
    return b;
  }

  pressed(): Set<KeyId> {
    return new Set([...this.held.values()].filter((k): k is KeyId => !!k));
  }

  reset(): void {
    this.held.clear();
    this.sliding.clear();
  }
}

const KEY_CSS = 'position:absolute;box-sizing:border-box;background-color:rgba(255,255,255,0.16);border-radius:7px;border:2px solid rgba(255,255,255,0.5);color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;font-family:system-ui,sans-serif;font-weight:bold;line-height:1;user-select:none;pointer-events:none;text-shadow:0 1px 2px #000;';
/** a key up, and held: lit and sunk (no vibration needed: a car's screen cannot) */
/**
 * A key up, and held: Material Design 3's pressed state, a state layer in the content's colour (the white glyph) at
 * 10 % over the key; the key does not move and keeps its size, shadow and border.
 */
const KEY_UP = { backgroundImage: 'none' };
const KEY_DOWN = { backgroundImage: 'linear-gradient(rgba(255,255,255,0.1), rgba(255,255,255,0.1))' };
const ARROW_TURN: Partial<Record<KeyId, number>> = { up: 0, right: 90, down: 180, left: 270 };
/** the bomb key's icon (a bomb with its fuse lit) and the special's (a lightning bolt): no letters on the keys */
const KEY_ICONS: Partial<Record<KeyId, string>> = {
  a: '<svg viewBox="0 0 24 24" style="width:60%;height:60%"><circle cx="10" cy="14.5" r="7.5" fill="currentColor"/><path d="M14.5 8.5l2.5-2.5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" fill="none"/><path d="M17 6c1-1.6 2.6-1.8 3.6-1" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" fill="none"/><path d="M20.5 1.5v2M22.6 3.4h-2M19 2.2l.9 1" stroke="#ffd23f" stroke-width="1.4" stroke-linecap="round"/><circle cx="7.4" cy="12" r="1.7" fill="#000" opacity="0.35"/></svg>',
  b: '<svg viewBox="0 0 24 24" style="width:56%;height:56%"><path d="M13.5 1.5L4 13.5h6.5L9 22.5l10-13h-6.8z" fill="currentColor" stroke-linejoin="round"/></svg>',
};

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
  /** the player's keys in the "Keys" layout: the area around them takes their presses */
  readonly keysEl: HTMLDivElement;
  private keyEls = new Map<KeyId, HTMLDivElement>();
  readonly kp = new KeyPad();
  keysOn = false;
  private keysDrawn = '';
  private shown = true;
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
    this.keysEl = el('position:absolute;display:none;pointer-events:auto;');
    for (const id of ['up', 'left', 'down', 'right', 'a', 'b'] as KeyId[]) {
      const key = el(KEY_CSS);
      Object.assign(key.style, KEY_UP);
      const turn = ARROW_TURN[id];
      key.innerHTML = turn !== undefined
        ? `<svg viewBox="0 0 10 10" style="width:42%;height:42%;transform:rotate(${turn}deg)"><path d="M5 1.5L9 8H1z" fill="currentColor"/></svg>`
        : KEY_ICONS[id]!;
      key.setAttribute('data-key', id);
      this.keyEls.set(id, key);
      this.keysEl.appendChild(key);
    }
    // the zone under everything else: the buttons and ESC take their own presses
    root.prepend(this.zone);
    root.append(this.keysEl);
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
    this.keysEl.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.keysEl.setPointerCapture(e.pointerId);
      if (this.kp.down(e.pointerId, e.clientX, e.clientY)) navigator.vibrate?.(8);
      this.drawKeys();
    });
    this.keysEl.addEventListener('pointermove', (e) => {
      this.kp.move(e.pointerId, e.clientX, e.clientY);
      this.drawKeys();
    });
    const keyEnd = (e: PointerEvent) => {
      this.kp.up(e.pointerId);
      this.drawKeys();
    };
    this.keysEl.addEventListener('pointerup', keyEnd);
    this.keysEl.addEventListener('pointercancel', keyEnd);
  }

  /** Each key with its pressed state layer while it is held. */
  private drawKeys(): void {
    const held = this.kp.pressed();
    const now = [...held].sort().join();
    if (now === this.keysDrawn) return;
    this.keysDrawn = now;
    for (const [id, key] of this.keyEls) Object.assign(key.style, held.has(id) ? KEY_DOWN : KEY_UP);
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
    if (this.keysOn) return this.kp.bits();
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
    this.kp.reset();
    this.drawKeys();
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
    // the drawn stick lets presses through to the zone under it
    this.pad.style.pointerEvents = on ? 'none' : 'auto';
    if (rect) {
      this.zs.radius = r;
      Object.assign(this.zone.style, { left: `${rect.x}px`, top: `${rect.y}px`, width: `${rect.w}px`, height: `${rect.h}px` });
      this.placePad(rect.x, rect.y, r, '0.6');
    }
    this.apply();
  }

  /** Switch between the other layouts and the keys (in page coordinates), each time with a clean slate. */
  setKeys(keys: KeyRect[] | null, k: number): void {
    const on = !!keys;
    if (on !== this.keysOn) {
      this.reset();
      this.keysOn = on;
    }
    if (keys) {
      this.kp.keys = keys;
      this.kp.slop = k * 0.3;
      // the area takes presses a little around the keys too (a finger that lands just off a key still hits it)
      const m = k * 0.3;
      const x0 = Math.min(...keys.map((r) => r.x)) - m;
      const y0 = Math.min(...keys.map((r) => r.y)) - m;
      const x1 = Math.max(...keys.map((r) => r.x + r.w)) + m;
      const y1 = Math.max(...keys.map((r) => r.y + r.h)) + m;
      Object.assign(this.keysEl.style, { left: `${x0}px`, top: `${y0}px`, width: `${x1 - x0}px`, height: `${y1 - y0}px` });
      for (const r of keys) {
        const key = this.keyEls.get(r.id)!;
        Object.assign(key.style, { left: `${r.x - x0}px`, top: `${r.y - y0}px`, width: `${r.w}px`, height: `${r.h}px`, borderRadius: `${Math.round(k * 0.14)}px`, fontSize: `${Math.round(k * 0.42)}px` });
      }
    }
    this.apply();
  }

  /** Show the elements of the layout in use, and nothing else. */
  private apply(): void {
    const s = this.shown;
    const fixed = !this.keysOn && !this.zoneOn;
    this.pad.style.display = s && fixed ? 'block' : 'none';
    this.btnA.style.display = s && !this.keysOn ? 'flex' : 'none';
    this.btnB.style.display = s && !this.keysOn ? 'flex' : 'none';
    this.zone.style.display = s && this.zoneOn ? 'block' : 'none';
    this.keysEl.style.display = s && this.keysOn ? 'block' : 'none';
    // (the drag-anywhere stick shows itself while a finger steers)
    if (s && this.zoneOn) this.drawZoneStick();
  }

  static placeButton(el: HTMLDivElement, cx: number, cy: number, b: number, opacity: string): void {
    Object.assign(el.style, { left: `${cx - b / 2}px`, top: `${cy - b / 2}px`, width: `${b}px`, height: `${b}px`, opacity, fontSize: `${Math.round(b * 0.36)}px` });
  }

  show(on: boolean): void {
    this.shown = on;
    this.apply();
  }
}

/** The layout this screen plays rounds with (the Controls menu draws it), as of the last layout. */
let roundMode: TouchMode = 'buttons';
export function touchModeInRounds(): TouchMode {
  return roundMode;
}

export class TouchControls {
  readonly root: HTMLDivElement;
  private units: Unit[];
  /** 1: one player (stick left, buttons right); 2: one player per side bar */
  private players: 1 | 2 = 1;
  /** the keys' clusters in use: "Touch controls" and "Touch, left side" are the left one, "right side" the right one */
  private sides: KeySides = { left: true, right: false };
  /** the touch players changed (the picture of a round goes where their keys are not) */
  onChange: (() => void) | null = null;
  visible = false;
  /** Settings.touchLayout: TOUCH_LAYOUT_AUTO (keys on large screens, buttons on phones), _BUTTONS, _ZONES or _KEYS */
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
    // the left (or whole) set, the right one, the middle one (keys only)
    this.units = [new Unit(root, el), new Unit(root, el), new Unit(root, el)];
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
    this.units[2].show(false);
  }

  /** IN_* bits of the on-screen controls: the whole set (one player) or one side bar (two players). */
  bits(side: TouchSide = 'both'): number {
    // the middle keys (with the other layouts, a middle player has the whole set)
    if (side === 'middle') return this.mode === 'keys' ? this.units[2].bits() : this.units[0].bits();
    if (this.players === 1) return side === 'right' ? 0 : this.units[0].bits();
    return side === 'right' ? this.units[1].bits() : side === 'left' ? this.units[0].bits() : this.units[0].bits() | this.units[1].bits();
  }

  /** The sides of this device's touch players ('both': "Touch controls", the whole set; none: KEY 0's). */
  setSides(sides: readonly TouchSide[]): void {
    const n = sides.some((s) => s === 'left' || s === 'right') ? 2 : 1;
    const keys = { left: !sides.length || sides.some((s) => s === 'both' || s === 'left'), middle: sides.includes('middle'), right: sides.includes('right') };
    if (this.players === n && this.sides.left === keys.left && !!this.sides.middle === keys.middle && this.sides.right === keys.right) return;
    this.players = n;
    this.sides = keys;
    for (const u of this.units) u.reset();
    this.relayout();
    this.onChange?.();
  }

  /** IN_* bits of every key on the screen, whoever's they are (the fast-forward, once every person is out). */
  allBits(): number {
    return this.units[0].bits() | this.units[1].bits() | this.units[2].bits();
  }

  /** One player ("Touch controls") or two players, one on each side, on this device. */
  setPlayers(n: 1 | 2): void {
    this.setSides(n === 2 ? ['left', 'right'] : ['both']);
  }

  /** The keys' clusters in use. */
  get keySides(): KeySides {
    return { ...this.sides };
  }

  /** Where a round's picture goes on this screen: away from the keys when they are the layout, else nowhere special. */
  pictureBox(vw: number, vh: number): { x: number; y: number; w: number; h: number } | undefined {
    return this.visible && touchMode(this.pref, vw, vh, true) === 'keys' ? pictureRect(this.sides, vw, vh) : undefined;
  }

  show(on: boolean): void {
    const was = this.visible;
    this.visible = on;
    this.root.style.display = on ? 'block' : 'none';
    if (was !== on) this.onChange?.();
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

  /** The layout in use now. */
  get mode(): TouchMode {
    return this.last ? touchMode(this.pref, this.last.vw, this.last.vh, this.inRound) : 'buttons';
  }

  /** The drag-anywhere zones are in use now. */
  get zones(): boolean {
    return this.mode === 'zones';
  }

  private relayout(): void {
    if (this.last) this.layout(this.last.vw, this.last.vh, this.last.game);
  }

  /**
   * Lay out the controls (CSS pixels): in the side bars left and right of the 4:3 picture when they are
   * wide enough (phones in landscape), otherwise over the bottom corners of the picture (tablets); during rounds
   * on large screens, the keys, or in rounds the zones.
   */
  layout(vw: number, vh: number, game: { x: number; y: number; w: number; h: number }): void {
    this.last = { vw, vh, game };
    roundMode = touchMode(this.pref, vw, vh, true);
    const sideL = game.x;
    const sideR = vw - (game.x + game.w);
    const margin = Math.max(8, Math.min(vw, vh) * 0.03);
    const mode = this.mode;
    const zones = mode === 'zones';
    const m = zones ? 60 : 44; // (a large screen is often reached at arm's length: a bigger ESC)
    Object.assign(this.menuBtn.style, { left: `${vw - m - margin}px`, top: `${margin}px`, width: `${m}px`, height: `${m * 0.7}px` });
    this.units[2].setZone(null, 0);
    if (mode !== 'keys') {
      this.units[2].setKeys(null, 0);
      this.units[2].show(false);
    }
    if (zones) {
      for (const u of this.units) u.setKeys(null, 0);
      this.layoutZones(vw, vh);
      return;
    }
    for (const u of this.units) u.setZone(null, 0);
    if (mode === 'keys') {
      const { k, keys } = keysLayout(this.sides, vw, vh);
      this.units.forEach((u, i) => {
        u.setKeys(keys[i], k);
        u.show(!!keys[i]);
      });
      this.layoutKeysEsc(vw, vh);
      return;
    }
    for (const u of this.units) u.setKeys(null, 0);
    this.units[0].show(true);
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

  /**
   * The keys' ESC: a small key (0.7 of a pitch high) in a top corner on the players' side (the right one when a
   * passenger plays, the left one for the driver alone), off the round's picture; else beside the bottom row's end.
   */
  private layoutKeysEsc(vw: number, vh: number): void {
    const { p, g } = keyPitch(vw, vh);
    const h = Math.round(0.7 * p);
    const w = Math.round(1.15 * p);
    const right = escCorner(this.sides) === 'right';
    const pic = pictureRect(this.sides, vw, vh);
    let x = right ? vw - KEY_EDGE - w : KEY_EDGE;
    let y = KEY_EDGE;
    if (x < pic.x + pic.w && x + w > pic.x && y < pic.y + pic.h) {
      // (no free corner: the picture is as wide as the screen) beside a cluster's last key, toward the middle
      const place: KeyPlace = this.sides.middle ? 'middle' : right ? 'right' : 'left';
      const keys = clusterKeys(place, vw, vh);
      const end = place === 'right' ? Math.min(...keys.map((r) => r.x)) - g - w : Math.max(...keys.map((r) => r.x + r.w)) + g;
      x = end;
      y = vh - KEY_EDGE - h;
    }
    Object.assign(this.menuBtn.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px`, fontSize: `${Math.round(p * 0.27)}px` });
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
    this.units.forEach((u, i) => (i < 2 ? u.setZone(zones[i] ?? null, r) : null));
    this.units[0].show(true);
    this.units[1].show(this.players === 2);
    if (this.players === 2) {
      const gap = Math.max(8, b * 0.12);
      for (const [i, u] of this.units.slice(0, 2).entries()) {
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
