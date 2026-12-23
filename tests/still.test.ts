// The page's size while it is zoomed (Safari zooms a page with two fingers whatever it asks for): the match keeps the
// layout of the whole window, and the zoom is refused where a finger plays.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { refuseZoom, windowSize } from '../src/engine/still.ts';

afterEach(() => vi.unstubAllGlobals());

const page0 = { documentElement: { clientWidth: 1180 } };
const viewport = (scale: number, extra: object = {}) => {
  vi.stubGlobal('document', page0);
  vi.stubGlobal('window', { innerWidth: 1180 / scale, innerHeight: 740 / scale, visualViewport: { scale, width: 1180 / scale, height: 740 / scale }, ...extra });
};

describe('the window\'s size', () => {
  it('is the same however far the page is zoomed', () => {
    for (const scale of [1, 1.02, 1.4, 2, 5]) {
      viewport(scale);
      expect(windowSize(), String(scale)).toEqual({ w: 1180, h: 740 });
    }
  });

  it('is what a host app shows, when it shows the whole page at a scale of its own', () => {
    vi.stubGlobal('document', { documentElement: { clientWidth: 1024 } });
    vi.stubGlobal('window', { innerWidth: 1024, innerHeight: 640, visualViewport: { scale: 2.5, width: 1024, height: 640 } });
    expect(windowSize()).toEqual({ w: 1024, h: 640 });
  });

  it('is the window\'s own without a visual viewport', () => {
    vi.stubGlobal('window', { innerWidth: 800, innerHeight: 600 });
    expect(windowSize()).toEqual({ w: 800, h: 600 });
  });
});

describe('the zoom', () => {
  const page = (scale: number, safari: boolean) => {
    viewport(scale, safari ? { GestureEvent: class {} } : {});
    vi.stubGlobal('navigator', { maxTouchPoints: 5 });
    const on: Record<string, (e: unknown) => void> = {};
    vi.stubGlobal('document', { ...page0, addEventListener: (kind: string, f: (e: unknown) => void) => (on[kind] = f) });
    refuseZoom((target) => (target as unknown) === 'keys');
    return (kind: string, target: unknown) => {
      const e = { cancelable: true, target, preventDefault: vi.fn() };
      on[kind]?.(e);
      return e.preventDefault.mock.calls.length > 0;
    };
  };

  it('is refused to two fingers anywhere and to every finger that plays, not to a menu\'s', () => {
    const refused = page(1, true);
    expect(['gesturestart', 'gesturechange'].map((k) => refused(k, 'menu'))).toEqual([true, true]);
    expect(['touchstart', 'touchmove', 'touchend'].map((k) => refused(k, 'keys'))).toEqual([true, true, true]);
    expect(['touchstart', 'touchmove', 'touchend'].map((k) => refused(k, 'menu'))).toEqual([false, false, false]);
  });

  it('is let back out where the page is zoomed all the same', () => {
    const refused = page(1.4, true);
    expect(refused('gesturechange', 'menu')).toBe(false);
    expect(refused('touchstart', 'keys')).toBe(false);
  });

  it('is left to the page\'s own word in other browsers', () => {
    const refused = page(1, false);
    expect(refused('touchstart', 'keys')).toBe(false);
  });
});
