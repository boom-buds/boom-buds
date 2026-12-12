// The first player of a device (src/menu/local.tsx): the one a new line-up starts with. In the TV app the Back
// key makes a "TV remote" gamepad (android/tv/tv.js); on a touch screen that has been touched, where that remote
// has sent nothing but Back (a tablet, a car's head unit), nobody holds a remote, so it does not take the first
// player there. A remote that is used keeps it, and so does a TV's, also on one that says it has a touch screen.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { defaultControlPrefs } from '../src/app/controls.ts';
import { forgetPads, type Input } from '../src/engine/input.ts';
import type { Game } from '../src/app/Game.ts';
import { firstPlayer } from '../src/menu/local.tsx';

const XBOX = 'Xbox Wireless Controller';
const REMOTE = 'TV remote';

/** A gamepad as the browser lists it (the TV app's remote is one), with `held` buttons pressed. */
const fake = (id: string, index: number, held: number[] = []) => ({
  id,
  index,
  connected: true,
  mapping: 'standard',
  axes: [0, 0, 0, 0],
  buttons: Array.from({ length: 17 }, (_, n) => ({ pressed: held.includes(n), value: held.includes(n) ? 1 : 0 })),
});

let pads: ReturnType<typeof fake>[] = [];
Object.defineProperty(globalThis.navigator, 'getGamepads', { configurable: true, value: () => pads });
/** a reading of the gamepads after this one sees changes (connectedPads() keeps one for 2 ms) */
const later = async () => new Promise((r) => setTimeout(r, 5));

/** The page inside the Android app (isTvApp() looks for the app's bridge), or a plain browser. */
function inApp(app: boolean): void {
  const g = globalThis as unknown as { window?: unknown };
  if (app) g.window = { AndroidHost: {} };
  else delete g.window;
}

/** The control set of the first player: in touch mode or not, the screen touched during this visit or not. */
function first(isTouch: boolean, touched = isTouch): string {
  const game = { settings: { controls: defaultControlPrefs() }, app: { input: { keyboardSeen: false } as Input, isTouch, touched } };
  return firstPlayer(game as unknown as Game).ctl;
}

beforeEach(async () => {
  pads = [];
  forgetPads();
  await later();
});
afterEach(() => inApp(false));

describe('the first player of a device', () => {
  it('in a browser: touch controls on a touch screen, the arrow keys elsewhere', async () => {
    pads = [fake(XBOX, 0)];
    await later();
    expect(first(true)).toBe('touch');
    expect(first(false)).toBe('kb-arrows');
  });

  it('in the app on a TV: a gamepad before the remote, the remote when it is alone', async () => {
    inApp(true);
    pads = [fake(REMOTE, 0), fake(XBOX, 1)];
    await later();
    expect(first(false)).toBe(`pad:0:${XBOX}`);
    pads = [fake(REMOTE, 0)];
    await later();
    expect(first(false)).toBe(`pad:0:${REMOTE}`);
  });

  it('in the app on a TV that says it has a touch screen: still the remote, as nobody touched it', async () => {
    inApp(true);
    pads = [fake(REMOTE, 0)];
    await later();
    expect(first(true, false)).toBe(`pad:0:${REMOTE}`);
  });

  it('in the app on a touch screen that was touched: a gamepad, else touch controls, not a remote that is only Back', async () => {
    inApp(true);
    pads = [fake(REMOTE, 0)];
    await later();
    expect(first(true)).toBe('touch');
    // (Back is B in the menus and Start during a round: neither makes it a remote somebody holds)
    pads = [fake(REMOTE, 0, [1])];
    await later();
    expect(first(true)).toBe('touch');
    pads = [fake(REMOTE, 0, [9])];
    await later();
    expect(first(true)).toBe('touch');
    pads = [fake(REMOTE, 0), fake(XBOX, 1)];
    await later();
    expect(first(true)).toBe(`pad:0:${XBOX}`);
    pads = [];
    await later();
    expect(first(true)).toBe('touch');
  });

  it('in the app on a touch screen that was touched, with a remote that is used: the remote, as on a TV', async () => {
    inApp(true);
    // (an arrow of the remote, seen while it was held)
    pads = [fake(REMOTE, 0, [13])];
    await later();
    expect(first(true)).toBe(`pad:0:${REMOTE}`);
    pads = [fake(REMOTE, 0)];
    await later();
    expect(first(true)).toBe(`pad:0:${REMOTE}`);
    pads = [fake(REMOTE, 0), fake(XBOX, 1)];
    await later();
    expect(first(true)).toBe(`pad:0:${XBOX}`);
  });
});
