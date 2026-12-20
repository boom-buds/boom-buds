// High level drawing API: sprites from the packed atlases, sequences, fonts and full screen images.

import { Renderer, DrawMode, identityTable, type TextureHandle } from './gl/Renderer.ts';
import { loadGz, loadJson, loadBinary, loadBytes, gunzip, type SpriteManifest, type FontJson, type ScreenIndex } from './assets.ts';
import { SCREEN_W, SCREEN_H } from './constants.ts';
import { addBoomBudsSprites, mergeBoomBudsPage, paintBoomBudsSprites, type BoomBudsPage } from './sprites.ts';

export interface FontGlyph {
  x: number;
  y: number;
  w: number;
}

export interface Font {
  height: number;
  spacing: number;
  glyphs: FontGlyph[];
  layer: number;
}

export interface ScreenImage {
  tex: TextureHandle;
  /** palette indices, w * h, row-major (CPU copy for GNW window buffers) */
  pixels: Uint8Array;
  palette: Uint8Array; // 768, 8-bit RGB as stored in the PCX
  ownPalette: boolean;
  w: number;
  h: number;
}

/**
 * The HD artwork (tools/hd/, public/data/hd): sprite frames and screens remastered at `scale` times the original's size,
 * in the game palette like the original's (256 colours), or in true colour (public/data/hd/tc, laid out alike). Frames
 * without an HD version are drawn as they are.
 */
/** where an HD frame is: [page, x, y], with its own box [w, h, ox, oy] when it has one (HdManifest.frames) */
type HdFrame = [number, number, number] | [number, number, number, number, number, number, number];

export interface HdManifest {
  scale: number;
  pageSize: number;
  pages: number;
  /**
   * original frame number -> [page, x, y] of its HD version (scale times the frame's size), or [page, x, y, w, h, ox,
   * oy] for one drawn in a box of its own (a flame fills its whole cell): its size and its top left from the
   * original frame's, in the game's pixels
   */
  frames: Record<string, HdFrame>;
  /** the same for Boom Buds' own frames, by their number in its page (src/engine/sprites.ts mergeBoomBudsPage) */
  own?: Record<string, [number, number, number]>;
  /** screens with an HD version */
  screens: string[];
  /** screens with a true-colour HD version (hd/tc/screens/<name>.webp) */
  tcScreens?: string[];
  /** the files' sizes, in bytes */
  bytes?: { sprites: number; screens: number; tcSprites: number; tcScreens: number };
  /**
   * frames drawn otherwise as the game asks (drawFrame's variant): the blast's centre without the arms that do not go
   * on into the next cell (tools/hd/flames.ts), [frame][arms] (arms: a bit for each of north, east, south, west); an
   * arm's middle ended as its tip, [frame][0]
   */
  variants?: Record<string, (HdFrame | null)[]>;
}

/** How far the HD artwork has loaded (Options > Display shows it). */
export interface HdStatus {
  /** the HD artwork is on (or loading), in true colour */
  on: boolean;
  tc: boolean;
  /** the sprites: bytes come so far, of `total` (0 until known) */
  got: number;
  total: number;
  /** the sprites are loaded and drawn */
  ready: boolean;
  /** the screens (arenas, menus' and between rounds' pictures) fetched in the background so far, of `screensTotal` */
  screens: number;
  screensTotal: number;
  /** the size of it all to download, in bytes (0: not known) */
  bytes: number;
}

/** The HD text (tools/hd/text.ts): FONT6's letters and the score lines' small pictures, smooth at the HD size. */
interface HdTextJson {
  scale: number;
  w: number;
  h: number;
  /** each letter's top left in the picture, by its code */
  glyphs: Record<string, [number, number]>;
  /** each small picture's top left and its outline's (a pixel larger each way), and its size at 1x */
  icons: Record<string, { fill: [number, number]; outline: [number, number]; w: number; h: number }>;
}

