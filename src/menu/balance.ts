// CSS `text-wrap: balance` for browsers without it (a car's Chromium 83, older TVs, Safari before 17.5,
// Firefox before 121), so that the menus look the same everywhere. Loaded only there (index.tsx asks
// CSS.supports first), so a browser that balances by itself never downloads or runs this.
//
// The way of balance-text and React's wrap-balancer: an element of class "wrap-balance" (a block; menu.css gives
// the same class `text-wrap: balance`) that wraps onto 2 to 6 lines gets the narrowest max-width that keeps its
// number of lines, found by halving the interval; one line, or more than 6, stays as it is (as in Chromium).
// It runs again, in one animation frame for everything, when an element's container changes size
// (ResizeObserver), when the menus add or change text (MutationObserver), when the language changes and once
// the fonts are in. It writes only an inline max-width, which none of those observers watch: no loops.

const SELECTOR = '.wrap-balance';
const MAX_LINES = 6;

let frame = 0;
let ro: ResizeObserver | null = null;
const watched = new Set<Element>();
/** the last result per element: same text, same room, same answer (no search) */
const done = new WeakMap<HTMLElement, { text: string; room: number; width: number }>();

/** Start balancing the `.wrap-balance` elements in `root` (once; later calls do nothing). */
export function startBalancing(root: HTMLElement): void {
  if (ro) return;
  // when the shim stands in for a browser that could balance by itself (tests: ?forceBalanceShim), switch the
  // browser's own balancing off, so that only the shim's line breaks are seen
  document.documentElement.classList.add('balance-shim');
  ro = new ResizeObserver(schedule);
  new MutationObserver(schedule).observe(root, { childList: true, subtree: true, characterData: true });
  new MutationObserver(schedule).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  window.addEventListener('languagechange', schedule);
  void document.fonts?.ready.then(schedule);
  schedule();
}

function schedule(): void {
  if (!frame) frame = requestAnimationFrame(balanceAll);
}

function balanceAll(): void {
  frame = 0;
  const els = Array.from(document.querySelectorAll<HTMLElement>(SELECTOR));
  // containers to watch: the new ones in, the ones gone out
  const parents = new Set<Element>();
  for (const el of els) if (el.parentElement) parents.add(el.parentElement);
  for (const p of watched) if (!parents.has(p)) { ro!.unobserve(p); watched.delete(p); }
  for (const p of parents) if (!watched.has(p)) { ro!.observe(p); watched.add(p); }
  // every element at its full width (all writes, then all reads: one layout)
  for (const el of els) el.style.maxWidth = '';
  const full = els.map((el) => {
    const r = el.getBoundingClientRect();
    const lh = parseFloat(getComputedStyle(el).lineHeight);
    return { w: r.width, h: r.height, lines: lh > 0 ? Math.round(r.height / lh) : 0 };
  });
  for (let i = 0; i < els.length; i++) {
    const el = els[i];
    const { w, h, lines } = full[i];
    if (w <= 0 || lines < 2 || lines > MAX_LINES) continue;
    const text = el.textContent ?? '';
    const room = Math.round(w);
    const last = done.get(el);
    if (last && last.text === text && last.room === room) {
      el.style.maxWidth = `${last.width}px`;
      continue;
    }
    const width = narrowest(el, w, h);
    done.set(el, { text, room, width });
  }
}

/** The narrowest max-width at which `el` keeps its height `h` (its lines) and no word sticks out, to 1/64 px (the
 * browsers' layout unit: a whole pixel too wide can let a word back onto a line where the browser's own balancing
 * would not have it). */
function narrowest(el: HTMLElement, w: number, h: number): number {
  const U = 64;
  // n lines of a text longer than n-1 full lines are never narrower than half the room
  let lo = Math.floor((w / 2) * U);
  let hi = Math.ceil(w * U);
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    el.style.maxWidth = `${mid / U}px`;
    if (el.getBoundingClientRect().height <= h + 0.5 && el.scrollWidth <= Math.ceil(mid / U)) hi = mid;
    else lo = mid;
  }
  el.style.maxWidth = `${hi / U}px`;
  return hi / U;
}
