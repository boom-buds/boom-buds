// The on-screen controls with real touches (several fingers at once, through the DevTools touch input). On a
// tablet-sized screen: the keys by default (a key per finger, walking and bombing at once, sliding from arrow to
// arrow, each of two players on their own keys); chosen in Options, a round played by dragging anywhere (the stick
// follows the finger, a quick tap or a second finger lays a bomb), each of two players in their own half, the fixed
// controls outside rounds. On a phone, the fixed stick and buttons are as before. KEY 0 of the 1997 menus plays with
// the touch controls (round.ts touchKey0).
import { test, expect, type Page, type CDPSession } from '@playwright/test';

type Touch = { x: number; y: number; id: number };
type Rect = { x: number; y: number; w: number; h: number };
type W = Window & {
  __boombuds: {
    app: {
      setTouchMode(on: boolean): void;
      renderer: { viewport: Rect };
      touch: { zones: boolean; mode: string; bits(side?: string): number; setPlayers(n: 1 | 2): void; setSides(s: string[]): void; root: HTMLElement };
    };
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

const touchesOf = (page: Page) => page.evaluate(() => { const t = (window as unknown as W).__boombuds.app.touch; return { zones: t.zones, mode: t.mode }; });
/** The keys on the screen, per player (left first): up, left, down, right, A, B, with their centres and whether they are sunk. */
const keysOnScreen = (page: Page) =>
  page.evaluate(() =>
    ([...(window as unknown as W).__boombuds.app.touch.root.children] as HTMLElement[])
      .filter((e) => e.style.display === 'block' && e.children.length === 6)
      .map((area) => ([...area.children] as HTMLElement[]).map((k) => {
        const r = k.getBoundingClientRect();
        return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), sunk: k.style.transform !== 'none', rect: { x: r.x, y: r.y - (k.style.transform !== 'none' ? 4 : 0), w: r.width, h: r.height } };
      })),
  );
const UP = 0, LEFT = 1, DOWN = 2, RIGHT = 3, A = 4, B = 5;
const picture = (page: Page) => page.evaluate(() => ({ ...(window as unknown as W).__boombuds.app.renderer.viewport }));
const apart = (a: Rect, b: Rect) => a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
/** No key on the screen is over the round's picture. */
async function keysOffPicture(page: Page): Promise<void> {
  const pic = await picture(page);
  for (const set of await keysOnScreen(page)) for (const k of set) expect(apart(k.rect, pic), JSON.stringify({ key: k.rect, pic })).toBe(true);
}
const bits = (page: Page, side = 'both') => page.evaluate((side) => (window as unknown as W).__boombuds.app.touch.bits(side), side);
const me = (page: Page) => page.evaluate(() => ({ ...(window as unknown as W).__boombuds.game.runner!.s.players[0] }));

async function send(cdp: CDPSession, type: 'touchStart' | 'touchMove' | 'touchEnd', points: Touch[]): Promise<void> {
  await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p) => ({ x: p.x, y: p.y, id: p.id })) });
  // (moves reach the page with its next frame)
  await new Promise((r) => setTimeout(r, 60));
}