export class Gfx {
  readonly r: Renderer;
  atlas!: TextureHandle;
  sprites!: SpriteManifest;
  /** sequence name -> index into seqList */
  private seqIndex = new Map<string, number>();
  seqList: [number, number, number][][][] = [];
  fontTex!: TextureHandle;
  fonts: Record<string, Font> = {};
  /** raw font data (CPU rendering into GNW window buffers) */
  fontData: Record<string, FontJson> = {};
  screenIndex: ScreenIndex = {};
  private screens = new Map<string, Promise<ScreenImage>>();
  /** Game palette, 8-bit RGB (expanded from the 6-bit COLOR.PAL values). */
  gamePalette: Uint8Array = new Uint8Array(768);
  gamePalette6: Uint8Array = new Uint8Array(768);
  lut555: Uint8Array = new Uint8Array(32768);
  /** Raw .RMP files (10 x 259 bytes). */
  rmp: Uint8Array = new Uint8Array(0);
  /** the HD artwork while it is on (setHd); `pages`: those of its pages already on the GPU (a frame on another is drawn as
   *  the original's until its page comes) */
  private hd: { m: HdManifest; atlas: TextureHandle; frames: (HdFrame | undefined)[]; tc: boolean; pages: boolean[] } | null = null;
  private hdLoading: Promise<boolean> | null = null;
  /** the HD text while the HD artwork is on (none when its files could not be loaded: the original's then) */
  private hdText: { tex: TextureHandle; glyphs: ([number, number] | undefined)[]; icons: HdTextJson['icons'] } | null = null;
  /** the HD screens' files, fetched in the background once the sprites are in (by file) */
  private hdFiles = new Map<string, Promise<Uint8Array>>();
  hdStatus: HdStatus = { on: false, tc: false, got: 0, total: 0, ready: false, screens: 0, screensTotal: 0, bytes: 0 };
  /** called as the HD artwork loads (Options > Display) */
  onHdStatus: (() => void) | null = null;
  /** the true-colour HD artwork could not be put on the GPU (no room): setHd fell back to 256 colours */
  hdTcFailed = false;

  constructor(r: Renderer) {
    this.r = r;
  }

  /** Everything except the sprite atlas: palette, colour tables, fonts, remaps, screen index. */
  async loadBase(): Promise<void> {
    const [manifest, own, pal, lut, rmp, fonts, screenIndex] = await Promise.all([
      loadJson<SpriteManifest>('sprites/sprites.json'),
      loadJson<BoomBudsPage>('sprites/boombuds.json').catch(() => null),
      loadBinary('palette.bin'),
      loadBinary('lut555.bin'),
      loadBinary('remap.bin'),
      loadJson<Record<string, FontJson>>('fonts.json'),
      loadJson<ScreenIndex>('screens/index.json'),
    ]);
    addBoomBudsSprites(manifest);
    this.originalPages = manifest.pages;
    this.ownBase = own ? manifest.frames.length : -1;
    if (own) mergeBoomBudsPage(manifest, own);
    this.sprites = manifest;
    this.screenIndex = { ...screenIndex, ...(own?.screens ?? {}) };
    this.gamePalette6 = pal;
    this.gamePalette = expandPalette6(pal);
    this.lut555 = lut;
    this.rmp = rmp;
    for (const [name, states] of Object.entries(manifest.seqs)) {
      this.seqIndex.set(name, this.seqList.length);
      this.seqList.push(states);
    }
    this.fontData = fonts;
    this.buildFonts(fonts);
    // remap tables: N.RMP, where 0 means "unchanged" (graf_load_remap); table k+1 = player colour k
    const tables = [identityTable()];
    for (let i = 0; i < 10; i++) {
      const t = new Uint8Array(256);
      for (let j = 0; j < 256; j++) t[j] = rmp[i * 259 + j] || j;
      tables.push(t);
    }
    this.r.setRemapTables(tables);
  }

  /** the number of Boom Buds' first own frame (-1: none) */
  private ownBase = -1;
  /** the original's atlas pages (Boom Buds' own page, when there is one, comes after them) */
  private originalPages = 0;

