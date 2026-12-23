// The page keeps its size and its place while a match is played by touch.
//
// Safari on an iPhone or iPad zooms a page with two fingers, or two quick taps, whatever the page asks for
// (user-scalable=no, touch-action): two thumbs on the keys are enough. Its visual viewport is then smaller than the
// window and somewhere in it, and a match laid out by its size alone was a small one in the page's top left corner, seen
// from the bottom right: a piece of the game over a black screen, hard to leave. So the zoom is refused, and the
// window's size is told without it.

/** The window's size, CSS px: what is seen of it with no zoom, whatever the zoom is now. */
export function windowSize(): { w: number; h: number } {
  const vv = window.visualViewport;
  if (!vv) return { w: window.innerWidth, h: window.innerHeight };
  if (!zoomed()) return { w: vv.width, h: vv.height };
  return { w: Math.round(vv.width * vv.scale), h: Math.round(vv.height * vv.scale) };
}

/**
 * The browser has zoomed into the page: a part of it is out of sight. The scale alone does not tell, a host app can show
 * the whole page at a scale of its own (an Android WebView's initial scale).
 */
function zoomed(): boolean {
  const vv = window.visualViewport;
  return !!vv && vv.scale > 1.01 && vv.width < document.documentElement.clientWidth - 1;
}

/**
 * Refuse Safari's zoom: its gesture anywhere, and the browser's own use of a finger that plays (`playing`, by what it is
 * on). A page zoomed all the same can be zoomed back: nothing is refused until it is. Other browsers do as the page asks
 * (touch-action), and nothing is listened to there.
 */
export function refuseZoom(playing: (on: EventTarget | null) => boolean): void {
  if (!('GestureEvent' in window) || !(navigator.maxTouchPoints > 0)) return;
  const refuse = (e: Event) => {
    if (e.cancelable && !zoomed()) e.preventDefault();
  };
  for (const kind of ['gesturestart', 'gesturechange']) document.addEventListener(kind, refuse, { passive: false });
  // (the pointer events, which the controls go by, come all the same)
  for (const kind of ['touchstart', 'touchmove', 'touchend'] as const) {
    document.addEventListener(kind, (e) => playing(e.target) && refuse(e), { passive: false, capture: true });
  }
}
