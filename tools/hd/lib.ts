// The HD pipeline's shared pieces (tools/hd/README.md): the original sprites and screens as the game shows them, the
// game palette, the player-colour indices, and the job list.
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { join } from 'node:path';
import { addBoomBudsSprites, paintBoomBudsSprites } from '../../src/engine/sprites.ts';
import type { SpriteManifest } from '../../src/engine/assets.ts';

/** the HD pictures are this many times the original's size, both ways */
export const SCALE = 3;
/** what cannot be made again: the generated pictures (gen, trials), and the choices made by eye (pick.json,
 *  reject.json, the style anchors, jobs.json: those are in git). Never to be cleaned up. */
export const WORK = 'tools/hd/work';
/** what the scripts make again from WORK and the game's data: reference sheets, cut cels, QA pictures (not in git) */
export const CACHE = 'tools/hd/cache';
/** what the game loads: public/data/hd */
export const OUT = 'public/data/hd';

export function ensureDir(d: string): string {
  if (!existsSync(d)) mkdirSync(d, { recursive: true });
  return d;
}

/** The game palette, 8-bit RGB (src/engine/gfx.ts expandPalette6). */
export function gamePalette(): Uint8Array {
  const p6 = readFileSync('public/data/palette.bin');
  const out = new Uint8Array(768);
  for (let i = 0; i < 768; i++) out[i] = (p6[i] & 63) << 2;
  out[0] = out[1] = out[2] = 0;
  return out;
}

/**
 * The indices the player-colour tables (remap.bin) change: the bomber's own colour (green in the sprites). An HD
 * pixel over one of them must be one of them too, or it would not take the player's colour.
 */
export function playerIndices(): Set<number> {
  const rmp = readFileSync('public/data/remap.bin');
  const out = new Set<number>();
  for (let i = 0; i < 10; i++) for (let j = 1; j < 256; j++) {
    const v = rmp[i * 259 + j];
    if (v && v !== j) out.add(j);
  }
  return out;
}

export interface Manifest {
  pageSize: number;
  pages: number;
  frames: number[][];
  frameNames: string[];
  seqs: Record<string, [number, number, number][][]>;
}

/** The original's sprites as the game loads them: with Boom Buds' Angel power-up tile after the last frame
 *  (src/engine/sprites.ts), which is redrawn in HD like the other power-ups. */
export function manifest(): Manifest {
  const m = JSON.parse(readFileSync('public/data/sprites/sprites.json', 'utf8'));
  addBoomBudsSprites(m as SpriteManifest);
  return m;
}

let pagesCache: Uint8Array[] | null = null;
export function atlasPages(m: Manifest): Uint8Array[] {
  if (!pagesCache) {
    pagesCache = Array.from({ length: m.pages }, (_, i) => new Uint8Array(gunzipSync(readFileSync(`public/data/sprites/atlas${i}.bin.gz`))));
    paintBoomBudsSprites(m as SpriteManifest, pagesCache);
  }
  return pagesCache;
}

/** An original sprite frame: its palette indices (0 = see-through), size and hotspot. */
export interface Frame { id: number; w: number; h: number; hx: number; hy: number; px: Uint8Array }

export function frame(m: Manifest, id: number): Frame {
  const [page, x, y, w, h, hx, hy] = m.frames[id];
  const src = atlasPages(m)[page];
  const px = new Uint8Array(w * h);
  for (let r = 0; r < h; r++) px.set(src.subarray((y + r) * m.pageSize + x, (y + r) * m.pageSize + x + w), r * w);
  return { id, w, h, hx, hy, px };
}

/** A screen picture (public/data/screens): indices and its palette (8-bit RGB, the game's or its own). */
export function screen(name: string): { w: number; h: number; px: Uint8Array; pal: Uint8Array; own: boolean } {
  const index = JSON.parse(readFileSync('public/data/screens/index.json', 'utf8'));
  const own = JSON.parse(readFileSync('public/data/sprites/boombuds.json', 'utf8')).screens ?? {};
  const info = index[name] ?? own[name];
  const px = new Uint8Array(gunzipSync(readFileSync(`public/data/screens/${name}.bin.gz`)));
  const p8 = readFileSync(`public/data/screens/${name}.pal`);
  const pal = new Uint8Array(768);
  if (info.ownPalette) for (let i = 0; i < 768; i++) pal[i] = p8[i] & 0xfc;
  else pal.set(gamePalette());
  return { w: info.w, h: info.h, px, pal, own: !!info.ownPalette };
}

/** Indices to RGBA (index `transparent` see-through). */
export function toRgba(px: Uint8Array, pal: Uint8Array, transparent = 0): Uint8Array {
  const out = new Uint8Array(px.length * 4);
  for (let i = 0; i < px.length; i++) {
    const c = px[i];
    out[i * 4] = pal[c * 3];
    out[i * 4 + 1] = pal[c * 3 + 1];
    out[i * 4 + 2] = pal[c * 3 + 2];
    out[i * 4 + 3] = c === transparent ? 0 : 255;
  }
  return out;
}

/** One cel of a sheet: an original frame (its opaque part: `crop` in its pixels) placed at (x, y) in the 1x sheet. */
export interface Cel { frame: number; crop: [number, number, number, number]; x: number; y: number }

/** A generation job: one sheet of cels, or one screen. */
export interface Job {
  id: string;
  kind: 'sheet' | 'screen';
  /** what the prompt says it shows (tools/hd/prompts.ts) */
  subject: string;
  /** the sheet at 1x (cels placed with gutters), or the screen's size */
  w: number;
  h: number;
  /** model aspect ratio */
  aspect: string;
  cels: Cel[];
  /** a screen job's picture name */
  screen?: string;
}

/** A reference picture: from a folder plan.ts makes (cache/ref-soft...), else one kept in WORK (a trial's, or approved
 *  takes sent for another pass: ref-pass2...). */
export function refPath(dir: string, id: string): string {
  const root = !existsSync(join(CACHE, dir)) && existsSync(join(WORK, dir)) ? WORK : CACHE;
  return join(root, dir, `${id}.png`);
}

export function jobs(): Job[] {
  return JSON.parse(readFileSync(join(WORK, 'jobs.json'), 'utf8'));
}