test.describe('a tablet-sized screen, the keys (the default)', () => {
  test.use({ viewport: { width: 1024, height: 640 }, hasTouch: true });

  test('one player: one cluster on the left, the picture beside it; a key per finger, walk and bomb at once, slide from arrow to arrow; a held key sinks', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await startRound(page);
    expect((await touchesOf(page)).mode).toBe('keys');
    const sets = await keysOnScreen(page);
    expect(sets).toHaveLength(1);
    const [keys] = sets;
    expect(keys).toHaveLength(6);
    // the whole cluster on the left: B above A and to its left, the arrows to the right of A
    for (const k of keys) expect(k.x).toBeLessThan(300);
    expect(keys[B].y).toBeLessThan(keys[A].y);
    expect(keys[B].x).toBeLessThan(keys[A].x);
    expect(keys[A].x).toBeLessThan(keys[LEFT].x);
    // the picture beside it, against the right edge, at the top, larger than above the keys would be
    const pic = await picture(page);
    expect(pic.x + pic.w).toBeGreaterThan(1020);
    expect(pic.y).toBe(0);
    expect(pic.w).toBeGreaterThan(740);
    await keysOffPicture(page);
    const cdp = await page.context().newCDPSession(page);
    const before = await me(page);
    // hold right: the right arrow, lit and sunk
    await send(cdp, 'touchStart', [{ ...keys[RIGHT], id: 1 }]);
    expect(await bits(page)).toBe(2);
    expect((await keysOnScreen(page))[0][RIGHT].sunk).toBe(true);
    expect((await keysOnScreen(page))[0][LEFT].sunk).toBe(false);
    // the bomber walks: the same finger slides round the arrows until a way is open (its corner is random)
    let moved = false;
    for (const dir of [RIGHT, DOWN, LEFT, UP]) {
      await send(cdp, 'touchMove', [{ ...keys[dir], id: 1 }]);
      await page.waitForTimeout(500);
      const now = await me(page);
      if (now.x !== before.x || now.y !== before.y) {
        moved = true;
        break;
      }
    }
    expect(moved).toBe(true);
    // the same finger slides to down, then to left: it turns without lifting
    await send(cdp, 'touchMove', [{ ...keys[DOWN], id: 1 }]);
    expect(await bits(page)).toBe(4);
    await send(cdp, 'touchMove', [{ ...keys[LEFT], id: 1 }]);
    expect(await bits(page)).toBe(8);
    expect((await keysOnScreen(page))[0][DOWN].sunk).toBe(false);
    // a second finger on the bomb key: walking and the bomb at once; a third on up: a diagonal
    await send(cdp, 'touchStart', [{ ...keys[LEFT], id: 1 }, { ...keys[A], id: 2 }]);
    expect(await bits(page)).toBe(8 | 16);
    await send(cdp, 'touchStart', [{ ...keys[LEFT], id: 1 }, { ...keys[A], id: 2 }, { ...keys[UP], id: 3 }]);
    expect(await bits(page)).toBe(8 | 16 | 1);
    // the walking finger lifts: the other two keys stay held
    await send(cdp, 'touchEnd', [{ ...keys[LEFT], id: 1 }]);
    expect(await bits(page)).toBe(16 | 1);
    await send(cdp, 'touchEnd', []);
    expect(await bits(page)).toBe(0);
    // the special
    await send(cdp, 'touchStart', [{ ...keys[B], id: 4 }]);
    expect(await bits(page)).toBe(32);
    await send(cdp, 'touchEnd', []);
    expect(errors).toEqual([]);
  });

  test('one player on the right: the same cluster in the right corner, the picture against the left edge', async ({ page }) => {
    await startRound(page);
    await page.evaluate(() => (window as unknown as W).__boombuds.app.touch.setSides(['right']));
    const sets = await keysOnScreen(page);
    expect(sets).toHaveLength(1);
    const [keys] = sets;
    for (const k of keys) expect(k.x).toBeGreaterThan(724);
    // not mirrored: still B above A to its left, then the arrows
    expect(keys[B].x).toBeLessThan(keys[A].x);
    expect(keys[A].x).toBeLessThan(keys[LEFT].x);
    const pic = await picture(page);
    expect(pic.x).toBe(0);
    expect(pic.w).toBeGreaterThan(740);
    await keysOffPicture(page);
    const cdp = await page.context().newCDPSession(page);
    await send(cdp, 'touchStart', [{ ...keys[UP], id: 1 }, { ...keys[A], id: 2 }]);
    expect(await bits(page, 'right')).toBe(1 | 16);
    expect(await bits(page, 'left')).toBe(0);
    await send(cdp, 'touchEnd', []);
  });

  test('two players: a cluster in each bottom corner, the picture above them, and their fingers never mix', async ({ page }) => {
    await startRound(page);
    await page.evaluate(() => (window as unknown as W).__boombuds.app.touch.setPlayers(2));
    const [mine, theirs] = await keysOnScreen(page);
    // the same cluster on both sides, not mirrored
    for (const k of mine) expect(k.x).toBeLessThan(300);
    for (const k of theirs) expect(k.x).toBeGreaterThan(724);
    for (const set of [mine, theirs]) {
      expect(set[B].x).toBeLessThan(set[A].x);
      expect(set[A].x).toBeLessThan(set[LEFT].x);
    }
    const pic = await picture(page);
    expect(Math.abs(pic.x + pic.w / 2 - 512)).toBeLessThan(2);
    expect(pic.h).toBeGreaterThan(500);
    await keysOffPicture(page);
    const cdp = await page.context().newCDPSession(page);
    // left player walks up, right player walks down and bombs, all at once
    await send(cdp, 'touchStart', [{ ...mine[UP], id: 1 }, { ...theirs[DOWN], id: 2 }, { ...theirs[A], id: 3 }]);
    expect(await bits(page, 'left')).toBe(1);
    expect(await bits(page, 'right')).toBe(4 | 16);
    // the left player's finger slides along their arrows: theirs are unchanged
    await send(cdp, 'touchMove', [{ ...mine[RIGHT], id: 1 }, { ...theirs[DOWN], id: 2 }, { ...theirs[A], id: 3 }]);
    expect(await bits(page, 'left')).toBe(2);
    expect(await bits(page, 'right')).toBe(4 | 16);
    // the right player's finger slides to their left arrow; the left player's special
    await send(cdp, 'touchMove', [{ ...mine[RIGHT], id: 1 }, { ...theirs[LEFT], id: 2 }, { ...theirs[A], id: 3 }]);
    await send(cdp, 'touchStart', [{ ...mine[RIGHT], id: 1 }, { ...theirs[LEFT], id: 2 }, { ...theirs[A], id: 3 }, { ...mine[B], id: 4 }]);
    expect(await bits(page, 'left')).toBe(2 | 32);
    expect(await bits(page, 'right')).toBe(8 | 16);
    await send(cdp, 'touchEnd', []);
    expect(await bits(page, 'left')).toBe(0);
    expect(await bits(page, 'right')).toBe(0);
  });

  test('the keys stay between rounds (the menus are worked with them too), and the picture has the whole screen again', async ({ page }) => {
    await startRound(page);
    await key(page, 'F10', 1500); // end the round -> results
    expect((await touchesOf(page)).mode).toBe('keys');
    const pic = await picture(page);
    expect(pic.h).toBe(640);
  });
});

