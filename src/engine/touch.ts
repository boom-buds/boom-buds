// On-screen controls for phones and tablets.
//
// Every player has one panel, Boom Buds' own keyboard layout: the special key above the bomb key, both 1.25 keys wide
// (the special blue, the bomb red), then the movement control: the arrow keys in an inverted T ("Keys", the default
// on tablets and car head units, menus included), or a stick (phones), the same panel as Pong Wars' (panelAt). A
// finger holds the key it is on, so a bomb can be laid while walking and two players play at once; a finger that
// slides from one arrow to the next turns without lifting. The bombers walk on a grid in four directions, which keys
// say exactly (directional buttons are the most precise on-screen control for movement restricted to a few
// directions: Baldauf et al., "Investigating On-Screen Gamepad Designs for Smartphone-Controlled Video Games"), and
// they work as they look.
//
// One player on a phone or a tablet plays a match upright, as Pong Wars (upright.ts; uprightPlan): the round's
// picture at the top, the panel under it, in the middle. Two players (and a car's lone player, or a laptop's) have
// their panel in their bottom corner, the side they chose (Touch, left side / right side), the picture where no
// control is (above the panels, or beside them: whichever is larger; panelPlan). A phone that two players share has no
// room for that: two panels would be too near each other to play on, so both drag on their halves, whatever is chosen
// (touchRoom, touchMode). A small phone, whose arrows would be under a 6.3-inch one's, has the stick and dragging alone.
//
// Drag anywhere (Settings: "Drag anywhere", during rounds): the player's zone, the whole screen or their half of it,
// is the stick. The stick's centre is wherever the finger lands and follows the finger when it goes further than the
// stick's reach, so a change of direction is only a short move back. A tap does nothing: the action keys, the panel's
// own, are side by side in the bottom left corner for one player, stacked at the outer edge of each half for two.
//
// The room around the controls (the same rules as Pong Wars'): half a key to a key under them, more than half only
// while the room above them is as large, as far from the side as from the foot, a fifth of a key at least between
// them and the picture; the picture gives way, never the controls over it (FOOT_MIN).
//
// Pausing: Back pauses a match with the touch controls (src/app/backPause.ts), so a round has no corner keys, except
// on a car's screen (carScreen: its top right corner is free in every layout), where the pause key and, in the very
// corner, the host app's key (window.HostCornerKey: the car's) stand at the top right; an iPhone's or iPad's
// home-screen web app, which has no Back, pauses on a tap on the round's picture, its timer with the drag-anywhere
// zones (boardTapPauses). The main screen has the very-corner key alone at its top right (a host's key, or full
// screen on a touch screen), and the pause menu has it as a button of its own (pauseScreenKey). A small block of the
// game's own flat keys (CORNER_CSS). The round's picture is never under them.

import { IN_UP, IN_DOWN, IN_LEFT, IN_RIGHT, IN_ACT1, IN_ACT2 } from './input.ts';
import { enterFullscreen } from './mobile.ts';
import { refuseZoom, windowSize } from './still.ts';
import { toLayout, uprightOn } from './upright.ts';

const LONG_PRESS_MS = 700;
/** the stick's dead zone, as a share of its radius */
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

/** What a screen has room for: arrow keys that a thumb can play on, and the panels of two players side by side. */
export interface TouchRoom {
  arrows: boolean;
  panels: boolean;
}

/**
 * The layout of the on-screen controls (Settings.touchLayout `pref`) on a screen this size: Automatic is the keys on
 * large screens and the buttons on phones; the drag-anywhere zones are only for rounds (the menus keep the buttons).
 * `room`: a small phone has no arrow keys (the stick instead), and on a phone that several players share (`shared`)
 * the panels would be too near each other to play on: everyone drags on their own half, whatever is chosen.
 */
export function touchMode(pref: number, vw: number, vh: number, inRound: boolean, shared = false, room: TouchRoom = { arrows: true, panels: true }): TouchMode {
  if (inRound && shared && !room.panels) return 'zones';
  const p = pref === TOUCH_LAYOUT_AUTO ? (Math.min(vw, vh) >= ZONE_MIN_SIDE ? TOUCH_LAYOUT_KEYS : TOUCH_LAYOUT_BUTTONS) : pref;
  if (p === TOUCH_LAYOUT_KEYS && room.arrows) return 'keys';
  if (p === TOUCH_LAYOUT_ZONES && inRound) return 'zones';
  return 'buttons';
}

/** Which player's zone a point is in: 0 (one player, or the left half) or 1 (the right half of two players). */
export function zoneIndex(x: number, vw: number, players: 1 | 2): 0 | 1 {
  return players === 2 && x >= vw / 2 ? 1 : 0;
}

/**
 * One player's zone, without the page: the first finger steers (a following stick); further fingers do nothing, nor
 * does a tap. Times in ms, positions in CSS pixels.
 */
export class ZoneStick {
  radius = 64;
  stick = -1;
  base = { x: 0, y: 0 };
  pos = { x: 0, y: 0 };
  dirBits = 0;

  /** A finger comes down: the first one steers ('stick'), another one does nothing ('none'). */
  down(id: number, x: number, y: number): 'stick' | 'none' {
    if (this.stick !== -1) return 'none';
    this.stick = id;
    this.base = { x, y };
    this.pos = { x, y };
    this.dirBits = 0;
    return 'stick';
  }

  move(id: number, x: number, y: number): void {
    if (id !== this.stick) return;
    this.pos = { x, y };
    this.base = followBase(this.base, x, y, this.radius * FOLLOW);
    this.dirBits = stickBits(x - this.base.x, y - this.base.y, this.radius);
  }

  /** The end of a press. */
  up(id: number): void {
    if (id !== this.stick) return;
    this.stick = -1;
    this.dirBits = 0;
  }

  bits(): number {
    return this.dirBits;
  }

