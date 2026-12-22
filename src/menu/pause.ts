// The pause menu of a round (Esc, or the pause key on touch screens). The round stands still while the game
// is paused: in a network game for everybody (src/screens/round.ts), and whoever paused, anyone can resume.
// A toy-block card over the dimmed round: PAUSED in the logo's letters with a lit bomb, a band of hazard tape, and
// the choices as chunky blocks, each with its icon in a bomb badge (as the main menu's).

import { connectedPads } from '../engine/input.ts';
import { K, PadKeys } from '../ui/menuInput.ts';

const ROOT_ID = 'pause-root';

/** a choice's look: its block's paint and icon */
export type PauseTone = 'resume' | 'options' | 'draw' | 'quit';

export interface PauseChoice<T> {
  label: string;
  value: T;
  tone: PauseTone;
}

export interface PauseMenu {
  /** Close the menu without a choice (the game resumed, or the round ended). */
  close(): void;
}

const SVG = (body: string) => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
const LINE = 'fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"';
const ICONS: Record<PauseTone, string> = {
  resume: SVG('<path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/>'),
  options: SVG(`<g ${LINE}><circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.6M12 18.6v2.6M2.8 12h2.6M18.6 12h2.6M5.5 5.5l1.8 1.8M16.7 16.7l1.8 1.8M5.5 18.5l1.8-1.8M16.7 7.3l1.8-1.8"/></g>`),
  draw: SVG(`<g ${LINE}><path d="M6 21V4"/><path d="M6 4.5c4-2 7 2 12 0v9c-5 2-8-2-12 0"/></g>`),
  quit: SVG(`<g ${LINE}><path d="M14 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4"/><path d="M10 8l-4 4 4 4M6 12h9"/></g>`),
};

/** the title's bomb: a glossy ball, its fuse and a spark that crackles (pause-spark) */
const BOMB =
  '<svg class="pause-bomb" viewBox="0 0 64 64" aria-hidden="true">' +
  '<path class="fuse" d="M40 17c4-7 10-9 15-6"/>' +
  '<rect class="cap" x="33" y="13" width="11" height="9" rx="2" transform="rotate(40 38.5 17.5)"/>' +
  '<circle class="ball" cx="28" cy="38" r="20"/>' +
  '<ellipse class="shine" cx="20" cy="29" rx="6" ry="3.6" transform="rotate(-35 20 29)"/>' +
  '<g class="spark"><path d="M55 3v6M55 13v6M47 11h6M57 11h6M50 6l3 3M57 13l3 3M50 16l3-3M57 9l3-3"/><circle cx="55" cy="11" r="2.6"/></g>' +
  '</svg>';

/**
 * Show the menu; `onChoice` gets the choice, once the menu has closed. Escape / gamepad B pick the first
 * choice. For `graceMs` after it opens, the menu ignores keys, buttons and clicks (it opened because someone
 * else paused: a bomb button pressed at that moment must not choose for the player), and the gamepads for
 * `padGraceMs` (another player of this device may be pressing a bomb button). `extra`: a button of the caller's
 * own, last (the touch controls' full-screen or host key): it does its own thing on a click, and the menu stays.
 */
