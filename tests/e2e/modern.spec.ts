// The modern menus: Local Game with players joining by key press, pause, quitting; the Controls screen
// recording a new keyboard set; How to Play; Options.
import { test, expect, type Page } from '@playwright/test';

function trackErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/favicon|WebSocket|mqtt|mosquitto|hivemq|emqx/i.test(m.text())) errors.push(m.text());
  });
  return errors;
}

const inRound = (p: Page) => p.evaluate(() => !!(window as unknown as { __boombuds: { game: { runner: unknown } } }).__boombuds.game.runner);
/** a round of the modern menus is on: the match runs a moment before its first round is set up, and Esc does nothing then */
const roundOn = (p: Page) => p.evaluate(() => !!(window as unknown as { __boombuds: { game: { runner: { gr: { hud: unknown } } | null } } }).__boombuds.game.runner?.gr.hud);
const tick = (p: Page) => p.evaluate(() => (window as unknown as { __boombuds: { game: { runner: { s: { tick: number } } | null } } }).__boombuds.game.runner?.s.tick ?? -1);
const menuOpen = (p: Page) => p.evaluate(() => !!document.getElementById('menu-root')?.classList.contains('open'));
/** a match is on, on one of the screens between two rounds */
const betweenRounds = (p: Page) =>
  p.evaluate(() => {
    const r = (window as unknown as { __boombuds: { game: { runner: { inRound: boolean } | null } } }).__boombuds.game.runner;
    return !!r && !r.inRound;
  });

async function key(page: Page, k: string, wait = 120): Promise<void> {
  await page.keyboard.down(k);
  await page.waitForTimeout(40);
  await page.keyboard.up(k);
  await page.waitForTimeout(wait);
}

