// Pictures for the menus, drawn with the game's own renderer from the original sprites: the power-ups,
// the bomber in each of the ten player colours, and a snapshot of every arena (its first frame). With the HD
// artwork on, they are read back at its size (refresh() makes them again when it is turned on or off), in true colour
// when it is (their soft edges kept).

import type { Game } from '../app/Game.ts';
import { createGame, roundStart, step, flattenValues, type MatchConfig } from '../game/sim/sim.ts';
import { FrameCtx } from '../game/sim/ctx.ts';
import { AnimDB } from '../game/sim/anims.ts';
import { GameRenderer } from '../game/render/GameRenderer.ts';
import { POWER_NAMES } from '../game/sim/powers.ts';
import { remapOf } from '../game/sim/flames.ts';
import { ownPalette } from '../engine/gfx.ts';
import { mode1997 } from '../app/modes.ts';
import { ALL_ARENAS, LEVEL_COUNT } from '../game/levels.ts';

/** the arenas the menus offer: the original's eleven, and Boom Buds' Toy Box except in 1997 mode */
export const ARENA_COUNT = mode1997() ? LEVEL_COUNT : ALL_ARENAS;

/** A PNG of `c`, encoded off the main thread, as an object URL (a data URL where toBlob gives nothing). */
function blobUrl(c: HTMLCanvasElement): Promise<string> {
  return new Promise((done) => c.toBlob((b) => done(b ? URL.createObjectURL(b) : c.toDataURL('image/png')), 'image/png'));
}

/** Resolves on the next display frame (or soon, where frames do not come: a hidden tab). */
function nextFrame(): Promise<void> {
  return new Promise((done) => {
    const t = setTimeout(done, 100);
    requestAnimationFrame(() => {
      clearTimeout(t);
      done();
    });
  });
}

/**
 * An index buffer read back: the game's 640 x 480 pixels, each `s` x `s` of them (s > 1 with the HD artwork); in true
 * colour, the colours drawn over the indices' too (premultiplied RGBA, Renderer.readColoursAsync).
 */
type Shot = { idx: Uint8Array; s: number; col?: Uint8Array | null };