  reset(): void {
    this.stick = -1;
    this.dirBits = 0;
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

/** The players' panels by place: the left one (the driver's in a car), the middle one and the right one. */
export interface KeySides {
  left: boolean;
  middle?: boolean;
  right: boolean;
}
export type KeyPlace = 'left' | 'middle' | 'right';
/** The two panels' movement control: the arrow keys ('keys') or the stick ('buttons'). */
export type PanelMode = 'keys' | 'buttons';

/**
 * The room around the controls, in keys (a key's height, keyPitch's k): the foot (under the controls, to the screen's
 * bottom edge) half a key first, more (at most a key) only while the room above the controls is as large; the gap
 * (between the controls and the round's picture, whose scores are in it) a fifth of a key at least. The controls are
 * as far from the screen's side as from its foot (a car's and a tablet's system take a swipe in from a side edge as
 * from the bottom one).
 */
export const FOOT_MIN = 0.5;
export const FOOT_MAX = 1;
export const GAP_MIN = 0.2;
const tenth = (v: number) => Math.round(v * 10) / 10;

/**
 * The foot under controls that leave `free` CSS pixels of a height (keys of side `k`): a third of it where that is
 * half a key or more (at most a key: the rest, above, is then as large), else half a key, less where the two gaps
 * of a fifth of a key would not fit.
 */
export function footFor(free: number, k: number): number {
  const third = free / 3;
  return tenth(third >= FOOT_MIN * k ? Math.min(FOOT_MAX * k, third) : Math.max(0, Math.min(FOOT_MIN * k, free - 2 * GAP_MIN * k)));
}

/**
 * The foot under controls beside the picture (the panels beside it, the zones' action keys), as Pong Wars has it
 * there: half a key, less where `free` (the height the controls leave) has no room for it (footFor). The car keeps
 * the upright rule (footFor: up to a key, the room above as large), as Pong Wars' car does.
 */
export function besideFoot(free: number, k: number): number {
  const up = footFor(free, k);
  return carScreen() ? up : Math.min(tenth(FOOT_MIN * k), up);
}

/**
 * The room above a picture that has `free` CSS pixels of a height between its top and a band of controls under it
 * (keys of side `k`): none while the gap under the picture is a key or less; beyond that the room above grows (the
 * gap a key) until the two are the same, then both grow alike.
 */
export function topRoom(free: number, k: number): number {
  return Math.max(0, Math.min(free - k, free / 2));
}

/**
 * The size of the keys (CSS pixels) on a landscape screen: on a car's 15.4-inch 1024 x 640 screen the one size of
 * KEY_PITCH_MM (a pitch of 46 px; arrows 38 px, 12.3 mm), and in proportion to the short side elsewhere (on a phone 54
 * px: a key of 45 px, about 7 mm, the least a key may be). `p` the pitch, `k` an arrow
 * key's side, `g` the gap between two keys, `wide` the width of the action keys (1.25-unit keys, like Ctrl or Alt)
 * and `arrows` where the left arrow starts. (One player upright: uprightPlan, Pong Wars' sizes in millimetres.)
 */
export function keyPitch(vw: number, vh: number): { p: number; k: number; g: number; wide: number; arrows: number } {
  const short = Math.min(vw, vh);
  const p = Math.max(short < ZONE_MIN_SIDE ? 54 : 46, Math.min(Math.round(0.0719 * short), 64));
  const g = Math.round(0.17 * p);
  const arrows = Math.floor(1.25 * p);
  return { p, k: p - g, g, wide: arrows - g, arrows };
}

/** The arrow keys' panel's width and height (CSS pixels). */
export function clusterSize(vw: number, vh: number): { w: number; h: number } {
  const { p, k, arrows } = keyPitch(vw, vh);
  return { w: arrows + 2 * p + k, h: p + k };
}

/** The stick's size for a pitch, Pong Wars' (STICK_PER_PITCH: 115 px across on the car, 37 mm). */
const STICK_PER_PITCH = 115.2 / 58;
/** Pong Wars' pitch in millimetres (77 px on an 11-inch iPad, 132 to the inch: keys of 64 px, 12.3 mm, and gaps of
 * 13), never more on any screen; the least key (7 mm), its panel's padding (CSS px). */
const KEY_PITCH_MM = 77 / (132 / 25.4);
const KEY_MIN_MM = 7;
const PANEL_PAD = 4;

/**
 * One player's panel's sizes for a pitch `p` (CSS pixels), Pong Wars' (game.js touchKeySizes): `k` a key's side, `g`
 * the gap between keys, `wide` an action key's width, `arrows` where the movement control starts, the arrow keys'
 * block (`clusterW` x `clusterH`), the stick's size (`stick`, never smaller than the keys' block) and, with the stick,
 * the room at its left (`stickGap`, from the action keys) and at its right (`stickAfter`): the stick within the arrow
 * keys' panel, a key's width at its right where the room has a key and a half, half a key at its left at least.
 */
export interface PanelSizes {
  p: number;
  k: number;
  g: number;
  wide: number;
  arrows: number;
  clusterW: number;
  clusterH: number;
  stick: number;
  stickGap: number;
  stickAfter: number;
}
export function panelSizes(p: number, stick?: number): PanelSizes {
  const g = Math.round(0.17 * p);
  const k = p - g;
  const arrows = Math.floor(1.25 * p);
  const wide = arrows - g;
  const clusterW = 3 * k + 2 * g;
  const clusterH = 2 * k + g;
  const st = stick ?? Math.round(STICK_PER_PITCH * p);
  const free0 = g + clusterW - st;
  const stickAfter = Math.max(0, Math.min(k, Math.floor(free0 - k / 2)));
  return { p, k, g, wide, arrows, clusterW, clusterH, stick: st, stickGap: Math.max(g, free0 - stickAfter), stickAfter };
}

/**
 * A panel's width and height (CSS pixels): the action keys, then the arrow keys' block or the stick. `stack`, a narrow
 * panel of the arrow keys, where three players share a small tablet: the action keys one above the other over the left
 * arrow (their right edges in line: the arrows keep their inverted T).
 */
export function panelBox(mode: PanelMode, s: PanelSizes, stack = false): { w: number; h: number } {
  if (stack && mode === 'keys') return { w: s.wide + 2 * s.p, h: 2 * s.p + s.k };
  return mode === 'keys' ? { w: s.wide + s.g + s.clusterW, h: s.clusterH } : { w: s.wide + s.stickGap + s.stick + s.stickAfter, h: Math.max(s.clusterH, s.stick) };
}

/** A round control's centre and size (CSS pixels): the stick's radius. */
export interface Placed {
  cx: number;
  cy: number;
  s: number;
}

/** One player's panel (CSS pixels): its keys (the arrows with the keys, then the bomb key and the special one), its
 * stick (none with the keys) and its box. */
export interface Panel {
  keys: KeyRect[];
  pad: Placed | null;
  rect: Rect;
}

/**
 * One player's panel, from `x0` and up from `bottom` (CSS pixels): Boom Buds' own keyboard layout, the special (B)
 * above the bomb key (A), both 1.25 keys wide with the same edges, then the movement control a gap further: the
 * arrows in an inverted T (the rows strictly aligned), or the stick (Pong Wars' panel: stickGap, stickAfter); the
 * action keys in the middle of the panel's height, as Pong Wars' rotate keys.
 */
/** Whether a key or the stick of this panel is over this rectangle (the panel's box may be, beside its controls). */
export function panelOver(panel: Panel, r: Rect): boolean {
  if (panel.keys.some((k) => !apart(k, r))) return true;
  const p = panel.pad;
  return !!p && !apart({ x: p.cx - p.s, y: p.cy - p.s, w: 2 * p.s, h: 2 * p.s }, r);
}

export function panelAt(mode: PanelMode, s: PanelSizes, x0: number, bottom: number, stack = false): Panel {
  const { w, h } = panelBox(mode, s, stack);
  const top = bottom - h;
  if (stack && mode === 'keys') return stackAt(s, x0, top, w, h);
  const ay = top + (h - s.clusterH) / 2;
  const key = (id: KeyId, x: number, y: number, kw = s.k): KeyRect => ({ id, x, y, w: kw, h: s.k });
  const keys: KeyRect[] = [];
  if (mode === 'keys') {
    const ax = x0 + s.arrows;
    keys.push(key('up', ax + s.p, top), key('left', ax, top + s.p), key('down', ax + s.p, top + s.p), key('right', ax + 2 * s.p, top + s.p));
  }
  keys.push(key('a', x0, ay + s.p, s.wide), key('b', x0, ay, s.wide));
  const pad = mode === 'keys' ? null : { cx: x0 + s.wide + s.stickGap + s.stick / 2, cy: top + h / 2, s: s.stick / 2 };
  return { keys, pad, rect: { x: x0, y: top, w, h } };
}

/** panelAt's narrow panel (panelBox `stack`): from the top the special key, the bomb key beside the up arrow, the other
 * arrows. */
function stackAt(s: PanelSizes, x: number, y: number, w: number, h: number): Panel {
  const key = (id: KeyId, kx: number, ky: number, kw = s.k): KeyRect => ({ id, x: kx, y: ky, w: kw, h: s.k });
  const ax = x + s.wide - s.k;
  const low = y + 2 * s.p;
  const arrows = [key('up', ax + s.p, y + s.p), key('left', ax, low), key('down', ax + s.p, low), key('right', ax + 2 * s.p, low)];
  return { keys: [...arrows, key('a', x, y + s.p, s.wide), key('b', x, y, s.wide)], pad: null, rect: { x, y, w, h } };
}

/**
 * The round's picture above the panels (CSS pixels; `a` the panels' height, the arrow keys' by default), as an upright
 * screen has it: as large as leaves half a key under the panels and a fifth of a key above them; the foot a third of
 * what is left where that is half a key or more (at most a key); the rest between the picture and the panels (`gap`)
 * and above the picture as topRoom has it (the picture at the top while the gap is a key or less). On a car's 1024 x
 * 640 with the keys: 653 x 490 at the top, the panels 24 px off the foot and the sides, 20 px above them.
 */
export function aboveRoom(vw: number, vh: number, a = clusterSize(vw, vh).h): { pic: Rect; foot: number; gap: number } {
  const { k } = keyPitch(vw, vh);
  const h = Math.max(0, Math.floor(Math.min((vw * 3) / 4, vh - a - FOOT_MIN * k - 2 * GAP_MIN * k)));
  const free = vh - h - a;
  const foot = footFor(free, k);
  // (at a whole pixel, up rather than down: the screen's rounding never takes it nearer the keys than the gap)
  const y = Math.floor(topRoom(free - foot, k));
  const w = (h * 4) / 3;
  return { pic: { x: (vw - w) / 2, y, w, h }, foot, gap: free - foot - y };
}

/**
 * One player's arrow-keys panel at the bottom of the screen, at its left edge, in its middle or at its right edge
 * (CSS pixels), `foot` off the bottom edge and as far off the side one (panelAt).
 */
export function clusterKeys(place: KeyPlace, vw: number, vh: number, foot = aboveRoom(vw, vh).foot): KeyRect[] {
  const s = panelSizes(keyPitch(vw, vh).p);
  const { w } = panelBox('keys', s);
  const x0 = place === 'left' ? foot : place === 'right' ? vw - foot - w : Math.round((vw - w) / 2);
  return panelAt('keys', s, x0, vh - foot).keys;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A round's layout with the panels: the picture, the panels' foot, whether the picture is beside a panel, the panels
 * by place (left, right, middle; null for a place nobody plays at) and a key's side. */
export interface PanelPlan {
  pic: Rect;
  foot: number;
  beside: boolean;
  sets: (Panel | null)[];
  k: number;
}

const apart = (a: Rect, b: Rect) => a.x + a.w <= b.x + 1e-6 || b.x + b.w <= a.x + 1e-6 || a.y + a.h <= b.y + 1e-6 || b.y + b.h <= a.y + 1e-6;

/** The largest 4:3 picture in the box from (x0, y0) to (x1, y1), `gap` at least from its edges, in its middle. */
function centred43(x0: number, y0: number, x1: number, y1: number, gap: number): Rect {
  const w = Math.max(0, Math.min(x1 - x0 - 2 * gap, ((y1 - y0 - 2 * gap) * 4) / 3));
  const h = (w * 3) / 4;
  return { x: x0 + (x1 - x0 - w) / 2, y: y0 + (y1 - y0 - h) / 2, w, h };
}

/** The largest 4:3 picture in the box from (x0, y0) to (x1, y1), at its bottom, as near the middle of a screen `vw`
 * wide as the box lets it be. */
function low43(x0: number, y0: number, x1: number, y1: number, vw: number): Rect {
  const w = Math.max(0, Math.min(x1 - x0, ((y1 - y0) * 4) / 3));
  const h = (w * 3) / 4;
  return { x: Math.min(Math.max((vw - w) / 2, x0), x1 - w), y: y1 - h, w, h };
}

/**
 * The layout of a round with the panels (CSS pixels; the keys or the stick, `mode`): the largest of these that leaves
 * the picture over no control and not under the corner keys (`corner`):
 *   - the picture above the panels (aboveRoom), every layout's;
 *   - for a lone player on a side, the picture beside their panel, the whole height less a fifth of a key above and
 *     under it, in the middle of the width between the panel's inner edge and the far edge (the same room on either
 *     side of it, a fifth of a key at least); the panel a key off the foot and the side, the room above it being as
 *     large;
 *   - two players, a panel in each bottom corner: each panel beside the picture or under
 *     it, the picture then the whole height between them less a fifth of a key above and under it, half a key under
 *     the panels (besideFoot);
 *   - with corner keys over either: beside them (the width up to them) or under them.
 * Of these the largest, the first (above the panels) unless another is more than a hundredth larger. On a car's
 * 1024 x 640 with the keys: 653 x 490 above the panels (two players, a middle one, three); 720 x 540 beside a lone
 * player's panel, which reaches 284 px in from its side (a left player's under a row of corner keys).
 */
export function panelPlan(sides: KeySides, mode: PanelMode, vw: number, vh: number, corner: Rect | null = null, pxPerMm: number | null = null): PanelPlan {
  const shared = pxPerMm ? sharedPlan(sides, mode, vw, vh, pxPerMm) : null;
  if (shared) return shared;
  const s = panelSizes(keyPitch(vw, vh).p);
  const { k } = s;
  const gap = GAP_MIN * k;
  const { w: W, h: H } = panelBox(mode, s);
  const at = (foot: number) => [
    sides.left ? panelAt(mode, s, foot, vh - foot) : null,
    sides.right ? panelAt(mode, s, vw - foot - W, vh - foot) : null,
    sides.middle ? panelAt(mode, s, Math.round((vw - W) / 2), vh - foot) : null,
  ];
  // a panel's edge towards the picture beside it: a left panel's right (the room at the stick's right left out, as
  // Pong Wars has it), a right panel's left
  const inner = (p: Panel, left: boolean) => (left ? p.rect.x + p.rect.w - (mode === 'buttons' ? s.stickAfter : 0) : p.rect.x);
  const all: PanelPlan[] = [];
  const above = aboveRoom(vw, vh, H);
  const aboveSets = at(above.foot);
  all.push({ pic: above.pic, foot: above.foot, beside: false, sets: aboveSets, k });
  if (corner && !apart(above.pic, corner)) {
    const bottom = above.pic.y + above.pic.h;
    const right = corner.x + corner.w / 2 > vw / 2;
    const beside = right ? low43(0, above.pic.y, corner.x - gap, bottom, vw) : low43(corner.x + corner.w + gap, above.pic.y, vw, bottom, vw);
    all.push({ pic: beside, foot: above.foot, beside: false, sets: aboveSets, k });
    all.push({ pic: low43(0, corner.y + corner.h + gap, vw, bottom, vw), foot: above.foot, beside: false, sets: aboveSets, k });
  }
  const lone = !sides.middle && !!sides.left !== !!sides.right ? (sides.left ? 'left' : 'right') : null;
  if (lone) {
    // the two players' panels' place; the stick as far from the side as two players' keys, its foot its own, higher
    const side = panelPlan({ left: true, right: true }, 'keys', vw, vh, corner).foot;
    const foot = mode === 'keys' ? side : tenth(Math.max(FOOT_MIN * k, Math.min(FOOT_MAX * k, (vh - H) / 2)));
    const sets = [sides.left ? panelAt(mode, s, side, vh - foot) : null, sides.right ? panelAt(mode, s, vw - side - W, vh - foot) : null, null];
    const x0 = lone === 'left' ? inner(sets[0]!, true) : 0;
    const x1 = lone === 'left' ? vw : inner(sets[1]!, false);
    const boxes: [number, number, number, number][] = [[x0, 0, x1, vh]];
    if (corner) {
      const right = corner.x + corner.w / 2 > vw / 2;
      boxes.push(right ? [x0, 0, Math.min(x1, corner.x), vh] : [Math.max(x0, corner.x + corner.w), 0, x1, vh]);
      boxes.push([x0, corner.y + corner.h, x1, vh]);
    }
    for (const [a, b, c, d] of boxes) all.push({ pic: centred43(a, b, c, d, gap), foot, beside: true, sets, k });
  }
  if (sides.left && sides.right && !sides.middle) {
    const foot = besideFoot(vh - H, k);
    const sets = at(foot);
    const top = vh - foot - H;
    const xa = inner(sets[0]!, true) + gap;
    const xb = inner(sets[1]!, false) - gap;
    for (const [l, r] of [[true, true], [false, true], [true, false]]) {
      const x0 = l ? xa : 0;
      const x1 = r ? xb : vw;
      // the picture at the top, the room under it up to the panels' top first (topRoom)
      const y1 = l && r ? vh - gap : top - gap;
      const w = Math.max(0, Math.min(x1 - x0, ((y1 - gap) * 4) / 3));
      const ph = (w * 3) / 4;
      all.push({ pic: { x: x0 + (x1 - x0 - w) / 2, y: Math.floor(topRoom(top - ph, k)), w, h: ph }, foot, beside: true, sets, k });
    }
  }
  // (a fifth of a key at least from the corner keys too)
  const clear = corner ? { x: corner.x - gap, y: corner.y, w: corner.w + 2 * gap, h: corner.h + gap } : null;
  const ok = all.filter((p) => (!clear || apart(p.pic, clear)) && p.sets.every((set) => !set || (set.keys.every((r) => apart(r, p.pic)) && (!set.pad || apart(padRect(set.pad), p.pic)))));
  // the largest; within a hundredth of the same size, the first (above the panels)
  return (ok.length ? ok : all).reduce((a, b) => (b.pic.w > a.pic.w * 1.01 ? b : a));
}

/**
 * How much a key's size counts against the picture's where both cannot be had (a key's side to this power times the
 * picture's width, the largest wins): the keys their full size wherever the screen has the room, as small a step under
 * it as can be elsewhere. `drag`: the zones' two action keys alone.
 */
const KEYS_COUNT = { phone: 1.2, tablet: 1.5, drag: 0.5 };
/** The room between two players' panels, in pitches (three players: a little less): hands side by side need it. */
const APART = 2;
const APART_THREE = 1.25;

/** The pitches a touch screen may have (CSS pixels), the full size first, down to the least key's (7 mm). */
function pitches(pxPerMm: number): number[] {
  const out: number[] = [];
  const least = Math.round(KEY_MIN_MM * pxPerMm);
  for (let p = Math.round(KEY_PITCH_MM * pxPerMm); panelSizes(p).k >= least; p--) out.push(p);
  return out;
}

/**
 * Two or three players on one phone or tablet, held sideways (CSS pixels; `pxPerMm` of them in a millimetre): each
 * player's panel at the bottom, the outer ones half a key from the screen's sides, two pitches at least between two
 * panels, and the largest picture that no control is over. The keys have their full size (KEY_PITCH_MM), smaller
 * only where they and the picture cannot both have the room (KEYS_COUNT); the action keys go over the arrows where that
 * gives more of both (never over the stick: a thumb on it is in their way). Null where nothing fits (an upright
 * screen). (A phone's rounds have the zones instead: touchMode.)
 */
export function sharedPlan(sides: KeySides, mode: PanelMode, vw: number, vh: number, pxPerMm: number): PanelPlan | null {
  const n = [sides.left, sides.middle, sides.right].filter(Boolean).length;
  if (n < 2) return null;
  const weight = Math.min(vw, vh) < ZONE_MIN_SIDE ? KEYS_COUNT.phone : KEYS_COUNT.tablet;
  let best: PanelPlan | null = null;
  let most = 0;
  for (const stack of mode === 'keys' ? [false, true] : [false]) {
    let found: PanelPlan | null = null;
    let worth = 0;
    for (const p of pitches(pxPerMm)) {
      const s = panelSizes(p);
      const { w: W, h: H } = panelBox(mode, s, stack);
      const foot = tenth(FOOT_MIN * s.k);
      if ((vw - 2 * foot - n * W) / (n - 1) < (n === 3 ? APART_THREE : APART) * p || H + foot + GAP_MIN * s.k > vh) continue;
      const at = (x: number) => panelAt(mode, s, x, vh - foot, stack);
      const sets = [sides.left ? at(foot) : null, sides.right ? at(vw - foot - W) : null, sides.middle ? at(Math.round((vw - W) / 2)) : null];
      const pic = largestPicture(sets.flatMap(panelParts), vw, vh, s.k);
      const v = Math.pow(s.k, weight) * pic.w;
      if (v > worth) {
        worth = v;
        found = { pic, foot, beside: pic.y + pic.h > vh - foot - H, sets, k: s.k };
      }
    }
    if (found && worth > most) {
      best = found;
      most = worth;
    }
  }
  return best;
}

/** The largest 4:3 picture over none of these controls, a fifth of a key (of side `k`) from them at least: as near the
 * middle of the screen's width as they let it be, the room above it topRoom's. */
function largestPicture(parts: Rect[], vw: number, vh: number, k: number): Rect {
  const gap = GAP_MIN * k;
  const from = [0, ...new Set(parts.map((r) => r.x + r.w + gap))];
  const to = [vw, ...new Set(parts.map((r) => r.x - gap))];
  const feet = [vh, ...new Set(parts.map((r) => r.y))];
  let best: Rect = { x: vw / 2, y: 0, w: 0, h: 0 };
  for (const x0 of from) {
    for (const x1 of to) {
      for (const under of feet) {
        const w = Math.min(x1 - x0, ((under - 2 * gap) * 4) / 3);
        if (w <= best.w * 1.001) continue;
        const h = (w * 3) / 4;
        const pic = { x: Math.min(Math.max((vw - w) / 2, x0), x1 - w), y: Math.floor(under === vh ? (vh - h) / 2 : topRoom(under - h, k)), w, h };
        const room = { x: pic.x - gap, y: pic.y, w: w + 2 * gap, h: h + gap };
        if (parts.every((r) => apart(r, room))) best = pic;
      }
    }
  }
  return best;
}

/** A panel's controls: its keys and its stick's square (CSS pixels). */
function panelParts(set: Panel | null): Rect[] {
  return set ? [...set.keys, ...(set.pad ? [padRect(set.pad)] : [])] : [];
}

/** A stick's square (CSS pixels). */
function padRect(p: Placed): Rect {
  return { x: p.cx - p.s, y: p.cy - p.s, w: 2 * p.s, h: 2 * p.s };
}

/** The "Keys" layout of a round (panelPlan with the arrow keys): the picture, the foot, the keys by place. */
export interface KeysPlan {
  pic: Rect;
  foot: number;
  beside: boolean;
  keys: (KeyRect[] | null)[];
  k: number;
}
export function keysPlan(sides: KeySides, vw: number, vh: number, corner: Rect | null = null): KeysPlan {
  const p = panelPlan(sides, 'keys', vw, vh, corner);
  return { pic: p.pic, foot: p.foot, beside: p.beside, keys: p.sets.map((s) => s?.keys ?? null), k: p.k };
}

/** The "Keys" layout's panels (keysPlan) and a key's side. */
export function keysLayout(sides: KeySides, vw: number, vh: number, corner: Rect | null = null): { k: number; foot: number; keys: (KeyRect[] | null)[] } {
  const plan = keysPlan(sides, vw, vh, corner);
  return { k: plan.k, foot: plan.foot, keys: plan.keys };
}

/** Where a round's picture goes with the keys (CSS pixels): keysPlan's. */
export function pictureRect(sides: KeySides, vw: number, vh: number, corner: Rect | null = null): Rect {
  return keysPlan(sides, vw, vh, corner).pic;
}

/**
 * CSS pixels per millimetre on this screen, an estimate (Pong Wars' cssPxPerMm, copied unchanged): a host app's own
 * (window.HostPxPerMm); the car's edition 3.09; an iPad 132 per inch (an iPad mini 6, 744 x 1133, 163); an iPhone
 * 153 with three pixels to a CSS pixel, 163 with two; any other tall phone by its width (PHONE_WIDTH_MM), an older,
 * squarer one 160 (Android's dp); any other tablet 142 (Android's 8 to 13 inch ones are 134 to 160, most of them 137
 * to 149); null without touch.
 */
export interface ScreenFacts {
  hostPxPerMm?: number | (() => number);
  carEdition?: boolean;
  userAgent?: string;
  platform?: string;
  maxTouchPoints?: number;
  screenWidth?: number;
  screenHeight?: number;
  pixelRatio?: number;
  touch?: boolean;
}
/** Today's tall phones (1.9 to 2.4 times as high as wide) have screens of nearly one width, 65 to 73 mm, however many
 * CSS pixels their makers or owners give it (360 to 480): as wide as a 6.3-inch one, in millimetres. */
const PHONE_WIDTH_MM = 65.7;
export function cssPxPerMm(f: ScreenFacts): number | null {
  const host = typeof f.hostPxPerMm === 'function' ? f.hostPxPerMm() : f.hostPxPerMm;
  if (typeof host === 'number' && isFinite(host) && host > 0) return host;
  if (f.carEdition) return 3.09;
  const ua = String(f.userAgent || '');
  if (/iPad/.test(ua) || (f.platform === 'MacIntel' && (f.maxTouchPoints ?? 0) > 1)) {
    const short = Math.min(f.screenWidth || 0, f.screenHeight || 0);
    const long = Math.max(f.screenWidth || 0, f.screenHeight || 0);
    return (short === 744 && long === 1133 ? 163 : 132) / 25.4;
  }
  if (/iPhone|iPod/.test(ua)) return (!f.pixelRatio ? 160 : f.pixelRatio > 2.5 ? 153 : 163) / 25.4;
  if (f.touch) {
    const short = Math.min(f.screenWidth || 0, f.screenHeight || 0);
    const long = Math.max(f.screenWidth || 0, f.screenHeight || 0);
    if (short >= TABLET_SIDE) return 142 / 25.4;
    return short && long >= 1.9 * short && long <= 2.4 * short ? short / PHONE_WIDTH_MM : 160 / 25.4;
  }
  return null;
}
/** A touch screen whose shorter side is this long (CSS pixels) or longer is a tablet's, else a phone's. */
const TABLET_SIDE = 600;

/** The narrowest phone with arrow keys (millimetres): a 6.3-inch one's width less 4 %. */
const ARROWS_WIDTH_MM = 63;
/**
 * What this screen has room for (Pong Wars' arrowKeysFit): everything on a tablet, in a car and with a mouse; on a phone
 * no two panels side by side, and arrow keys only where they are as large as on a tall 6.3-inch one: as wide, and 1.9
 * times as high as wide at least (upright, the keys are under the picture).
 */
export function touchRoom(f: ScreenFacts = screenFacts()): TouchRoom {
  const perMm = cssPxPerMm(f);
  const short = Math.min(f.screenWidth || 0, f.screenHeight || 0);
  const long = Math.max(f.screenWidth || 0, f.screenHeight || 0);
  if (!perMm || !short || short >= TABLET_SIDE) return { arrows: true, panels: true };
  return { arrows: short / perMm >= ARROWS_WIDTH_MM && long >= 1.9 * short, panels: false };
}

/** The facts cssPxPerMm needs, from this browser. */
export function screenFacts(): ScreenFacts {
  const w = window as unknown as { HostPxPerMm?: number | (() => number) };
  return {
    hostPxPerMm: w.HostPxPerMm,
    carEdition: carScreen(),
    userAgent: navigator.userAgent,
    platform: navigator.platform,
    maxTouchPoints: navigator.maxTouchPoints || 0,
    screenWidth: screen.width,
    screenHeight: screen.height,
    pixelRatio: window.devicePixelRatio,
    touch: !finePointer(),
  };
}

/** A mouse or a trackpad is the main pointer (a laptop): no upright match. */
export function finePointer(): boolean {
  try {
    return matchMedia('(pointer: fine)').matches;
  } catch {
    return false;
  }
}

/**
 * One player upright on a phone or a tablet (CSS pixels, the layout's own frame: upright.ts), as Pong Wars has it
 * (Pong Wars' touchKeySizes, upright): the round's picture at the top, the whole width on a phone, and one panel
 * under it, in the middle (the action keys, then the arrows or the stick). The keys Pong Wars' size: the car's pitch
 * in millimetres (`pxPerMm`), as large as fits the width (its panel's padding and 8 px on either side included) and,
 * on a phone, the room under a picture of the whole width, never under 7 mm a key; a phone's stick no larger than
 * that room has. The room as Pong Wars': the picture as large as leaves half a key under the panel and a fifth of a
 * key above it and above the picture; the foot a third of what is left where that is half a key or more (at most a
 * key), the rest shared above the picture and between it and the panel.
 */
export function uprightPlan(mode: PanelMode, vw: number, vh: number, pxPerMm: number): PanelPlan {
  const small = Math.min(vw, vh) < ZONE_MIN_SIDE;
  const minKey = Math.round(KEY_MIN_MM * pxPerMm);
  const least = (s: PanelSizes) => (FOOT_MIN + 2 * GAP_MIN) * s.k;
  const full = Math.floor((vw * 3) / 4);
  const fits = (s: PanelSizes) => s.wide + s.g + s.clusterW + 2 * PANEL_PAD <= vw - 16 && (!small || s.clusterH + least(s) <= vh - full);
  let p = Math.round(KEY_PITCH_MM * pxPerMm);
  while (p > 1 && !fits(panelSizes(p)) && panelSizes(p - 1).k >= minKey) p--;
  let s = panelSizes(p);
  if (small) s = panelSizes(p, Math.max(s.clusterH, Math.min(s.stick, Math.floor(vh - full - least(s)))));
  const { w: W, h: H } = panelBox(mode, s);
  const k = s.k;
  const h = Math.max(0, Math.floor(Math.min((vw * 3) / 4, vh - H - FOOT_MIN * k - 2 * GAP_MIN * k)));
  const free = vh - h - H;
  const foot = footFor(free, k);
  const w = (h * 4) / 3;
  const panel = panelAt(mode, s, Math.round((vw - W) / 2), vh - foot);
  return { pic: { x: (vw - w) / 2, y: Math.floor(topRoom(free - foot, k)), w, h }, foot, beside: false, sets: [panel, null, null], k };
}

/**
 * The size of one corner key (CSS pixels), a key of the screen's and not of the players': 56 x 48 on a car's 1024 x
 * 640, in proportion to the short side elsewhere, from 52 x 45 to 77 x 66.
 */
export function cornerKeySize(vw: number, vh: number): { w: number; h: number } {
  const p = Math.max(54, Math.min(Math.round(0.0906 * Math.min(vw, vh)), 80));
  return { w: Math.round((56 * p) / 58), h: Math.round((48 * p) / 58) };
}

/**
 * The corner keys' block (CSS pixels): `n` keys flush in the top right corner, nothing around them; a column (the
 * very-corner key on top), or with `row` a row (the very-corner key in the corner, the pause key beside it).
 */
export function cornerRect(n: number, vw: number, vh: number, row = false): Rect {
  const { w, h } = cornerKeySize(vw, vh);
  const bw = row ? n * w : w;
  return { x: vw - bw, y: 0, w: bw, h: row ? h : n * h };
}

/**
 * Where a round's picture goes with the zones (CSS pixels): the whole screen's 4:3 picture, centred (undefined),
 * unless the corner keys would be over it: then the largest 4:3 picture beside them or under them.
 */
export function pictureBesideCorner(vw: number, vh: number, corner: Rect): Rect | undefined {
  const fw = Math.min(vw, (vh * 4) / 3);
  // (a fifth of a key at least from them)
  const gap = GAP_MIN * keyPitch(vw, vh).k;
  if (apart({ x: (vw - fw) / 2, y: (vh - (fw * 3) / 4) / 2, w: fw, h: (fw * 3) / 4 }, { x: corner.x - gap, y: corner.y, w: corner.w + 2 * gap, h: corner.h + gap })) return undefined;
  const beside = corner.x > 0 ? fit43(0, 0, corner.x - gap, vh, vw) : fit43(corner.w + gap, 0, vw, vh, vw);
  beside.y = (vh - beside.h) / 2;
  const under = fit43(0, corner.h + gap, vw, vh, vw);
  under.y = Math.max(corner.h + gap, (vh - under.h) / 2);
  return under.w > beside.w + 0.5 ? under : beside;
}

/** The largest 4:3 picture in the box from (x0, y0) to (x1, y1) (CSS pixels), at its top, as near the middle of a
 * screen `vw` wide as the box lets it be. */
function fit43(x0: number, y0: number, x1: number, y1: number, vw: number): Rect {
  const w = Math.max(0, Math.min(x1 - x0, ((y1 - y0) * 4) / 3));
  const x = Math.min(Math.max((vw - w) / 2, x0), x1 - w);
  return { x, y: y0, w, h: (w * 3) / 4 };
}

/**
 * The action keys' size (bomb, special; CSS pixels) in every layout: the keys' action key, the same in the three
 * games: 1.25 pitches less the gap between keys wide, a key high.
 */
export function actionSize(vw: number, vh: number): number {
  return keyPitch(vw, vh).wide;
}

/**
 * Drag anywhere (CSS pixels): the zones' action keys, the special (B) and the bomb key (A), the keys' own (`w` their
 * width, the keys' 1.25 keys by default, a key high). One player has them side by side in a row in the bottom left
 * corner, the special in the corner, the foot under them and as far from the side (besideFoot: half a key); two
 * players have them stacked, the special above the bomb key, in the middle of their half's outer edge; a lone side's
 * player (the car's driver or passenger, `sides`) has one player's row in their own bottom corner, in the one order
 * (the special on the left, the bomb key to its right) on either side. [left (or one player's), right].
 */
export function zonesPlan(vw: number, vh: number, players: 1 | 2, w?: number, sides?: KeySides, p = keyPitch(vw, vh).p): KeyRect[][] {
  const { k, g, wide } = panelSizes(p);
  const kw = w ?? wide;
  const key = (id: KeyId, x: number, y: number): KeyRect => ({ id, x, y, w: kw, h: k });
  if (players === 2 && sides && !sides.middle && sides.left !== sides.right) {
    const [row] = zonesPlan(vw, vh, 1, w, undefined, p);
    // (the passenger's: the same row moved to the bottom right corner, as far from the side)
    const x0 = Math.min(...row.map((r) => r.x));
    const x1 = Math.max(...row.map((r) => r.x + r.w));
    return [row, row.map((r) => ({ ...r, x: r.x + vw - x0 - x1 }))];
  }
  if (players === 2) {
    const edge = 6;
    return [0, 1].map((i) => {
      const x = i === 0 ? edge : vw - edge - kw;
      return [key('a', x, vh / 2 + g / 2), key('b', x, vh / 2 - g / 2 - k)];
    });
  }
  const foot = besideFoot(vh - k, k);
  const y = vh - foot - k;
  return [[key('a', foot + kw + g, y), key('b', foot, y)]];
}

/** The zones' action keys' width as the screen has it (CSS pixels): the keys' (actionSize). */
export function zonesButton(vw: number, vh: number): number {
  return actionSize(vw, vh);
}

/**
 * Drag anywhere: the round's picture and the action keys' width (CSS pixels). The keys are never over the picture, a
 * fifth of a key at least from it, nor are the corner keys (the controls never over the game area): the picture keeps
 * its whole size where it can move aside for them; else, on a phone, the action keys get narrower first, down to a
 * key's width (7 mm), and the picture gives the rest; on a tablet or a car's screen the picture gives the room. One
 * player's row of keys at the bottom left: the picture in the middle of the width between the bomb key and the
 * screen's right edge, or above the row where that is larger (topRoom). A lone side's row (the car's driver or
 * passenger): the picture as far from the row as the row is from the side, towards the far side, beside the corner
 * keys or under them. With `pxPerMm` (a phone or a tablet) the action keys have their full size, less where the
 * picture gains more than they lose (KEYS_COUNT.drag), always 1.25 keys wide. `p`: their pitch.
 */
export function zonesFit(vw: number, vh: number, players: 1 | 2, sides: KeySides, corner: Rect | null, pxPerMm: number | null = null): { pic: Rect; b: number; p: number } {
  if (pxPerMm) {
    let best: { pic: Rect; b: number; p: number } | null = null;
    let most = 0;
    for (const p of pitches(pxPerMm)) {
      const { k, wide } = panelSizes(p);
      if (players === 2 && p + k + 2 * GAP_MIN * k > vh) continue;
      const pic = zonesPicture(vw, vh, players, sides, corner, p, wide);
      const v = Math.pow(k, KEYS_COUNT.drag) * pic.w;
      if (v > most) {
        most = v;
        best = { pic, b: wide, p };
      }
    }
    if (best) return best;
  }
  const { p, k } = keyPitch(vw, vh);
  const fit = (b: number) => ({ pic: zonesPicture(vw, vh, players, sides, corner, p, b), b, p });
  const fw = Math.min(vw, (vh * 4) / 3);
  const b0 = zonesButton(vw, vh);
  let best = fit(b0);
  if (best.pic.w >= fw - 0.5 || Math.min(vw, vh) >= ZONE_MIN_SIDE) return best;
  // a phone: narrower action keys first, never under a key's width
  for (let b = b0 - 1; b >= k - 1e-6; b -= 1) {
    best = fit(b);
    if (best.pic.w >= fw - 0.5) return best;
  }
  return fit(Math.min(b0, k));
}

/** The round's picture beside or above the zones' action keys of this pitch `p` and width `b` (zonesFit). */
function zonesPicture(vw: number, vh: number, players: 1 | 2, sides: KeySides, corner: Rect | null, p: number, b: number): Rect {
  const { k } = panelSizes(p);
  const gap = GAP_MIN * k;
  const shown = setsShown(sides, players);
  const fw = Math.min(vw, (vh * 4) / 3);
  const lone = players === 2 && !sides.middle && sides.left !== sides.right;
  const keys = zonesPlan(vw, vh, players, b, sides, p).flatMap((set, i) => (shown[i] ? set : []));
  // (a lone side's row: as far from the picture as from the side)
  const space = !lone ? gap : sides.left ? Math.min(...keys.map((r) => r.x)) : vw - Math.max(...keys.map((r) => r.x + r.w));
  let left = 0;
  let right = 0;
  let keyEdge = 0;
  for (const r of keys) {
    if (r.x + r.w / 2 < vw / 2) {
      left = Math.max(left, r.x + r.w + space);
      keyEdge = Math.max(keyEdge, r.x + r.w);
    } else right = Math.max(right, vw - r.x + space);
  }
  const place = (left: number, right: number, y0: number) => {
    const w = Math.max(0, Math.min(vw - left - right, fw, ((vh - y0) * 4) / 3));
    const mid = players === 1 ? keyEdge + (vw - keyEdge - w) / 2 : (vw - w) / 2;
    let x = lone ? (sides.left ? left : vw - right - w) : Math.min(Math.max(mid, left), vw - right - w);
    // (pushed against the keys: a whole pixel away from them where the other side has the room, so that the
    // screen's rounding never takes the picture nearer than a fifth of a key)
    if (x === vw - right - w && Math.floor(x) >= left) x = Math.floor(x);
    else if (x === left && Math.ceil(x) + w <= vw - right) x = Math.ceil(x);
    const h = (w * 3) / 4;
    return { x, y: y0 > 0 ? y0 : (vh - h) / 2, w, h };
  };
  let beside = place(left, right, 0);
  if (corner) {
    const r = corner.x + corner.w / 2 > vw / 2;
    beside = place(r ? left : Math.max(left, corner.x + corner.w + gap), r ? Math.max(right, vw - corner.x + gap) : right, 0);
    // a lone side's: under the corner keys where that is larger
    if (lone) {
      const under = place(left, right, corner.y + corner.h + gap);
      if (under.w > beside.w * 1.01) beside = under;
    }
  }
  // one player's row of keys in a bottom corner: the picture above it where that makes it larger (a 4:3 tablet),
  // at the top of the room above the keys and under the corner keys (topRoom)
  if (players !== 1 && !(keys.length === 2 && keys[0].y === keys[1].y)) return beside;
  const top = corner ? corner.y + corner.h + gap : 0;
  const keyTop = Math.min(...keys.map((r) => r.y));
  const h = Math.max(0, Math.floor(Math.min(keyTop - gap - top, (fw * 3) / 4)));
  if (h <= beside.h * 1.01) return beside;
  const aw = (h * 4) / 3;
  return { x: (vw - aw) / 2, y: Math.floor(top + topRoom(keyTop - top - h, k)), w: aw, h };
}

/** Which sets are in use (left or whole, right): one player's whole set, or each side's own. */
function setsShown(sides: KeySides, players: 1 | 2): boolean[] {
  const two = players === 2;
  return [!two || sides.left || !!sides.middle, two && sides.right];
}

/** The rectangles of a plan's controls (CSS pixels): its keys and sticks. */
function panelRects(plan: PanelPlan): Rect[] {
  return plan.sets.flatMap(panelParts);
}

/**
 * Where the corner keys go in a round (CSS pixels; `row`: side by side): flush in the top right corner, a column,
 * unless the column would cost what the round needs and a row would not. Measured, not by the screen's name: a row
 * where its picture is larger than the column's, or as large but higher (the column pushed it down), or as large and
 * the column runs into a player's controls (keys, stick or action keys) or makes them smaller.
 */
export function cornerPlace(sides: KeySides, mode: TouchMode, players: 1 | 2, n: number, vw: number, vh: number): Rect & { row: boolean } {
  const col = cornerRect(n, vw, vh);
  if (n < 2) return { ...col, row: false };
  const row = cornerRect(n, vw, vh, true);
  const cost = (c: Rect) => {
    let pic: Rect;
    let controls: Rect[];
    if (mode === 'zones') {
      const zf = zonesFit(vw, vh, players, sides, c);
      pic = zf.pic;
      controls = zonesPlan(vw, vh, players, zf.b, sides).flatMap((set, i) => (setsShown(sides, players)[i] ? set : []));
    } else {
      const plan = panelPlan(sides, mode, vw, vh, c);
      pic = plan.pic;
      controls = panelRects(plan);
    }
    return { pic, hit: controls.some((r) => !apart(r, c)), size: controls.reduce((s, r) => s + r.w, 0) };
  };
  const a = cost(col);
  const b = cost(row);
  const larger = b.pic.w > a.pic.w + 0.5;
  const asLarge = b.pic.w >= a.pic.w - 0.5;
  const useRow = larger || (asLarge && (b.pic.y < a.pic.y - 0.5 || (a.hit && !b.hit) || b.size > a.size + 0.5));
  return { ...(useRow ? row : col), row: useRow };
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

/**
 * Boom Buds' one key family, flat (Material Design 3): every on-screen key, the corner keys included, has this face,
 * edge and ink, and no shadow of any kind (no box-shadow, no text-shadow, no drop-shadow on a glyph); pressed, a
 * state layer of the ink at 10 % over the face, the key does not move; hovered with a mouse, 8 %. A key's corner is
 * 0.14 of its side (7 px for a 48 px key).
 */
const KEY_FACE = 'rgba(255,255,255,0.16)';
const KEY_EDGE_LINE = '2px solid rgba(255,255,255,0.5)';
const KEY_INK = '#fff';
const KEY_PRESS = 'rgba(255,255,255,0.1)';
const KEY_HOVER = 'rgba(255,255,255,0.08)';
/** the state layer of a pressed key or button (a background image over its face) */
const PRESS_LAYER = `linear-gradient(${KEY_PRESS}, ${KEY_PRESS})`;
/** a key's corner radius for a key of side `k` (CSS pixels) */
const keyRadius = (k: number) => Math.round(k * 0.14);
const KEY_CSS = `position:absolute;box-sizing:border-box;background-color:${KEY_FACE};border-radius:7px;border:${KEY_EDGE_LINE};color:${KEY_INK};display:flex;flex-direction:column;align-items:center;justify-content:center;font-family:system-ui,sans-serif;font-weight:bold;line-height:1;user-select:none;pointer-events:none;`;
/**
 * A key up, and held: Material Design 3's pressed state, a state layer in the content's colour (the white glyph) at
 * 10 % over the key; the key does not move and keeps its size and border (no vibration needed: a car's screen cannot).
 */
const KEY_UP = { backgroundImage: 'none' };
const KEY_DOWN = { backgroundImage: PRESS_LAYER };
const ARROW_TURN: Partial<Record<KeyId, number>> = { up: 0, right: 90, down: 180, left: 270 };
/**
 * The corner keys (the pause key, and in the very corner a host app's key or full screen): a small block of the game's
 * own keys, not a plate of another app's. The keys' face, their ink at 85 % for thin line icons of 20 x 20; flush in
 * the top right corner, no outline toward the game and no shadow (nothing under a host's key that is on); the block's
 * one inner corner rounded as a key's (the key marked `inner`); between two keys a 1 px line of the ink at a quarter,
 * 12 px in from the ends. A column (the very-corner key on top), or a row (the very-corner key in the corner, the
 * pause key beside it) where a column would cost the picture or the controls room (cornerPlace). Fixed on the page,
 * above the menus and the pause menu: in a car's round both keys (its pause menu included), on the main screen the
 * very-corner key alone. The tokens are on :root (--ck-*) for a host's own keys to copy. The board's pause hint (an
 * iPhone's or iPad's home-screen web app: a tap on the picture pauses): the pause glyph on a translucent key of the
 * game's ink, in the middle of the picture as each match starts, gone within 2 s.
 */
const CORNER_CSS =
  `:root{--ck-face:${KEY_FACE};--ck-ink:rgba(255,255,255,0.85);--ck-radius:7px;--ck-press:${KEY_PRESS};}` +
  '#corner-keys{position:fixed;z-index:30;display:none;flex-direction:column;pointer-events:auto;touch-action:none;}' +
  '#corner-keys[data-dir="row"]{flex-direction:row-reverse;}' +
  '#corner-keys>div{position:relative;flex:none;box-sizing:border-box;display:flex;align-items:center;justify-content:center;background-color:var(--ck-face);color:var(--ck-ink);border:0;border-radius:0;outline:0;user-select:none;-webkit-user-select:none;-webkit-tap-highlight-color:transparent;cursor:pointer;}' +
  '#corner-keys>div.inner{border-bottom-left-radius:var(--ck-radius);}' +
  '#corner-keys>div.held{background-image:linear-gradient(var(--ck-press),var(--ck-press));}' +
  `@media (hover:hover){#corner-keys>div:hover{background-image:linear-gradient(${KEY_HOVER},${KEY_HOVER});}#corner-keys>div.held{background-image:linear-gradient(var(--ck-press),var(--ck-press));}}` +
  '#corner-keys>div.long{background-image:linear-gradient(rgba(255,80,60,0.45),rgba(255,80,60,0.45));}' +
  // the line between the two keys, on the pause key's side next to the very-corner key
  '#corner-keys>div.split::before{content:"";position:absolute;background:rgba(255,255,255,0.25);}' +
  '#corner-keys[data-dir="column"]>div.split::before{top:0;left:12px;right:12px;height:1px;}' +
  '#corner-keys[data-dir="row"]>div.split::before{top:12px;bottom:12px;right:0;width:1px;}' +
  '#corner-keys svg{width:20px;height:20px;pointer-events:none;}' +
  '#board-hint{position:absolute;display:none;width:72px;height:72px;margin:-36px 0 0 -36px;border-radius:14px;align-items:center;justify-content:center;background:rgba(18,6,29,0.5);color:rgba(255,244,220,0.9);pointer-events:none;}' +
  '#board-hint.show{display:flex;animation:bb-board-hint 2s ease-in forwards;}' +
  '#board-hint svg{display:block;width:40px;height:40px;}' +
  '@keyframes bb-board-hint{0%,55%{opacity:1;}100%{opacity:0;}}';
/** The pause key's icon (the keyboard's Esc: the pause menu; held, it quits the round): two bars. */
const PAUSE_ICON = '<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M7.25 5v10M12.75 5v10"/></svg>';
const FULLSCREEN_ICON = '<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 7.5v-4h4M12.5 3.5h4v4M16.5 12.5v4h-4M7.5 16.5h-4v-4"/></svg>';
const EXIT_FULLSCREEN_ICON = '<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M7.5 3.5v4h-4M16.5 7.5h-4v-4M12.5 16.5v-4h4M3.5 12.5h4v4"/></svg>';

/** the bomb key's icon (a bomb with its fuse lit) and the special's (a lightning bolt): no letters on the keys */
const KEY_ICONS: Partial<Record<KeyId, string>> = {
  a: '<svg viewBox="0 0 24 24" style="width:60%;height:60%"><circle cx="10" cy="14.5" r="7.5" fill="currentColor"/><path d="M14.5 8.5l2.5-2.5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" fill="none"/><path d="M17 6c1-1.6 2.6-1.8 3.6-1" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" fill="none"/><path d="M20.5 1.5v2M22.6 3.4h-2M19 2.2l.9 1" stroke="#ffd23f" stroke-width="1.4" stroke-linecap="round"/><circle cx="7.4" cy="12" r="1.7" fill="#000" opacity="0.35"/></svg>',
  b: '<svg viewBox="0 0 24 24" style="width:56%;height:56%"><path d="M13.5 1.5L4 13.5h6.5L9 22.5l10-13h-6.8z" fill="currentColor" stroke-linejoin="round"/></svg>',
};

/**
 * The action keys' faces: the special blue and the bomb red, as the round buttons were, in every layout; the arrow
 * keys the keys' own face.
 */
const ACTION_FACE: Partial<Record<KeyId, string>> = { a: 'rgba(255,80,60,0.35)', b: 'rgba(60,140,255,0.35)' };
const ACTION_NAME: Partial<Record<KeyId, string>> = { a: 'Bomb', b: 'Special' };

/** One player's controls: their keys (the action keys always, the arrows with the keys), their stick or their zone. */
class Unit {
  readonly pad: HTMLDivElement;
  readonly knob: HTMLDivElement;
  /** the player's zone in the "drag anywhere" layout (hidden in the other) */
  readonly zone: HTMLDivElement;
  readonly hint: HTMLDivElement;
  readonly zs = new ZoneStick();
  zoneOn = false;
  /** the fixed stick is in use */
  padOn = false;
  /** the player's keys: the area around them takes their presses */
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

  constructor(root: HTMLElement, el: (css: string) => HTMLDivElement) {
    this.zone = el('position:absolute;display:none;pointer-events:auto;');
    // (no text shadow: the hint's words are on a flat dark backing of their own, legible over any arena)
    this.hint = el('position:absolute;left:0;right:0;top:50%;transform:translateY(-50%);text-align:center;color:#fff;font:600 18px/1.5 system-ui;opacity:0;transition:opacity 0.6s;pointer-events:none;');
    this.zone.appendChild(this.hint);
    this.pad = el('position:absolute;box-sizing:border-box;border-radius:50%;background:rgba(255,255,255,0.10);border:2px solid rgba(255,255,255,0.25);pointer-events:auto;');
    this.knob = document.createElement('div');
    this.knob.style.cssText = 'position:absolute;border-radius:50%;background:rgba(255,255,255,0.35);pointer-events:none;';
    this.pad.appendChild(this.knob);
    this.keysEl = el('position:absolute;display:none;pointer-events:auto;');
    // (the action keys' icons, the bomb and the lightning bolt, not letters)
    for (const id of ['up', 'left', 'down', 'right', 'a', 'b'] as KeyId[]) {
      const key = el(KEY_CSS);
      Object.assign(key.style, KEY_UP);
      const turn = ARROW_TURN[id];
      key.innerHTML = turn !== undefined
        ? `<svg viewBox="0 0 10 10" style="width:42%;height:42%;transform:rotate(${turn}deg)"><path d="M5 1.5L9 8H1z" fill="currentColor"/></svg>`
        : KEY_ICONS[id]!;
      const face = ACTION_FACE[id];
      if (face) {
        key.style.backgroundColor = face;
        key.setAttribute('role', 'button');
        key.setAttribute('aria-label', ACTION_NAME[id]!);
      }
      key.setAttribute('data-key', id);
      this.keyEls.set(id, key);
      this.keysEl.appendChild(key);
    }
    // the zone under everything else: the keys and the stick take their own presses
    root.prepend(this.zone);
    root.append(this.keysEl);
    root.append(this.pad);
    // (positions in the layout's own frame: it may be turned, upright.ts)
    this.pad.addEventListener('pointerdown', (e) => {
      if (this.zoneOn) return;
      e.preventDefault();
      this.pointer = e.pointerId;
      this.pad.setPointerCapture(e.pointerId);
      this.move(...toLayout(e.clientX, e.clientY));
    });
    this.pad.addEventListener('pointermove', (e) => {
      if (e.pointerId === this.pointer) this.move(...toLayout(e.clientX, e.clientY));
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId !== this.pointer) return;
      this.pointer = -1;
      this.dirBits = 0;
      this.knob.style.transform = 'translate(0px, 0px)';
    };
    this.pad.addEventListener('pointerup', end);
    this.pad.addEventListener('pointercancel', end);
    this.zone.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.zone.setPointerCapture(e.pointerId);
      const [x, y] = toLayout(e.clientX, e.clientY);
      this.zs.down(e.pointerId, x, y);
      this.drawZoneStick();
    });
    this.zone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.zs.stick) return;
      const [x, y] = toLayout(e.clientX, e.clientY);
      this.zs.move(e.pointerId, x, y);
      this.drawZoneStick();
    });
    const zoneEnd = (e: PointerEvent) => {
      this.zs.up(e.pointerId);
      this.drawZoneStick();
    };
    this.zone.addEventListener('pointerup', zoneEnd);
    this.zone.addEventListener('pointercancel', zoneEnd);
    this.keysEl.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.keysEl.setPointerCapture(e.pointerId);
      const [x, y] = toLayout(e.clientX, e.clientY);
      if (this.kp.down(e.pointerId, x, y)) navigator.vibrate?.(8);
      this.drawKeys();
    });
    this.keysEl.addEventListener('pointermove', (e) => {
      const [x, y] = toLayout(e.clientX, e.clientY);
      this.kp.move(e.pointerId, x, y);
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
    const b = this.keysOn ? this.kp.bits() : 0;
    return b | (this.zoneOn ? this.zs.bits() : this.padOn ? this.dirBits : 0);
  }

  reset(): void {
    this.dirBits = 0;
    this.pointer = -1;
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
    // (in the middle of the pad, inside its 2 px edge: the pad is box-sizing border-box)
    Object.assign(this.knob.style, { left: `${r - 2 - kr / 2}px`, top: `${r - 2 - kr / 2}px`, width: `${kr}px`, height: `${kr}px` });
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

  /** The player's panel (its keys, and its stick), or none; `opacity` theirs (over a menu's picture: faded). */
  setPanel(set: Panel | null, k: number, opacity = '1'): void {
    this.setKeys(set ? set.keys : null, k, opacity);
    const on = !!set?.pad;
    if (on !== this.padOn) {
      this.pointer = -1;
      this.dirBits = 0;
      this.knob.style.transform = 'translate(0px, 0px)';
      this.padOn = on;
    }
    if (set?.pad) this.placePad(set.pad.cx, set.pad.cy, set.pad.s, opacity);
    this.apply();
  }

  /** No fixed stick (the zones). */
  noPad(): void {
    this.padOn = false;
    this.apply();
  }

  /** Switch the keys (in the layout's own coordinates) on or off, each time with a clean slate. */
  setKeys(keys: KeyRect[] | null, k: number, opacity = '1'): void {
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
      Object.assign(this.keysEl.style, { left: `${x0}px`, top: `${y0}px`, width: `${x1 - x0}px`, height: `${y1 - y0}px`, opacity });
      // (the keys of the layout: the action keys alone with the stick or the zones, the others hidden)
      for (const [id, key] of this.keyEls) key.style.display = keys.some((r) => r.id === id) ? 'flex' : 'none';
      for (const r of keys) {
        const key = this.keyEls.get(r.id)!;
        Object.assign(key.style, { left: `${r.x - x0}px`, top: `${r.y - y0}px`, width: `${r.w}px`, height: `${r.h}px`, borderRadius: `${keyRadius(k)}px`, fontSize: `${Math.round(k * 0.42)}px` });
      }
    }
    this.apply();
  }

  /** Show the elements of the layout in use, and nothing else. */
  private apply(): void {
    const s = this.shown;
    this.pad.style.display = s && this.padOn && !this.zoneOn ? 'block' : 'none';
    this.zone.style.display = s && this.zoneOn ? 'block' : 'none';
    this.keysEl.style.display = s && this.keysOn ? 'block' : 'none';
    // (the drag-anywhere stick shows itself while a finger steers)
    if (s && this.zoneOn) this.drawZoneStick();
  }

  show(on: boolean): void {
    this.shown = on;
    this.apply();
  }
}