test('local game: join by key, play, pause, quit', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Local Game' }).click();
  await expect(page.getByText('Player 1')).toBeVisible();
  // a second keyboard player joins with the bomb key of the left set, a third computer player is added
  await page.keyboard.press('KeyA');
  await expect(page.getByText('Player 2')).toBeVisible();
  await page.getByRole('button', { name: /Add computer player/ }).click();
  await page.getByRole('button', { name: 'Start ▶' }).click();
  await expect.poll(() => inRound(page), { timeout: 10_000 }).toBe(true);
  const slots = await page.evaluate(() => (window as unknown as { __boombuds: { game: { session: { slots: { type: number; ctl?: string }[] } } } }).__boombuds.game.session.slots.slice(0, 4).map((s) => `${s.type}:${s.ctl ?? ''}`));
  expect(slots).toEqual(['2:kb-arrows', '2:kb-esdf', '1:', '1:']);
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(1500);
  // Esc pauses: the round stops
  await page.keyboard.press('Escape');
  await expect(page.locator('#pause-root.open')).toBeVisible();
  const t1 = await tick(page);
  await page.waitForTimeout(600);
  expect(await tick(page)).toBe(t1);
  await page.keyboard.press('Escape'); // resume
  await expect.poll(() => tick(page)).toBeGreaterThan(t1);
  // quit from the pause menu: back to the Local Game screen
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Quit the match' }).click();
  await expect.poll(() => menuOpen(page), { timeout: 10_000 }).toBe(true);
  await expect(page.getByRole('heading', { name: 'Local Game' })).toBeVisible();
  // the curtain over the way back goes once the menus are up
  await expect(page.locator('#curtain-root')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('between rounds: Esc asks before the match is left (Back on a TV remote is Esc there)', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Local Game' }).click();
  await expect(page.getByText('Player 1')).toBeVisible();
  await page.getByRole('button', { name: /Add computer player/ }).click();
  await page.getByRole('button', { name: 'Start ▶' }).click();
  await expect.poll(() => roundOn(page), { timeout: 10_000 }).toBe(true);
  // a draw from the pause menu: the draw screen, between two rounds
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'End this round (draw)' }).click();
  await expect.poll(() => betweenRounds(page), { timeout: 10_000 }).toBe(true);
  await page.waitForTimeout(1500);
  await key(page, 'Escape');
  await expect(page.locator('#pause-root.open h2')).toHaveText('Quit the match?');
  // Esc again keeps playing: the match goes on
  await key(page, 'Escape', 400);
  await expect(page.locator('#pause-root.open')).toHaveCount(0);
  expect(await betweenRounds(page)).toBe(true);
  expect(await menuOpen(page)).toBe(false);
  await key(page, 'Escape');
  await page.getByRole('button', { name: 'Quit the match' }).click();
  await expect.poll(() => menuOpen(page), { timeout: 10_000 }).toBe(true);
  await expect(page.locator('#curtain-root')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('1997 mode entered from the modern menus: leaving a match leaves nothing over the original menus', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Options' }).click();
  await page.getByRole('button', { name: "Play like it's 1997" }).click();
  await page.waitForTimeout(2500);
  await key(page, 'Enter', 800);
  await key(page, 'Enter', 1500); // Start Game -> player setup
  await key(page, 'Enter', 1500); // -> options
  await key(page, 'Enter', 2500); // -> round
  expect(await inRound(page)).toBe(true);
  // Esc: the 1997 box (a busy machine draws it a moment later); 3: "Quit the match"
  await key(page, 'Escape');
  await expect.poll(() => page.evaluate(() => !!(window as unknown as { __boombuds: { game: { runner: { menu?: { box: unknown } } } } }).__boombuds.game.runner?.menu?.box)).toBe(true);
  await key(page, 'Digit3');
  await expect.poll(() => inRound(page), { timeout: 10_000 }).toBe(false);
  await expect(page.locator('#curtain-root')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('local game: random special arena, a saved arena list that the match plays and Options keep', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Local Game' }).click();
  const arena = page.locator('.arena .name').first();
  // from a random arena: the special ones, then the player's own pick (the arenas to tick)
  while (!(await arena.textContent())!.startsWith('Random arena')) await page.getByRole('button', { name: 'next arena' }).click();
  await page.getByRole('button', { name: 'next arena' }).click();
  await expect(arena).toContainText('Random special arena');
  await expect(arena).toContainText('Inner City Trash');
  await page.getByRole('button', { name: 'next arena' }).click();
  await page.getByRole('button', { name: 'None' }).click();
  await page.getByRole('checkbox', { name: 'The Coal Mine' }).click();
  await page.getByRole('checkbox', { name: 'Inner City Trash' }).click();
  await page.getByLabel('name of the list').fill('Duo');
  await page.getByRole('button', { name: /Save and play these \(2\)/ }).click();
  await expect(arena).toContainText('Random from Duo (2 arenas)');
  // the match is played on one of them
  await page.getByRole('button', { name: /Add computer player/ }).click();
  await page.getByRole('button', { name: 'Start ▶' }).click();
  await expect.poll(() => roundOn(page), { timeout: 10_000 }).toBe(true);
  const level = await page.evaluate(() => (window as unknown as { __boombuds: { game: { runner: { s: { opts: { level: number } } } } } }).__boombuds.game.runner.s.opts.level);
  expect([4, 10]).toContain(level);
  // the modern score lines name the players, and this device's only player is marked at the start
  const hud = await page.evaluate(() => {
    const g = (window as unknown as { __boombuds: { game: { runner: { gr: { hud: { names: string[] } | null; you: { slot: number } | null } }; session: { slots: { type: number }[] } } } }).__boombuds.game;
    return { names: g.runner.gr.hud?.names ?? null, you: g.runner.gr.you?.slot ?? -1, types: g.session.slots.map((sl) => sl.type) };
  });
  expect(hud.names?.filter((_, i) => hud.types[i] !== 0).sort()).toEqual(['CPU', 'CPU', 'P1']);
  expect(hud.types[hud.you]).toBe(2);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Quit the match' }).click();
  await expect.poll(() => menuOpen(page), { timeout: 10_000 }).toBe(true);
  // the list is kept with the options
  await page.reload();
  await page.getByRole('button', { name: 'Local Game' }).click();
  await expect(page.locator('.arena .name').first()).toContainText('Random from Duo');
  expect(errors).toEqual([]);
});

test('controls: record a keyboard set; how to play; options', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Controls' }).click();
  await page.getByRole('button', { name: /New keyboard set/ }).click();
  for (const k of ['KeyI', 'KeyL', 'KeyK', 'KeyJ', 'KeyU', 'KeyO']) await page.keyboard.press(k);
  await page.getByRole('button', { name: 'Save' }).click();
  // (after the four built-in sets; KEY 4 in the 1997 menus)
  await expect(page.locator('.set-card b', { hasText: 'Keyboard 5' })).toContainText('KEY 4');
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('boombuds.settings.v1') ?? '{}').controls.sets.map((s: { keys?: string[] }) => s.keys?.join(',')));
  expect(stored).toContain('KeyI,KeyL,KeyK,KeyJ,KeyU,KeyO');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'How to Play' }).click();
  await expect(page.getByText('Boxing Glove')).toBeVisible();
  const icons = await page.locator('.power img').evaluateAll((imgs) => imgs.filter((i) => (i as HTMLImageElement).naturalWidth > 8).length);
  expect(icons).toBeGreaterThanOrEqual(13);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Options' }).click();
  await expect(page.getByText('Music during rounds')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Local Game' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('local game: colours and teams; fast-forward (speed and pause) once only computer players are left', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Local Game' }).click();
  await page.getByRole('button', { name: /Add computer player/ }).click();
  await page.getByRole('switch', { name: /Teams/ }).click();
  // Player 1 takes the blue bomber; the computer player moves to the first free colour
  await page.locator('.pcard button.head').first().click();
  await page.getByRole('button', { name: 'Blue', exact: true }).click();
  // and switches team (the card takes the other team's colour)
  const card = page.locator('.pcard').first();
  const before = (await card.getAttribute('class'))!.includes('team-0') ? 'team-0' : 'team-1';
  await card.locator('.team-swap').click();
  await expect(card).not.toHaveClass(new RegExp(before));
  const chosen = (await card.getAttribute('class'))!.includes('team-0') ? '0' : '1';
  await page.getByRole('button', { name: 'Start ▶' }).click();
  await expect.poll(() => inRound(page), { timeout: 10_000 }).toBe(true);
  const slots = await page.evaluate(() => (window as unknown as { __boombuds: { game: { session: { slots: { type: number; ctl?: string; team: number }[] } } } }).__boombuds.game.session.slots.map((s) => `${s.type}:${s.ctl ?? ''}:${s.team}`));
  expect(slots[3].startsWith('2:kb-arrows:')).toBe(true);
  expect(slots[0].startsWith('1::')).toBe(true);
  expect(slots[3].split(':')[2]).toBe(chosen);
  // the person is out (the test takes them off the field): the round runs four times as fast
  await page.waitForTimeout(1500);
  await page.evaluate(() => {
    const r = (window as unknown as { __boombuds: { game: { runner: { s: { players: { alive: number }[] } } } } }).__boombuds.game.runner;
    r.s.players[3].alive = 0;
  });
  await page.waitForTimeout(300);
  const t0 = await tick(page);
  await page.waitForTimeout(1000);
  const perSecond = (await tick(page)) - t0;
  expect(perSecond).toBeGreaterThan(180);
  await expect(page.getByText('▶▶ 4×')).toBeVisible();
  // → speeds up, ↑ pauses, ↓ resumes
  await page.keyboard.press('ArrowRight');
  await expect(page.getByText('▶▶ 5×')).toBeVisible();
  await page.keyboard.press('ArrowUp');
  await expect(page.getByText('Paused')).toBeVisible();
  const tp = await tick(page);
  await page.waitForTimeout(500);
  expect(await tick(page)).toBe(tp);
  await page.keyboard.press('ArrowDown');
  await expect.poll(() => tick(page)).toBeGreaterThan(tp);
  expect(errors).toEqual([]);
});

