// One player upright, as Pong Wars has it (its game.js "ONE PLAYER UPRIGHT"): one player with the keys or the stick
// on a phone or a tablet plays a match upright, the round's picture at the top and the controls under it (touch.ts
// uprightPlan). Not on the car (its screen is landscape for good), not with a mouse, not with the drag-anywhere zones
// (they need no room of their own): those matches are played sideways. The menus are laid out for either and follow
// the device as it is held (menu.css); only a match played sideways asks for the device to be turned (mobile.ts, by
// sidewaysWanted). Where the browser can, the screen is locked upright (lockOrientation: Android's
// browsers in full screen); where it cannot (iOS, or not in full screen) and the screen is landscape, the whole page
// is drawn turned a quarter (body.bb-turned), so that it reads upright once the device is turned: its foot at the
// screen's natural bottom (the right edge in landscape-primary, from screen.orientation, else window.orientation,
// else landscape-primary is assumed). Every position read from an event is mapped through the turn (toLayout); the
// page's layout uses the layout's own size (layoutSize).

/** The turn of the layout on the screen: 0, -90 (a quarter anticlockwise: its foot on the right) or 90. */
let turn = 0;
/** a match is played upright now */
let on = false;
/** a match is on, upright or sideways (its rounds and the screens between them) */
let inMatch = false;
/** a menu is open over the match (the pause menu, its Options) */
let menuOver = false;

/** The turn for these facts (Pong Wars' turnFor). */
export function turnFor(f: { inMatch: boolean; upright: boolean; landscape: boolean; orientationType?: string | null; windowOrientation?: number | null }): number {
  if (!f.inMatch || !f.upright || !f.landscape) return 0;
  if (typeof f.orientationType === 'string' && f.orientationType) return /secondary/.test(f.orientationType) ? 90 : -90;
  if (typeof f.windowOrientation === 'number') return f.windowOrientation === -90 ? 90 : -90;
  return -90;
}

/** A match is played upright now (turned or on an upright screen). */
export function uprightOn(): boolean {
  return on;
}

/** A match played sideways is on with no menu over it: the only time a device held upright is asked to be turned. */
export function sidewaysWanted(): boolean {
  return inMatch && !on && !menuOver;
}

/** A menu opens or closes over the match (the pause menu, its Options): a menu is used however the device is held.
 * True when that changed. */
export function setMenuOver(open: boolean): boolean {
  if (open === menuOver) return false;
  menuOver = open;
  window.dispatchEvent(new Event('bb-upright'));
  return true;
}

/** The layout's turn on the screen (0, -90 or 90). */
export function layoutTurn(): number {
  return turn;
}

/** The screen's size (CSS px): the visual viewport's, as the page's layout has it. */
function screenSize(): { w: number; h: number } {
  const vv = window.visualViewport;
  return { w: vv ? vv.width : window.innerWidth, h: vv ? vv.height : window.innerHeight };
}

/** The layout's own width and height (CSS px): the screen's, swapped where the layout is turned. */
export function layoutSize(): { w: number; h: number } {
  const s = screenSize();
  return turn ? { w: s.h, h: s.w } : s;
}

/** A point on the screen (client px) in the layout's own frame. */
export function toLayout(x: number, y: number): [number, number] {
  if (turn === -90) return [screenSize().h - y, x];
  if (turn === 90) return [y, screenSize().w - x];
  return [x, y];
}

/** A move on the screen in the layout's own frame. */
export function layoutDelta(dx: number, dy: number): [number, number] {
  if (turn === -90) return [-dy, dx];
  if (turn === 90) return [dy, -dx];
  return [dx, dy];
}

const TURNED_CSS =
  'body.bb-turned{position:fixed;top:0;left:0;width:var(--bb-lw);height:var(--bb-lh);transform-origin:0 0;transform:translate(0,var(--bb-lw)) rotate(-90deg);}' +
  'body.bb-turned.bb-turned-secondary{transform:translate(var(--bb-lh),0) rotate(90deg);}';

/**
 * A match is on or not (`match`), played upright or not (`want`): the turn for the screen as it is held,
 * body.bb-upright and, turned, body.bb-turned (bb-turned-secondary: the screen's natural bottom on the left), the
 * layout's size in --bb-lw and --bb-lh. A change of either is told to the page (event 'bb-upright': the "turn your
 * phone sideways" screen comes for a match played sideways alone) and returned: the screen's lock follows it
 * (lockOrientation).
 */
export function syncUpright(want: boolean, match: boolean): boolean {
  const body = document.body;
  if (!body) return false;
  if (!document.getElementById('bb-upright-css')) {
    const style = document.createElement('style');
    style.id = 'bb-upright-css';
    style.textContent = TURNED_CSS;
    document.head.appendChild(style);
  }
  const s = screenSize();
  const o = screen.orientation as ScreenOrientation | undefined;
  const wo = (window as unknown as { orientation?: number }).orientation;
  const next = turnFor({ inMatch: want, upright: want, landscape: s.w > s.h, orientationType: o?.type ?? null, windowOrientation: typeof wo === 'number' ? wo : null });
  const changed = want !== on || match !== inMatch;
  turn = next;
  on = want;
  inMatch = match;
  if (!match) menuOver = false;
  body.classList.toggle('bb-upright', want);
  body.classList.toggle('bb-turned', turn !== 0);
  body.classList.toggle('bb-turned-secondary', turn === 90);
  const f = layoutSize();
  body.style.setProperty('--bb-lw', `${f.w}px`);
  body.style.setProperty('--bb-lh', `${f.h}px`);
  if (changed) window.dispatchEvent(new Event('bb-upright'));
  return changed;
}

/** Lock the screen as the match on it is played, upright or sideways, where the browser can (Android's browsers in
 * full screen); a browser that cannot says no, and the turned layout stands in. In the menus no lock: they follow the
 * device (and with one open over the match the lock stays as it is: Options may change how the match is played). */
export function lockOrientation(): void {
  const o = screen.orientation as (ScreenOrientation & { lock?: (o: string) => Promise<void> }) | undefined;
  if (menuOver || !o || typeof o.lock !== 'function') return;
  try {
    if (!inMatch) return o.unlock();
    const r = o.lock(on ? 'portrait' : 'landscape');
    if (r && typeof r.catch === 'function') r.catch(() => {});
  } catch {
    /* not here */
  }
}
