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
/** The keys on the screen, per player (left, right, middle): up, left, down, right, A, B, with their centres and whether they are held (M3's state layer). */
const keysOnScreen = (page: Page) =>
  page.evaluate(() =>
    ([...(window as unknown as W).__boombuds.app.touch.root.children] as HTMLElement[])
      .filter((e) => e.style.display === 'block' && e.children.length === 6)
      .map((area) => ([...area.children] as HTMLElement[]).map((k) => {
        const r = k.getBoundingClientRect();
        return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), held: k.style.backgroundImage !== 'none' && k.style.backgroundImage !== '', moved: k.style.transform !== '' && k.style.transform !== 'none', rect: { x: r.x, y: r.y, w: r.width, h: r.height } };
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

  test('one player: one cluster on the left, the picture centred above it; a key per finger, walk and bomb at once, slide from arrow to arrow; a held key shows a state layer and does not move', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await startRound(page);
    expect((await touchesOf(page)).mode).toBe('keys');
    const sets = await keysOnScreen(page);
    expect(sets).toHaveLength(1);
    const [keys] = sets;
    expect(keys).toHaveLength(6);
    // the whole cluster on the left: B above A, as wide and in line, the arrows to the right of A, rows aligned
    for (const k of keys) expect(k.x).toBeLessThan(300);
    expect(keys[B].rect).toEqual({ ...keys[A].rect, y: keys[A].rect.y - 58 });
    expect(keys[B].rect.y).toBe(keys[UP].rect.y);
    expect(keys[A].rect.y).toBe(keys[LEFT].rect.y);
    expect(keys[LEFT].rect.x - (keys[A].rect.x + keys[A].rect.w)).toBe(10);
    expect([keys[A].rect.w, keys[A].rect.h, keys[LEFT].rect.w]).toEqual([62, 48, 48]);
    // flat: no relief edge, a 7 px corner, the thin light border and the faint fill
    const look = await page.evaluate(() => {
      const area = ([...(window as unknown as W).__boombuds.app.touch.root.children] as HTMLElement[]).find((e) => e.style.display === 'block' && e.children.length === 6)!;
      const k = area.children[0] as HTMLElement;
      const cs = getComputedStyle(k);
      return [cs.boxShadow, cs.borderTopLeftRadius, cs.borderTopWidth, cs.borderTopColor, cs.backgroundColor];
    });
    expect(look).toEqual(['none', '7px', '2px', 'rgba(255, 255, 255, 0.5)', 'rgba(255, 255, 255, 0.16)']);
    // the picture centred above it, at the top
    const pic = await picture(page);
    expect(pic).toEqual({ x: 164, y: 0, w: 696, h: 522, scale: expect.any(Number) });
    await keysOffPicture(page);
    const cdp = await page.context().newCDPSession(page);
    const before = await me(page);
    // hold right: the right arrow has its state layer, and stays where it is
    await send(cdp, 'touchStart', [{ ...keys[RIGHT], id: 1 }]);
    expect(await bits(page)).toBe(2);
    const held = (await keysOnScreen(page))[0];
    expect(held[RIGHT].held).toBe(true);
    expect(held[RIGHT].moved).toBe(false);
    expect(held[RIGHT].rect).toEqual(keys[RIGHT].rect);
    expect(held[LEFT].held).toBe(false);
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
    expect((await keysOnScreen(page))[0][DOWN].held).toBe(false);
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

  test('one player on the right: the same cluster in the right corner, the picture in the same place', async ({ page }) => {
    await startRound(page);
    await page.evaluate(() => (window as unknown as W).__boombuds.app.touch.setSides(['right']));
    const sets = await keysOnScreen(page);
    expect(sets).toHaveLength(1);
    const [keys] = sets;
    for (const k of keys) expect(k.x).toBeGreaterThan(724);
    // not mirrored: still B above A, then the arrows
    expect(keys[B].x).toBe(keys[A].x);
    expect(keys[A].x).toBeLessThan(keys[LEFT].x);
    const pic = await picture(page);
    expect([pic.x, pic.w]).toEqual([164, 696]);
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
      expect(set[B].x).toBe(set[A].x);
      expect(set[A].x).toBeLessThan(set[LEFT].x);
    }
    const pic = await picture(page);
    expect([pic.x, pic.w, pic.h]).toEqual([164, 696, 522]);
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
    expect((await picture(page)).x).toBe(164);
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

test.describe('a screen that takes five fingers: Touch, middle', () => {
  test.use({ viewport: { width: 1024, height: 640 }, hasTouch: true });
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, 'maxTouchPoints', { configurable: true, get: () => 10 });
      const KEY = 'boombuds.settings.v1';
      localStorage.setItem(KEY, JSON.stringify({ ...JSON.parse(localStorage.getItem(KEY) ?? '{}'), classicMenus: 0 }));
    });
  });

  async function lobby(page: Page): Promise<void> {
    await page.goto('/');
    await page.waitForFunction(() => !!(window as unknown as W).__boombuds, null, { timeout: 30_000 });
    await page.evaluate(() => (window as unknown as W).__boombuds.app.setTouchMode(true));
    await page.getByRole('button', { name: 'Local Game' }).click();
  }

  test('a lone player picks the middle and plays there, the picture in its usual place', async ({ page }) => {
    await lobby(page);
    await page.getByRole('button', { name: /^controls of / }).first().click();
    await page.getByRole('button', { name: /^Touch, middle/ }).click();
    await page.getByRole('button', { name: /Add computer player/ }).click();
    await page.getByRole('button', { name: 'Start ▶' }).click();
    await page.waitForFunction(() => !!(window as unknown as W).__boombuds.game.runner, null, { timeout: 15_000 });
    await page.waitForTimeout(3000);
    const sets = await keysOnScreen(page);
    expect(sets).toHaveLength(1);
    const xs = sets[0].map((k) => k.rect.x);
    expect(Math.abs(Math.min(...xs) + 118 - 512)).toBeLessThan(1);
    expect(await picture(page)).toEqual({ x: 164, y: 0, w: 696, h: 522, scale: expect.any(Number) });
    await keysOffPicture(page);
    const cdp = await page.context().newCDPSession(page);
    await send(cdp, 'touchStart', [{ ...sets[0][DOWN], id: 1 }, { ...sets[0][A], id: 2 }]);
    expect(await bits(page, 'middle')).toBe(4 | 16);
    expect(await bits(page, 'left')).toBe(0);
    await send(cdp, 'touchEnd', []);
  });

  test('the Controls dialog draws the keys as they are: the bomb and special keys 1.25 keys wide, in line', async ({ page }) => {
    await lobby(page);
    await page.getByRole('button', { name: /^controls of / }).first().click();
    const drawn = await page.evaluate(() => {
      const svg = document.querySelector('.modal svg.cart-svg.touch')!;
      const r = (sel: string) => [...svg.querySelectorAll(sel)].map((e) => ['x', 'y', 'width', 'height'].map((a) => Number(e.getAttribute(a))));
      return { special: r('rect.special'), bomb: r('rect.bomb'), move: r('rect.move') };
    });
    const [[sx, sy, sw, sh]] = drawn.special;
    const [[bx, by, bw, bh]] = drawn.bomb;
    expect([bx, bw, bh]).toEqual([sx, sw, sh]);
    expect(by - sy).toBe(28);
    expect(drawn.move.map((m) => m[2])).toEqual([23, 23, 23, 23]);
    expect(sw).toBe(30); // floor(1.25 x 28) - 5, as 62 is to 48
    // the bottom row: the bomb key, a gap, the left arrow
    const left = drawn.move.find((m) => m[1] === by)!;
    expect(left[0] - (bx + bw)).toBe(5);
  });

  test('three players: left, middle and right, each on their own keys at once', async ({ page }) => {
    await lobby(page);
    await page.getByRole('button', { name: /^controls of / }).first().click();
    await page.getByRole('button', { name: /^Touch, left side/ }).click();
    for (const place of ['middle', 'right side']) {
      await page.getByRole('button', { name: '＋ Add player' }).click();
      await page.getByRole('button', { name: new RegExp(`^Touch, ${place}`) }).click();
    }
    const cards = page.getByRole('button', { name: /^controls of / });
    await expect(cards).toHaveCount(3);
    await expect(cards.nth(0)).toHaveText(/left side/);
    await expect(cards.nth(1)).toHaveText(/middle/);
    await expect(cards.nth(2)).toHaveText(/right side/);
    await page.getByRole('button', { name: 'Start ▶' }).click();
    await page.waitForFunction(() => !!(window as unknown as W).__boombuds.game.runner, null, { timeout: 15_000 });
    await page.waitForTimeout(3000);
    const [l, r, m] = await keysOnScreen(page);
    expect(m).toBeDefined();
    await keysOffPicture(page);
    const cdp = await page.context().newCDPSession(page);
    // ESC: in the top left corner with a player on the left; the right without one; a lone middle player's: the left
    const esc = async (sides: string[]) => {
      await page.evaluate((s) => (window as unknown as W).__boombuds.app.touch.setSides(s), sides);
      return page.evaluate(() => {
        const e = ([...(window as unknown as W).__boombuds.app.touch.root.children] as HTMLElement[]).find((x) => x.textContent === 'ESC')!;
        const r = e.getBoundingClientRect();
        return r.x < 512 ? 'left' : 'right';
      });
    };
    const corners: Record<string, string> = {};
    for (const sides of [['left'], ['right'], ['middle'], ['left', 'right'], ['left', 'middle'], ['middle', 'right'], ['left', 'middle', 'right']]) corners[sides.join('+')] = await esc(sides);
    expect(corners).toEqual({ left: 'left', right: 'right', middle: 'left', 'left+right': 'left', 'left+middle': 'left', 'middle+right': 'right', 'left+middle+right': 'left' });
    await page.evaluate(() => (window as unknown as W).__boombuds.app.touch.setSides(['left', 'middle', 'right']));
    await send(cdp, 'touchStart', [{ ...l[UP], id: 1 }, { ...m[LEFT], id: 2 }, { ...r[A], id: 3 }, { ...m[B], id: 4 }]);
    expect(await bits(page, 'left')).toBe(1);
    expect(await bits(page, 'middle')).toBe(8 | 32);
    expect(await bits(page, 'right')).toBe(16);
    // the middle finger slides along its arrows: the others are unchanged
    await send(cdp, 'touchMove', [{ ...l[UP], id: 1 }, { ...m[RIGHT], id: 2 }, { ...r[A], id: 3 }, { ...m[B], id: 4 }]);
    expect(await bits(page, 'middle')).toBe(2 | 32);
    expect(await bits(page, 'left')).toBe(1);
    await send(cdp, 'touchEnd', []);
  });

  test('when the middle player leaves, left and right keep their places', async ({ page }) => {
    await lobby(page);
    await page.getByRole('button', { name: /^controls of / }).first().click();
    await page.getByRole('button', { name: /^Touch, middle/ }).click();
    await page.getByRole('button', { name: '＋ Add player' }).click();
    await page.getByRole('button', { name: /^Touch, right side/ }).click();
    await page.getByRole('button', { name: /^remove / }).first().click();
    const cards = page.getByRole('button', { name: /^controls of / });
    await expect(cards).toHaveCount(1);
    await expect(cards).toHaveText(/right side/);
  });
});

