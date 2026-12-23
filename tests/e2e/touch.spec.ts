// The on-screen controls with real touches (several fingers at once, through the DevTools touch input). On a
// tablet-sized screen: the keys by default (a key per finger, walking and bombing at once, sliding from arrow to
// arrow, each of two players on their own panel); chosen in Options, a round played by dragging anywhere (the stick
// follows the finger, only the bomb key lays a bomb), each of two players in their own half, the fixed controls
// outside rounds. On a phone, the stick. One player on a phone or a tablet (a touch screen alone: isMobile) plays a
// match upright, turned where the screen is held sideways. The menus follow the device: only a match played sideways
// asks for it to be turned. KEY 0 of the 1997 menus plays with the touch controls (round.ts touchKey0).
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
  // a touch screen with a mouse too (a laptop's), where a lone player is not made to play upright: Chrome's touch
  // emulation takes the fine pointer away; a phone's tests (__touchAlone) keep it away
  await page.addInitScript(() => {
    const mm = window.matchMedia.bind(window);
    window.matchMedia = (q: string) => {
      if ((window as unknown as { __touchAlone?: boolean }).__touchAlone || !/^\(pointer:\s*fine\)$/.test(q.trim())) return mm(q);
      const no = () => undefined;
      return { matches: true, media: q, onchange: null, addEventListener: no, removeEventListener: no, addListener: no, removeListener: no, dispatchEvent: () => false } as unknown as MediaQueryList;
    };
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
  // title -> main menu -> Start Game -> player setup (KEY 0 + AI 3) -> options -> round: Enter until the round is on
  // (a busy machine draws the menus late, and a key pressed before a screen is up is not taken)
  for (let i = 0; i < 30 && !(await page.evaluate(() => !!(window as unknown as W).__boombuds.game.runner)); i++) await key(page, 'Enter', 1500);
  await page.waitForFunction(() => !!(window as unknown as W).__boombuds.game.runner, null, { timeout: 10_000 });
  // (a touch screen that has been touched)
  await page.evaluate(() => (window as unknown as W).__boombuds.app.setTouchMode(true));
  await settle(page, 2500); // the round's first seconds
}

/** The round laid out for its controls (round.ts playRound), then these milliseconds more. */
async function settle(page: Page, ms: number): Promise<void> {
  await page.waitForFunction(() => (window as unknown as { __boombuds: { app: { roundLayout: boolean } } }).__boombuds.app.roundLayout, null, { timeout: 30_000 });
  await page.waitForTimeout(ms);
}

const touchesOf = (page: Page) => page.evaluate(() => { const t = (window as unknown as W).__boombuds.app.touch; return { zones: t.zones, mode: t.mode }; });
/** The keys on the screen, per player (left, right, middle): up, left, down, right, A, B, with their centres and whether they are held (M3's state layer). */
const keysOnScreen = (page: Page) =>
  page.evaluate(() => {
    const sets =
    ([...(window as unknown as W).__boombuds.app.touch.root.children] as HTMLElement[])
      .filter((e) => e.style.display === 'block' && e.children.length === 6)
      .map((area) => ([...area.children] as HTMLElement[]).map((k) => {
        const r = k.getBoundingClientRect();
        return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), held: k.style.backgroundImage !== 'none' && k.style.backgroundImage !== '', moved: k.style.transform !== '' && k.style.transform !== 'none', rect: { x: r.x, y: r.y, w: r.width, h: r.height } };
      }));
    // one player's two-thumb keys (the actions in one set, the arrows in the other): one player's six keys
    if (sets.length === 2 && sets[0][0].rect.w === 0 && sets[1][4].rect.w === 0) return [sets[0].map((k, i) => (k.rect.w ? k : sets[1][i]))];
    return sets;
  });
const UP = 0, LEFT = 1, DOWN = 2, RIGHT = 3, A = 4, B = 5;
const picture = (page: Page) => page.evaluate(() => ({ ...(window as unknown as W).__boombuds.app.renderer.viewport }));
const apart = (a: Rect, b: Rect) => a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
/** The picture where the layout puts it, to a pixel (the renderer keeps it on whole device pixels). */
function near(pic: Rect, want: Partial<Rect>): void {
  for (const [k, v] of Object.entries(want)) expect(Math.abs(pic[k as keyof Rect] - (v as number)), `${k}: ${JSON.stringify(pic)}`).toBeLessThanOrEqual(1);
}
/** The car edition (window.CarEdition), as its app sets it before the game starts. */
const carEdition = (page: Page) => page.addInitScript(() => ((window as unknown as { CarEdition: unknown }).CarEdition = { version: 1 }));
/** No key on the screen is over the round's picture. */
async function keysOffPicture(page: Page): Promise<void> {
  const pic = await picture(page);
  for (const set of await keysOnScreen(page)) for (const k of set) expect(apart(k.rect, pic), JSON.stringify({ key: k.rect, pic })).toBe(true);
}
const bits = (page: Page, side = 'both') => page.evaluate((side) => (window as unknown as W).__boombuds.app.touch.bits(side), side);
/** No touch control has a shadow of any kind (Material Design 3: flat), nor a filter over its glyphs. */
async function noShadow(page: Page): Promise<void> {
  const shadows = await page.evaluate(() =>
    [...(window as unknown as W).__boombuds.app.touch.root.querySelectorAll('*')].flatMap((e) => {
      const out: string[] = [];
      for (const pseudo of [null, '::before', '::after']) {
        const cs = getComputedStyle(e, pseudo);
        for (const [k, v] of [['box-shadow', cs.boxShadow], ['text-shadow', cs.textShadow], ['filter', cs.filter]]) if (v && v !== 'none') out.push(`${e.tagName}${pseudo ?? ''} ${k}: ${v}`);
      }
      return out;
    }),
  );
  expect(shadows).toEqual([]);
}
/** The action keys on the screen (the special and the bomb key of every panel and of the zones): their centres, sizes,
 * faces and whether they are held. */
const actionKeys = (page: Page) =>
  page.evaluate(() =>
    ([...(window as unknown as W).__boombuds.app.touch.root.querySelectorAll('[aria-label="Bomb"],[aria-label="Special"]')] as HTMLElement[])
      .filter((e) => e.getClientRects().length && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0)
      .map((e) => {
        const r = e.getBoundingClientRect();
        const cs = getComputedStyle(e);
        return { label: e.getAttribute('aria-label')!, x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height, rect: { x: r.x, y: r.y, w: r.width, h: r.height }, face: cs.backgroundColor, radius: cs.borderTopLeftRadius, border: `${cs.borderTopWidth} ${cs.borderTopColor}`, layer: cs.backgroundImage };
      }));
const me = (page: Page) => page.evaluate(() => ({ ...(window as unknown as W).__boombuds.game.runner!.s.players[0] }));

async function send(cdp: CDPSession, type: 'touchStart' | 'touchMove' | 'touchEnd', points: Touch[]): Promise<void> {
  await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p) => ({ x: p.x, y: p.y, id: p.id })) });
  // (moves reach the page with its next frame)
  await new Promise((r) => setTimeout(r, 60));
}