export function openPauseMenu<T>(
  title: string,
  note: string,
  choices: PauseChoice<T>[],
  onChoice: (v: T) => void,
  graceMs = 0,
  padGraceMs = graceMs,
  extra: HTMLButtonElement | null = null,
): PauseMenu {
  let root = document.getElementById(ROOT_ID);
  if (!root) {
    root = document.createElement('div');
    root.id = ROOT_ID;
    document.body.appendChild(root);
  }
  const host = root;
  const panel = document.createElement('div');
  panel.className = 'pause-card';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', title);
  const head = document.createElement('div');
  head.className = 'pause-head';
  head.innerHTML = BOMB;
  const h = document.createElement('h2');
  h.textContent = title;
  // (a long title, Paused by … or a question, in smaller letters)
  if (title.length > 10) h.className = 'long';
  head.appendChild(h);
  panel.appendChild(head);
  if (note) {
    const p = document.createElement('div');
    p.className = 'note';
    p.textContent = note;
    panel.appendChild(p);
  }
  const list = document.createElement('div');
  list.className = 'pause-list';
  const buttons = choices.map((c) => {
    const b = document.createElement('button');
    b.className = `pbtn ${c.tone}`;
    b.innerHTML = `<span class="badge">${ICONS[c.tone]}</span>`;
    const label = document.createElement('b');
    label.textContent = c.label;
    b.appendChild(label);
    list.appendChild(b);
    return b;
  });
  panel.appendChild(list);
  // the caller's own button, last (in the card's top right corner): chosen with the others' keys, it stays in the
  // menu (a click does its own thing)
  if (extra) panel.appendChild(extra);
  const all = extra ? [...buttons, extra] : buttons;
  host.appendChild(panel);
  host.classList.add('open');
  buttons[0].focus();
  // the caller's key in the card's corner: where the title would run under it (a narrow card, a long title), the
  // title goes under the key (measured in the card's own frame: the card and the title come in animated)
  const keyRoom = () => {
    if (!extra) return;
    panel.classList.remove('key-above');
    // (the title, the head's right-most: its box in the card, without its tilt)
    const over = h.offsetLeft + h.offsetWidth > extra.offsetLeft && h.offsetTop < extra.offsetTop + extra.offsetHeight;
    if (over) panel.classList.add('key-above');
  };
  keyRoom();
  if (extra) window.addEventListener('resize', keyRoom);
  const t0 = performance.now();
  const ready = () => performance.now() >= t0 + graceMs;
  const padReady = () => performance.now() >= t0 + Math.max(graceMs, padGraceMs);
  let raf = 0;
  let closed = false;
  const startWas = new Map<number, boolean>();
  const close = () => {
    if (closed) return;
    closed = true;
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', keyRoom);
    cancelAnimationFrame(raf);
    if (extra && extra.parentNode === panel) panel.removeChild(extra);
    panel.remove();
    if (!host.childElementCount) host.classList.remove('open', 'kbd');
  };
  const choose = (i: number) => {
    if (closed || !ready()) return;
    close();
    onChoice(choices[i].value);
  };
  buttons.forEach((b, i) => (b.onclick = () => choose(i)));
  const move = (d: number) => {
    const i = all.indexOf(document.activeElement as HTMLButtonElement);
    all[i < 0 ? 0 : (i + d + all.length) % all.length].focus();
  };
  const activate = () => {
    if (extra && document.activeElement === extra) {
      if (ready()) extra.click();
      return;
    }
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (i >= 0) choose(i);
  };
  const onKey = (e: KeyboardEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.repeat || !ready()) return;
    if (e.key === 'Escape') choose(0);
    else if (e.key === 'ArrowDown' || e.key === 'ArrowRight' || e.key === 'Tab') move(1);
    else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') move(-1);
    else if (e.key === 'Enter' || e.key === ' ') activate();
  };
  window.addEventListener('keydown', onKey, true);
  // gamepads and the TV remote: the d-pad or a stick move, A chooses, B, Start or Select resume
  const keys = new PadKeys();
  const poll = (t: number) => {
    raf = requestAnimationFrame(poll);
    const codes = keys.poll(t);
    let start = false;
    for (const gp of connectedPads()) {
      const on = !!gp.buttons[9]?.pressed || !!gp.buttons[8]?.pressed;
      const was = startWas.get(gp.index);
      startWas.set(gp.index, on);
      if (on && was === false) start = true;
    }
    if (!padReady() || closed) return;
    if (start) return choose(0);
    // (a focus ring for whoever moves with a gamepad, even after a click)
    if (codes.length) host.classList.add('kbd');
    for (const k of codes) {
      if (closed) return;
      if (k === K.ENTER) activate();
      else if (k === K.ESC) choose(0);
      else if (k === K.UP || k === K.LEFT) move(-1);
      else if (k === K.DOWN || k === K.RIGHT) move(1);
    }
  };
  raf = requestAnimationFrame(poll);
  return { close };
}
