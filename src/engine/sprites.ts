// Boom Buds' own sprites, added to the original's atlas at load time: the Angel power-up tile
// (src/engine/angelTile.ts, drawn by tools/brand/angel_power.py with the game palette). The frame goes at
// the end of the frame table and its sequence at the end of the sequence list, so every original frame and
// sequence keeps its number; its pixels go into an unused corner of the last atlas page.

import type { SpriteManifest } from './assets.ts';
import { ANGEL_TILE, ANGEL_TILE_W, ANGEL_TILE_H } from './angelTile.ts';

export const ANGEL_SEQ = 'power angel';

/** Where the tile goes: bottom-left corner of the last page (the packer fills pages from the top). */
function angelPlace(m: SpriteManifest): { page: number; x: number; y: number } {
  return { page: m.pages - 1, x: 0, y: m.pageSize - ANGEL_TILE_H };
}

/** Add Boom Buds' frames and sequences to a manifest (once). */
export function addBoomBudsSprites(m: SpriteManifest): void {
  if (m.seqs[ANGEL_SEQ]) return;
  const { page, x, y } = angelPlace(m);
  const frame = m.frames.length;
  // [page, x, y, w, h, hotX, hotY]: the hotspot of the original power-up tiles
  m.frames.push([page, x, y, ANGEL_TILE_W, ANGEL_TILE_H, 20, 35]);
  m.frameNames.push('BOOMBUDS:angel');
  m.seqs[ANGEL_SEQ] = [[[frame, 0, 0]]];
}

/** Write Boom Buds' pixels into the atlas pages (palette indices, 0 = transparent). */
export function paintBoomBudsSprites(m: SpriteManifest, pages: Uint8Array[]): void {
  // where addBoomBudsSprites put it (Boom Buds' own page may have come after it since)
  const [page, x, y] = m.frames[m.seqs[ANGEL_SEQ][0][0][0]];
  const data = pages[page];
  if (!data) return;
  const n = m.pageSize;
  for (let r = 0; r < ANGEL_TILE_H; r++) {
    const row = ANGEL_TILE[r];
    for (let c = 0; c < ANGEL_TILE_W; c++) data[(y + r) * n + x + c] = parseInt(row.substr(c * 2, 2), 16);
  }
}

/** Boom Buds' own page of sprites (tools/brand/boombuds-sprites.ts): frames [page 0, x, y, w, h, hotX, hotY], sequences. */
export interface BoomBudsPage {
  frames: number[][];
  seqs: Record<string, [number, number, number][][]>;
  /** Boom Buds' own screens in public/data/screens (the Toy Box's field), added to the original's index */
  screens?: Record<string, { w: number; h: number; ownPalette: boolean }>;
}

/**
 * Put Boom Buds' own page after the original's pages: its frames after the original's frames, its sequences after
 * the original's sequences (every original number stays).
 */
export function mergeBoomBudsPage(m: SpriteManifest, own: BoomBudsPage): void {
  const page = m.pages;
  const base = m.frames.length;
  for (const f of own.frames) {
    m.frames.push([page, f[1], f[2], f[3], f[4], f[5], f[6]]);
    m.frameNames.push('BOOMBUDS:' + (m.frames.length - 1));
  }
  for (const [name, states] of Object.entries(own.seqs)) {
    if (m.seqs[name]) continue;
    m.seqs[name] = states.map((st) => st.map(([f, dx, dy]) => [base + f, dx, dy] as [number, number, number]));
  }
  m.pages++;
}