test('1997 mode: ?1997 opens the original menus, Ctrl+M comes back', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/?1997');
  await page.waitForTimeout(4000);
  expect(await page.evaluate(() => (window as unknown as { __boombuds: { game: { menus: unknown } } }).__boombuds.game.menus)).toBeNull();
  await page.keyboard.press('Control+KeyM');
  await page.waitForURL((u) => !u.search.includes('1997'), { timeout: 10_000 });
  await expect(page.getByRole('button', { name: 'Local Game' })).toBeVisible({ timeout: 15_000 });
  expect(errors).toEqual([]);
});

test('keys the page makes up (the menus\' gamepad navigation) are never keys the game holds down', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Local Game' }).click();
  await expect(page.getByText('Player 1')).toBeVisible();
  await page.getByRole('button', { name: /Add computer player/ }).click();
  await page.getByRole('button', { name: 'Start ▶' }).click();
  await expect.poll(() => inRound(page), { timeout: 10_000 }).toBe(true);
  const RIGHT = 0xcd; // DIK_RIGHT
  const down = () => page.evaluate((dik) => (window as unknown as { __boombuds: { app: { input: { isDown(d: number): boolean } } } }).__boombuds.app.input.isDown(dik), RIGHT);
  // a made-up keydown (no keyup ever follows one): ignored
  await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', code: 'ArrowRight', bubbles: true })));
  expect(await down()).toBe(false);
  // a real key: down, then up
  await page.keyboard.down('ArrowRight');
  expect(await down()).toBe(true);
  await page.keyboard.up('ArrowRight');
  expect(await down()).toBe(false);
  expect(errors).toEqual([]);
});