  /** The sprite atlas pages (the bulk of the data); `progress` receives 0..1. */
  async loadSprites(progress?: (f: number) => void): Promise<void> {
    const n = this.sprites.pages;
    const done = new Array(n).fill(0);
    const total = new Array(n).fill(1);
    const report = () => progress?.(done.reduce((a, b) => a + b, 0) / Math.max(1, total.reduce((a, b) => a + b, 0)));
    const pages = await Promise.all(
      Array.from({ length: n }, (_, i) =>
        loadGz(i < this.originalPages ? `sprites/atlas${i}.bin.gz` : 'sprites/boombuds.bin.gz', (got, size) => {
          done[i] = got;
          total[i] = size;
          report();
        }),
      ),
    );
    paintBoomBudsSprites(this.sprites, pages);
    this.atlas = this.r.createIndexedTexture(this.sprites.pageSize, this.sprites.pageSize, pages);
  }

  /** The HD artwork is on. */
  get hdOn(): boolean {
    return !!this.hd;
  }

  /** The HD artwork is on, in true colour. */
  get hdTc(): boolean {
    return !!this.hd?.tc;
  }

  private status(patch: Partial<HdStatus>): void {
    Object.assign(this.hdStatus, patch);
    this.onHdStatus?.();
  }

  /** Put the HD artwork away (its textures, the screens made from it). */
  private dropHd(): void {
    if (!this.hd) return;
    this.r.deleteTexture(this.hd.atlas);
    this.hd = null;
    if (this.hdText) this.r.deleteTexture(this.hdText.tex);
    this.hdText = null;
    for (const [k, p] of [...this.screens]) {
      if (k.endsWith('@HD')) void p.then((img) => this.r.deleteTexture(img.tex), () => {});
      // (a true-colour screen shares the original's indices: only its colours go)
      else if (k.endsWith('@TC')) void p.then((img) => img.tex.rgba && this.r.gl.deleteTexture(img.tex.rgba), () => {});
      else continue;
      this.screens.delete(k);
    }
  }

  /**
   * The HD screens' files, fetched one after the other in the background once the sprites are in, so that an arena or
   * a picture shows at once when it comes (Options > Display counts them). Stops when the HD artwork goes off.
   */
  private async prefetchScreens(m: HdManifest, tc: boolean, gen: number): Promise<void> {
    const names = tc ? (m.tcScreens ?? []) : m.screens;
    const b = m.bytes;
    this.status({ screens: 0, screensTotal: names.length, bytes: b ? (tc ? b.tcSprites + b.tcScreens : b.sprites + b.screens) : 0 });
    let n = 0;
    for (const name of names) {
      if (gen !== this.hdGen) return;
      try {
        await this.hdFile(tc ? `hd/tc/screens/${name}.webp` : `hd/screens/${name}.bin.gz`);
      } catch {
        // (fetched again when shown)
      }
      if (gen !== this.hdGen) return;
      this.status({ screens: ++n });
    }
  }

  /** an HD screen's file as it comes (kept while the HD artwork is on) */
  private hdFile(path: string): Promise<Uint8Array> {
    let p = this.hdFiles.get(path);
    if (!p) {
      p = loadBytes(path);
      this.hdFiles.set(path, p);
      p.catch(() => this.hdFiles.delete(path));
    }
    return p;
  }

  /** counts setHd's calls, so that a load overtaken by another one stops */
  private hdGen = 0;

  /**
   * HD artwork on or off (Options > Display). On: loads public/data/hd the first time (false when it cannot), then the
   * picture is drawn at its scale. The screen must be drawn again afterwards.
   */
  /** called when the HD artwork has just been turned on or off (the menus make their pictures again) */
  onHdChange: (() => void) | null = null;