/** The layout this screen plays rounds with (the Controls menu draws it), as of the last layout: a player who has it
 * alone, and those who share it. */
let roundMode: TouchMode = 'buttons';
let sharedMode: TouchMode = 'buttons';
export function touchModeInRounds(shared = false): TouchMode {
  return shared ? sharedMode : roundMode;
}

/**
 * A middle cluster fits between the left and right ones on a screen this size (CSS pixels), their keys and the
 * margins around them that take presses apart: not on an upright car screen, nor on a phone (touchRoom: its players
 * have no panels). A tablet (`pxPerMm`) is held sideways by several players, however it is held now.
 */
export function middleFits(vw: number, vh: number, pxPerMm: number | null = null): boolean {
  if (pxPerMm) {
    const s = panelSizes(pitches(pxPerMm).pop()!);
    return 3 * panelBox('keys', s).w + 2 * APART_THREE * s.p + 2 * FOOT_MIN * s.k <= Math.max(vw, vh);
  }
  const { k } = keyPitch(vw, vh);
  const { w } = clusterSize(vw, vh);
  return Math.round((vw - w) / 2) - (aboveRoom(vw, vh).foot + w) >= 0.6 * k;
}
let roundMiddle = true;
/** "Touch, middle" fits on this screen, as of the last layout. */
export function touchMiddleFits(): boolean {
  return roundMiddle;
}