test.describe('a tablet-sized screen, the keys in the modern menus', () => {
  test.use({ viewport: { width: 1024, height: 640 }, hasTouch: true });
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      const KEY = 'boombuds.settings.v1';
      localStorage.setItem(KEY, JSON.stringify({ ...JSON.parse(localStorage.getItem(KEY) ?? '{}'), classicMenus: 0 }));
    });
  });

  test('a lone touch player chooses the right side in Local Game and plays against the computer there', async ({ page }) => {
    await page.goto('/');
    await page.waitForFunction(() => !!(window as unknown as W).__boombuds, null, { timeout: 30_000 });
    await page.evaluate(() => (window as unknown as W).__boombuds.app.setTouchMode(true));
    await page.getByRole('button', { name: 'Local Game' }).click();
    await page.getByRole('button', { name: /^controls of / }).first().click();
    await page.getByRole('button', { name: /^Touch, right side/ }).click();
    await page.getByRole('button', { name: /Add computer player/ }).click();
    await page.getByRole('button', { name: /Add computer player/ }).click();
    await page.getByRole('button', { name: 'Start ▶' }).click();
    await page.waitForFunction(() => !!(window as unknown as W).__boombuds.game.runner, null, { timeout: 15_000 });
    await page.waitForTimeout(4000);
    const sets = await keysOnScreen(page);
    expect(sets).toHaveLength(1);
    for (const k of sets[0]) expect(k.x).toBeGreaterThan(724);
    expect((await picture(page)).x).toBe(0);
    await keysOffPicture(page);
    const cdp = await page.context().newCDPSession(page);
    await send(cdp, 'touchStart', [{ ...sets[0][A], id: 1 }]);
    expect(await bits(page, 'right')).toBe(16);
    await send(cdp, 'touchEnd', []);
  });
});

test.describe('a tablet-sized screen, the keys: a side is kept', () => {
  test.use({ viewport: { width: 1024, height: 640 }, hasTouch: true });
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      const KEY = 'boombuds.settings.v1';
      localStorage.setItem(KEY, JSON.stringify({ ...JSON.parse(localStorage.getItem(KEY) ?? '{}'), classicMenus: 0 }));
    });
  });

  test('when the driver leaves, the passenger keeps the right-hand keys (not the whole set on the left)', async ({ page }) => {
    await page.goto('/');
    await page.waitForFunction(() => !!(window as unknown as W).__boombuds, null, { timeout: 30_000 });
    await page.evaluate(() => (window as unknown as W).__boombuds.app.setTouchMode(true));
    await page.getByRole('button', { name: 'Local Game' }).click();
    // player 1 on the left, a second touch player on the right
    await page.getByRole('button', { name: /^controls of / }).first().click();
    await page.getByRole('button', { name: /^Touch, left side/ }).click();
    await page.getByRole('button', { name: '＋ Add player' }).click();
    await page.getByRole('button', { name: /^Touch, right side/ }).click();
    await expect(page.getByRole('button', { name: /^controls of / })).toHaveCount(2);
    // the driver leaves: the passenger is still on the right side
    await page.getByRole('button', { name: /^remove / }).first().click();
    await expect(page.getByRole('button', { name: /^controls of / })).toHaveCount(1);
    await expect(page.getByRole('button', { name: /^controls of / })).toHaveText(/Touch, right side/);
    // and plays there, alone against the computer
    await page.getByRole('button', { name: /Add computer player/ }).click();
    await page.getByRole('button', { name: 'Start ▶' }).click();
    await page.waitForFunction(() => !!(window as unknown as W).__boombuds.game.runner, null, { timeout: 15_000 });
    await page.waitForTimeout(3000);
    const sets = await keysOnScreen(page);
    expect(sets).toHaveLength(1);
    for (const k of sets[0]) expect(k.x).toBeGreaterThan(724);
    await keysOffPicture(page);
  });
});

test.describe('a tablet-sized screen, drag anywhere (chosen in Options)', () => {
  test.use({ viewport: { width: 1024, height: 640 }, hasTouch: true });
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      const KEY = 'boombuds.settings.v1';
      localStorage.setItem(KEY, JSON.stringify({ ...JSON.parse(localStorage.getItem(KEY) ?? '{}'), touchLayout: 2 }));
    });
  });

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
    expect((await touchesOf(page)).mode).toBe('buttons');
  });
});

test.describe('a phone', () => {
  test.use({ viewport: { width: 844, height: 390 }, hasTouch: true });

  test('keeps the fixed stick and buttons in rounds', async ({ page }) => {
    await startRound(page);
    expect((await touchesOf(page)).mode).toBe('buttons');
  });
});