  async setHd(on: boolean, tc = false): Promise<boolean> {
    if (!on || (this.hd && this.hd.tc !== tc)) {
      const was = !!this.hd;
      this.hdGen++;
      this.dropHd();
      this.hdFiles.clear();
      this.r.setHdScale(1);
      this.status({ on: false, tc: false, got: 0, total: 0, ready: false, screens: 0, screensTotal: 0, bytes: 0 });
      if (!on) {
        if (was) this.onHdChange?.();
        return true;
      }
    }
    if (this.hdLoading && this.hdLoadingTc === tc) return this.hdLoading;
    if (this.hd) return true;
    const gen = ++this.hdGen;
    this.hdLoadingTc = tc;
    this.hdTcFailed = false;
    this.status({ on: true, tc, got: 0, total: 0, ready: false, screens: 0, screensTotal: 0, bytes: 0 });
    const loading = (async () => {
      try {
        const m = await loadJson<HdManifest>('hd/sprites.json');
        // every page's download at once (their bytes counted together), each unpacked and put on the GPU in turn
        const got = new Array(m.pages).fill(0), total = new Array(m.pages).fill(0);
        const report = () => this.status({ got: got.reduce((x, y) => x + y, 0), total: total.reduce((x, y) => x + y, 0) });
        const files = Array.from({ length: m.pages }, (_, i) =>
          loadBytes(tc ? `hd/tc/atlas${i}.webp` : `hd/atlas${i}.bin.gz`, (g, t) => {
            got[i] = g;
            total[i] = t;
            report();
          }),
        );
        files.forEach((p) => p.catch(() => {}));
        // The texture first, empty; then each page as soon as it comes, in the order they come, each frame of it in HD
        // from then on: the game goes on meanwhile, and does not wait for the last of the 16 MB to show the first.
        const atlas = tc ? this.r.allocRgbaTexture(m.pageSize, m.pageSize, m.pages) : this.r.allocIndexedTexture(m.pageSize, m.pageSize, m.pages);
        if (!atlas) return this.noRoomForTc(gen);
        if (gen !== this.hdGen) {
          this.r.deleteTexture(atlas);
          return false;
        }
        atlas.scale = m.scale;
        const frames: (HdFrame | undefined)[] = [];
        for (const [k, v] of Object.entries(m.frames)) frames[Number(k)] = v;
        if (this.ownBase >= 0) for (const [k, v] of Object.entries(m.own ?? {})) frames[this.ownBase + Number(k)] = v;
        const hd = { m, atlas, frames, tc, pages: new Array<boolean>(m.pages).fill(false) };
        this.hd = hd;
        this.r.setHdScale(m.scale, tc);
        this.r.setBasePalette(this.basePalette ?? this.gamePalette, this.fade);
        const waiting = new Map(files.map((p, i) => [i, p.then(() => i)] as const));
        while (waiting.size) {
          const i = await Promise.race(waiting.values());
          waiting.delete(i);
          const data = tc ? await webpPicture(await files[i]) : await gunzip(await files[i]);
          if (gen !== this.hdGen) {
            if (data instanceof ImageBitmap) data.close();
            return false;
          }
          if (data instanceof Uint8Array && !tc) this.r.updateIndexedLayer(atlas, i, data);
          else if (!this.r.uploadRgbaLayer(atlas, i, data)) return this.noRoomForTc(gen);
          hd.pages[i] = true;
        }
        const text = await this.loadHdText(tc).catch(() => null);
        if (gen !== this.hdGen) {
          if (text) this.r.deleteTexture(text.tex);
          return false;
        }
        this.hdText = text;
        this.status({ ready: true });
        this.onHdChange?.();
        void this.prefetchScreens(m, tc, gen);
        return true;
      } catch {
        if (gen === this.hdGen) {
          this.dropHd();
          this.r.setHdScale(1);
          this.status({ on: false, ready: false });
          this.onHdChange?.();
        }
        return false;
      } finally {
        if (gen === this.hdGen) this.hdLoading = null;
      }
    })();
    this.hdLoading = loading;
    return loading;
  }

  private hdLoadingTc = false;

  /** No room on the GPU for the true-colour HD artwork: in 256 colours instead. */
  private noRoomForTc(gen: number): Promise<boolean> | false {
    this.hdTcFailed = true;
    if (gen !== this.hdGen) return false;
    this.dropHd();
    this.hdLoading = null;
    return this.setHd(true, false);
  }

  /** The HD text (public/data/hd/text): in true colour its coverage, drawn blended; in 256 colours where it is at least half. */
  private async loadHdText(tc: boolean): Promise<Gfx['hdText']> {
    const [j, cov] = await Promise.all([loadJson<HdTextJson>('hd/text/font6.json'), loadGz('hd/text/font6.bin.gz')]);
    let tex: TextureHandle | null;
    if (tc) {
      const rgba = new Uint8Array(j.w * j.h * 4).fill(255);
      for (let i = 0; i < cov.length; i++) rgba[i * 4 + 3] = cov[i];
      tex = await this.r.createRgbaTexture(j.w, j.h, 1, async () => rgba);
      if (!tex) return null;
      tex.tint = true;
    } else tex = this.r.createIndexedTexture(j.w, j.h, [cov.map((v) => (v >= 128 ? 1 : 0))]);
    tex.scale = j.scale;
    const glyphs: ([number, number] | undefined)[] = [];
    for (const [k, v] of Object.entries(j.glyphs)) glyphs[Number(k)] = v;
    return { tex, glyphs, icons: j.icons };
  }