/** The car edition (window.CarEdition, set by the car's app before the game starts): its screen stands upright in
 * front of both players, its top right corner is free in every layout. */
export function carScreen(): boolean {
  try {
    return !!(window as unknown as { CarEdition?: unknown }).CarEdition;
  } catch {
    return false;
  }
}

/** An iPhone's or iPad's home-screen web app (no browser around it, so no Back). */
export function homeScreenApp(): boolean {
  try {
    return (navigator as Navigator & { standalone?: boolean }).standalone === true;
  } catch {
    return false;
  }
}

/** A tap on the board (an iPhone's or iPad's home-screen web app): shorter than this (ms) and moving less (CSS px). */
export const BOARD_TAP_MS = 300;
export const BOARD_TAP_MOVE = 10;

/**
 * The drag-anywhere zones' pause surface in an iPhone's or iPad's home-screen web app (CSS pixels): the round's
 * timer, at the right end of the bar above the arena (the picture's 640 x 480: from x 514, the score lines' end,
 * to its right edge, from its top to y 44, the bar's foot), where nobody steers.
 */
export function timerRect(game: Rect): Rect {
  const x = game.x + (game.w * 514) / 640;
  return { x, y: game.y, w: game.x + game.w - x, h: (game.h * 44) / 480 };
}