/** Copy a region of the read-back (in its own pixels) into an image (index 0 transparent when `alpha`). */
function toImage(shot: Shot, pal: Uint8Array, x0: number, y0: number, w: number, h: number, alpha: boolean): HTMLCanvasElement {
  const { idx, s, col } = shot;
  const pitch = 640 * s;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = (y0 + y) * pitch + x0 + x;
      const i = idx[p];
      const o = (y * w + x) * 4;
      const a = col ? col[p * 4 + 3] : 0;
      if (a) {
        // a true colour over the index's (on a see-through one: its own, as much as it covers)
        const k = alpha && i === 0 ? 0 : 1 - a / 255;
        const u = alpha && i === 0 ? 255 / a : 1;
        for (let c = 0; c < 3; c++) img.data[o + c] = Math.min(255, Math.round((col![p * 4 + c] + k * pal[i * 3 + c]) * u));
        img.data[o + 3] = alpha && i === 0 ? a : 255;
        continue;
      }
      if (alpha && i === 0) continue;
      img.data[o] = pal[i * 3];
      img.data[o + 1] = pal[i * 3 + 1];
      img.data[o + 2] = pal[i * 3 + 2];
      img.data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

/** Bounding box of the non-transparent pixels inside a region given in the game's pixels; the box in the read-back's. */
function bounds(shot: Shot, gx: number, gy: number, gw: number, gh: number): [number, number, number, number] {
  const { idx, s, col } = shot;
  const pitch = 640 * s;
  const x0 = gx * s, y0 = gy * s, w = gw * s, h = gh * s;
  let minX = 1e9, minY = 1e9, maxX = -1, maxY = -1;
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      if (!idx[y * pitch + x] && !(col && col[(y * pitch + x) * 4 + 3])) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  return maxX < 0 ? [x0, y0, 1, 1] : [minX, minY, maxX - minX + 1, maxY - minY + 1];
}

export class MenuArt {
  readonly powers: Record<string, string> = {};
  readonly bombers: string[] = [];
  private arenas = new Map<number, Promise<string>>();
  private queue: Promise<unknown> = Promise.resolve();
  private g: Game;
  /** the scale the pictures were made at: 1, or the HD artwork's */
  scale = 1;
  /** they were made in true colour */
  tc = false;
  /** counts the times they were all made again (refresh) */
  version = 0;

  constructor(g: Game) {
    this.g = g;
  }

  /** Read back what was drawn, at the HD artwork's size while it is on. */
  private read(): Shot {
    const r = this.g.app.gfx.r;
    return { idx: r.readIndices(r.hdScale > 1), s: r.hdScale, col: r.readColours() };
  }

  private readAsync(): Promise<Shot> {
    const r = this.g.app.gfx.r;
    const s = r.hdScale;
    return Promise.all([r.readIndicesAsync(s > 1), r.readColoursAsync()]).then(([idx, col]) => ({ idx, s, col }));
  }

  /**
   * Make the pictures again when the HD artwork was turned on or off since they were made (true: they were). Only
   * while nothing else draws (the menus are open, the canvas hidden): it draws into the game's picture.
   */
  async refresh(): Promise<boolean> {
    const s = this.g.app.gfx.r.hdScale;
    if (s === this.scale && this.g.app.gfx.r.trueColour === this.tc) return false;
    const walks = [...this.walks.keys()].map((k) => k.split(':')).map(([c, d]) => [+c, d as 'east' | 'west'] as const);
    const old = this.walks;
    this.walks = new Map();
    this.oldWalks = old;
    this.arenas.clear();
    const bombers = this.bombers.length;
    try {
      await this.prepare(walks);
    } finally {
      // (prepare added the new bombers after the old ones)
      this.bombers.splice(0, bombers);
      for (const [k, v] of old) if (!this.walks.has(k)) this.walks.set(k, v);
      this.oldWalks = null;
    }
    return true;
  }

  /**
   * Draw the power-up icons, the ten bombers and the walk strips `walks` before the menus first show, without
   * holding the main thread: read back through a fenced pixel buffer, encoded with toBlob. Done synchronously
   * (readPixels, toDataURL) this was a 0.5 to 0.7 s task before the menus appeared on a Google TV Streamer.
   */
  async prepare(walks: readonly (readonly [number, 'east' | 'west'])[] = []): Promise<void> {
    const r = this.g.app.gfx.r;
    // (the scale is set once they are all made: until then, the menus keep showing the earlier ones)
    const scale = r.hdScale;
    const tc = r.trueColour;
    // every frame drawn and its read-back queued first, then one wait for the GPU and the encodes side by side
    this.drawSprites();
    const sprites = this.readAsync();
    r.fillRect(0, 0, 640, 480, 0);
    const todo = walks.map(([colour, dir]) => `${colour}:${dir}`).filter((k, i, all) => !this.walks.has(k) && all.indexOf(k) === i);
    const strips = todo.map((key) => {
      const [colour, dir] = key.split(':');
      this.drawWalk(+colour, dir as 'east' | 'west');
      const read = this.readAsync();
      r.fillRect(0, 0, 640, 480, 0);
      return read;
    });
    const [urls, stripUrls] = await Promise.all([
      sprites.then((idx) => Promise.all(this.cutSprites(idx).map(blobUrl))),
      Promise.all(strips.map((read) => read.then((idx) => blobUrl(this.walkImage(idx))))),
    ]);
    POWER_NAMES.forEach((name, k) => (this.powers[name] = urls[k]));
    this.bombers.push(...urls.slice(POWER_NAMES.length));
    todo.forEach((key, i) => {
      if (!this.walks.has(key)) this.walks.set(key, stripUrls[i]);
    });
    this.scale = scale;
    this.tc = tc;
    this.version++;
  }

  /** Power-up icons and the ten bombers, drawn in one frame (read back once by the caller). */
  private drawSprites(): void {
    const gfx = this.g.app.gfx;
    const r = gfx.r;
    r.beginFrame();
    r.fillRect(0, 0, 640, 480, 0);
    POWER_NAMES.forEach((name, k) => {
      if (gfx.hasSeq(`power ${name}`)) gfx.drawSeqByName(`power ${name}`, 0, 30 + (k % 7) * 60, 40 + Math.floor(k / 7) * 60);
    });
    for (let i = 0; i < 10; i++) gfx.drawSeqByName('stand south', 0, 32 + i * 60, 300, remapOf(i));
  }

  /** The icons (in POWER_NAMES order), then the ten bombers, cut out of the frame drawSprites() drew. */
  private cutSprites(idx: Shot): HTMLCanvasElement[] {
    const pal = this.g.app.gfx.gamePalette;
    const out = POWER_NAMES.map((_, k) => {
      const cx = 30 + (k % 7) * 60, cy = 40 + Math.floor(k / 7) * 60;
      const [x, y, w, h] = bounds(idx, cx - 29, cy - 39, 58, 58);
      return toImage(idx, pal, x, y, w, h, true);
    });
    for (let i = 0; i < 10; i++) {
      const [x, y, w, h] = bounds(idx, 32 + i * 60 - 30, 200, 60, 140);
      out.push(toImage(idx, pal, x, y, w, h, true));
    }
    return out;
  }

  /** Walk cycle cell size and frame count of the strips made by walkStrip(). */
  static readonly WALK_W = 60;
  static readonly WALK_H = 90;
  static readonly WALK_FRAMES = 15;
  private walks = new Map<string, string>();
  /** while refresh() makes them again: the strips made before, shown meanwhile */
  private oldWalks: Map<string, string> | null = null;

  /**
   * The walk cycle of the bomber in colour `colour` facing east or west, as a strip of WALK_FRAMES cells
   * (feet on a common baseline), for CSS sprite animation. Made by prepare() for the main menu's strollers.
   */
  walkStrip(colour: number, dir: 'east' | 'west'): string {
    const key = `${colour}:${dir}`;
    const have = this.walks.get(key) ?? this.oldWalks?.get(key);
    if (have) return have;
    const r = this.g.app.gfx.r;
    this.drawWalk(colour, dir);
    const idx = this.read();
    r.fillRect(0, 0, 640, 480, 0);
    const url = this.walkImage(idx).toDataURL('image/png');
    this.walks.set(key, url);
    return url;
  }

  // ten cells per row, the rows 40 px apart so that no frame spills into the cell below; the sprite's anchor
  // 20 px above the cell's bottom (the frames reach up to 18 px below their anchor and 55 px above it)
  private static walkCell(k: number): [number, number] {
    return [(k % 10) * MenuArt.WALK_W, Math.floor(k / 10) * (MenuArt.WALK_H + 40)];
  }

  private drawWalk(colour: number, dir: 'east' | 'west'): void {
    const gfx = this.g.app.gfx;
    const r = gfx.r;
    const seq = gfx.seq(`walk ${dir}`);
    const W = MenuArt.WALK_W, H = MenuArt.WALK_H, cell = MenuArt.walkCell;
    r.beginFrame();
    r.fillRect(0, 0, 640, 480, 0);
    for (let k = 0; k < MenuArt.WALK_FRAMES; k++) gfx.drawSeq(seq, k, cell(k)[0] + W / 2, cell(k)[1] + H - 20, remapOf(colour));
  }

  private walkImage(idx: Shot): HTMLCanvasElement {
    const gfx = this.g.app.gfx;
    // (in the read-back's pixels: the cells' sizes times its scale)
    const s = idx.s;
    const n = MenuArt.WALK_FRAMES, W = MenuArt.WALK_W * s, H = MenuArt.WALK_H * s;
    const cell = (k: number): [number, number] => MenuArt.walkCell(k).map((v) => v * s) as [number, number];
    // the west frames hang lower below their anchor than the east ones: put the feet 5 px above the bottom
    // in both directions, over a soft shadow
    let bottom = 0, left = W, right = 0;
    for (let k = 0; k < n; k++) {
      const [x, y, w, h] = bounds(idx, ...MenuArt.walkCell(k), MenuArt.WALK_W, MenuArt.WALK_H);
      bottom = Math.max(bottom, y + h - 1 - cell(k)[1]);
      left = Math.min(left, x - cell(k)[0]);
      right = Math.max(right, x + w - 1 - cell(k)[0]);
    }
    const dy = H - 5 * s - bottom;
    const out = document.createElement('canvas');
    out.width = W * n;
    out.height = H;
    const ctx = out.getContext('2d')!;
    const shadow = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    shadow.addColorStop(0, 'rgba(0, 0, 0, 0.5)');
    shadow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    for (let k = 0; k < n; k++) {
      ctx.setTransform(16 * s, 0, 0, 5 * s, k * W + (left + right + 1) / 2, H - 6 * s);
      ctx.fillStyle = shadow;
      ctx.fillRect(-1, -1, 2, 2);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(toImage(idx, gfx.gamePalette, ...cell(k), W, H, true), k * W, dy);
    }
    return out;
  }

  /** The Boom Buds logo, cut out of the title picture. */
  async logo(): Promise<string> {
    const gfx = this.g.app.gfx;
    const img = await gfx.loadScreen('title');
    const r = gfx.r;
    r.beginFrame();
    gfx.drawScreen(img);
    const idx = this.read();
    r.fillRect(0, 0, 640, 480, 0);
    const pal = img.ownPalette ? ownPalette(img.palette) : gfx.gamePalette;
    const k = idx.s;
    return toImage(idx, pal, 190 * k, 6 * k, 310 * k, 172 * k, false).toDataURL('image/png');
  }

  /**
   * The first frame of a round on arena `level` (four bombers, the basic scheme), field area only. The pictures
   * are drawn one after the other, a display frame apart, and encoded off the main thread: drawn all at once
   * with a synchronous encode, the eleven of them froze the menus for about 1.5 s on a Google TV Streamer.
   */
  arena(level: number): Promise<string> {
    let p = this.arenas.get(level);
    if (!p) {
      p = this.queue.then(() => this.drawArena(level));
      this.queue = p.catch(() => undefined);
      this.arenas.set(level, p);
    }
    return p;
  }

  private async drawArena(level: number): Promise<string> {
    const app = this.g.app;
    const gfx = app.gfx;
    const scheme = app.text.schemes.find((s) => s.file === 'BASIC.SCH') ?? app.text.schemes[0];
    const cfg: MatchConfig = {
      slots: Array.from({ length: 10 }, (_, i) => ({ ctrl: i < 4 ? 2 : 0, team: i & 1 })),
      values: flattenValues(app.text.values),
      scheme,
      extras: app.text.extras,
      levelno: level,
      numToWin: 3,
      winByKills: 0,
      teamPlay: 0,
      randomStart: 0,
      enclosementDepth: 1,
      conveyorSpeed: 1,
      stompedBombsDetonate: 1,
      diseasesDestroyable: 1,
      playtime: 150,
      netMode: 0,
      goldWinner: -1,
      goldPrize: -1,
      attract: 0,
      seed: 20261012 + level,
    };
    const s = createGame(cfg);
    roundStart(s, cfg.scheme, cfg.extras);
    const ctx = new FrameCtx(new AnimDB(gfx.sprites.seqs));
    step(s, ctx, new Uint8Array(11));
    const gr = new GameRenderer(gfx);
    gr.values = s.opts.values;
    gr.messages = app.text.messages;
    await gr.prepareLevel(level);
    await nextFrame();
    const r = gfx.r;
    r.beginFrame();
    gr.render(s, ctx);
    const read = this.readAsync();
    r.fillRect(0, 0, 640, 480, 0);
    const idx = await read;
    await nextFrame();
    const k = idx.s;
    const full = toImage(idx, gfx.gamePalette, 0, 52 * k, 640 * k, 428 * k, false);
    // (twice as large from the HD artwork, for screens with more than one pixel per CSS pixel)
    const out = document.createElement('canvas');
    out.width = k > 1 ? 768 : 384;
    out.height = k > 1 ? 514 : 257;
    const c2 = out.getContext('2d')!;
    c2.imageSmoothingQuality = 'high';
    c2.drawImage(full, 0, 0, out.width, out.height);
    // toBlob encodes on another thread (toDataURL took about 95 ms of main thread per arena on the Streamer)
    const blob = await new Promise<Blob | null>((done) => out.toBlob(done, 'image/webp', 0.9));
    return blob ? URL.createObjectURL(blob) : out.toDataURL('image/webp', 0.9);
  }
}