test.describe('a screen that takes fewer fingers', () => {
  test.use({ viewport: { width: 1024, height: 640 }, hasTouch: true });
  test('offers no middle', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, 'maxTouchPoints', { configurable: true, get: () => 2 });
      const KEY = 'boombuds.settings.v1';
      localStorage.setItem(KEY, JSON.stringify({ ...JSON.parse(localStorage.getItem(KEY) ?? '{}'), classicMenus: 0 }));
    });
    await page.goto('/');
    await page.waitForFunction(() => !!(window as unknown as W).__boombuds, null, { timeout: 30_000 });
    await page.evaluate(() => (window as unknown as W).__boombuds.app.setTouchMode(true));
    await page.getByRole('button', { name: 'Local Game' }).click();
    await page.getByRole('button', { name: /^controls of / }).first().click();
    await expect(page.getByRole('button', { name: /^Touch, right side/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Touch, middle/ })).toHaveCount(0);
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

test.describe('everybody here is out: the keys set the fast-forward, as the keyboard\'s arrows do', () => {
  test.use({ viewport: { width: 1024, height: 640 }, hasTouch: true });
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, 'maxTouchPoints', { configurable: true, get: () => 10 });
      const KEY = 'boombuds.settings.v1';
      localStorage.setItem(KEY, JSON.stringify({ ...JSON.parse(localStorage.getItem(KEY) ?? '{}'), classicMenus: 0 }));
    });
  });
  type R = { s: { tick: number; players: { alive: number }[] }; ffSpeed: number; ffPaused: boolean; menu: unknown };
  type G = { runner: R | null; session: { isLocalHuman(i: number): boolean } };
  const runner = (page: Page) => page.evaluate(() => {
    const r = ((window as unknown as { __boombuds: { game: G } }).__boombuds.game.runner)!;
    return { tick: r.s.tick, speed: r.ffSpeed, paused: r.ffPaused, menu: !!r.menu };
  });

  /** A Local Game with these touch players and the computer, every person taken off the field. */
  async function spectate(page: Page, sets: string[]): Promise<void> {
    await page.goto('/');
    await page.waitForFunction(() => !!(window as unknown as W).__boombuds, null, { timeout: 30_000 });
    await page.evaluate(() => (window as unknown as W).__boombuds.app.setTouchMode(true));
    await page.getByRole('button', { name: 'Local Game' }).click();
    await page.getByRole('button', { name: /^controls of / }).first().click();
    await page.getByRole('button', { name: new RegExp(`^${sets[0]}`) }).click();
    for (const s of sets.slice(1)) {
      await page.getByRole('button', { name: '＋ Add player' }).click();
      await page.getByRole('button', { name: new RegExp(`^${s}`) }).click();
    }
    await page.getByRole('button', { name: /Add computer player/ }).click();
    await page.getByRole('button', { name: 'Start ▶' }).click();
    await page.waitForFunction(() => !!(window as unknown as W).__boombuds.game.runner, null, { timeout: 15_000 });
    await page.waitForTimeout(2500);
    await page.evaluate(() => {
      const g = (window as unknown as { __boombuds: { game: G } }).__boombuds.game;
      g.runner!.s.players.forEach((p, i) => {
        if (g.session.isLocalHuman(i)) p.alive = 0;
      });
    });
  }
  const tap = async (cdp: CDPSession, k: { x: number; y: number }) => {
    await send(cdp, 'touchStart', [{ ...k, id: 1 }]);
    await send(cdp, 'touchEnd', []);
  };

  for (const sets of [['Touch, left side'], ['Touch, middle'], ['Touch, left side', 'Touch, right side'], ['Touch, left side', 'Touch, middle', 'Touch, right side']]) {
    test(`${sets.map((x) => x.replace('Touch, ', '')).join(' + ')}: ← → speed, ↑ ↓ pause on every cluster, held keys repeat; the note is over no key`, async ({ page }) => {
      await spectate(page, sets);
      await expect(page.getByText('▶▶ 4×')).toBeVisible();
      const clusters = await keysOnScreen(page);
      expect(clusters).toHaveLength(sets.length);
      // (a car's screen: no room to raise them, the picture is right above every cluster)
      for (const c of clusters) expect(Math.round(Math.max(...c.map((k) => k.rect.y + k.rect.h)))).toBe(634);
      // the note is at the foot of the picture, over none of the keys that set it
      const note = (await page.getByRole('status').filter({ hasText: '▶▶' }).boundingBox())!;
      const pic = await picture(page);
      expect(note.y + note.height).toBeLessThanOrEqual(pic.y + pic.h);
      for (const c of clusters) for (const k of c) expect(apart({ x: note.x, y: note.y, w: note.width, h: note.height }, k.rect)).toBe(true);
      const cdp = await page.context().newCDPSession(page);
      // ↑ pauses (on the last cluster): the round stands still
      const last = clusters[clusters.length - 1];
      await tap(cdp, last[UP]);
      await expect(page.getByText(/Paused · ↑↓ resume/)).toBeVisible();
      const tp = (await runner(page)).tick;
      await page.waitForTimeout(400);
      expect((await runner(page)).tick).toBe(tp);
      // → and ← on every cluster: one step each, like a key press
      for (const c of clusters) {
        await tap(cdp, c[RIGHT]);
        expect((await runner(page)).speed).toBe(5);
        await tap(cdp, c[LEFT]);
        expect((await runner(page)).speed).toBe(4);
      }
      // held: it repeats after half a second, then every 80 ms (up to 8×)
      await send(cdp, 'touchStart', [{ ...clusters[0][RIGHT], id: 1 }]);
      await page.waitForTimeout(800);
      await send(cdp, 'touchEnd', []);
      expect((await runner(page)).speed).toBe(8);
      // the bomb and special keys do nothing here (as Enter does on a keyboard); ESC is its own key
      await tap(cdp, clusters[0][A]);
      await tap(cdp, clusters[0][B]);
      expect(await runner(page)).toMatchObject({ speed: 8, paused: true, menu: false });
      // ↓ goes on
      await tap(cdp, last[DOWN]);
      await expect.poll(async () => (await runner(page)).tick).toBeGreaterThan(tp);
      expect((await runner(page)).paused).toBe(false);
    });
  }
});