/** Where a menu screen's corner key goes: the main screen, or another menu screen (null: no menu screen is up). */
export type MenuCorner = 'home' | 'other' | null;

export class TouchControls {
  readonly root: HTMLDivElement;
  private units: Unit[];
  /** 1: one player (stick left, buttons right); 2: one player per side bar */
  private players: 1 | 2 = 1;
  /** the panels in use: "Touch controls" the left one, "Touch, left side" the left one and "right side" the right one in the car (on a phone or a tablet a lone side is "Touch controls": one player, upright in a match) */
  private sides: KeySides = { left: true, right: false };
  /** the touch players changed (the picture of a round goes where their keys are not) */
  onChange: (() => void) | null = null;
  visible = false;
  /** Settings.touchLayout: TOUCH_LAYOUT_AUTO (keys on large screens, buttons on phones), _BUTTONS, _ZONES or _KEYS */
  pref = TOUCH_LAYOUT_AUTO;
  /** this is a touch screen (the main screen's full-screen key is for touch screens; a host's key is always there) */
  touchScreen: () => boolean = () => false;
  /** a round is being played (and no pause menu is open): the only time the zones are used */
  private inRound = false;
  /** the zones were shown once on this page: their hint is not shown again */
  private hinted = false;
  /** two players or more share this screen's touch controls */
  private get shared(): boolean {
    return [this.sides.left, this.sides.middle, this.sides.right].filter(Boolean).length > 1;
  }
  private hintTimer = 0;
  /** the corner keys (CORNER_CSS): their block, the key in the very corner and what it is (a host app's key, full
   * screen, or none), and the pause key */
  private corner: HTMLDivElement;
  private extraBtn: HTMLDivElement;
  private extra: 'host' | 'fullscreen' | null = null;
  /** the host whose attach threw: its key stays the game's own */
  private hostRefused: HostCornerKey | null = null;
  private extraDown = false;
  /** full screen as the press began (a page's first touch asks for full screen too: the tap must not undo it) */
  private extraWasFull = false;
  private menuBtn: HTMLDivElement;
  /** a round is laid out (its pause menu included) */
  private cornerOn = false;
  /** the menu screen up, for its corner key */
  private menuCorner: MenuCorner = null;
  /** where the round's corner keys are, as of the last layout (null: none in this round) */
  private cornerNow: (Rect & { row: boolean }) | null = null;
  /** the round being played is this device's own (no network game, no demo): the host's key pauses it first */
  private localRound = false;
  /** the pause key (the keyboard's Esc: the pause menu): `long` when it was held for LONG_PRESS_MS (quits a round, like Ctrl-Q) */
  onMenu: ((long: boolean) => void) | null = null;
  private menuDownAt = 0;
  private menuTimer = 0;
  /** the pause key was held (the match quits): the finger's lift and its click reach nothing */
  private swallowLift = false;
  private last: { vw: number; vh: number; game: { x: number; y: number; w: number; h: number } } | null = null;
  /** the pause menu's own key for the very-corner key (pauseScreenKey), its icon and its name */
  private screenBtn: HTMLButtonElement | null = null;
  private screenIcon: HTMLSpanElement | null = null;
  private screenLabel: HTMLSpanElement | null = null;
  /** our own exit from full screen (not the browser's Back), and a match's full screen the browser left */
  private leavingFullscreen = false;
  private fullscreenOnResume = false;
  /** a match is on (from its start to its end, rounds and the screens between them) */
  private inMatch = false;
  /** the board's pause hint is due at the match's first round */
  private boardHintDue = false;
  private boardHint: HTMLDivElement;
  /** the finger that may be a tap on the board (BOARD_TAP_*) */
  private boardTap: { id: number; x: number; y: number; at: number } | null = null;