test('arena pictures are drawn one at a time and encoded off the main thread (no menu freeze on a TV)', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Local Game' })).toBeVisible();
  // record when each picture is being drawn, from before the Local Game screen asks for them
  await page.evaluate(() => {
    type Art = { drawArena: (l: number) => Promise<string>; spans?: [number, number][] };
    const art = (window as unknown as { __boombuds: { game: { menus: { art: Art } } } }).__boombuds.game.menus.art;
    const draw = art.drawArena.bind(art);
    art.spans = [];
    art.drawArena = async (l: number) => {
      const t = performance.now();
      const u = await draw(l);
      art.spans!.push([t, performance.now()]);
      return u;
    };
  });
  await page.getByRole('button', { name: 'Local Game' }).click();
  await expect(page.locator('.arena .name').first()).toBeVisible();
  const r = await page.evaluate(async () => {
    type Art = { arena: (l: number) => Promise<string>; spans: [number, number][] };
    const art = (window as unknown as { __boombuds: { game: { menus: { art: Art } } } }).__boombuds.game.menus.art;
    const urls = await Promise.all(Array.from({ length: 11 }, (_, l) => art.arena(l)));
    const s = art.spans.slice().sort((a, b) => a[0] - b[0]);
    const overlaps = s.filter((x, i) => i > 0 && x[0] < s[i - 1][1]).length;
    const sizes = await Promise.all(urls.map(async (u) => (await (await fetch(u)).blob()).type));
    // the icons, bombers and walk strips were made before the menus showed, the same way (MenuArt.prepare)
    const a = art as unknown as { powers: Record<string, string>; bombers: string[]; walks: Map<string, string> };
    const made = [...Object.values(a.powers), ...a.bombers, ...a.walks.values()];
    return { n: s.length, overlaps, blob: urls.every((u) => u.startsWith('blob:')), sizes, made: made.length, madeBlob: made.every((u) => u.startsWith('blob:')) };
  });
  expect(r.n).toBe(11);
  expect(r.overlaps).toBe(0);
  expect(r.blob).toBe(true);
  expect(new Set(r.sizes)).toEqual(new Set(['image/webp']));
  expect(r.made).toBeGreaterThanOrEqual(10 + 4);
  expect(r.madeBlob).toBe(true);
  expect(errors).toEqual([]);
});

