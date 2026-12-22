// When a round's simulation ticks are made, for a screen of any refresh rate (src/screens/round.ts).
//
// The simulation runs sixty ticks a second on every screen. At every refresh of the screen the pacer says how many
// ticks to make before the picture is drawn, so that the game keeps its speed and every tick lands on the refresh it
// belongs to:
//
//   - A screen of about 60 Hz (60, 59.94): one tick per refresh (`locked`), as the original on its 60 Hz screens.
//     A refresh the page missed (the screen showed the same picture twice: the box was busy) is made up at the
//     next one: two ticks, then one again. (Until 5 December 2026 the ticks came from a sum of the refreshes' times
//     against 1/60 s: with the browser's timestamps rounded to a tenth of a millisecond, a refresh of 16.6 ms made
//     no tick and the next one two, now and then, at a steady 60 Hz: the bombers jerked.) A box that shows only
//     every other refresh of such a screen gets two ticks per picture.
//   - Any other screen (50, 100, 120, 144, 165 Hz): the ticks at their own times (`alpha`: where the picture stands
//     between the last two ticks; a round shows whole ticks).
//   - The screen's period is the usual time between refreshes, not their average: refreshes missed now and then do
//     not change it, and a screen that changes its rate is followed within a second.
//   - Further behind than MAX_BEHIND_MS (the page was held up): the time lost is dropped, the game does not race.

/** A frame of the game: a sixtieth of a second (milliseconds). */
export const STEP_MS = 1000 / 60;
/** Further behind than this, the lost time is dropped (milliseconds). */
export const MAX_BEHIND_MS = 100;
/** the refreshes the screen's period is taken from */
const HISTORY = 30;
/** At most this many ticks per refresh at the normal speed: a page that was held up does not race to catch up. */
export const MAX_STEPS = 8;
/**
 * Fast-forward: past MAX_STEPS ticks in one refresh, more only while that refresh's ticks have taken less than this
 * (milliseconds).
 */
export const FF_BUDGET_MS = 1000 / 60;

/**
 * Another tick at this refresh, `steps` made already in `spentMs`, the round running `speed` times as fast (round.ts:
 * the fast-forward, once every person is out). MAX_STEPS at any speed; in fast-forward, up to MAX_STEPS times the
 * speed (the same stretch of the game: a page held up still does not race) while the box has the time.
 *
 * Until 18 December 2026 every speed had the one cap of MAX_STEPS ticks per refresh: a box that shows every other
 * refresh of a 60 Hz screen (two ticks per picture: 8 at 4×) ran 4×, 5×, 6×, 7× and 8× all at 4×, and on any box a
 * refresh missed at 5× or more lost the ticks it was owed: ← slowed the round, → did not speed it up. A box whose
 * ticks are slow is not held up longer than before: past MAX_STEPS, no tick once the refresh's ticks have taken
 * FF_BUDGET_MS.
 */
export function moreTicks(steps: number, speed: number, spentMs: number): boolean {
  if (steps < MAX_STEPS) return true;
  return speed > 1 && steps < MAX_STEPS * speed && spentMs < FF_BUDGET_MS;
}

export class Pacer {
  /** the screen's time between two refreshes (milliseconds; 0 until measured) */
  period = 0;
  /** whole frames per refresh, shown as they are (a screen of about 60 Hz) */
  locked = false;
  /** where the picture of this refresh stands between the last two frames (1: the last frame itself) */
  alpha = 1;
  private last = 0;
  /** the time the last frame stands for, on the clock of the refreshes (0: start again) */
  private frameTime = 0;
  private readonly recent: number[] = [];

  /** Start again from the next refresh (the page was hidden, a match began or ended): no time to make up. */
  restart(): void {
    this.last = 0;
    this.frameTime = 0;
  }

  /** `restart` was called since the last `refresh` (by a frame of the game being made: see `cut`). */
  get restarted(): boolean {
    return this.frameTime === 0;
  }

  /**
   * The usual time between refreshes: the median of the recent ones that were not missed (a missed refresh is about
   * twice as long or more: only those up to 1.5 times the shortest count). Timestamps that wobble by a millisecond
   * leave it where it is, and so do refreshes missed now and then.
   */
  private measure(since: number): void {
    if (!(since > 0) || since >= MAX_BEHIND_MS) return;
    this.recent.push(since);
    if (this.recent.length > HISTORY) this.recent.shift();
    const shortest = Math.min(...this.recent);
    const s = this.recent.filter((x) => x <= shortest * 1.5).sort((a, b) => a - b);
    this.period = s[(s.length - 1) >> 1];
  }

  /** A refresh at `now` (requestAnimationFrame's time): the frames of the game to make before showing it. */
  refresh(now: number): number {
    const since = this.last ? now - this.last : 0;
    this.last = now;
    this.measure(since);
    const p = this.period;
    // pictures every k sixtieths of a second (k = 1: a 60 Hz screen; 2: a busy box that shows every other refresh
    // of one, which is better made two frames at a time than with pictures in between that cost it more)
    const k = Math.round(p / STEP_MS);
    const locked = k >= 1 && k <= 4 && Math.abs(p - k * STEP_MS) < (this.locked ? 0.8 : 0.4) * k;
    if (locked !== this.locked) {
      this.locked = locked;
      this.frameTime = 0;
    }
    if (locked) {
      this.alpha = 1;
      if (!this.frameTime || since <= 0 || since > MAX_BEHIND_MS) {
        this.frameTime = now;
        return k;
      }
      // the screen's refreshes since the last picture: as many frames (more when some were missed)
      const n = Math.max(1, Math.round(since / (p / k)));
      this.frameTime = now;
      return n;
    }
    if (!this.frameTime || now - this.frameTime > MAX_BEHIND_MS) this.frameTime = now - STEP_MS;
    let n = 0;
    while (this.frameTime < now) {
      this.frameTime += STEP_MS;
      n++;
    }
    // (a picture a hair from the last frame is that frame: no picture in between for a rounding of the clock)
    const a = 1 - (this.frameTime - now) / STEP_MS;
    this.alpha = a > 0.999 ? 1 : a;
    return n;
  }

  /**
   * A frame of the game started the clock again (`restart`) before all the frames `refresh` asked for were made:
   * the rest are not made (they would be made up from the page's start), the picture is the last frame, and the
   * next refresh goes on from `now`.
   */
  cut(now: number): void {
    this.frameTime = now;
    this.last = now;
    this.alpha = 1;
  }
}