  constructor(parent: HTMLElement) {
    const root = document.createElement('div');
    // (top/right/bottom/left, not inset: Chromium 83, the car's WebView, has no inset)
    root.style.cssText = 'position:fixed;top:0;right:0;bottom:0;left:0;pointer-events:none;z-index:10;display:none;touch-action:none;';
    this.root = root;
    const el = (css: string) => {
      const d = document.createElement('div');
      d.style.cssText = css;
      return d;
    };
    // the left (or whole) set, the right one, the middle one (keys only)
    this.units = [new Unit(root, el), new Unit(root, el), new Unit(root, el)];
    if (!document.getElementById('corner-keys-css')) {
      const style = document.createElement('style');
      style.id = 'corner-keys-css';
      style.textContent = CORNER_CSS;
      document.head.appendChild(style);
    }
    this.boardHint = document.createElement('div');
    this.boardHint.id = 'board-hint';
    this.boardHint.setAttribute('aria-hidden', 'true');
    this.boardHint.innerHTML = PAUSE_ICON;
    root.append(this.boardHint);
    this.corner = document.createElement('div');
    this.corner.id = 'corner-keys';
    const key = (which: string) => {
      const d = document.createElement('div');
      d.setAttribute('data-corner', which);
      d.setAttribute('role', 'button');
      this.corner.appendChild(d);
      return d;
    };
    this.extraBtn = key('extra');
    this.menuBtn = key('pause');
    this.menuBtn.innerHTML = PAUSE_ICON;
    this.menuBtn.setAttribute('aria-label', 'Pause');
    parent.appendChild(root);
    // (outside the controls' layer: the main screen has its key while the controls are hidden)
    parent.appendChild(this.corner);
    // the game shows the host's key itself wherever a player needs it (car-shim.js adds none of its own)
    (window as unknown as { GamePlacesHostKey?: boolean }).GamePlacesHostKey = true;
    this.menuBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.menuBtn.setPointerCapture(e.pointerId);
      this.menuDownAt = performance.now();
      this.menuBtn.classList.add('held');
      clearTimeout(this.menuTimer);
      this.menuTimer = window.setTimeout(() => {
        if (!this.menuDownAt) return;
        this.menuDownAt = 0;
        this.menuBtn.classList.remove('held');
        this.menuBtn.classList.add('long');
        navigator.vibrate?.(30);
        // the match ends and the menus come up under the finger: its lift is no tap on them (the car's corner
        // keys are over Local Game's Start)
        this.swallowLift = true;
        this.onMenu?.(true);
      }, LONG_PRESS_MS);
    });
    const swallow = (e: Event) => {
      if (!this.swallowLift) return;
      e.stopPropagation();
      if (e.cancelable) e.preventDefault();
      if (e.type === 'pointerup' || e.type === 'pointercancel') window.setTimeout(() => (this.swallowLift = false), 500);
    };
    for (const type of ['pointerup', 'pointercancel', 'mouseup', 'click']) window.addEventListener(type, swallow, true);
    const menuUp = () => {
      clearTimeout(this.menuTimer);
      this.menuBtn.classList.remove('held', 'long');
      if (!this.menuDownAt) return;
      this.menuDownAt = 0;
      this.onMenu?.(false);
    };
    this.menuBtn.addEventListener('pointerup', menuUp);
    this.menuBtn.addEventListener('pointercancel', menuUp);
    this.extraBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.extraBtn.setPointerCapture(e.pointerId);
      this.extraBtn.classList.add('held');
      this.extraDown = true;
      this.extraWasFull = isFullscreen();
    });
    // a tap: lifted on the key (full screen needs the lift: the browser takes it as the user's gesture)
    this.extraBtn.addEventListener('pointerup', (e) => {
      this.extraBtn.classList.remove('held');
      if (!this.extraDown) return;
      this.extraDown = false;
      const r = this.extraBtn.getBoundingClientRect();
      if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) this.extraTap(this.extraWasFull);
    });
    this.extraBtn.addEventListener('pointercancel', () => {
      this.extraBtn.classList.remove('held');
      this.extraDown = false;
    });
    // (a key press on the corner keys never reaches them: they are not focusable)
    const fullscreenChange = () => this.onFullscreenChange();
    document.addEventListener('fullscreenchange', fullscreenChange);
    document.addEventListener('webkitfullscreenchange', fullscreenChange);
    // a host's script may run after the game's
    window.addEventListener('load', () => this.layoutCorner());
    // a tap on the board pauses in an iPhone's or iPad's home-screen web app (boardTapPauses)
    // in a round every finger plays, but for one on a button: none of them is the browser's, to zoom the page with
    refuseZoom((on) => this.visible && this.inRound && !(on instanceof Element && on.closest('button,a,input,select,textarea,[role=button]')));
    window.addEventListener('pointerdown', (e) => this.boardDown(e), true);
    document.addEventListener('pointermove', (e) => this.boardMove(e), true);
    document.addEventListener('pointerup', (e) => this.boardUp(e), true);
    document.addEventListener('pointercancel', (e) => {
      if (this.boardTap && e.pointerId === this.boardTap.id) this.boardTap = null;
    }, true);
    this.refreshExtra();
    this.units[1].show(false);
    this.units[2].show(false);
  }

  /** IN_* bits of the on-screen controls: the whole set (one player) or one side bar (two players). */
  bits(side: TouchSide = 'both'): number {
    // the middle panel (with the zones, a middle player has the whole zone)
    if (side === 'middle') return this.mode === 'zones' ? this.units[0].bits() : this.units[2].bits();
    // (one player: the left panel, upright too; a lone middle player reads the middle one, above)
    if (this.players === 1) return this.units[0].bits();
    return side === 'right' ? this.units[1].bits() : side === 'left' ? this.units[0].bits() : this.units[0].bits() | this.units[1].bits();
  }

  /** The sides of this device's touch players ('both': "Touch controls", the whole set; none: KEY 0's). */
  setSides(sides: readonly TouchSide[]): void {
    // one player on a phone or a tablet plays with both thumbs, whichever side was picked; the car's screen keeps a
    // side (the driver's or the passenger's seat)
    const car = carScreen();
    if (!car && sides.length === 1 && (sides[0] === 'left' || sides[0] === 'right')) sides = ['both'];
    const n = sides.some((s) => s === 'left' || s === 'right') ? 2 : 1;
    const keys: KeySides = { left: !sides.length || sides.some((s) => s === 'both' || s === 'left'), middle: sides.includes('middle'), right: sides.includes('right') };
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

  /**
   * Where a round's picture goes on this screen: away from the keys, the stick and the buttons (the zones: the whole
   * screen's), and never under the corner keys; undefined: the whole screen's.
   */
  pictureBox(vw: number, vh: number): Rect | undefined {
    if (!this.visible) return undefined;
    const corner = this.cornerBox(vw, vh);
    const mode = this.modeIn(vw, vh, true);
    if (mode === 'zones') return zonesFit(vw, vh, this.players, this.sides, corner, this.handPxPerMm()).pic;
    return this.plan(mode, vw, vh, corner).pic;
  }

  /**
   * One player plays this match upright (upright.ts): one touch player, with the keys or the stick, on a phone or a
   * tablet (not the car's screen, not with a mouse), from the match's start to its end.
   */
  uprightWanted(): boolean {
    if (!this.visible || !this.inMatch || this.players !== 1 || carScreen() || finePointer()) return false;
    const { w, h } = windowSize();
    return this.modeIn(w, h, true) !== 'zones';
  }

  /** The layout on a screen this size, in a round or not (touchMode), for as many players as share it now. */
  private modeIn(vw: number, vh: number, inRound: boolean): TouchMode {
    return touchMode(this.pref, vw, vh, inRound, this.shared, touchRoom());
  }

  /** CSS pixels in a millimetre of a phone or a tablet in a match, whose keys are measured by it (panelPlan, zonesFit);
   * null in the menus, on the car's screen and with a mouse, which have the keys of the screen's size (keyPitch). */
  private handPxPerMm(): number | null {
    return this.inMatch && !carScreen() ? cssPxPerMm(screenFacts()) : null;
  }

  /** The panels' layout: one player upright (uprightPlan, in the player's place: the left one, or the middle), else
   * panelPlan. */
  private plan(mode: PanelMode, vw: number, vh: number, corner: Rect | null): PanelPlan {
    // (the 1997 menus on a device held upright, after a match for two or three: one panel works them, where theirs
    // would be over each other)
    const sides = !this.inMatch && this.players === 2 && vh > vw ? { left: true, right: false } : this.sides;
    if (!uprightOn() || this.players !== 1) return panelPlan(sides, mode, vw, vh, corner, this.handPxPerMm());
    const plan = uprightPlan(mode, vw, vh, cssPxPerMm(screenFacts()) ?? 160 / 25.4);
    if (this.sides.middle && !this.sides.left) plan.sets = [null, null, plan.sets[0]];
    return plan;
  }

  /** A round is laid out (its pause menu included) or not (the menus, the screens between rounds). */
  setCorner(on: boolean): void {
    this.cornerOn = on;
  }

  /** The menu screen that is up (its corner key: the main screen's, or a host's key on the others), or none. */
  setMenuCorner(screen: MenuCorner): void {
    if (screen === this.menuCorner) return;
    this.menuCorner = screen;
    this.layoutCorner();
  }

  /**
   * A match starts or ends (its rounds and the screens between them): an iPhone's or iPad's home-screen web app shows
   * the board's pause hint as its first round starts.
   */
  setMatch(on: boolean): void {
    this.inMatch = on;
    this.boardHintDue = on;
    if (!on) this.fullscreenOnResume = false;
  }

  /**
   * Which corner keys a round has (Back pauses, so no corner keys in a match): the car's screen (carScreen) the
   * very-corner key (its car key) and the pause key, always at the top right; else none (an iPhone's or iPad's
   * home-screen web app pauses on a tap on the board, or on its timer with the drag-anywhere zones: boardTapPauses).
   */
  private roundKeys(vw: number, vh: number): 'both' | 'pause' | null {
    if (!this.cornerOn || !this.visible) return null;
    if (carScreen()) return this.extra ? 'both' : 'pause';
    return null;
  }

  /** Where the corner keys stand on this screen in a round, a column or a row (null: none). */
  private cornerBox(vw: number, vh: number): (Rect & { row: boolean }) | null {
    this.refreshExtra();
    const keys = this.roundKeys(vw, vh);
    if (!keys) return null;
    return cornerPlace(this.sides, this.modeIn(vw, vh, true), this.players, keys === 'both' ? 2 : 1, vw, vh);
  }

  /** What the key in the very corner is: the host app's (window.HostCornerKey), else full screen where the browser
   * can (not in an iPhone's or iPad's home-screen web app, which has the whole screen already), else none. The host's key is handed over once, to fill and update itself (the pause menu's icon too). */
  private refreshExtra(): void {
    let host = hostCornerKey();
    if (host && host === this.hostRefused) host = null;
    const kind = host ? 'host' : fullscreenEnabled() && !homeScreenApp() ? 'fullscreen' : null;
    if (kind === this.extra) return;
    this.extra = kind;
    const x = this.extraBtn;
    x.innerHTML = '';
    x.removeAttribute('aria-label');
    if (this.screenIcon) {
      this.screenIcon.innerHTML = '';
      this.screenIcon.removeAttribute('aria-label');
    }
    if (host) {
      try {
        host.attach(x);
        if (this.screenIcon) host.attach(this.screenIcon);
      } catch {
        /* a broken host never breaks the game: the key is the game's own */
        this.hostRefused = host;
        this.extra = null;
        this.refreshExtra();
        return;
      }
    } else this.fullscreenIcon();
    this.paintScreenKey();
  }

  /** The full-screen key says what a tap does: enter full screen, or leave it. */
  private fullscreenIcon(): void {
    if (this.extra !== 'fullscreen') return;
    const on = isFullscreen();
    this.extraBtn.innerHTML = on ? EXIT_FULLSCREEN_ICON : FULLSCREEN_ICON;
    this.extraBtn.setAttribute('aria-label', on ? 'Exit full screen' : 'Full screen');
  }

  /**
   * The browser left full screen or entered it. Left by itself in a match (Android's Back leaves full screen first,
   * and the page sees no Back): a round being played pauses, and Resume goes back to full screen.
   */
  private onFullscreenChange(): void {
    const full = isFullscreen();
    if (full) this.fullscreenOnResume = false;
    else {
      if (!this.leavingFullscreen && this.visible && this.inMatch) {
        if (this.inRound) this.onMenu?.(false);
        this.fullscreenOnResume = true;
      }
      this.leavingFullscreen = false;
    }
    this.fullscreenIcon();
    this.paintScreenKey();
  }

  /** The pause menu's Resume: full screen again where the browser left it during the match (a tap's gesture). */
  resumed(): void {
    if (!this.fullscreenOnResume || isFullscreen() || this.extra !== 'fullscreen') return;
    this.fullscreenOnResume = false;
    void enterFullscreen();
  }

  /** The very-corner key was tapped (`wasFull`: full screen as the press began). */
  private extraTap(wasFull: boolean): void {
    this.refreshExtra();
    if (this.extra === 'host') {
      const host = hostCornerKey();
      if (!host) return;
      const tap = () => {
        try {
          host.tap();
        } catch {
          /* a broken host never breaks the game */
        }
      };
      // a round played here is paused first, as the pause key does (the game reads the key at its next frame)
      if (this.inRound && this.localRound) {
        this.onMenu?.(false);
        window.setTimeout(tap, 250);
      } else tap();
    } else if (this.extra === 'fullscreen') {
      this.fullscreenOnResume = false;
      if (wasFull) {
        this.leavingFullscreen = true;
        exitFullscreen();
      } else void enterFullscreen();
    }
  }

  /**
   * The pause menu's own key for the very-corner key (the full-screen and car keys in the pause menu): a button in
   * the menu card's top right corner with the key's icon and its name (the host's aria-label, or "Full screen" /
   * "Exit full screen"); a tap does what the corner key does and the menu stays. Null where there is none (no host
   * key and no full screen, or no touch controls).
   */
  pauseScreenKey(): HTMLButtonElement | null {
    this.refreshExtra();
    if (!this.extra || !this.visible) return null;
    if (!this.screenBtn) {
      const b = document.createElement('button');
      b.className = 'screen-key';
      b.setAttribute('data-corner', 'extra');
      const icon = document.createElement('span');
      icon.className = 'screen-icon';
      icon.setAttribute('aria-hidden', 'true');
      // (its name for screen readers: the key shows its icon, in the card's corner)
      const label = document.createElement('span');
      label.className = 'screen-name';
      b.append(icon, label);
      this.screenBtn = b;
      this.screenIcon = icon;
      this.screenLabel = label;
      // A tapped button keeps the focus, and browsers before :focus-visible (Chromium 83, the car's) ring it: the
      // menu stays up after this key, so a tap lets go of the focus; a key press (detail 0) keeps it
      b.addEventListener('click', (e) => {
        if (e.detail) b.blur();
        this.extraTap(isFullscreen());
      });
      if (this.extra === 'host') {
        const host = hostCornerKey();
        try {
          host?.attach(icon);
        } catch {
          /* the corner key's own attach worked: this one is not needed */
        }
      }
      // the host repaints its icon (pinned or not): the button's name follows its aria-label
      if (typeof MutationObserver === 'function') new MutationObserver(() => this.paintScreenKey()).observe(icon, { attributes: true, attributeFilter: ['aria-label'] });
    }
    this.paintScreenKey();
    return this.screenBtn;
  }

  private paintScreenKey(): void {
    const icon = this.screenIcon;
    const label = this.screenLabel;
    if (!icon || !label) return;
    if (this.extra === 'fullscreen') {
      const on = isFullscreen();
      icon.innerHTML = on ? EXIT_FULLSCREEN_ICON : FULLSCREEN_ICON;
      label.textContent = on ? 'Exit full screen' : 'Full screen';
    } else if (this.extra === 'host') label.textContent = icon.getAttribute('aria-label') || '';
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
    this.layoutCorner();
  }

  /**
   * A round is played now (no pause menu over it): the zones are used, if this screen plays with them. `local`: it
   * is this device's own round (no network game, no demo), which the host's corner key pauses first.
   */
  setRound(on: boolean, local = false): void {
    this.localRound = on && local;
    if (this.inRound === on) return;
    this.inRound = on;
    if (!on) this.boardTap = null;
    this.relayout();
    if (on && this.boardHintDue) {
      this.boardHintDue = false;
      this.showBoardHint();
    }
  }
  /** The layout in use now. */
  get mode(): TouchMode {
    return this.last ? this.modeIn(this.last.vw, this.last.vh, this.inRound) : 'buttons';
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
    // (the board's pause hint stays in the middle of the picture where it moves)
    if (this.boardHint.classList.contains('show')) this.placeBoardHint();
    const room = touchRoom();
    roundMode = touchMode(this.pref, vw, vh, true, false, room);
    sharedMode = touchMode(this.pref, vw, vh, true, true, room);
    roundMiddle = room.panels && middleFits(vw, vh, carScreen() ? null : cssPxPerMm(screenFacts()));
    const mode = this.mode;
    this.layoutCorner();
    this.units[2].setZone(null, 0);
    if (mode === 'zones') {
      this.units[2].setPanel(null, 0);
      this.units[2].show(false);
      this.layoutZones(vw, vh);
      return;
    }
    // each player's panel; over the picture (a menu's, the whole screen's) faded
    const plan = this.plan(mode, vw, vh, this.cornerNow);
    this.units.forEach((u, i) => {
      const set = plan.sets[i];
      u.setZone(null, 0);
      u.setPanel(set, plan.k, set && panelOver(set, game) ? '0.7' : '1');
      u.show(!!set);
    });
  }

  /**
   * The stick and buttons, or the zones' buttons, of the sides played on: one player's whole set, or each side's own
   * (a lone "Touch, left side" or "right side" player has no second set beside the picture that nobody plays; a
   * middle player plays with the left one, as with the whole set).
   */
  private showSides(): void {
    const two = this.players === 2;
    this.units[0].show(!two || this.sides.left || !!this.sides.middle);
    this.units[1].show(two && this.sides.right);
  }

  /**
   * The corner keys: in a round (roundKeys) flush in the top right corner (cornerPlace), each 56 x 48 on a car's
   * 1024 x 640, a column (the key in the very corner on top) or a row (the key in the very corner, the pause key
   * beside it), a line between them; on the main screen the very-corner key alone, flush in the top right corner (a
   * host's key or full screen; full screen on a touch screen only), and on the other menu screens a host's key (the
   * car's: the way to the car's screen while the game is pinned); else none. html.corner-menu while a menu screen
   * has it (menu.css keeps the screen's own items clear of it; --ck-w its width).
   */
  private layoutCorner(): void {
    if (!this.last) return;
    const { vw, vh } = this.last;
    const c = this.cornerBox(vw, vh);
    this.cornerNow = c;
    const { w, h } = cornerKeySize(vw, vh);
    const rootStyle = document.documentElement.style;
    // the inner corner as round as a key's on this screen (also for a host's own keys, which copy --ck-radius)
    rootStyle.setProperty('--ck-radius', `${keyRadius(h)}px`);
    rootStyle.setProperty('--ck-w', `${w}px`);
    const menuKey = !c && !this.cornerOn && !!this.extra && (this.menuCorner === 'home' ? this.extra === 'host' || this.touchScreen() : this.menuCorner === 'other' && this.extra === 'host');
    const cls = document.documentElement.classList;
    cls.toggle('corner-menu', menuKey && this.menuCorner === 'home');
    cls.toggle('corner-menu-bar', menuKey && this.menuCorner === 'other');
    if (!c && !menuKey) {
      this.corner.style.display = 'none';
      return;
    }
    const showExtra = menuKey || (!!c && this.roundKeys(vw, vh) === 'both');
    const showPause = !!c;
    const box = c ?? { x: vw - w, y: 0, w, h, row: false };
    Object.assign(this.corner.style, { display: 'flex', left: `${box.x}px`, top: `${box.y}px`, width: `${box.w}px`, height: `${box.h}px` });
    for (const k of [this.extraBtn, this.menuBtn]) Object.assign(k.style, { width: `${w}px`, height: `${h}px` });
    this.extraBtn.style.display = showExtra ? '' : 'none';
    this.menuBtn.style.display = showPause ? '' : 'none';
    this.menuBtn.classList.toggle('split', showExtra && showPause);
    // the block's inner corner: the pause key's, else the very-corner key's
    this.menuBtn.classList.toggle('inner', showPause);
    this.extraBtn.classList.toggle('inner', !showPause);
    this.corner.setAttribute('data-dir', c?.row ? 'row' : 'column');
  }

  /**
   * Drag anywhere: one player has the whole screen, two players a half each, the buttons where zonesPlan puts them.
   */
  private layoutZones(vw: number, vh: number): void {
    const short = Math.min(vw, vh);
    const r = Math.max(48, Math.min(short * 0.1, 80));
    const zones = this.players === 2 ? [{ x: 0, y: 0, w: vw / 2, h: vh }, { x: vw / 2, y: 0, w: vw / 2, h: vh }] : [{ x: 0, y: 0, w: vw, h: vh }];
    const fit = zonesFit(vw, vh, this.players, this.sides, this.cornerBox(vw, vh), this.handPxPerMm());
    const { k } = panelSizes(fit.p);
    const sets = zonesPlan(vw, vh, this.players, fit.b, this.sides, fit.p);
    const lone = this.players === 2 && !this.sides.middle && this.sides.left !== this.sides.right;
    for (let i = 0; i < 2; i++) {
      const u = this.units[i];
      u.setZone(zones[i] ?? null, r);
      u.noPad();
      u.setKeys(zones[i] ? sets[i] : null, k);
    }
    this.showSides();
    sets.forEach((set, i) => {
      // the hint, across the middle of the half, stays clear of the action keys at its outer edge and of the other
      // half's hint
      const clear = `${Math.round(6 + set[0].w + 8)}px`;
      // (a lone side's, the car's driver or passenger: over the part of the picture in their half)
      const z = zones[i];
      const over = lone && z ? { paddingLeft: `${Math.round(Math.max(12, fit.pic.x - z.x))}px`, paddingRight: `${Math.round(Math.max(12, z.x + z.w - (fit.pic.x + fit.pic.w)))}px` } : null;
      Object.assign(this.units[i].hint.style, over ?? (sets.length === 1 ? { paddingLeft: '', paddingRight: '' } : i === 0 ? { paddingLeft: clear, paddingRight: '12px' } : { paddingLeft: '12px', paddingRight: clear }));
    });
    this.showHint();
  }

  /** The first time the zones are up on this page: how they work, for a few seconds. */
  private showHint(): void {
    if (this.hinted || !this.visible) return;
    this.hinted = true;
    // (the bomb key is in sight: no word on bombs, one line in each player's half)
    const text = 'Drag anywhere to move';
    const units = this.players === 2 ? this.units.slice(0, 2).filter((_, i) => (i === 0 ? this.sides.left || !!this.sides.middle : this.sides.right)) : [this.units[0]];
    for (const u of units) {
      const words = document.createElement('span');
      // (the backing reaches 10 px past the words, its margin taking that back: the words wrap as without it)
      words.style.cssText = 'background:rgba(0,0,0,0.6);padding:2px 10px;margin:0 -10px;border-radius:7px;-webkit-box-decoration-break:clone;box-decoration-break:clone;';
      words.textContent = text;
      u.hint.textContent = ''; // (not replaceChildren: Chrome before 86, the car's WebView among them)
      u.hint.appendChild(words);
      u.hint.style.opacity = '0.85';
    }
    clearTimeout(this.hintTimer);
    this.hintTimer = window.setTimeout(() => {
      for (const u of this.units) u.hint.style.opacity = '0';
    }, 4000);
  }

  // ------------------------------------------------------------------------------------- board tap pauses

  /**
   * An iPhone's or iPad's home-screen web app has no Back (no browser around it), and a pause key in a corner was too
   * easy to tap by mistake. There, in a round with the keys or the stick and buttons, a tap on the round's picture
   * pauses: neither plays on the picture (each control keeps its own fingers: pointer capture), so it is free. A tap
   * only, so that a finger that slips does not pause: the touch starts on the picture (a finger that comes down on
   * the controls and slides onto it belongs to the controls), ends on it, lasts under BOARD_TAP_MS and moves under
   * BOARD_TAP_MOVE CSS px; one finger alone (a second finger while the first is down, or a cancelled touch, is no
   * tap). Not with the drag-anywhere zones, where a finger anywhere steers: there the timer alone is the pause
   * surface (tapSurface).
   */
  private boardTapPauses(): boolean {
    return this.visible && homeScreenApp();
  }

  /**
   * Where a tap pauses: the round's picture, or with the drag-anywhere zones (a finger anywhere steers there) its
   * timer alone (timerRect).
   */
  private tapSurface(): Rect | null {
    const g = this.last?.game;
    if (!g) return null;
    return this.mode === 'zones' ? timerRect(g) : g;
  }

  private onBoard(e: PointerEvent): boolean {
    const g = this.tapSurface();
    if (!g) return false;
    const t = e.target as Node | null;
    const zones = this.mode === 'zones';
    if (t && (this.corner.contains(t) || (!zones && this.root.contains(t) && t !== this.root))) return false;
    const [x, y] = toLayout(e.clientX, e.clientY);
    return x >= g.x && x <= g.x + g.w && y >= g.y && y <= g.y + g.h;
  }

  private boardDown(e: PointerEvent): void {
    // the zones' timer is the pause surface alone: a finger there never steers nor drops a bomb
    if (this.inRound && this.boardTapPauses() && this.mode === 'zones' && this.onBoard(e)) {
      e.stopPropagation();
      if (e.cancelable) e.preventDefault();
    }
    if (this.boardTap || !this.inRound || !this.boardTapPauses() || !this.onBoard(e)) {
      this.boardTap = null; // a second finger: no tap
      return;
    }
    // (on the screen: a move is as long in the layout's frame)
    this.boardTap = { id: e.pointerId, x: e.clientX, y: e.clientY, at: performance.now() };
  }

  private boardMove(e: PointerEvent): void {
    const t = this.boardTap;
    if (t && e.pointerId === t.id && Math.hypot(e.clientX - t.x, e.clientY - t.y) >= BOARD_TAP_MOVE) this.boardTap = null;
  }

  private boardUp(e: PointerEvent): void {
    const t = this.boardTap;
    if (!t || e.pointerId !== t.id) return;
    this.boardTap = null;
    if (performance.now() - t.at >= BOARD_TAP_MS || Math.hypot(e.clientX - t.x, e.clientY - t.y) >= BOARD_TAP_MOVE || !this.onBoard(e)) return;
    if (this.inRound && this.boardTapPauses()) this.onMenu?.(false);
  }

  private placeBoardHint(): void {
    const g = this.tapSurface();
    if (!g) return;
    // the picture's: a 72 px square in its middle; the zones' timer: the whole surface, nearly opaque over the digits,
    // the glyph as large as it lets
    const big = this.mode !== 'zones';
    const w = big ? 72 : g.w;
    const h = big ? 72 : g.h;
    const icon = Math.round(Math.min(40, h * 0.8));
    Object.assign(this.boardHint.style, { left: `${g.x + g.w / 2}px`, top: `${g.y + g.h / 2}px`, width: `${w}px`, height: `${h}px`, margin: `${-h / 2}px 0 0 ${-w / 2}px`, borderRadius: big ? '' : '6px', background: big ? '' : 'rgba(18,6,29,0.88)' });
    const svg = this.boardHint.querySelector('svg');
    if (svg) Object.assign(svg.style, { width: `${icon}px`, height: `${icon}px` });
  }

  /** The hint: the pause glyph in the middle of the round's picture, or on the zones' timer, faded out within 2 s
   * (CORNER_CSS #board-hint). */
  private showBoardHint(): void {
    const hint = this.boardHint;
    hint.classList.remove('show');
    if (!this.last || !this.boardTapPauses()) return;
    this.placeBoardHint();
    void hint.offsetWidth; // the fade starts again
    hint.classList.add('show');
  }
}