test.describe('a 16:9 screen: the keys are raised off the bottom edge where the picture leaves room', () => {
  test.use({ viewport: { width: 1920, height: 1080 }, hasTouch: true });
  test('the corner clusters 42 px (0.53 of a pitch of 80) up, the middle one not; they still play; ESC stays', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, 'maxTouchPoints', { configurable: true, get: () => 10 });
      const KEY = 'boombuds.settings.v1';
      localStorage.setItem(KEY, JSON.stringify({ ...JSON.parse(localStorage.getItem(KEY) ?? '{}'), classicMenus: 0 }));
    });
    await page.goto('/');
    await page.waitForFunction(() => !!(window as unknown as W).__boombuds, null, { timeout: 30_000 });
    await page.evaluate(() => (window as unknown as W).__boombuds.app.setTouchMode(true));
    await page.getByRole('button', { name: 'Local Game' }).click();
    await page.getByRole('button', { name: /^controls of / }).first().click();
    await page.getByRole('button', { name: /^Touch, left side/ }).click();
    for (const place of ['middle', 'right side']) {
      await page.getByRole('button', { name: '＋ Add player' }).click();
      await page.getByRole('button', { name: new RegExp(`^Touch, ${place}`) }).click();
    }
    await page.getByRole('button', { name: 'Start ▶' }).click();
    await page.waitForFunction(() => !!(window as unknown as W).__boombuds.game.runner, null, { timeout: 15_000 });
    await page.waitForTimeout(3000);
    const [l, r, m] = await keysOnScreen(page);
    const bottom = (c: { rect: Rect }[]) => Math.round(Math.max(...c.map((k) => k.rect.y + k.rect.h)));
    expect([bottom(l), bottom(r), bottom(m)]).toEqual([1080 - 6 - 42, 1080 - 6 - 42, 1080 - 6]);
    await keysOffPicture(page);
    const esc = await page.evaluate(() => {
      const e = ([...(window as unknown as W).__boombuds.app.touch.root.children] as HTMLElement[]).find((x) => x.textContent === 'ESC')!;
      const b = e.getBoundingClientRect();
      return [b.x, b.y];
    });
    expect(esc).toEqual([6, 6]);
    const cdp = await page.context().newCDPSession(page);
    await send(cdp, 'touchStart', [{ ...l[UP], id: 1 }, { ...r[A], id: 2 }]);
    expect(await bits(page, 'left')).toBe(1);
    expect(await bits(page, 'right')).toBe(16);
    await send(cdp, 'touchEnd', []);
  });
});
