// The 1997 CD's intro movie (INTRO/BMINTRO.EXE on the CD, an Interplay MVE movie re-encoded to
// public/data/intro/intro.mp4), shown once per visit when the original menus start (1997 mode). The game itself
// never played it: on the CD, a separate program did. It plays over the page while the game loads underneath,
// so it adds no waiting; any key, click, tap or gamepad button skips it. Browsers may refuse to start a movie
// with sound before the page has been touched: it then starts muted, and the first key or tap brings the sound
// (Escape, Back and a second key still skip it).

import { assetUrl } from '../engine/assets.ts';

let played: Promise<void> | null = null;

/** The intro, started once per visit (later calls return the same promise); resolves when it is over. */
export function playIntro(volume: number): Promise<void> {
  played ??= run(volume);
  return played;
}

/** Automated browsers (tests, pixel replays) skip it unless the address asks for it (?intro). */
export function introWanted(): boolean {
  const q = new URLSearchParams(location.search);
  if (q.has('intro')) return true;
  return !navigator.webdriver && !q.has('nointro');
}

function run(volume: number): Promise<void> {
  return new Promise<void>((resolve) => {
    const box = document.createElement('div');
    box.className = 'intro-movie';
    const video = document.createElement('video');
    video.src = assetUrl('intro/intro.mp4');
    video.playsInline = true;
    video.preload = 'auto';
    video.volume = Math.max(0, Math.min(1, volume));
    const hint = document.createElement('div');
    hint.className = 'intro-hint';
    hint.textContent = 'Press any key to skip';
    box.append(video, hint);
    document.body.appendChild(box);
    let done = false;
    let pads = 0;
    const finish = () => {
      if (done) return;
      done = true;
      cancelAnimationFrame(pads);
      window.removeEventListener('keydown', onKey, true);
      box.removeEventListener('pointerdown', onPointer);
      video.pause();
      video.removeAttribute('src');
      video.load();
      box.remove();
      resolve();
    };
    // a muted start: the first press brings the sound instead of skipping
    const unmute = (): boolean => {
      if (!video.muted) return false;
      video.muted = false;
      hint.textContent = 'Press any key to skip';
      void video.play().catch(() => {});
      return true;
    };
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      const leave = e.key === 'Escape' || e.key === 'GoBack' || e.key === 'BrowserBack';
      if (!leave && unmute()) return;
      finish();
    };
    const onPointer = (e: PointerEvent) => {
      e.preventDefault();
      if (!unmute()) finish();
    };
    // gamepads: a button pressed now that was not pressed before
    let held = new Set<string>();
    const poll = () => {
      const now = new Set<string>();
      for (const gp of navigator.getGamepads?.() ?? []) {
        if (!gp) continue;
        gp.buttons.forEach((b, i) => {
          if (b.pressed) now.add(`${gp.index}:${i}`);
        });
      }
      for (const k of now) {
        if (!held.has(k)) {
          if (!unmute()) finish();
          break;
        }
      }
      held = now;
      if (!done) pads = requestAnimationFrame(poll);
    };
    window.addEventListener('keydown', onKey, true);
    box.addEventListener('pointerdown', onPointer);
    video.addEventListener('ended', finish);
    video.addEventListener('error', finish);
    // nothing comes (no network, a format the device cannot play): the game goes on
    const stalled = setTimeout(() => {
      if (video.currentTime === 0) finish();
    }, 8000);
    video.addEventListener('playing', () => clearTimeout(stalled), { once: true });
    void video.play().catch(() => {
      video.muted = true;
      hint.textContent = 'Press any key for sound · again to skip';
      void video.play().catch(finish);
    });
    pads = requestAnimationFrame(poll);
  });
}
