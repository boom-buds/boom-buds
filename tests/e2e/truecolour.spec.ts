// The HD artwork in true colour (src/engine/gl/Renderer.ts, setHdScale(3, true)): an HD frame in true colour is blended
// over what was drawn before (its soft edge lets the indices under it show through), anything drawn in indices over
// it covers it, and a pixel marked as the player's colour takes the colour of its draw's remap row.
import { test, expect } from '@playwright/test';

test('true colour: blending, covering and player colours', async ({ page }) => {
  await page.goto('/?1997');
  await page.waitForFunction(() => !!(window as unknown as { __boombuds?: unknown }).__boombuds);
  await page.waitForTimeout(1500);
  const r = await page.evaluate(async () => {
    type H = { tex: WebGLTexture; w: number; h: number; layers: number; scale?: number; tc?: boolean };
    type R = {
      setHdScale(s: number, tc?: boolean): void;
      setBasePalette(rgb: Uint8Array, fade: number): void;
      createRgbaTexture(w: number, h: number, layers: number, fill: () => Promise<Uint8Array>): Promise<H | null>;
      createIndexedTexture(w: number, h: number, layers: Uint8Array[]): H;
      beginFrame(): void;
      endFrame(): void;
      fillRect(x: number, y: number, w: number, h: number, c: number): void;
      draw(t: H, layer: number, sx: number, sy: number, w: number, h: number, dx: number, dy: number, remap?: number, mode?: number): void;
      readColours(): Uint8Array | null;
      readIndices(full?: boolean): Uint8Array;
      remapCount: number;
    };
    const app = (window as unknown as { __boombuds: { app: { renderer: R; gfx: { gamePalette: Uint8Array; rmp: Uint8Array } } } }).__boombuds.app;
    const R = app.renderer;
    const pal = app.gfx.gamePalette;
    R.setHdScale(3, true);
    R.setBasePalette(pal, 1);
    // a 2 x 2 game-pixel frame at 3x: column 0 solid red, column 1 half-covered blue (rows 0..2), a player pixel below
    const S = 3, W = 2 * S, H = 2 * S;
    const px = new Uint8Array(W * H * 4);
    const set = (x: number, y: number, c: number[]) => px.set(c, (y * W + x) * 4);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      set(x, y, [255, 0, 0, 127]);
      set(S + x, y, [0, 0, 255, 64]);
    }
    // the bomber's green (index 113, a player-colour one) marked as the player's
    for (let y = S; y < H; y++) for (let x = 0; x < W; x++) set(x, y, [pal[113 * 3], pal[113 * 3 + 1], pal[113 * 3 + 2], 128 + 127]);
    const tex = (await R.createRgbaTexture(W, H, 1, async () => px))!;
    tex.scale = S;
    const ind = R.createIndexedTexture(1, 1, [new Uint8Array([15])]);
    const pick = (c: Uint8Array, x: number, y: number) => Array.from(c.subarray((y * 640 * S + x) * 4, (y * 640 * S + x) * 4 + 4));
    R.beginFrame();
    R.fillRect(0, 0, 640, 480, 0);
    R.draw(tex, 0, 0, 0, 2, 2, 10, 10, 0);
    // the same frame in the third player's colour (remap row 3), and an indexed pixel over a copy of it
    R.draw(tex, 0, 0, 0, 2, 2, 20, 10, 3);
    R.draw(tex, 0, 0, 0, 2, 2, 30, 10, 0);
    R.draw(ind, 0, 0, 0, 1, 1, 30, 10, 0);
    const col = R.readColours()!;
    const idx = R.readIndices(true);
    const out = {
      red: pick(col, 10 * S + 1, 10 * S + 1),
      blue: pick(col, 11 * S + 1, 10 * S + 1),
      green: pick(col, 10 * S + 1, 11 * S + 1),
      player: pick(col, 20 * S + 1, 11 * S + 1),
      covered: pick(col, 30 * S + 1, 10 * S + 1),
      coveredIndex: idx[(10 * S + 1) * 640 * S + 30 * S + 1],
      target: [...pal.subarray(app.gfx.rmp[2 * 259 + 113] * 3, app.gfx.rmp[2 * 259 + 113] * 3 + 3)],
    };
    R.endFrame();
    R.setHdScale(1);
    return out;
  });
  expect(r.red).toEqual([255, 0, 0, 255]);
  // (premultiplied: half the blue, half covered)
  expect(Math.abs(r.blue[2] - 129)).toBeLessThanOrEqual(2);
  expect(Math.abs(r.blue[3] - 129)).toBeLessThanOrEqual(2);
  // unchanged in row 0, the player's colour in row 3: near that row's colour for index 113
  for (let c = 0; c < 3; c++) expect(Math.abs(r.player[c] - r.target[c])).toBeLessThanOrEqual(40);
  expect(r.green.slice(0, 3)).not.toEqual(r.player.slice(0, 3));
  expect(r.covered).toEqual([0, 0, 0, 0]);
  expect(r.coveredIndex).toBe(15);
});
