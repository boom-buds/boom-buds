// Back pauses (no corner keys in a match, Back pauses wherever it exists; the same in every game). In a match with
// the touch controls the browser's Back (Android's Back gesture or key, Safari's swipe from the left edge) does what
// Escape does: in a round it pauses, in the pause menu it resumes, between rounds it asks whether to quit the match;
// it never leaves the page in the middle of a match where the browser lets the page keep it. The page adds one
// history entry for the match; Back takes the browser back to the page's own entry (popstate), and the page adds its
// entry again. Chrome skips, for Back, an entry a page added without a tap since it was last tapped (its "history
// manipulation intervention"): the entry is added again on the next tap (pointerup or click, what browsers count as a
// user's activation) where Back used it; until then a second Back in a row leaves the page there, as it would without
// this. An Android app around the game (window.AndroidHost: the car, a TV) gives the game its Back key itself, so the
// page adds no entry there. The end of the match takes the entry away again. Keyboard and mouse: unchanged (Escape).

export class BackPause {
  private armed = false;
  private unwinding = false;
  private inMatch = false;

  /**
   * `wanted`: the touch controls are up (Back pauses only then); `onBack`: Back was pressed in the match (the game
   * takes it as Escape).
   */
  private readonly wanted: () => boolean;
  private readonly onBack: () => void;

  constructor(wanted: () => boolean, onBack: () => void) {
    this.wanted = wanted;
    this.onBack = onBack;
    window.addEventListener('popstate', () => this.popped());
    const rearm = () => this.arm();
    window.addEventListener('pointerup', rearm, true);
    window.addEventListener('click', rearm, true);
  }

  /** The browser can keep an entry for the match here, and the touch controls are up. */
  private usable(): boolean {
    const h = window.history;
    return this.inMatch && this.wanted() && !(window as unknown as { AndroidHost?: unknown }).AndroidHost && !!h && typeof h.pushState === 'function';
  }

  /** A match starts or ends (its rounds and the screens between them). */
  setMatch(on: boolean): void {
    if (on === this.inMatch) return;
    this.inMatch = on;
    if (on) this.arm();
    else this.disarm();
  }

  /** The match's history entry, where there is none yet. */
  arm(): void {
    if (this.armed || !this.usable()) return;
    try {
      window.history.pushState({ boomBudsMatch: true }, '');
      this.armed = true;
    } catch {
      /* not here (a sandboxed frame) */
    }
  }

  /** The match's entry taken away (the browser goes back to the page's own; that popstate is ours). */
  private disarm(): void {
    if (!this.armed) return;
    this.armed = false;
    this.unwinding = true;
    try {
      window.history.back();
    } catch {
      this.unwinding = false;
    }
  }

  private popped(): void {
    if (this.unwinding) {
      this.unwinding = false;
      return;
    }
    if (!this.armed) return;
    this.armed = false;
    // the touch controls went away since the entry was added (a keyboard took over): Back does what it always did
    if (!this.wanted()) {
      try {
        window.history.back();
      } catch {
        /* stay */
      }
      return;
    }
    if (this.inMatch) this.onBack();
    this.arm();
  }
}