  /**
   * One of the score lines' small pictures (src/game/render/hudIcons.ts) in HD, top left at (x, y), in `colour` over
   * its outline in `outline`; false without the HD text (the caller draws the original's pixels).
   */
  drawHudIcon(name: string, x: number, y: number, colour: number, outline: number): boolean {
    const ic = this.hdText?.icons[name];
    if (!ic) return false;
    const t = this.hdText!.tex;
    this.r.drawMask(t, 0, ic.outline[0], ic.outline[1], ic.w + 2, ic.h + 2, x - 1, y - 1, outline);
    this.r.drawMask(t, 0, ic.fill[0], ic.fill[1], ic.w, ic.h, x, y, colour);
    return true;
  }

  /** The palette as set (without its fade) and the fade: the true-colour HD artwork's colours take them (App.applyPalette). */
  setBasePalette(rgb: Uint8Array, fade: number): void {
    this.basePalette = rgb;
    this.fade = fade;
    if (this.hd?.tc) this.r.setBasePalette(rgb, fade);
  }

  private basePalette: Uint8Array | null = null;
  private fade = 1;

  async load(): Promise<void> {
    await this.loadBase();
    await this.loadSprites();
  }

  private buildFonts(fonts: Record<string, FontJson>): void {
    const W = 1024;
    let H = 0;
    // simple shelf layout: one row of glyphs per font row
    const layout: { name: string; f: FontJson; y: number; positions: FontGlyph[] }[] = [];
    let y = 0;
    for (const [name, f] of Object.entries(fonts)) {
      let x = 0;
      let rowY = y;
      const positions: FontGlyph[] = [];
      for (const g of f.glyphs) {
        if (x + g.w > W) { x = 0; rowY += f.height + 1; }
        positions.push({ x, y: rowY, w: g.w });
        x += g.w + 1;
      }
      layout.push({ name, f, y, positions });
      y = rowY + f.height + 1;
    }
    H = Math.max(1, y);
    const data = new Uint8Array(W * H);
    for (const { f, positions } of layout) {
      f.glyphs.forEach((g, i) => {
        const p = positions[i];
        for (let gy = 0; gy < f.height; gy++) for (let gx = 0; gx < g.w; gx++) {
          if (g.bits.charCodeAt(gy * g.w + gx) === 49) data[(p.y + gy) * W + p.x + gx] = 1;
        }
      });
    }
    this.fontTex = this.r.createIndexedTexture(W, H, [data]);
    for (const { name, f, positions } of layout) {
      this.fonts[name] = { height: f.height, spacing: f.spacing, glyphs: positions, layer: 0 };
    }
  }

  seq(name: string): number {
    const i = this.seqIndex.get(name);
    if (i === undefined) throw new Error(`unknown sequence '${name}'`);
    return i;
  }

  hasSeq(name: string): boolean {
    return this.seqIndex.has(name);
  }

  seqStates(seq: number): number {
    return this.seqList[seq].length;
  }

  /**
   * Draw a single atlas frame with its hotspot at (x, y). `variant`: which of the HD artwork's versions of it, if it
   * has several (HdManifest.variants: the blast's centre by its arms); -1, or without the HD artwork, the frame.
   */
  drawFrame(frame: number, x: number, y: number, remap = 0, mode: DrawMode = DrawMode.Sprite, variant = -1): void {
    const f = this.sprites.frames[frame];
    if (!f || f[3] === 0) return;
    const h0 = (variant >= 0 ? this.hd?.m.variants?.[frame]?.[variant] : undefined) ?? this.hd?.frames[frame];
    const h = h0 && this.hd!.pages[h0[0]] ? h0 : undefined;
    if (h && h.length > 3) this.r.draw(this.hd!.atlas, h[0], h[1], h[2], h[3]!, h[4]!, x - f[5] + h[5]!, y - f[6] + h[6]!, remap, mode);
    else if (h) this.r.draw(this.hd!.atlas, h[0], h[1], h[2], f[3], f[4], x - f[5], y - f[6], remap, mode);
    else this.r.draw(this.atlas, f[0], f[1], f[2], f[3], f[4], x - f[5], y - f[6], remap, mode);
  }

