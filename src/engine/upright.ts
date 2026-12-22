// One player upright, as Pong Wars has it (its game.js "ONE PLAYER UPRIGHT"): one player with the keys or the stick
// on a phone or a tablet plays a match upright, the round's picture at the top and the controls under it (touch.ts
// uprightPlan). Not on the car (its screen is landscape for good), not with a mouse, not with the drag-anywhere zones
// (they need no room of their own). Where the browser can, the screen is locked upright (lockOrientation: Android's
// browsers in full screen); where it cannot (iOS, or not in full screen) and the screen is landscape, the whole page
// is drawn turned a quarter (body.bb-turned), so that it reads upright once the device is turned: its foot at the
// screen's natural bottom (the right edge in landscape-primary, from screen.orientation, else window.orientation,
// else landscape-primary is assumed). Every position read from an event is mapped through the turn (toLayout); the
// page's layout uses the layout's own size (layoutSize).

/** The turn of the layout on the screen: 0, -90 (a quarter anticlockwise: its foot on the right) or 90. */
let turn = 0;
/** a match is played upright now */
let on = false;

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
 * A match is played upright or not (`want`): the turn for the screen as it is held, body.bb-upright and, turned,
 * body.bb-turned (bb-turned-secondary: the screen's natural bottom on the left), the layout's size in --bb-lw and
 * --bb-lh. A change of the upright state is told to the page (event 'bb-upright': the "turn your phone sideways"
 * overlay stays away during the match). True when the turn or the state changed.
 */
export function syncUpright(want: boolean): boolean {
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
  const changed = next !== turn || want !== on;
  const stateChanged = want !== on;
  turn = next;
  on = want;
  body.classList.toggle('bb-upright', want);
  body.classList.toggle('bb-turned', turn !== 0);
  body.classList.toggle('bb-turned-secondary', turn === 90);
  const f = layoutSize();
  body.style.setProperty('--bb-lw', `${f.w}px`);
  body.style.setProperty('--bb-lh', `${f.h}px`);
  if (stateChanged) window.dispatchEvent(new Event('bb-upright'));
  return changed;
}

/** Lock the screen upright for an upright match, or sideways (the game's menus) after it, where the browser can
 * (Android's browsers in full screen); a browser that cannot says no, and the turned layout stands in. */
export function lockOrientation(upright: boolean): void {
  const o = screen.orientation as (ScreenOrientation & { lock?: (o: string) => Promise<void> }) | undefined;
  if (!o || typeof o.lock !== 'function') return;
  try {
    const r = o.lock(upright ? 'portrait' : 'landscape');
    if (r && typeof r.catch === 'function') r.catch(() => {});
  } catch {
    /* not here */
  }
}
