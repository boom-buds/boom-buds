// The HD artwork's colours (Options > Display > HD colours): true colour, or the game's 256 colours. True colour needs
// four times the graphics memory (272 MB for the sprites, against 68 MB), which only a device with under 1 GB may not
// have (TVs and cars run one app at a time): there the automatic choice is 256 colours. Should true colour find no
// room on the GPU, the game takes 256 colours at once; should it stop the game while loading (the app was closed under
// it), the next start takes 256 colours until true colour is chosen again by hand. Leaving the page while it loads
// (a reload, a newer build loading itself, the tab closed) is no such stop.

import type { Settings } from './settings.ts';

export const HD_COLOURS_AUTO = 0;
export const HD_COLOURS_TRUE = 1;
export const HD_COLOURS_256 = 2;

// (v2: the first guard also took a reload while loading for a stop; its verdicts are dropped)
const LOADING = 'boombuds.hdTcLoading2';
const FAILED = 'boombuds.hdTcFailed2';

function get(k: string): string | null {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
}

function set(k: string, v: string | null): void {
  try {
    if (v === null) localStorage.removeItem(k);
    else localStorage.setItem(k, v);
  } catch {
    // (private browsing: nothing kept)
  }
}

for (const old of ['boombuds.hdTcLoading', 'boombuds.hdTcFailed']) set(old, null);

/** this visit started a true-colour load (so that a second call while it loads is not taken for a stop) */
let startedHere = false;

// the page left on purpose: not a stop
if (typeof addEventListener === 'function') addEventListener('pagehide', () => set(LOADING, null));

/**
 * The device has room for true colour: 1 GB of memory or more (or it does not say: computers' browsers). Browsers give
 * the memory to the nearest power of two: a TV box with 1.5 GB says 1, one with 3 GB says 2.
 */
export function roomForTrueColour(): boolean {
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  return mem === undefined || mem >= 1;
}

/**
 * The HD artwork comes on by itself (Settings.hdDefault): on a device with 1 GB of memory or more (or that does not
 * say), unless the browser is asked to save data (it downloads 16 MB at once, 19 MB more as the game goes).
 */
export function roomForHd(): boolean {
  if (typeof navigator === 'undefined') return true;
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  return roomForTrueColour() && !conn?.saveData;
}

/** True colour stopped the game while loading, the last time it was tried. */
export function trueColourFailed(): boolean {
  if (!startedHere && get(LOADING)) {
    set(LOADING, null);
    set(FAILED, '1');
  }
  return get(FAILED) === '1';
}

/** The HD artwork in true colour, as the settings and the device say. */
export function hdColoursTc(st: Settings): boolean {
  if (st.hdColours === HD_COLOURS_256) return false;
  if (trueColourFailed()) return false;
  return st.hdColours === HD_COLOURS_TRUE || roomForTrueColour();
}

/** True colour chosen by hand: tried again even when it failed before. */
export function retryTrueColour(): void {
  set(FAILED, null);
}

/** A true-colour load starts: should the game stop before tcLoaded, the next start takes 256 colours. */
export function markTcLoading(): void {
  startedHere = true;
  set(LOADING, String(Date.now()));
}

/** It has loaded, and the game kept going for a few seconds after (its textures in use). */
export function tcLoaded(): void {
  setTimeout(() => set(LOADING, null), 5000);
}