  /** Draw a frame with its top-left corner at (x, y), its hotspot ignored (the tiles of the arenas). */
  drawFrameTopLeft(frame: number, x: number, y: number): void {
    const f = this.sprites.frames[frame];
    if (!f || f[3] === 0) return;
    this.drawFrame(frame, x + f[5], y + f[6]);
  }

  /** Draw frame silhouette in a single palette color. */
  drawFrameMask(frame: number, x: number, y: number, color: number): void {
    const f = this.sprites.frames[frame];
    if (!f || f[3] === 0) return;
    const h0 = this.hd?.frames[frame];
    const h = h0 && this.hd!.pages[h0[0]] ? h0 : undefined;
    if (h && h.length > 3) this.r.drawMask(this.hd!.atlas, h[0], h[1], h[2], h[3]!, h[4]!, x - f[5] + h[5]!, y - f[6] + h[6]!, color);
    else if (h) this.r.drawMask(this.hd!.atlas, h[0], h[1], h[2], f[3], f[4], x - f[5], y - f[6], color);
    else this.r.drawMask(this.atlas, f[0], f[1], f[2], f[3], f[4], x - f[5], y - f[6], color);
  }

  /** Draw state `state` of sequence `seq` positioned at (x, y). */
  drawSeq(seq: number, state: number, x: number, y: number, remap = 0): void {
    const states = this.seqList[seq];
    if (!states || states.length === 0) return;
    const st = states[state < 0 ? 0 : state >= states.length ? states.length - 1 : state | 0];
    for (const [frame, dx, dy] of st) this.drawFrame(frame, x + dx, y + dy, remap);
  }

  drawSeqByName(name: string, state: number, x: number, y: number, remap = 0): void {
    this.drawSeq(this.seq(name), state, x, y, remap);
  }

  textWidth(font: string, s: string): number {
    const f = this.fonts[font];
    let w = 0;
    for (let i = 0; i < s.length; i++) {
      const g = f.glyphs[s.charCodeAt(i) & 0xff];
      if (!g) continue;
      w += g.w + f.spacing;
    }
    return w;
  }

  /** Draw text (top-left at x, y) in palette color `color`. Returns the advance width. */
  drawText(font: string, s: string, x: number, y: number, color: number): number {
    const f = this.fonts[font];
    // FONT6 in HD with the HD artwork (tools/hd/text.ts: the same letters and widths)
    const hd = font === 'font6' ? this.hdText : null;
    let cx = x;
    for (let i = 0; i < s.length; i++) {
      const code = s.charCodeAt(i) & 0xff;
      const g = f.glyphs[code];
      if (!g) continue;
      const h = hd?.glyphs[code];
      if (g.w > 0 && h) this.r.drawMask(hd!.tex, 0, h[0], h[1], g.w, f.height, cx, y, color);
      else if (g.w > 0) this.r.drawMask(this.fontTex, 0, g.x, g.y, g.w, f.height, cx, y, color);
      cx += g.w + f.spacing;
    }
    return cx - x;
  }

  loadScreen(name: string): Promise<ScreenImage> {
    const key = name.toUpperCase();
    if (this.hd?.tc && this.hd.m.tcScreens?.includes(key)) return this.loadTcScreen(key, this.hd.m.scale);
    const hd = this.hd && !this.hd.tc && this.hd.m.screens.includes(key) ? this.hd.m.scale : 0;
    if (!hd) return this.loadOriginalScreen(key);
    let p = this.screens.get(key + '@HD');
    if (!p) {
      p = (async () => {
        // the HD picture on the screen, the original's pixels for whatever reads them (dialogs over it)
        const [orig, big] = await Promise.all([this.loadOriginalScreen(key), this.hdFile(`hd/screens/${key}.bin.gz`).then(gunzip)]);
        const tex = this.r.createIndexedTexture(orig.w * hd, orig.h * hd, [big]);
        tex.scale = hd;
        return { ...orig, tex };
      })();
      this.screens.set(key + '@HD', p);
    }
    return p;
  }

