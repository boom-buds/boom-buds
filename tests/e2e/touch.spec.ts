// The on-screen controls with real touches (several fingers at once, through the DevTools touch input): on a
// tablet-sized screen a round is played by dragging anywhere (the stick follows the finger, a quick tap or a
// second finger lays a bomb), each of two players in their own half; outside rounds, and on a phone, the fixed
// stick and buttons are as before. KEY 0 of the 1997 menus plays with the touch controls (round.ts touchKey0).
import { test, expect, type Page, type CDPSession } from '@playwright/test';

type Touch = { x: number; y: number; id: number };
type W = Window & {
  __boombuds: {
    app: { setTouchMode(on: boolean): void; touch: { zones: boolean; bits(side?: string): number; setPlayers(n: 1 | 2): void; root: HTMLElement } };
    game: { runner: { s: { players: { x: number; y: number }[] } } | null };
  };
};

// (the development server prepares the page at its first visit: slowly, and the menus' timing is off then)
test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  await page.goto('/?1997');
  await page.waitForFunction(() => !!(window as unknown as W).__boombuds, null, { timeout: 60_000 });
  await page.waitForTimeout(3000);
  await page.close();
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const KEY = 'boombuds.settings.v1';
    let s: Record<string, unknown> = {};
    try {
      s = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    } catch {
      /* fresh */
    }
    localStorage.setItem(KEY, JSON.stringify({ ...s, classicMenus: 1 }));
  });
});

async function key(page: Page, k: string, wait = 120): Promise<void> {
  await page.keyboard.down(k);
  await page.waitForTimeout(40);
  await page.keyboard.up(k);
  await page.waitForTimeout(wait);
}

/** Into a round of the 1997 menus' local game (KEY 0 and three computer players), the touch controls on. */
async function startRound(page: Page): Promise<void> {
  await page.goto('/?1997');
  await page.waitForFunction(() => !!(window as unknown as W).__boombuds, null, { timeout: 30_000 });
  await page.waitForTimeout(2500);
  await key(page, 'Enter', 800); // title -> main menu
  await key(page, 'Enter', 1500); // Start Game -> player setup (KEY 0 + AI 3)
  await key(page, 'Enter', 1500); // -> options
  await key(page, 'Enter', 500); // -> round
  await page.waitForFunction(() => !!(window as unknown as W).__boombuds.game.runner, null, { timeout: 10_000 });
  // (a touch screen that has been touched)
  await page.evaluate(() => (window as unknown as W).__boombuds.app.setTouchMode(true));
  await page.waitForTimeout(2500); // the round's first seconds
}

const touchesOf = (page: Page) => page.evaluate(() => ({ zones: (window as unknown as W).__boombuds.app.touch.zones }));
const bits = (page: Page, side = 'both') => page.evaluate((side) => (window as unknown as W).__boombuds.app.touch.bits(side), side);
const me = (page: Page) => page.evaluate(() => ({ ...(window as unknown as W).__boombuds.game.runner!.s.players[0] }));

async function send(cdp: CDPSession, type: 'touchStart' | 'touchMove' | 'touchEnd', points: Touch[]): Promise<void> {
  await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p) => ({ x: p.x, y: p.y, id: p.id })) });
  // (moves reach the page with its next frame)
  await new Promise((r) => setTimeout(r, 60));
}

