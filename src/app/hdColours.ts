// The HD artwork's colours (Options > Display > HD colours): true colour, or the game's 256 colours. True colour needs
// about four times the graphics memory (some 250 MB for the sprites), which a TV box with 2 GB may not have: there
// the automatic choice is 256 colours, and when true colour stopped the game while loading (the app was closed under
// it), the next start takes 256 colours until true colour is chosen again by hand.

import type { Settings } from './settings.ts';

export const HD_COLOURS_AUTO = 0;
export const HD_COLOURS_TRUE = 1;
export const HD_COLOURS_256 = 2;

const LOADING = 'boombuds.hdTcLoading';
const FAILED = 'boombuds.hdTcFailed';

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

/** this visit started a true-colour load (so that a second call while it loads is not taken for a stop) */
let startedHere = false;

/** The device has room for true colour: 4 GB of memory or more (or it does not say: computers' browsers). */
export function roomForTrueColour(): boolean {
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  return mem === undefined || mem >= 4;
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

/** It has loaded, and the game kept going for a while after. */
export function tcLoaded(): void {
  setTimeout(() => set(LOADING, null), 15000);
}