  /**
   * A screen's true-colour HD version: the original's indices (for whatever reads them: dialogs over it, the colours
   * under a soft edge) and the HD picture's colours beside them. The original's picture stays when it cannot be made.
   */
  private loadTcScreen(key: string, scale: number): Promise<ScreenImage> {
    let p = this.screens.get(key + '@TC');
    if (!p) {
      p = (async () => {
        const [orig, file] = await Promise.all([this.loadOriginalScreen(key), this.hdFile(`hd/tc/screens/${key}.webp`)]);
        const pic = await webpPicture(file);
        const rgba = await this.r.createRgbaTexture(orig.w * scale, orig.h * scale, 1, async () => pic);
        if (!rgba) return orig;
        return { ...orig, tex: { ...orig.tex, rgba: rgba.tex, rgbaScale: scale } };
      })();
      p.catch(() => this.screens.delete(key + '@TC'));
      this.screens.set(key + '@TC', p);
    }
    return p;
  }

  private loadOriginalScreen(key: string): Promise<ScreenImage> {
    let p = this.screens.get(key);
    if (!p) {
      p = (async () => {
        const info = this.screenIndex[key];
        if (!info) throw new Error(`unknown screen ${key}`);
        const [px, pal] = await Promise.all([loadGz(`screens/${key}.bin.gz`), loadBinary(`screens/${key}.pal`)]);
        const tex = this.r.createIndexedTexture(info.w, info.h, [px]);
        return { tex, pixels: px, palette: pal, ownPalette: info.ownPalette, w: info.w, h: info.h };
      })();
      this.screens.set(key, p);
    }
    return p;
  }

  /** Same as loadScreen; the CPU pixel copy is always kept. */
  loadScreenPixels(name: string): Promise<ScreenImage> {
    return this.loadScreen(name);
  }

  /** Blit a full screen image (opaque). */
  drawScreen(img: ScreenImage, x = 0, y = 0, remap = 0): void {
    this.r.draw(img.tex, 0, 0, 0, img.w, img.h, x, y, remap, DrawMode.Opaque);
  }

  /** Blit part of a screen image (opaque). */
  drawScreenPart(img: ScreenImage, sx: number, sy: number, w: number, h: number, dx: number, dy: number): void {
    const s = img.tex.scale ?? 1;
    this.r.draw(img.tex, 0, sx * s, sy * s, w, h, dx, dy, 0, DrawMode.Opaque);
  }

  fill(x: number, y: number, w: number, h: number, color: number): void {
    this.r.fillRect(x, y, w, h, color);
  }

  clear(color = 0): void {
    this.r.fillRect(0, 0, SCREEN_W, SCREEN_H, color);
  }
}

/**
 * A true-colour HD picture (WebP) decoded as it is: its colours not premultiplied, its alpha exact (it marks the
 * player's colour: tools/hd/colour.ts encodeTc).
 */
function webpPicture(file: Uint8Array): Promise<ImageBitmap> {
  return createImageBitmap(new Blob([file as BlobPart], { type: 'image/webp' }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
}

/**
 * Game palette as displayed by the original: GNW95_SetPalette uses v << 2 for each 6-bit value (0..252),
 * and COLOR.PAL entry 0 (an invalid 255,255,255) is forced to black.
 */
export function expandPalette6(p6: Uint8Array): Uint8Array {
  const out = new Uint8Array(768);
  for (let i = 0; i < 768; i++) out[i] = (p6[i] & 63) << 2;
  out[0] = out[1] = out[2] = 0;
  return out;
}

/** Own-palette picture screens: the hardware shows the 8-bit PCX palette as (v >> 2) << 2. */
export function ownPalette(p8: Uint8Array): Uint8Array {
  const out = new Uint8Array(768);
  for (let i = 0; i < 768; i++) out[i] = p8[i] & 0xfc;
  return out;
}