test.describe('a tablet-sized screen', () => {
  test.use({ viewport: { width: 1024, height: 640 }, hasTouch: true });

  test('one player drags anywhere to move; the stick follows the finger; a quick tap lays a bomb', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await startRound(page);
    expect((await touchesOf(page)).zones).toBe(true);
    const cdp = await page.context().newCDPSession(page);
    // a finger lands in the middle of the picture: nothing yet
    const before = await me(page);
    await send(cdp, 'touchStart', [{ x: 500, y: 300, id: 1 }]);
    expect(await bits(page)).toBe(0);
    // dragged far right: right; the stick's centre followed, so 100 px back is already left
    for (const x of [540, 600, 700]) await send(cdp, 'touchMove', [{ x, y: 300, id: 1 }]);
    expect(await bits(page)).toBe(2);
    // the bomber walked: right, or, when the arena put a block beside its corner, down (the corner always has
    // room for one of the two)
    let walked = await expect.poll(async () => (await me(page)).x, { timeout: 2000 }).toBeGreaterThan(before.x).then(() => true, () => false);
    if (!walked) {
      await send(cdp, 'touchMove', [{ x: 700, y: 400, id: 1 }]);
      await send(cdp, 'touchMove', [{ x: 700, y: 500, id: 1 }]);
      walked = await expect.poll(async () => (await me(page)).y, { timeout: 2000 }).toBeGreaterThan(before.y).then(() => true, () => false);
      // the same finger again, steering right as before
      await send(cdp, 'touchEnd', []);
      await send(cdp, 'touchStart', [{ x: 500, y: 300, id: 1 }]);
      for (const x of [540, 600, 700]) await send(cdp, 'touchMove', [{ x, y: 300, id: 1 }]);
    }
    expect(walked).toBe(true);
    await send(cdp, 'touchMove', [{ x: 600, y: 300, id: 1 }]);
    expect(await bits(page)).toBe(8);
    // a second finger anywhere is the bomb button, while the first one keeps steering
    await send(cdp, 'touchStart', [{ x: 600, y: 300, id: 1 }, { x: 200, y: 500, id: 2 }]);
    expect(await bits(page)).toBe(8 | 16);
    await send(cdp, 'touchEnd', [{ x: 600, y: 300, id: 1 }]);
    await send(cdp, 'touchEnd', []);
    expect(await bits(page)).toBe(0);
    // a quick tap: the bomb button for a moment
    await send(cdp, 'touchStart', [{ x: 300, y: 200, id: 3 }]);
    await send(cdp, 'touchEnd', []);
    expect((await bits(page)) & 16).toBe(16);
    await page.waitForTimeout(200);
    expect(await bits(page)).toBe(0);
    // a long press is no bomb
    await send(cdp, 'touchStart', [{ x: 300, y: 200, id: 4 }]);
    await page.waitForTimeout(600); // longer than TAP_MS
    await send(cdp, 'touchEnd', []);
    expect(await bits(page)).toBe(0);
    expect(errors).toEqual([]);
  });

  test('two players: a half each, their fingers never mix, even across the middle', async ({ page }) => {
    await startRound(page);
    await page.evaluate(() => (window as unknown as W).__boombuds.app.touch.setPlayers(2));
    expect((await touchesOf(page)).zones).toBe(true);
    const cdp = await page.context().newCDPSession(page);
    // left player steers up, right player steers down, at the same time
    await send(cdp, 'touchStart', [{ x: 300, y: 300, id: 1 }, { x: 750, y: 300, id: 2 }]);
    await send(cdp, 'touchMove', [{ x: 300, y: 220, id: 1 }, { x: 750, y: 380, id: 2 }]);
    expect(await bits(page, 'left')).toBe(1);
    expect(await bits(page, 'right')).toBe(4);
    // the left finger strays into the right half: still the left player's, steering right
    await send(cdp, 'touchMove', [{ x: 600, y: 220, id: 1 }, { x: 750, y: 380, id: 2 }]);
    expect(await bits(page, 'left')).toBe(2);
    expect(await bits(page, 'right')).toBe(4);
    // the right player's second finger lays the right player's bomb only
    await send(cdp, 'touchStart', [{ x: 600, y: 220, id: 1 }, { x: 750, y: 380, id: 2 }, { x: 900, y: 100, id: 3 }]);
    expect(await bits(page, 'right')).toBe(4 | 16);
    expect(await bits(page, 'left')).toBe(2);
    await send(cdp, 'touchEnd', []);
    expect(await bits(page, 'left')).toBe(0);
    expect(await bits(page, 'right')).toBe(0);
    // the B button at the left player's outer edge is the left player's special
    const b = await page.evaluate(() => {
      const els = [...(window as unknown as W).__boombuds.app.touch.root.children] as HTMLElement[];
      const r = els.find((e) => e.textContent === 'B')!.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width };
    });
    expect(b.x).toBeLessThan(80);
    expect(b.w).toBeGreaterThanOrEqual(90);
    await send(cdp, 'touchStart', [{ x: b.x, y: b.y, id: 5 }]);
    expect(await bits(page, 'left')).toBe(32);
    expect(await bits(page, 'right')).toBe(0);
    await send(cdp, 'touchEnd', []);
  });

  test('outside rounds the fixed controls are back (the 1997 menus are worked with them)', async ({ page }) => {
    await startRound(page);
    await key(page, 'F10', 1500); // end the round -> results
    expect((await touchesOf(page)).zones).toBe(false);
  });
});

test.describe('a phone', () => {
  test.use({ viewport: { width: 844, height: 390 }, hasTouch: true });

  test('keeps the fixed stick and buttons in rounds', async ({ page }) => {
    await startRound(page);
    expect((await touchesOf(page)).zones).toBe(false);
  });
});
