// Usage statistics on the website (boom-buds.github.io): the deploy adds the Tidesight script to every page
// (.github/workflows/pages.yml); the TV app has none. Turned off, the script's own switch is set: localStorage
// "ts_ignore", which it reads before it sends anything, so the choice holds from the next page load on, and
// tidesight('ignore') stops it at once in this one. Kept apart from the game's settings, so that Reset all settings
// leaves it as it is.

const KEY = 'ts_ignore';

type Tidesight = (cmd: string, ...args: unknown[]) => void;
const tracker = (): Tidesight | undefined => (window as unknown as { tidesight?: Tidesight }).tidesight;

/** whether this site sends usage statistics (the website has them; the TV app does not) */
export function hasUsageStats(): boolean {
  return !!document.querySelector('script[data-site][src$="/ts.js"]') || typeof tracker() === 'function';
}

export function usageStatsOn(): boolean {
  try {
    return localStorage.getItem(KEY) !== '1';
  } catch {
    return true;
  }
}

export function setUsageStats(on: boolean): void {
  try {
    tracker()?.('ignore', !on);
  } catch {
    /* the script failed: the stored choice below is what counts */
  }
  try {
    if (on) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, '1');
  } catch {
    /* storage unavailable */
  }
}