test.describe('menus at a phone\'s size (844x390)', () => {
  test.use({ viewport: { width: 844, height: 390 }, hasTouch: true });
  test('a setting\'s text runs up to its own control; steppers line up; the home crates are plain cards', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: /^Local Game/ }).waitFor({ timeout: 30000 });
    // solid crates: their paint only, no boards or nails drawn over it
    const images = await page.locator('.tile').evaluateAll((ts) => ts.map((t) => getComputedStyle(t).backgroundImage));
    expect(images.length).toBeGreaterThanOrEqual(2);
    for (const im of images) expect(im).not.toContain('url(');
    await page.getByRole('button', { name: /^Options/ }).click();
    await expect(page.getByText('Music during rounds')).toBeVisible();
    const row = (name: string) =>
      page.locator('.setting.item', { has: page.locator('.name', { hasText: new RegExp(`^${name}$`) }) }).first().evaluate((r) => {
        const t = r.querySelector('.text')!.getBoundingClientRect();
        const c = (r.lastElementChild as HTMLElement).getBoundingClientRect();
        const p = r.getBoundingClientRect();
        return { textRight: t.right, textWidth: t.width, ctlLeft: c.left, ctlRight: c.right, rowRight: p.right };
      });
    const music = await row('Music');
    const effects = await row('Sound effects');
    const fast = await row('Fast-forward');
    const sounds = await row('Sounds & Voices');
    // the text column ends 16 px before the row's own control, whatever its width
    for (const r of [music, fast, sounds]) {
      expect(Math.abs(r.ctlLeft - r.textRight - 16)).toBeLessThanOrEqual(1);
      expect(r.ctlRight).toBeLessThanOrEqual(r.rowRight + 0.5);
    }
    // a switch leaves its text more room than a stepper does
    expect(fast.textWidth).toBeGreaterThan(music.textWidth + 60);
    // steppers of one section, one above the other, in line
    expect(Math.abs(music.ctlLeft - effects.ctlLeft)).toBeLessThanOrEqual(1);
  });

  test('balanced supporting text: the stand-in (balance.ts) breaks the lines where the browser itself does', async ({ page }) => {
    test.setTimeout(240000);
    /** each balanced text's lines, from where its letters sit */
    const lines = () =>
      page.locator('.wrap-balance').evaluateAll((els) =>
        els.map((el) => {
          const out: string[] = [];
          let cur = '';
          let top: number | null = null;
          const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
          const r = document.createRange();
          for (let n = walk.nextNode(); n; n = walk.nextNode()) {
            const t = n.textContent ?? '';
            for (let i = 0; i < t.length; i++) {
              r.setStart(n, i);
              r.setEnd(n, i + 1);
              const box = r.getClientRects()[0];
              if (box && box.width > 0 && top !== null && box.top > top + 2) {
                out.push(cur.trim());
                cur = '';
              }
              if (box && box.width > 0) top = box.top;
              cur += t[i];
            }
          }
          out.push(cur.trim());
          return out.join(' | ');
        }),
      );
    const screens = async (url: string): Promise<string[]> => {
      await page.goto(url);
      await page.getByRole('button', { name: /^Options/ }).click({ timeout: 30000 });
      await expect(page.getByText('Music during rounds')).toBeVisible();
      await page.waitForTimeout(300);
      const options = await lines();
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: /^Local Game/ }).click();
      await page.locator('details.more summary').first().click({ timeout: 5000 });
      await page.waitForTimeout(300);
      return [...options, ...(await lines())];
    };
    for (const size of [{ width: 844, height: 390 }, { width: 1024, height: 640 }, { width: 1440, height: 900 }]) {
      await page.setViewportSize(size);
      const own = await screens('/');
      expect(await page.evaluate(() => document.documentElement.classList.contains('balance-shim'))).toBe(false);
      const shim = await screens('/?forceBalanceShim');
      expect(await page.evaluate(() => document.documentElement.classList.contains('balance-shim'))).toBe(true);
      expect(own.some((l) => l.includes(' | ')), `some text wraps at ${size.width}x${size.height}`).toBe(true);
      expect(shim, `${size.width}x${size.height}`).toEqual(own);
    }
  });
});