/**
 * A host app's key for the corner (an app the game runs in, which sets it before the game starts): `attach` is handed the
 * key's element once, and fills and updates its icon, its aria-label and its class 'on' (lit) itself; `tap` is
 * called when it is tapped, after a round played here was paused.
 */
export interface HostCornerKey {
  attach(button: HTMLElement): void;
  tap(): void;
}
declare global {
  interface Window {
    HostCornerKey?: HostCornerKey;
  }
}

function hostCornerKey(): HostCornerKey | null {
  try {
    const host = window.HostCornerKey;
    return host && typeof host.attach === 'function' && typeof host.tap === 'function' ? host : null;
  } catch {
    return null;
  }
}

type FullscreenDocument = Document & { webkitFullscreenEnabled?: boolean; webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => void };

function fullscreenEnabled(): boolean {
  const d = document as FullscreenDocument;
  return !!(d.fullscreenEnabled || d.webkitFullscreenEnabled);
}

function isFullscreen(): boolean {
  const d = document as FullscreenDocument;
  return !!(d.fullscreenElement || d.webkitFullscreenElement);
}

function exitFullscreen(): void {
  const d = document as FullscreenDocument;
  try {
    if (d.exitFullscreen) void d.exitFullscreen().catch(() => undefined);
    else d.webkitExitFullscreen?.();
  } catch {
    /* not in full screen after all */
  }
}

/** A phone or tablet: the primary pointer is a finger and there is no mouse. */
export function isTouchDevice(): boolean {
  return matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches;
}