test.describe('a tablet-sized screen, the keys (the default)', () => {
  test.use({ viewport: { width: 1024, height: 640 }, hasTouch: true });

  test('one player with a mouse too (no upright): one panel in the bottom left corner, the special above the bomb key, then the arrows, the picture beside it; a key per finger, walk and bomb at once, slide from arrow to arrow; a held key shows a state layer and does not move', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await startRound(page);
    expect((await touchesOf(page)).mode).toBe('keys');
    // (a laptop's touch screen: no upright match)
    expect(await page.evaluate(() => document.body.classList.contains('bb-upright'))).toBe(false);
    const sets = await keysOnScreen(page);
    expect(sets).toHaveLength(1);
    const [keys] = sets;
    expect(keys).toHaveLength(6);
    // one panel: B above A, as wide and in line, then the arrows' inverted T a key gap further, the rows aligned
    expect(keys[B].rect).toEqual({ ...keys[A].rect, y: keys[A].rect.y - 58 });
    expect(keys[B].rect.y).toBe(keys[UP].rect.y);
    expect(keys[A].rect.y).toBe(keys[LEFT].rect.y);
    expect(keys[LEFT].rect.x - (keys[A].rect.x + keys[A].rect.w)).toBe(10);
    expect([keys[A].rect.w, keys[A].rect.h, keys[LEFT].rect.w]).toEqual([62, 48, 48]);
    // flat: no relief edge, a 7 px corner, the thin light border and the faint fill; the action keys the same key,
    // the special blue and the bomb red
    const look = await page.evaluate(() => {
      const area = ([...(window as unknown as W).__boombuds.app.touch.root.children] as HTMLElement[]).find((e) => e.style.display === 'block' && e.children.length === 6)!;
      return [0, 4, 5].map((i) => {
        const cs = getComputedStyle(area.children[i]);
        return [cs.boxShadow, cs.textShadow, cs.borderTopLeftRadius, cs.borderTopWidth, cs.borderTopColor, cs.backgroundColor];
      });
    });
    expect(look).toEqual([
      ['none', 'none', '7px', '2px', 'rgba(255, 255, 255, 0.5)', 'rgba(255, 255, 255, 0.16)'],
      ['none', 'none', '7px', '2px', 'rgba(255, 255, 255, 0.5)', 'rgba(255, 80, 60, 0.35)'],
      ['none', 'none', '7px', '2px', 'rgba(255, 255, 255, 0.5)', 'rgba(60, 140, 255, 0.35)'],
    ]);
    await noShadow(page);
    // where two players' panels are, 24 px off the foot and the side
    expect(Math.round(keys[A].rect.x)).toBe(24);
    expect(Math.round(keys[A].rect.y + 48)).toBe(640 - 24);
    // the picture beside it, the largest there is room for, the same room on either side (a fifth of a key at least)
    const pic = await picture(page);
    near(pic, { x: 269.6, y: 40.7, w: 744.8, h: 558.6 });
    // no corner keys in a round on the web: Back pauses
    expect(await page.evaluate(() => getComputedStyle(document.getElementById('corner-keys')!).display)).toBe('none');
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

  test('a lone "right side" player off the car is "Touch controls": the same panel, at the left (a lone side is the car\'s alone)', async ({ page }) => {
    await startRound(page);
    await page.evaluate(() => (window as unknown as W).__boombuds.app.touch.setSides(['right']));
    const sets = await keysOnScreen(page);
    expect(sets).toHaveLength(1);
    const [keys] = sets;
    for (const k of keys) expect(k.x).toBeLessThan(300);
    expect(keys[A].x).toBeLessThan(keys[LEFT].x);
    near(await picture(page), { x: 269.6, w: 744.8 });
    await keysOffPicture(page);
    const cdp = await page.context().newCDPSession(page);
    await send(cdp, 'touchStart', [{ ...keys[UP], id: 1 }, { ...keys[A], id: 2 }]);
    expect(await bits(page, 'right')).toBe(1 | 16);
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
    // above them: half a key (24 px) under the clusters, 10 px above them and above the picture
    near(await picture(page), { x: 185.3, y: 0, w: 653.3, h: 490 });
    expect(Math.round(Math.max(...mine.map((k) => k.rect.y + k.rect.h)))).toBe(640 - 24);
    expect(Math.round(Math.min(...mine.map((k) => k.rect.x)))).toBe(24);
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

  test('a lone touch player who chooses the right side in Local Game plays against the computer with the same panel at the left (a lone side is the car\'s alone)', async ({ page }) => {
    await page.goto('/');
    await page.waitForFunction(() => !!(window as unknown as W).__boombuds, null, { timeout: 30_000 });
    await page.evaluate(() => (window as unknown as W).__boombuds.app.setTouchMode(true));
    await page.getByRole('button', { name: 'Local Game' }).click();
    await page.getByRole('button', { name: /^controls of / }).first().click();
    await page.getByRole('button', { name: /^Touch, right side/ }).click();
    await page.getByRole('button', { name: /Add computer player/ }).click();
    await page.getByRole('button', { name: /Add computer player/ }).click();
    await page.getByRole('button', { name: 'Start ▶' }).click();
    await page.waitForFunction(() => !!(window as unknown as W).__boombuds.game.runner, null, { timeout: 30_000 });
    await settle(page, 4000);
    const sets = await keysOnScreen(page);
    expect(sets).toHaveLength(1);
    for (const k of sets[0]) expect(k.x).toBeLessThan(300);
    expect(sets[0][A].x).toBeLessThan(sets[0][LEFT].x);
    near(await picture(page), { x: 269.6 });
    await keysOffPicture(page);
    const cdp = await page.context().newCDPSession(page);
    await send(cdp, 'touchStart', [{ ...sets[0][A], id: 1 }]);
    expect(await bits(page, 'right')).toBe(16);
    await send(cdp, 'touchEnd', []);
  });

  /** Into a round of Local Game: these touch places and a computer player. */
  async function localRound(page: Page, places: string[]): Promise<void> {
    await page.goto('/');
    await page.waitForFunction(() => !!(window as unknown as W).__boombuds, null, { timeout: 30_000 });
    await page.evaluate(() => (window as unknown as W).__boombuds.app.setTouchMode(true));
    await page.getByRole('button', { name: 'Local Game' }).click();
    await page.getByRole('button', { name: /^controls of / }).first().click();
    await page.getByRole('button', { name: new RegExp(`^Touch, ${places[0]}`) }).click();
    for (const place of places.slice(1)) {
      await page.getByRole('button', { name: '＋ Add player' }).click();
      await page.getByRole('button', { name: new RegExp(`^Touch, ${place}`) }).click();
    }
    await page.getByRole('button', { name: /Add computer player/ }).click();
    await page.getByRole('button', { name: 'Start ▶' }).click();
    await page.waitForFunction(() => !!(window as unknown as W).__boombuds.game.runner, null, { timeout: 30_000 });
    await settle(page, 3000);
  }
  const box = (page: Page, sel: string) =>
    page.evaluate((sel) => {
      const e = document.querySelector(sel) as HTMLElement | null;
      if (!e || !e.getClientRects().length) return null;
      const b = e.getBoundingClientRect();
      return { x: b.x, y: b.y, w: b.width, h: b.height };
    }, sel);
  const centre = (r: Rect) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
  async function tap(page: Page, cdp: CDPSession, sel: string, holdMs = 0): Promise<void> {
    const at = centre((await box(page, sel))!);
    await send(cdp, 'touchStart', [{ ...at, id: 1 }]);
    if (holdMs) await page.waitForTimeout(holdMs);
    await send(cdp, 'touchEnd', []);
  }

  test('no corner keys in a round on the web: Back pauses, Back again resumes; the pause menu has full screen; the main screen has it at the top right', async ({ page }) => {
    // the main screen: the full-screen key alone, flush in the top right, the foot's items left of it
    await page.goto('/');
    await page.waitForFunction(() => !!(window as unknown as W).__boombuds, null, { timeout: 30_000 });
    await page.evaluate(() => (window as unknown as W).__boombuds.app.setTouchMode(true));
    await expect(page.getByRole('button', { name: 'Full screen' })).toHaveAttribute('data-corner', 'extra');
    expect(await box(page, '#corner-keys')).toEqual({ x: 1024 - 56, y: 0, w: 56, h: 48 });
    expect(await box(page, '[data-corner="pause"]')).toBeNull();
    const foot = (await box(page, '.home .foot'))!;
    expect(foot.x + foot.w).toBeLessThanOrEqual(1024 - 56 - 8);
    await localRound(page, ['left side']);
    expect(await box(page, '#corner-keys')).toBeNull();
    await keysOffPicture(page);
    // Back: the pause menu, the full-screen key with its icon in the card's top right corner
    await page.goBack();
    await expect(page.locator('#pause-root.open')).toBeVisible();
    const last = page.locator('#pause-root .pause-card > .screen-key');
    await expect(last).toHaveText('Full screen');
    await expect(last.locator('svg')).toHaveCount(1);
    // Back again: resumed, and the page stays
    await page.waitForTimeout(400);
    await page.mouse.click(5, 5); // (a tap: Chrome keeps a page's entry for Back only after one)
    await page.goBack();
    await expect(page.locator('#pause-root.open')).toHaveCount(0);
    expect(new URL(page.url()).pathname).toBe('/');
    expect(await page.evaluate(() => !!(window as unknown as W).__boombuds.game.runner)).toBe(true);
    await page.waitForTimeout(400);
    await page.mouse.click(5, 5);
    await page.goBack();
    await expect(page.locator('#pause-root.open')).toBeVisible();
    // the pause menu's full-screen key: full screen, the menu stays, its name follows
    await last.click();
    await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
    await expect(last).toHaveText('Exit full screen');
    await expect(page.locator('#pause-root.open')).toBeVisible();
    // focus let go after a tap (no ring on browsers before :focus-visible)
    expect(await page.evaluate(() => document.activeElement?.textContent)).not.toBe('Exit full screen');
    await page.getByRole('button', { name: 'Resume' }).click();
    await expect(page.locator('#pause-root.open')).toHaveCount(0);
    // the browser leaves full screen by itself (Android's Back): the round pauses, and Resume goes back to full screen
    await page.waitForTimeout(1200);
    await page.evaluate(() => document.exitFullscreen());
    await expect(page.locator('#pause-root.open')).toBeVisible();
    await page.waitForTimeout(400);
    await page.getByRole('button', { name: 'Resume' }).click();
    await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
  });

  test('the car: the pause key and the car key flush in the top right in every round, a block of the game\'s own flat keys with no outline toward the game; the pause key pauses (Esc), held it leaves the match (Ctrl-Q)', async ({ page }) => {
    await carEdition(page);
    await localRound(page, ['left side']);
    const pic = await picture(page);
    await keysOffPicture(page);
    // a lone left player: a row (a column would make the picture beside the keys smaller), the picture under it
    const corner = (await box(page, '#corner-keys'))!;
    expect(corner).toEqual({ x: 1024 - 112, y: 0, w: 112, h: 48 });
    expect(apart(corner, pic)).toBe(true);
    expect(pic.y).toBeGreaterThanOrEqual(48 + 9);
    near(pic, { x: 269.6, w: 744.8 });
    // the key in the very corner (full screen, in Chrome), the pause key beside it
    expect(await box(page, '[data-corner="extra"]')).toEqual({ x: 1024 - 56, y: 0, w: 56, h: 48 });
    expect(await box(page, '[data-corner="pause"]')).toEqual({ x: 1024 - 112, y: 0, w: 56, h: 48 });
    const look = await page.evaluate(() =>
      [...document.querySelectorAll('#corner-keys > div')].map((k) => {
        const cs = getComputedStyle(k);
        const icon = k.querySelector('svg')!.getBoundingClientRect();
        return [cs.backgroundColor, cs.boxShadow, cs.color, icon.width, icon.height, cs.borderTopWidth, cs.borderRightWidth, cs.borderBottomWidth, cs.borderLeftWidth, cs.outlineStyle];
      }),
    );
    // the keys' face, their ink at 85 % for 20 px line icons, no shadow, no outline toward the game
    for (const k of look) expect(k).toEqual(['rgba(255, 255, 255, 0.16)', 'none', 'rgba(255, 255, 255, 0.85)', 20, 20, '0px', '0px', '0px', '0px', 'none']);
    // the block's one inner corner rounded as a key's (the pause key's bottom left), the line between the two keys
    const shapes = await page.evaluate(() =>
      [...document.querySelectorAll('#corner-keys > div')].map((k) => {
        const cs = getComputedStyle(k);
        const line = getComputedStyle(k, '::before');
        const after = getComputedStyle(k, '::after');
        return { radius: [cs.borderTopLeftRadius, cs.borderTopRightRadius, cs.borderBottomRightRadius, cs.borderBottomLeftRadius].join(' '), line: line.content === 'none' ? null : [line.backgroundColor, line.width, line.top, line.bottom], after: after.content };
      }),
    );
    expect(shapes).toEqual([
      { radius: '0px 0px 0px 0px', line: null, after: 'none' },
      { radius: '0px 0px 0px 7px', line: ['rgba(255, 255, 255, 0.25)', '1px', '12px', '12px'], after: 'none' },
    ]);
    // the tokens on :root, for a host's own keys to copy (no edge, no lit colour any more)
    const tokens = await page.evaluate(() => ['--ck-face', '--ck-ink', '--ck-radius', '--ck-press', '--ck-edge', '--ck-on'].map((t) => getComputedStyle(document.documentElement).getPropertyValue(t).trim()));
    expect(tokens).toEqual(['rgba(255,255,255,0.16)', 'rgba(255,255,255,0.85)', '7px', 'rgba(255,255,255,0.1)', '', '']);
    await noShadow(page);
    const cdp = await page.context().newCDPSession(page);
    await tap(page, cdp, '[data-corner="pause"]');
    await expect(page.locator('#pause-root.open')).toBeVisible();
    // the corner keys stay over the pause menu
    expect(await box(page, '#corner-keys')).toEqual(corner);
    await page.waitForTimeout(800);
    await page.getByRole('button', { name: 'Resume' }).tap();
    await expect(page.locator('#pause-root.open')).toHaveCount(0);
    await page.waitForTimeout(500);
    await tap(page, cdp, '[data-corner="pause"]', 1000);
    await expect(page.locator('#pause-root.open')).toHaveCount(0);
    await page.waitForFunction(() => !(window as unknown as W).__boombuds.game.runner, null, { timeout: 15_000 });
    await page.waitForTimeout(500);
    // the menus: the very-corner key alone on the main screen only (full screen here: no host)
    expect(await box(page, '[data-corner="pause"]')).toBeNull();
  });

  test('the car, two players or a lone right one: the corner keys a column at the top right, clear of the picture and the keys', async ({ page }) => {
    await carEdition(page);
    await localRound(page, ['right side']);
    near(await picture(page), { x: 9.6, w: 744.8 });
    await keysOffPicture(page);
    const corner = (await box(page, '#corner-keys'))!;
    expect(corner).toEqual({ x: 968, y: 0, w: 56, h: 96 });
    expect(apart(corner, await picture(page))).toBe(true);
    for (const set of await keysOnScreen(page)) for (const k of set) expect(apart(k.rect, corner)).toBe(true);
    await page.evaluate(() => (window as unknown as W).__boombuds.app.touch.setSides(['left', 'right']));
    near(await picture(page), { x: 185.3, y: 0, w: 653.3, h: 490 });
    expect(await box(page, '#corner-keys')).toEqual({ x: 968, y: 0, w: 56, h: 96 });
  });

  test('a host app\'s key in the very corner: handed over once per place (the corner, the pause menu), nothing under it when lit, and a tap pauses the round before the host hears of it', async ({ page }) => {
    await carEdition(page);
    await page.addInitScript(() => {
      const log: string[] = [];
      (window as unknown as { hostLog: string[] }).hostLog = log;
      (window as unknown as { HostCornerKey: unknown }).HostCornerKey = {
        attach(b: HTMLElement) {
          log.push('attach');
          b.innerHTML = '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><circle cx="12" cy="12" r="8" fill="currentColor"/></svg>';
          b.setAttribute('aria-label', 'Car');
          b.classList.add('on');
        },
        tap() {
          log.push(document.querySelector('#pause-root.open') ? 'tap, paused' : 'tap, running');
        },
      };
    });
    await page.goto('/');
    await page.waitForFunction(() => !!(window as unknown as W).__boombuds, null, { timeout: 30_000 });
    // the main screen: the host's key at the top right (with or without touch)
    await expect(page.getByRole('button', { name: 'Car' })).toHaveAttribute('data-corner', 'extra');
    expect(await box(page, '#corner-keys')).toEqual({ x: 968, y: 0, w: 56, h: 48 });
    await localRound(page, ['right side']);
    const car = page.locator('#corner-keys [data-corner="extra"]');
    await expect(car).toHaveAttribute('aria-label', 'Car');
    expect(await box(page, '[data-corner="extra"]')).toEqual({ x: 968, y: 0, w: 56, h: 48 });
    // lit: nothing under its icon
    expect(await car.evaluate((e) => getComputedStyle(e, '::after').content)).toBe('none');
    const cdp = await page.context().newCDPSession(page);
    const log = () => page.evaluate(() => (window as unknown as { hostLog: string[] }).hostLog);
    await tap(page, cdp, '[data-corner="extra"]');
    await expect.poll(async () => (await log()).filter((x) => x.startsWith('tap'))).toEqual(['tap, paused']);
    await expect(page.locator('#pause-root.open')).toBeVisible();
    // handed over once for the corner key, once for the pause menu's icon
    expect((await log()).filter((x) => x === 'attach')).toHaveLength(2);
    // the pause menu's key in the card's corner: the host's icon and name; a tap calls the host, the menu stays
    const last = page.locator('#pause-root .pause-card > .screen-key');
    await expect(last).toHaveText('Car');
    await page.waitForTimeout(400);
    await last.click();
    await expect.poll(async () => (await log()).filter((x) => x.startsWith('tap'))).toEqual(['tap, paused', 'tap, paused']);
    expect((await log()).filter((x) => x === 'attach')).toHaveLength(2);
    await expect(page.locator('#pause-root.open')).toBeVisible();
  });
});

test.describe('an iPhone\'s or iPad\'s home-screen web app (no Back)', () => {
  test.use({ viewport: { width: 1194, height: 834 }, hasTouch: true });
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, 'standalone', { configurable: true, get: () => true });
      const KEY = 'boombuds.settings.v1';
      localStorage.setItem(KEY, JSON.stringify({ ...JSON.parse(localStorage.getItem(KEY) ?? '{}'), classicMenus: 0 }));
    });
  });
  const box = (page: Page, sel: string) =>
    page.evaluate((sel) => {
      const e = document.querySelector(sel) as HTMLElement | null;
      if (!e || !e.getClientRects().length) return null;
      const b = e.getBoundingClientRect();
      return { x: b.x, y: b.y, w: b.width, h: b.height };
    }, sel);

  test('a tap on the picture pauses, a hint says so as the match starts; a press, a drag or a finger from the keys does not; no corner keys', async ({ page }) => {
    await page.goto('/');
    await page.waitForFunction(() => !!(window as unknown as W).__boombuds, null, { timeout: 30_000 });
    await page.evaluate(() => (window as unknown as W).__boombuds.app.setTouchMode(true));
    await page.getByRole('button', { name: 'Local Game' }).click();
    await page.getByRole('button', { name: /^controls of / }).first().click();
    await page.getByRole('button', { name: /^Touch, left side/ }).click();
    await page.getByRole('button', { name: /Add computer player/ }).click();
    await page.getByRole('button', { name: 'Start ▶' }).click();
    await page.waitForFunction(() => !!(window as unknown as W).__boombuds.game.runner, null, { timeout: 15_000 });
    // the hint: the pause glyph in the middle of the picture, then gone within 2 s (read once the round's layout is in)
    await expect(page.locator('#board-hint.show')).toHaveCount(1);
    await page.waitForTimeout(300);
    const pic = await picture(page);
    const hint = (await box(page, '#board-hint'))!;
    expect(Math.abs(hint.x + hint.w / 2 - (pic.x + pic.w / 2))).toBeLessThanOrEqual(1);
    expect(Math.abs(hint.y + hint.h / 2 - (pic.y + pic.h / 2))).toBeLessThanOrEqual(1);
    await page.waitForTimeout(2600);
    expect(await page.evaluate(() => getComputedStyle(document.getElementById('board-hint')!).opacity)).toBe('0');
    expect(await box(page, '#corner-keys')).toBeNull();
    const cdp = await page.context().newCDPSession(page);
    const mid = { x: pic.x + pic.w / 2, y: pic.y + pic.h / 2 };
    // a long press, and a drag: no pause
    await send(cdp, 'touchStart', [{ ...mid, id: 1 }]);
    await page.waitForTimeout(450);
    await send(cdp, 'touchEnd', []);
    await send(cdp, 'touchStart', [{ ...mid, id: 2 }]);
    await send(cdp, 'touchMove', [{ x: mid.x + 30, y: mid.y, id: 2 }]);
    await send(cdp, 'touchEnd', []);
    // a finger from the keys that slides onto the picture: the keys' own
    const keys = (await keysOnScreen(page))[0];
    await send(cdp, 'touchStart', [{ ...keys[UP], id: 3 }]);
    await send(cdp, 'touchMove', [{ ...mid, id: 3 }]);
    await send(cdp, 'touchEnd', []);
    await page.waitForTimeout(300);
    await expect(page.locator('#pause-root.open')).toHaveCount(0);
    // a tap: paused; the menu has no full-screen key (the home-screen app has the whole screen already)
    await send(cdp, 'touchStart', [{ ...mid, id: 4 }]);
    await send(cdp, 'touchEnd', []);
    await expect(page.locator('#pause-root.open')).toBeVisible();
    await expect(page.locator('#pause-root .screen-key')).toHaveCount(0);
  });

  test('with the drag-anywhere zones a tap on the picture is a bomb: a tap on the timer pauses, a hint there says so as the match starts; a finger there never steers nor bombs; no pause key', async ({ page }) => {
    await page.addInitScript(() => {
      const KEY = 'boombuds.settings.v1';
      localStorage.setItem(KEY, JSON.stringify({ ...JSON.parse(localStorage.getItem(KEY) ?? '{}'), touchLayout: 2 }));
    });
    await page.goto('/');
    await page.waitForFunction(() => !!(window as unknown as W).__boombuds, null, { timeout: 30_000 });
    await page.evaluate(() => (window as unknown as W).__boombuds.app.setTouchMode(true));
    await page.getByRole('button', { name: 'Local Game' }).click();
    await page.getByRole('button', { name: /^controls of / }).first().click();
    await page.getByRole('button', { name: /^Touch, left side/ }).click();
    await page.getByRole('button', { name: /Add computer player/ }).click();
    await page.getByRole('button', { name: 'Start ▶' }).click();
    await page.waitForFunction(() => !!(window as unknown as W).__boombuds.game.runner, null, { timeout: 15_000 });
    await expect(page.locator('#board-hint.show')).toHaveCount(1);
    await page.waitForTimeout(300);
    expect((await touchesOf(page)).zones).toBe(true);
    expect(await box(page, '#corner-keys')).toBeNull();
    // the hint covers the timer: the right end of the bar above the arena (from x 514 of 640, to y 44 of 480)
    const pic = await picture(page);
    const timer = { x: pic.x + (pic.w * 514) / 640, y: pic.y, w: (pic.w * 126) / 640, h: (pic.h * 44) / 480 };
    const hint = (await box(page, '#board-hint'))!;
    for (const k of ['x', 'y', 'w', 'h'] as const) expect(Math.abs(hint[k] - timer[k])).toBeLessThanOrEqual(1);
    await page.waitForTimeout(2600);
    expect(await page.evaluate(() => getComputedStyle(document.getElementById('board-hint')!).opacity)).toBe('0');
    const cdp = await page.context().newCDPSession(page);
    const t = { x: timer.x + timer.w / 2, y: timer.y + timer.h / 2 };
    // a finger that starts on the timer and drags: no steering, no bomb, no pause
    await send(cdp, 'touchStart', [{ ...t, id: 1 }]);
    await send(cdp, 'touchMove', [{ x: t.x - 80, y: t.y + 120, id: 1 }]);
    expect(await bits(page)).toBe(0);
    await send(cdp, 'touchEnd', []);
    expect(await bits(page)).toBe(0);
    // a long press there: no bomb (a tap on the picture's own would be one), no pause
    await send(cdp, 'touchStart', [{ ...t, id: 2 }]);
    await page.waitForTimeout(450);
    await send(cdp, 'touchEnd', []);
    expect(await bits(page)).toBe(0);
    // a tap in the middle of the picture: a bomb, not the pause
    await send(cdp, 'touchStart', [{ x: pic.x + pic.w / 2, y: pic.y + pic.h / 2, id: 3 }]);
    await send(cdp, 'touchEnd', []);
    await page.waitForTimeout(300);
    await expect(page.locator('#pause-root.open')).toHaveCount(0);
    // a tap on the timer: paused
    await send(cdp, 'touchStart', [{ ...t, id: 4 }]);
    await send(cdp, 'touchEnd', []);
    await expect(page.locator('#pause-root.open')).toBeVisible();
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

  test('the car: when the driver leaves, the passenger keeps the right-hand keys (not the whole set on the left)', async ({ page }) => {
    await carEdition(page);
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
    await page.waitForFunction(() => !!(window as unknown as W).__boombuds.game.runner, null, { timeout: 30_000 });
    await settle(page, 3000);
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
    await page.waitForFunction(() => !!(window as unknown as W).__boombuds.game.runner, null, { timeout: 30_000 });
    await settle(page, 3000);
    const sets = await keysOnScreen(page);
    expect(sets).toHaveLength(1);
    const xs = sets[0].map((k) => k.rect.x);
    expect(Math.abs(Math.min(...xs) + 118 - 512)).toBeLessThan(1);
    near(await picture(page), { x: 185.3, y: 0, w: 653.3, h: 490 });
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
    await page.waitForFunction(() => !!(window as unknown as W).__boombuds.game.runner, null, { timeout: 30_000 });
    await settle(page, 3000);
    const [l, r, m] = await keysOnScreen(page);
    expect(m).toBeDefined();
    await keysOffPicture(page);
    const cdp = await page.context().newCDPSession(page);
    // no corner keys in a round on the web, whoever plays where
    for (const sides of [['left'], ['right'], ['middle'], ['left', 'right'], ['left', 'middle', 'right']]) {
      await page.evaluate((s) => (window as unknown as W).__boombuds.app.touch.setSides(s), sides);
      expect(await page.evaluate(() => getComputedStyle(document.getElementById('corner-keys')!).display)).toBe('none');
      await keysOffPicture(page);
    }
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

  test('one player drags anywhere to move; the stick follows the finger; a tap or a second finger lays no bomb, only the bomb key does, side by side with the special in the bottom left corner', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await startRound(page);
    expect((await touchesOf(page)).zones).toBe(true);
    // the action keys: the special then the bomb key in one row at the bottom left, half a key (24 px) off the foot
    // and the side
    const acts = await actionKeys(page);
    expect(acts).toHaveLength(2);
    const sp = acts.find((k) => k.label === 'Special')!;
    const bomb = acts.find((k) => k.label === 'Bomb')!;
    expect(sp.y).toBe(bomb.y);
    expect(Math.round(sp.rect.x)).toBe(24);
    expect(Math.round(bomb.rect.x - (sp.rect.x + sp.rect.w))).toBe(10);
    expect(Math.round(640 - (bomb.rect.y + bomb.rect.h))).toBe(24);
    expect([Math.round(bomb.w), Math.round(bomb.h)]).toEqual([62, 48]);
    expect([sp.face, bomb.face]).toEqual(['rgba(60, 140, 255, 0.35)', 'rgba(255, 80, 60, 0.35)']);
    // never over the picture, a fifth of a key away
    const pic = await picture(page);
    for (const k of acts) expect(k.rect.x + k.rect.w + 9.6).toBeLessThanOrEqual(pic.x + 0.5);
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
    // a second finger anywhere is no bomb, while the first one keeps steering
    await send(cdp, 'touchStart', [{ x: 600, y: 300, id: 1 }, { x: 900, y: 150, id: 2 }]);
    expect(await bits(page)).toBe(8);
    // the bomb key while steering: walking and the bomb at once
    await send(cdp, 'touchStart', [{ x: 600, y: 300, id: 1 }, { x: 900, y: 150, id: 2 }, { x: bomb.x, y: bomb.y, id: 3 }]);
    expect(await bits(page)).toBe(8 | 16);
    await send(cdp, 'touchEnd', []);
    expect(await bits(page)).toBe(0);
    // a quick tap: nothing, now or a moment later
    await send(cdp, 'touchStart', [{ x: 300, y: 200, id: 4 }]);
    await send(cdp, 'touchEnd', []);
    expect(await bits(page)).toBe(0);
    await page.waitForTimeout(60);
    expect(await bits(page)).toBe(0);
    // the special key
    await send(cdp, 'touchStart', [{ x: sp.x, y: sp.y, id: 5 }]);
    expect(await bits(page)).toBe(32);
    await send(cdp, 'touchEnd', []);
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
    // the right player's second finger lays no bomb (only the bomb key does)
    await send(cdp, 'touchStart', [{ x: 600, y: 220, id: 1 }, { x: 750, y: 380, id: 2 }, { x: 900, y: 100, id: 3 }]);
    expect(await bits(page, 'right')).toBe(4);
    expect(await bits(page, 'left')).toBe(2);
    await send(cdp, 'touchEnd', []);
    expect(await bits(page, 'left')).toBe(0);
    expect(await bits(page, 'right')).toBe(0);
    // the special key at the left player's outer edge, above their bomb key, is the left player's special
    const b = (await actionKeys(page)).find((k) => k.label === 'Special' && k.x < 512)!;
    const a = (await actionKeys(page)).find((k) => k.label === 'Bomb' && k.x < 512)!;
    expect(b.x).toBeLessThan(80);
    expect(a.x).toBe(b.x);
    expect(a.y).toBeGreaterThan(b.y);
    // (the action keys' size: 1.25 pitches less the gap wide, a key high, 62 x 48 on a car's 1024 x 640, as in the
    // three games)
    expect([Math.round(b.w), Math.round(b.h)]).toEqual([62, 48]);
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

  test('keeps the stick in rounds: each player\'s panel, the special above the bomb key left of the stick, never over the picture (with a mouse too: no upright); no corner keys', async ({ page }) => {
    await startRound(page);
    expect((await touchesOf(page)).mode).toBe('buttons');
    expect(await page.evaluate(() => getComputedStyle(document.getElementById('corner-keys')!).display)).toBe('none');
    const stick = () => page.evaluate(() =>
      ([...(window as unknown as W).__boombuds.app.touch.root.children] as HTMLElement[])
        .filter((e) => e.style.borderRadius === '50%' && e.style.pointerEvents !== 'none' && e.getClientRects().length && getComputedStyle(e).display !== 'none')
        .map((e) => { const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, opacity: e.style.opacity }; }));
    const check = async () => {
      const pic = await picture(page);
      const acts = await actionKeys(page);
      const sticks = await stick();
      for (const r of [...acts.map((k) => k.rect), ...sticks]) {
        expect(apart(r, pic), JSON.stringify({ r, pic })).toBe(true);
        // half a key (22.5 px) at least under every control
        expect(390 - (r.y + r.h)).toBeGreaterThanOrEqual(22.5 - 0.5);
      }
      for (const s of sticks) expect(s.opacity).toBe('1');
      // each panel: the special above the bomb key, then the stick to their right
      for (const s of sticks) {
        const mine = acts.filter((k) => Math.abs(k.x - s.x) < 160);
        expect(mine.map((k) => k.label).sort()).toEqual(['Bomb', 'Special']);
        const sp = mine.find((k) => k.label === 'Special')!;
        const bomb = mine.find((k) => k.label === 'Bomb')!;
        expect(sp.x).toBe(bomb.x);
        expect(sp.y).toBeLessThan(bomb.y);
        expect(bomb.rect.x + bomb.rect.w).toBeLessThan(s.x);
        // the action keys in the middle of the stick's height
        expect(Math.abs((sp.rect.y + bomb.rect.y + bomb.rect.h) / 2 - (s.y + s.h / 2))).toBeLessThanOrEqual(1);
      }
      return { acts, sticks };
    };
    const one = await check();
    expect(one.sticks).toHaveLength(1);
    expect(one.acts).toHaveLength(2);
    // two players: a panel in each bottom corner
    await page.evaluate(() => (window as unknown as W).__boombuds.app.touch.setPlayers(2));
    const two = await check();
    expect(two.sticks).toHaveLength(2);
    expect(two.acts).toHaveLength(4);
    expect(Math.min(...two.acts.map((k) => k.rect.x))).toBeCloseTo(22.5, 0);
    expect(844 - Math.max(...two.sticks.map((s) => s.x + s.w))).toBeGreaterThanOrEqual(22.5 - 0.5);
    // flat: no shadow; a pressed action key shows the state layer over its face, the key the same as the arrow keys
    await noShadow(page);
    const cdp = await page.context().newCDPSession(page);
    const bomb = two.acts.find((b) => b.label === 'Bomb')!;
    expect([bomb.radius, bomb.border, bomb.face]).toEqual([`${Math.round(45 * 0.14)}px`, '2px rgba(255, 255, 255, 0.5)', 'rgba(255, 80, 60, 0.35)']);
    await send(cdp, 'touchStart', [{ x: bomb.x, y: bomb.y, id: 1 }]);
    expect((await actionKeys(page)).find((k) => k.label === 'Bomb' && Math.abs(k.x - bomb.x) < 1)!.layer).toBe('linear-gradient(rgba(255, 255, 255, 0.1), rgba(255, 255, 255, 0.1))');
    expect(await bits(page, 'left')).toBe(16);
    await send(cdp, 'touchEnd', []);
  });

  test('a small phone (667 x 375): the picture gives way to the panels, never under them', async ({ page }) => {
    await page.setViewportSize({ width: 667, height: 375 });
    await startRound(page);
    for (const n of [1, 2] as const) {
      await page.evaluate((n) => (window as unknown as W).__boombuds.app.touch.setPlayers(n), n);
      const pic = await picture(page);
      const acts = await actionKeys(page);
      expect(acts).toHaveLength(2 * n);
      for (const k of acts) expect(apart(k.rect, pic), JSON.stringify({ k, pic })).toBe(true);
    }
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
  async function spectate(page: Page, sets: string[], computers = 1): Promise<void> {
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
    for (let i = 0; i < computers; i++) await page.getByRole('button', { name: /Add computer player/ }).click();
    await page.getByRole('button', { name: 'Start ▶' }).click();
    await page.waitForFunction(() => !!(window as unknown as W).__boombuds.game.runner, null, { timeout: 30_000 });
    await settle(page, 2500);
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

  for (const sets of [['Touch, left side'], ['Touch, right side'], ['Touch, middle'], ['Touch, left side', 'Touch, right side'], ['Touch, left side', 'Touch, middle', 'Touch, right side']]) {
    test(`${sets.map((x) => x.replace('Touch, ', '')).join(' + ')}: ← → speed, ↑ ↓ pause on every cluster, held keys repeat; the note is over no key`, async ({ page }) => {
      await spectate(page, sets);
      await expect(page.getByText('▶▶ 4×')).toBeVisible();
      const clusters = await keysOnScreen(page);
      expect(clusters).toHaveLength(sets.length);
      // (a car's screen: half a key to a key under every cluster, all at one height)
      const bottoms = clusters.map((c) => Math.max(...c.map((k) => k.rect.y + k.rect.h)));
      const kh = clusters[0][0].rect.h;
      for (const b of bottoms) {
        expect(b).toBeCloseTo(bottoms[0], 0);
        expect(640 - b).toBeGreaterThanOrEqual(kh / 2 - 0.5);
        expect(640 - b).toBeLessThanOrEqual(kh + 0.5);
      }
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
      // the bomb and special keys do nothing here (as Enter does on a keyboard); the pause key is its own key
      await tap(cdp, clusters[0][A]);
      await tap(cdp, clusters[0][B]);
      expect(await runner(page)).toMatchObject({ speed: 8, paused: true, menu: false });
      // ↓ goes on
      await tap(cdp, last[DOWN]);
      await expect.poll(async () => (await runner(page)).tick).toBeGreaterThan(tp);
      expect((await runner(page)).paused).toBe(false);
    });
  }

  // (Each refresh had at most 8 ticks at every speed: a box that shows every other refresh of its 60 Hz screen, 2
  // ticks a picture at 1×, ran 4× to 8× all at 4×; src/app/pacing.ts moreTicks)
  test('a box that shows every other refresh (30 pictures a second): → speeds the round up to 8× for real, the note says how fast it runs', async ({ page }) => {
    await page.addInitScript(() => {
      // the pictures at every other refresh of a 60 Hz screen, at the times of those refreshes (each one at the
      // browser's first frame from its time on, whatever this screen's rate); __pictures: each picture's time and
      // the round's tick then
      const P = 2000 / 60;
      const w = window as unknown as { __pictures: number[][] | null; __boombuds?: { game: { runner: { s: { tick: number } } | null } } };
      const raf = window.requestAnimationFrame.bind(window);
      let queue: FrameRequestCallback[] = [];
      let waiting = false;
      let last = 0;
      const pump = () => {
        const at = Math.floor((performance.now() + 1) / P) * P;
        if (at <= last) {
          raf(pump);
          return;
        }
        last = at;
        waiting = false;
        const q = queue;
        queue = [];
        for (const f of q) f(at);
        const r = w.__boombuds?.game.runner;
        if (r && w.__pictures) w.__pictures.push([at, r.s.tick]);
      };
      window.requestAnimationFrame = (cb) => {
        queue.push(cb);
        if (!waiting) {
          waiting = true;
          raf(pump);
        }
        return 0;
      };
    });
    await spectate(page, ['Touch, right side'], 6);
    await expect(page.getByText('▶▶ 4×')).toBeVisible();
    const [keys] = await keysOnScreen(page);
    const cdp = await page.context().newCDPSession(page);
    /**
     * How fast the round runs for a second: its ticks against the screen's time, in sixtieths of a second (4: 240 ticks
     * a second), over the pictures that came one picture after the one before (a refresh the test's browser missed,
     * busy elsewhere, is not counted); and the speed it was meant to run at. A picture's ticks are made just after
     * its time is noted, so they show at the next picture: each picture's time goes with the ticks noted one later
     * (else the ticks that make up a missed picture count against the time of the one after it).
     */
    const measure = () => page.evaluate(async () => {
      const w = window as unknown as { __pictures: number[][] | null; __boombuds: { game: { runner: { speedNow(): number } } } };
      await new Promise((ok) => setTimeout(ok, 300));
      w.__pictures = [];
      await new Promise((ok) => setTimeout(ok, 1000));
      const pics = w.__pictures;
      w.__pictures = null;
      let ticks = 0;
      let time = 0;
      for (let i = 1; i < pics.length - 1; i++) {
        const dt = pics[i][0] - pics[i - 1][0];
        if (dt > 2000 / 60 + 1) continue;
        ticks += pics[i + 1][1] - pics[i][1];
        time += dt;
      }
      return { x: ticks / ((time * 60) / 1000), pictures: pics.length, speed: w.__boombuds.game.runner.speedNow() };
    });
    const at4 = await measure();
    expect(at4.pictures).toBeGreaterThan(10);
    expect(at4.speed).toBe(4);
    expect(at4.x).toBeGreaterThan(3.5);
    expect(at4.x).toBeLessThan(4.5);
    // (the round stands still while the keys are pressed: the computer players do not finish it meanwhile)
    await tap(cdp, keys[UP]);
    for (let i = 0; i < 4; i++) await tap(cdp, keys[RIGHT]);
    await tap(cdp, keys[DOWN]);
    await expect(page.getByText('▶▶ 8×')).toBeVisible();
    // 8×: the round runs twice as fast (it stayed at 4×)
    const at8 = await measure();
    expect(at8.speed).toBe(8);
    expect(at8.x).toBeGreaterThan(7);
    expect(at8.x).toBeLessThan(9);
    await tap(cdp, keys[UP]);
    for (let i = 0; i < 3; i++) await tap(cdp, keys[LEFT]);
    await tap(cdp, keys[DOWN]);
    await expect(page.getByText('▶▶ 5×')).toBeVisible();
    const at5 = await measure();
    expect(at5.speed).toBe(5);
    expect(at5.x).toBeGreaterThan(4.4);
    expect(at5.x).toBeLessThan(5.6);
  });
});

test.describe('a 16:9 screen: half a key to a key under the keys, as far from the sides', () => {
  test.use({ viewport: { width: 1920, height: 1080 }, hasTouch: true });
  test('three players: the clusters half a key (33 px at a pitch of 80) off the foot and the sides, the picture above them a fifth of a key at least; they still play', async ({ page }) => {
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
    await page.waitForFunction(() => !!(window as unknown as W).__boombuds.game.runner, null, { timeout: 30_000 });
    await settle(page, 3000);
    const [l, r, m] = await keysOnScreen(page);
    const bottom = (c: { rect: Rect }[]) => Math.round(Math.max(...c.map((k) => k.rect.y + k.rect.h)));
    expect([bottom(l), bottom(r), bottom(m)]).toEqual([1080 - 33, 1080 - 33, 1080 - 33]);
    expect(Math.round(Math.min(...l.map((k) => k.rect.x)))).toBe(33);
    expect(Math.round(1920 - Math.max(...r.map((k) => k.rect.x + k.rect.w)))).toBe(33);
    await keysOffPicture(page);
    const pic = await picture(page);
    const top = Math.min(...l.map((k) => k.rect.y));
    expect(top - (pic.y + pic.h)).toBeGreaterThanOrEqual(0.2 * 66 - 1);
    // at the top: less than a key between it and the keys
    expect(top - (pic.y + pic.h)).toBeLessThan(66);
    expect(pic.y).toBeLessThanOrEqual(0.5);
    expect(await page.evaluate(() => getComputedStyle(document.getElementById('corner-keys')!).display)).toBe('none');
    const cdp = await page.context().newCDPSession(page);
    await send(cdp, 'touchStart', [{ ...l[UP], id: 1 }, { ...r[A], id: 2 }]);
    expect(await bits(page, 'left')).toBe(1);
    expect(await bits(page, 'right')).toBe(16);
    await send(cdp, 'touchEnd', []);
  });
});

// One player on a phone or a tablet plays a match upright, as Pong Wars: src/engine/upright.ts, touch.ts uprightPlan.
test.describe('one player on a phone (a touch screen alone): upright', () => {
  test.use({ viewport: { width: 667, height: 375 }, hasTouch: true, isMobile: true });
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => ((window as unknown as { __touchAlone: boolean }).__touchAlone = true));
  });

  const layoutOf = (page: Page) => page.evaluate(() => ({
    upright: document.body.classList.contains('bb-upright'),
    turned: document.body.classList.contains('bb-turned'),
    rotate: (() => { const r = document.getElementById('rotate'); return r ? getComputedStyle(r).display : 'none'; })(),
  }));

  test('held sideways: the upright layout turned a quarter, the picture at the top, one panel under it, Pong Wars\' keys; a touch is mapped through the turn', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await startRound(page);
    expect((await touchesOf(page)).mode).toBe('buttons');
    expect(await layoutOf(page)).toEqual({ upright: true, turned: true, rotate: 'none' });
    // the layout's own frame is 375 x 667: the picture the whole width at the top (375 x 281, Pong Wars' rule: a key
    // under the panel, the rest shared above the picture and between it and the panel)
    near(await picture(page), { y: 72, w: 374.7, h: 281 });
    // on the screen: the picture at the left, the panel at the right (the layout's foot at the screen's right edge)
    const acts = await actionKeys(page);
    expect(acts).toHaveLength(2);
    // Pong Wars' key on a phone: 71 px (its pitch of 18.8 mm at 160 px per inch, as large as the width has room for);
    // the action keys 92 px wide in the layout, upright on the screen
    for (const k of acts) expect([Math.round(k.rect.w), Math.round(k.rect.h)]).toEqual([71, 92]);
    // turned: the layout's top is the screen's left, its left the screen's bottom: the special left of the bomb key,
    // in line, below the stick
    const sp = acts.find((k) => k.label === 'Special')!;
    const bomb = acts.find((k) => k.label === 'Bomb')!;
    expect(sp.x).toBeLessThan(bomb.x);
    expect(sp.y).toBe(bomb.y);
    expect(bomb.x).toBeGreaterThan(480);
    const cdp = await page.context().newCDPSession(page);
    await send(cdp, 'touchStart', [{ x: bomb.x, y: bomb.y, id: 1 }]);
    expect(await bits(page)).toBe(16);
    await send(cdp, 'touchEnd', []);
    // the stick: a finger moving towards the screen's right edge moves towards the layout's foot: down
    const pad = await page.evaluate(() => {
      const e = ([...(window as unknown as W).__boombuds.app.touch.root.children] as HTMLElement[]).find((x) => x.style.borderRadius === '50%' && x.style.pointerEvents !== 'none' && getComputedStyle(x).display !== 'none')!;
      const b = e.getBoundingClientRect();
      return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    });
    await send(cdp, 'touchStart', [{ ...pad, id: 2 }]);
    await send(cdp, 'touchMove', [{ x: pad.x + 40, y: pad.y, id: 2 }]);
    expect(await bits(page)).toBe(4);
    await send(cdp, 'touchMove', [{ x: pad.x, y: pad.y - 40, id: 2 }]);
    expect(await bits(page)).toBe(2);
    await send(cdp, 'touchEnd', []);
    expect(errors).toEqual([]);
  });

  test('held upright: the same layout, not turned, and the "turn your phone sideways" screen stays away during the match', async ({ page }) => {
    await startRound(page);
    await page.setViewportSize({ width: 375, height: 667 });
    await page.waitForTimeout(500);
    expect(await layoutOf(page)).toEqual({ upright: true, turned: false, rotate: 'none' });
    near(await picture(page), { x: 0, y: 72, w: 374.7, h: 281 });
    const acts = await actionKeys(page);
    const sp = acts.find((k) => k.label === 'Special')!;
    const bomb = acts.find((k) => k.label === 'Bomb')!;
    // the special above the bomb key, the stick to their right; the panel in the middle of the width
    expect(sp.x).toBe(bomb.x);
    expect(sp.y).toBeLessThan(bomb.y);
    expect(Math.round(sp.rect.x)).toBe(13);
    const cdp = await page.context().newCDPSession(page);
    await send(cdp, 'touchStart', [{ x: sp.x, y: sp.y, id: 1 }]);
    expect(await bits(page)).toBe(32);
    await send(cdp, 'touchEnd', []);
  });

  test('not upright: two players, drag anywhere, or the car', async ({ page }) => {
    await startRound(page);
    await page.evaluate(() => (window as unknown as W).__boombuds.app.touch.setPlayers(2));
    await page.waitForTimeout(300);
    expect((await layoutOf(page)).upright).toBe(false);
    await page.evaluate(() => (window as unknown as W).__boombuds.app.touch.setPlayers(1));
    await page.waitForTimeout(300);
    expect((await layoutOf(page)).upright).toBe(true);
    // drag anywhere: landscape
    await page.evaluate(() => { const app = (window as unknown as { __boombuds: { app: { settings: { touchLayout: number }; layout(): void } } }).__boombuds.app; app.settings.touchLayout = 2; app.layout(); });
    await page.waitForTimeout(300);
    expect((await layoutOf(page)).upright).toBe(false);
  });

  test('the car is never upright', async ({ page }) => {
    await carEdition(page);
    await startRound(page);
    expect((await layoutOf(page)).upright).toBe(false);
  });
});

// The menus on a phone held upright: laid out for it (menu.css "held upright"), and never the "turn your phone sideways"
// screen, which is for a match played sideways alone (upright.ts sidewaysWanted).
test.describe('the menus on a phone held upright', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      (window as unknown as { __touchAlone: boolean }).__touchAlone = true;
      const KEY = 'boombuds.settings.v1';
      localStorage.setItem(KEY, JSON.stringify({ ...JSON.parse(localStorage.getItem(KEY) ?? '{}'), classicMenus: 0 }));
    });
  });

  type Runner = { inRound: boolean; s: { tick: number } };
  const runner = (page: Page) => page.evaluate(() => { const r = (window as unknown as { __boombuds: { game: { runner: Runner | null } } }).__boombuds.game.runner; return r ? { inRound: r.inRound, tick: r.s.tick } : null; });
  const turnScreen = (page: Page) => page.evaluate(() => getComputedStyle(document.getElementById('rotate')!).display !== 'none');
  const menuButton = (page: Page, name: string | RegExp) => page.getByRole('button', { name }).first();
  const pause = async (page: Page) => {
    await page.evaluate(() => (window as unknown as { __boombuds: { app: { touch: { onMenu(car: boolean): void } } } }).__boombuds.app.touch.onMenu(false));
    await expect(page.locator('#pause-root.open')).toBeVisible();
  };
  async function open(page: Page): Promise<void> {
    await page.goto('/?relay=local');
    await page.waitForFunction(() => document.querySelector('#menu-root.open .screen') && !document.getElementById('splash-root'), null, { timeout: 60_000 });
  }
  /** What does not fit the screen's width: a control past its sides, or a box wider than its own room. */
  const past = (page: Page) =>
    page.evaluate(() => {
      const scope = document.querySelector('#menu-root .modal') ?? document.getElementById('menu-root')!;
      const out: string[] = [];
      for (const e of [scope, ...scope.querySelectorAll('*')] as HTMLElement[]) {
        if (!e.getClientRects().length || e.closest('.stroller, .home-bg, svg')) continue;
        const r = e.getBoundingClientRect();
        const cs = getComputedStyle(e);
        const what = `${e.className || e.tagName} "${(e.textContent ?? '').trim().slice(0, 30)}"`;
        if (e.matches('button, a, input, .panel, .modal') && (r.left < -0.5 || r.right > innerWidth + 0.5)) out.push(`past the side: ${what}`);
        if (/auto|scroll/.test(cs.overflowY) && e.scrollWidth > e.clientWidth + 1) out.push(`scrolls sideways: ${what}`);
      }
      return out;
    });
  /** Two touch players and a computer player: into the round, played sideways. */
  async function twoPlayers(page: Page): Promise<void> {
    await menuButton(page, 'Local Game').click();
    await menuButton(page, '＋ Add player').click();
    await menuButton(page, /^Touch, right side/).click();
    await menuButton(page, 'Start ▶').click();
    await page.waitForFunction(() => (window as unknown as { __boombuds: { game: { runner: Runner | null } } }).__boombuds.game.runner?.inRound, null, { timeout: 30_000 });
  }

  for (const [width, height] of [[360, 640], [390, 844], [768, 1024]]) {
    test(`${width} x ${height}: no menu asks for the phone to be turned, and each fits its width`, async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.setViewportSize({ width, height });
      await open(page);
      const fits = async (what: string) => {
        await page.waitForTimeout(250);
        expect(await turnScreen(page), what).toBe(false);
        expect(await past(page), what).toEqual([]);
      };
      const back = () => page.locator('#menu-root .topbar .btn').first().click();
      const close = () => page.locator('#menu-root .modal > h2 button').click();
      await fits('the main menu');
      // the main menu from top to bottom: nothing over anything, the walkers in a lane of their own
      const rows = await page.evaluate(() => ['.foot', '.home-col', '.strollers', '.credit'].map((q) => { const r = document.querySelector('.home ' + q)!.getBoundingClientRect(); return { y: r.top, end: r.bottom }; }));
      for (let i = 1; i < rows.length; i++) expect(rows[i].y, JSON.stringify(rows)).toBeGreaterThanOrEqual(rows[i - 1].end - 0.5);
      expect(rows[3].end).toBeLessThanOrEqual(height);
      await menuButton(page, 'Local Game').click();
      await fits('Local Game');
      // one column, its panels at their full height
      const panels = await page.evaluate(() => ([...document.querySelectorAll('#menu-root .cols-2 > .panel')] as HTMLElement[]).map((e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, end: r.bottom, hidden: e.scrollHeight - e.clientHeight }; }));
      expect(panels).toHaveLength(2);
      expect(panels[1].x).toBe(panels[0].x);
      expect(panels[1].y).toBeGreaterThan(panels[0].end);
      for (const p of panels) expect(p.hidden).toBeLessThanOrEqual(1);
      await menuButton(page, /^controls of /).click();
      await fits('the controls of a player');
      await close();
      await page.locator('#menu-root .setting.item', { hasText: 'Scheme' }).locator('button').click();
      await fits('the schemes');
      await close();
      await back();
      await menuButton(page, /Network Game/).click();
      await fits('Network Game');
      await menuButton(page, 'Create a game').click();
      await page.locator('.code-big').waitFor();
      await fits('the room');
      await back();
      await back();
      for (const name of ['Controls', 'How to Play', 'Options']) {
        await menuButton(page, name).click();
        await fits(name);
        await back();
      }
      expect(errors).toEqual([]);
    });
  }

  test('the arrows get to the end of every screen in one column (How to Play, Options with its folds closed)', async ({ page }) => {
    await open(page);
    for (const name of ['How to Play', 'Options']) {
      await menuButton(page, name).click();
      await page.waitForTimeout(300);
      const left = () => page.evaluate(() => { const b = document.querySelector('#menu-root .cols-2, #menu-root .flow')!; return Math.round(b.scrollHeight - b.clientHeight - b.scrollTop); });
      expect(await left()).toBeGreaterThan(200);
      for (let i = 0; i < 60 && (await left()) > 12; i++) {
        await page.keyboard.press('ArrowDown');
        await page.waitForTimeout(30);
      }
      expect(await left(), name).toBeLessThanOrEqual(12);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
    }
  });

  test('a match for two asks to turn the phone as it starts and waits for it; not its pause menu, nor the menus after it', async ({ page }) => {
    await open(page);
    await twoPlayers(page);
    await expect.poll(() => turnScreen(page)).toBe(true);
    await page.waitForTimeout(300);
    const held = (await runner(page))!.tick;
    await page.waitForTimeout(700);
    expect((await runner(page))!.tick).toBe(held);
    // turned: it goes away and the round runs
    await page.setViewportSize({ width: 844, height: 390 });
    await expect.poll(() => turnScreen(page)).toBe(false);
    await expect.poll(async () => (await runner(page))!.tick).toBeGreaterThan(held + 10);
    // upright again in the round: asked again; the pause menu stands instead of it
    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(() => turnScreen(page)).toBe(true);
    await pause(page);
    expect(await turnScreen(page)).toBe(false);
    await page.locator('.pbtn.resume').click();
    await expect.poll(() => turnScreen(page)).toBe(true);
    await pause(page);
    await page.locator('.pbtn.quit').click();
    await expect(page.locator('#menu-root.open')).toBeVisible();
    await page.waitForTimeout(500);
    expect(await turnScreen(page)).toBe(false);
  });

  test('a match for one never asks: upright from the start, its pause menu and the menus after it too', async ({ page }) => {
    await open(page);
    await menuButton(page, 'Local Game').click();
    await menuButton(page, 'Start ▶').click();
    await page.waitForFunction(() => (window as unknown as { __boombuds: { game: { runner: Runner | null } } }).__boombuds.game.runner?.inRound, null, { timeout: 30_000 });
    await expect.poll(async () => (await runner(page))!.tick).toBeGreaterThan(10);
    expect(await turnScreen(page)).toBe(false);
    // the results between rounds: the picture stays where the round had it, clear of the keys
    const round = await picture(page);
    await pause(page);
    expect(await turnScreen(page)).toBe(false);
    await page.locator('.pbtn.draw').click();
    await expect.poll(async () => (await runner(page))!.inRound).toBe(false);
    await page.waitForTimeout(300);
    expect(await turnScreen(page)).toBe(false);
    expect(await picture(page)).toEqual(round);
    for (const k of await actionKeys(page)) expect(apart(k.rect, round), JSON.stringify({ key: k.rect, round })).toBe(true);
    // on to the next round (Enter as the bomb key gives it: a real keyboard's would end the touch controls)
    for (let i = 0; i < 20 && !(await runner(page))!.inRound; i++) {
      await page.evaluate(() => (window as unknown as { __boombuds: { app: { input: { injectKey(scan: number): void } } } }).__boombuds.app.input.injectKey(0x1c));
      await page.waitForTimeout(500);
    }
    await pause(page);
    expect(await turnScreen(page)).toBe(false);
    await page.locator('.pbtn.quit').click();
    await expect(page.locator('#menu-root.open')).toBeVisible();
    await page.waitForTimeout(500);
    expect(await turnScreen(page)).toBe(false);
  });

  test('full screen: the menus leave the screen free, a match locks it as it is played', async ({ page }) => {
    // Android's browsers lock the screen in full screen: written down here, and full screen said to be on
    await page.addInitScript(() => {
      const calls: string[] = ((window as unknown as { __locks: string[] }).__locks = []);
      Object.defineProperty(ScreenOrientation.prototype, 'lock', { configurable: true, value: (o: string) => (calls.push(o), Promise.resolve()) });
      Object.defineProperty(ScreenOrientation.prototype, 'unlock', { configurable: true, value: () => void calls.push('free') });
      Object.defineProperty(Document.prototype, 'fullscreenElement', { configurable: true, get: () => document.documentElement });
    });
    const last = (page: Page) => page.evaluate(() => (window as unknown as { __locks: string[] }).__locks.slice(-1)[0] ?? 'free');
    await open(page);
    await page.touchscreen.tap(195, 830); // (the first touch asks for full screen: the credit, no button)
    expect(await last(page)).toBe('free');
    await menuButton(page, 'Local Game').click();
    await menuButton(page, 'Start ▶').click();
    await expect.poll(() => last(page), { timeout: 30_000 }).toBe('portrait');
    await page.waitForFunction(() => (window as unknown as { __boombuds: { game: { runner: Runner | null } } }).__boombuds.game.runner?.inRound, null, { timeout: 30_000 });
    await pause(page);
    await page.locator('.pbtn.quit').click();
    await expect.poll(() => last(page)).toBe('free');
    await expect(page.locator('#menu-root.open')).toBeVisible();
    await menuButton(page, '＋ Add player').click();
    await menuButton(page, /^Touch, right side/).click();
    await menuButton(page, 'Start ▶').click();
    await expect.poll(() => last(page), { timeout: 30_000 }).toBe('landscape');
    await page.waitForFunction(() => (window as unknown as { __boombuds: { game: { runner: Runner | null } } }).__boombuds.game.runner?.inRound, null, { timeout: 30_000 });
    await pause(page);
    await page.locator('.pbtn.quit').click();
    await expect.poll(() => last(page)).toBe('free');
    expect(await page.evaluate(() => (window as unknown as { __locks: string[] }).__locks.filter((x) => x !== 'free'))).toEqual(['portrait', 'landscape']);
  });

  test('the 1997 menus are worked upright too: the picture the whole width, one panel under it, also after a match for two', async ({ page }) => {
    await page.goto('/?1997');
    await page.waitForFunction(() => !!(window as unknown as W).__boombuds, null, { timeout: 30_000 });
    await page.evaluate(() => (window as unknown as W).__boombuds.app.setTouchMode(true));
    await page.waitForTimeout(2500);
    const panels = async () => (await actionKeys(page)).filter((k) => k.label === 'Bomb').length;
    expect(await turnScreen(page)).toBe(false);
    expect((await picture(page)).w).toBeGreaterThan(388);
    expect(await panels()).toBe(1);
    await page.evaluate(() => (window as unknown as W).__boombuds.app.touch.setPlayers(2));
    await page.waitForTimeout(300);
    expect(await panels()).toBe(1);
    expect(await turnScreen(page)).toBe(false);
  });
});
