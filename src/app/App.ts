// Application shell: owns the renderer, assets, input and audio, and drives screens.
//
// Screens are written as async loops in the same style as the original game's code:
//   while (running) { const f = await app.frame(); ...update...; ...draw...; }
// app.frame() presents what was drawn since the previous call and resolves at the next display frame
// (requestAnimationFrame), with the elapsed time and the input events received in between.

import { Renderer } from '../engine/gl/Renderer.ts';
import { Gfx } from '../engine/gfx.ts';
import { Input, type KeyEventRecord, type PointerRecord } from '../engine/input.ts';
import { AudioEngine } from '../engine/audio.ts';
import { TouchControls, isTouchDevice } from '../engine/touch.ts';
import { enterFullscreen } from '../engine/mobile.ts';
import { syncUpright, setMenuOver, toLayout, layoutSize, layoutTurn, uprightOn, lockOrientation } from '../engine/upright.ts';
import { BackPause } from './backPause.ts';
import { loadJson, type TextJson } from '../engine/assets.ts';
import { loadSettings, saveSettings, type Settings } from './settings.ts';
import { diagParam, showDiag } from './diag.ts';
import { isTvApp } from './controls.ts';
import { mode1997 } from './modes.ts';
import { hdColoursTc, markTcLoading, tcLoaded } from './hdColours.ts';
import { TOY_BOX, TOY_BOX_NAME } from '../game/levels.ts';
import { applyTicks } from './voices.ts';
import { SCREEN_W, SCREEN_H } from '../engine/constants.ts';
import { flattenValues } from '../game/sim/sim.ts';

export interface FrameInfo {
  /** elapsed real milliseconds since the previous frame (clamped to 250) */
  dt: number;
  now: number;
  keys: KeyEventRecord[];
  pointer: PointerRecord[];
}

export class App {
  readonly canvas: HTMLCanvasElement;
  readonly renderer: Renderer;
  readonly gfx: Gfx;
  readonly input: Input;
  readonly audio = new AudioEngine();
  readonly touch: TouchControls;
  settings: Settings;
  text!: TextJson;
  /** VALUELST flattened by id */
  values: number[] = [];
  private waiters: ((f: FrameInfo) => void)[] = [];
  private lastNow = 0;
  private frameOpen = false;
  /** palette currently applied (before fade), 8-bit RGB */
  private basePalette = new Uint8Array(768);
  private fadeLevel = 1; // 0..1 brightness multiplier
  fps = 0;
  private fpsFrames = 0;
  private fpsT = 0;
  showFps = false;
  private fpsEl: HTMLDivElement | null = null;
  /** touch mode: on-screen controls shown, taps navigate menus (switches on the first touch) */
  isTouch: boolean;
  /** a finger has touched the screen during this visit (what a device says of its screen does not count) */
  touched = false;
  private fullscreenTried = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    // (the TV app: no desynchronized canvas, src/engine/gl/Renderer.ts)
    this.renderer = new Renderer(canvas, !isTvApp());
    this.gfx = new Gfx(this.renderer);
    this.input = new Input(canvas);
    this.settings = loadSettings();
    this.isTouch = isTouchDevice();
    window.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'touch') return;
      this.touched = true;
      if (!this.isTouch) this.setTouchMode(true);
      // phones: use the whole screen (needs a user gesture; not available on iPhone Safari)
      if (!this.fullscreenTried) {
        this.fullscreenTried = true;
        void enterFullscreen();
      }
    }, { capture: true });
    window.addEventListener('keydown', (e) => {
      if (this.isTouch && e.isTrusted && !(document.activeElement instanceof HTMLInputElement) && e.key !== 'Unidentified') this.setTouchMode(false);
    }, { capture: true });
    this.touch = new TouchControls(document.body);
    // (other touch players, the controls shown or hidden, a match starting or ending: a round's picture moves, and
    // one player may play upright: upright.ts)
    this.touch.onChange = () => this.layout();
    this.input.onGesture = () => this.audio.unlock();
    // iOS only accepts some events as the gesture that may start audio
    for (const ev of ['touchend', 'click', 'keyup']) window.addEventListener(ev, () => this.audio.unlock(), { capture: true });
    // the on-screen pause key: Esc, or Ctrl-Q when held (quits a round)
    this.touch.onMenu = (long) => (long ? this.input.injectKey(0x10, true) : this.input.injectKey(0x01));
    this.touch.touchScreen = () => this.isTouch;
    // Back pauses a match played with the touch controls (src/app/backPause.ts): it is Esc
    this.back = new BackPause(() => this.touch.visible, () => this.input.injectKey(0x01));
    // (a position on the screen, in the layout's own frame: it may be turned, upright.ts)
    this.input.toGame = (sx, sy) => {
      const v = this.renderer.viewport;
      const [cx, cy] = toLayout(sx, sy);
      return [Math.floor((cx - v.x) / v.scale), Math.floor((cy - v.y) / v.scale)];
    };
    // over the game picture the game draws its own cursor (or none); beside it, in the bars, the mouse is the
    // system's, so that buttons there can be reached
    window.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') return;
      const v = this.renderer.viewport;
      const [x, y] = toLayout(e.clientX, e.clientY);
      const inside = x >= v.x && x < v.x + v.w && y >= v.y && y < v.y + v.h;
      const want = inside ? 'none' : 'default';
      if (canvas.style.cursor !== want) canvas.style.cursor = want;
    });
    // the TV app: the menus leave out what costs a television too much (menu.css .tv-app)
    if (isTvApp()) document.documentElement.classList.add('tv-app');
    const params = new URLSearchParams(location.search);
    this.showFps = params.has('fps');
    window.addEventListener('resize', () => this.layout());
    window.visualViewport?.addEventListener('resize', () => this.layout());
    // (a turned upright match turns the other way with the screen)
    window.addEventListener('orientationchange', () => this.layout());
    screen.orientation?.addEventListener?.('change', () => this.layout());
  }

  async init(): Promise<void> {
    // the sprite atlas is loaded afterwards, under the "Loading data..." progress window (Game.boot)
    const [text] = await Promise.all([loadJson<TextJson>('text.json'), this.gfx.loadBase()]);
    this.text = text;
    text.messages[150 + TOY_BOX] ??= TOY_BOX_NAME;
    this.values = flattenValues(text.values);
    // 1997 mode loops the tunes whole, as the original did (their opening bars twice)
    this.audio.seamless = !mode1997();
    await this.audio.init(text.sounds);
    this.applySounds();
    this.audio.setSfxVolume(this.settings.sfxVolume);
    this.audio.setMusicVolume(this.settings.musicVolume);
    this.layout();
    showDiag(diagParam() || !!this.settings.diagnostics);
    if (this.showFps) {
      const el = document.createElement('div');
      el.style.cssText = 'position:fixed;left:4px;top:4px;color:#0f0;font:12px monospace;z-index:20;pointer-events:none;text-shadow:1px 1px #000';
      document.body.appendChild(el);
      this.fpsEl = el;
    }
    this.schedule();
  }

  private back: BackPause;
  private inMatch = false;

  /** A match starts or ends (its rounds and the screens between them): Back pauses it, and the touch controls know. */
  setMatch(on: boolean): void {
    this.inMatch = on;
    this.touch.setMatch(on);
    this.back.setMatch(on);
    // one player plays the match upright; the menus after it follow the device again
    this.layout();
  }

  /** A menu opens or closes over the match (the pause menu, its Options): it does not ask for the device to be turned. */
  setMenuOver(open: boolean): void {
    if (setMenuOver(open) && !open) this.lockScreen();
  }

  /** The screen locked as the match is played, free in the menus, where the browser can (in full screen). */
  private lockScreen(): void {
    if (document.fullscreenElement || (document as Document & { webkitFullscreenElement?: Element }).webkitFullscreenElement) lockOrientation();
  }

  /** classic menus: the on-screen controls follow the touch mode; the modern menus show them per match */
  touchAuto = true;

  setTouchMode(on: boolean): void {
    this.isTouch = on;
    if (this.touchAuto || !on) this.touch.show(on);
    this.layout();
  }

  layout(): void {
    // one player with the keys or the stick on a phone or a tablet plays a match upright (upright.ts): the layout's
    // own size, which a turned layout has swapped
    this.touch.pref = this.settings.touchLayout | 0;
    const changed = syncUpright(this.touch.uprightWanted(), this.inMatch);
    if (changed) this.lockScreen();
    const { w, h } = layoutSize();
    // a round played with the on-screen controls: the picture where no key is, the corner keys included; it stays there
    // between the rounds of a match held upright, where the keys would be over the foot of the results
    const box = this.roundLayout || (uprightOn() && !layoutTurn()) ? this.touch.pictureBox(w, h) : undefined;
    // whole-number scaling of the game's 640x480 (Sharp pixels): not of the HD picture, drawn smooth at any size
    const integer = !!this.settings.integerScale && this.renderer.hdScale === 1;
    this.renderer.layout(w, h, window.devicePixelRatio || 1, integer, box);
    this.touch.layout(w, h, this.renderer.viewport);
  }

  /** A round is being played (its pause menu included): the screen is laid out for it, the corner keys up. */
  private roundLayout = false;
  setRoundLayout(on: boolean): void {
    if (on === this.roundLayout) return;
    this.roundLayout = on;
    this.touch.setCorner(on);
    this.layout();
  }

  private rafPending = false;

  private schedule(): void {
    if (this.rafPending) return;
    this.rafPending = true;
    requestAnimationFrame((t) => this.onAnimationFrame(t));
  }

  private onAnimationFrame(now: number): void {
    this.rafPending = false;
    if (this.waiters.length === 0) {
      // no screen waits for a frame (the HTML menus are open): the loop sleeps until frame() is called
      this.lastNow = 0;
      return;
    }
    this.schedule();
    const dt = this.lastNow ? Math.min(250, Math.max(0, now - this.lastNow)) : 16;
    this.lastNow = now;
    this.fpsFrames++;
    if (now - this.fpsT >= 500) {
      this.fps = (this.fpsFrames * 1000) / (now - this.fpsT);
      this.fpsFrames = 0;
      this.fpsT = now;
      if (this.fpsEl) this.fpsEl.textContent = `${this.fps.toFixed(1)} fps`;
    }
    const waiters = this.waiters;
    this.waiters = [];
    this.renderer.beginFrame();
    this.frameOpen = true;
    const info: FrameInfo = { dt, now, keys: this.input.takeKeys(), pointer: this.input.takePointer() };
    for (const w of waiters) w(info);
  }

  /** Present the current frame (if one is open) and wait for the next display frame. */
  frame(): Promise<FrameInfo> {
    if (this.frameOpen) {
      this.renderer.endFrame();
      this.frameOpen = false;
    }
    const next = new Promise<FrameInfo>((res) => this.waiters.push(res));
    this.schedule();
    return next;
  }

  private tickAcc = 0;
  private tickKeys: KeyEventRecord[] = [];
  private tickPointer: PointerRecord[] = [];

  /**
   * Present and wait for the next 60 Hz logic tick. The original menu loops run one iteration per
   * rendered frame with no limiter (spec: screens U1); we pin them to 60 iterations per second
   * whatever the display refresh rate is. Input received during skipped display frames is carried over.
   */
  async tick(): Promise<FrameInfo> {
    const STEP = 1000 / 60;
    let dt = 0;
    for (;;) {
      const f = await this.frame();
      dt += f.dt;
      this.tickAcc += f.dt;
      if (f.keys.length) this.tickKeys.push(...f.keys);
      if (f.pointer.length) this.tickPointer.push(...f.pointer);
      if (this.tickAcc >= STEP - 2) {
        this.tickAcc = Math.min(this.tickAcc - STEP, STEP);
        if (this.tickAcc < 0) this.tickAcc = 0;
        const out: FrameInfo = { dt, now: f.now, keys: this.tickKeys, pointer: this.tickPointer };
        this.tickKeys = [];
        this.tickPointer = [];
        return out;
      }
    }
  }

  /** Drop input queued so far (GNW input_flush). */
  flushInput(): void {
    this.input.takeKeys();
    this.input.takePointer();
    this.input.clearState();
    this.tickKeys = [];
    this.tickPointer = [];
  }

  // ---------------------------------------------------------------------------------- random numbers

  /**
   * The C library rand() used by the menus (glue pictures, cursor blink, level preview, roulette...):
   * Watcom's LCG (the original seeds it with srand(time(NULL)); we add entropy so that two machines
   * started in the same second differ, e.g. their default node names). The match simulation uses
   * its own copy (GameState.rng) so that netplay stays deterministic.
   */
  private seed = (Date.now() ^ Math.floor(Math.random() * 0x100000000)) >>> 0;

  rand(): number {
    this.seed = (Math.imul(this.seed, 1103515245) + 12345) >>> 0;
    return (this.seed >>> 16) & 0x7fff;
  }

  // ---------------------------------------------------------------------------------- palette & fades

  setPalette(rgb8: Uint8Array): void {
    this.basePalette.set(rgb8.subarray(0, 768));
    this.applyPalette();
  }

  get palette(): Uint8Array {
    return this.basePalette;
  }

  setFade(level: number): void {
    this.fadeLevel = Math.max(0, Math.min(1, level));
    this.applyPalette();
  }

  private applyPalette(): void {
    const p = this.basePalette;
    const k = this.fadeLevel;
    const out = new Uint8Array(768);
    for (let i = 0; i < 768; i++) out[i] = Math.round(p[i] * k);
    this.renderer.setPalette(out);
    this.gfx.setBasePalette(p, k);
  }

  /** Fade the palette over `ms` milliseconds; `draw` is called every frame to redraw the scene. */
  async fade(to: number, ms: number, draw: () => void): Promise<void> {
    const from = this.fadeLevel;
    let t = 0;
    while (t < ms) {
      const f = await this.frame();
      t += f.dt;
      this.setFade(from + (to - from) * Math.min(1, t / ms));
      draw();
    }
    this.setFade(to);
  }

  saveSettings(): void {
    saveSettings(this.settings);
  }

  /** The recordings each sound event plays, from Options > Sounds & Voices (1997 mode: the original's). */
  /**
   * The HD artwork on or off as the settings say (never in 1997 mode), in true colour or 256 colours (hdColoursTc).
   * False: it could not be loaded.
   */
  applyHd(): Promise<boolean> {
    const on = !!this.settings.hd && !mode1997();
    const tc = on && hdColoursTc(this.settings);
    if (tc) markTcLoading();
    return this.gfx.setHd(on, tc).then((ok) => {
      if (tc) tcLoaded();
      // Sharp pixels apply without the HD picture only
      this.layout();
      return ok;
    });
  }

  applySounds(): void {
    this.audio.setSoundList(applyTicks(this.audio.originalList, this.audio.extras, this.settings, mode1997()));
  }

  msg(id: number): string {
    return this.text.messages[id] ?? `<<FM:${id}!!>>`;
  }

  /** VALUELST entry (lines with several values fill consecutive ids). */
  value(id: number, index = 0): number {
    return this.values[id + index] ?? 0;
  }

  get width(): number {
    return SCREEN_W;
  }

  get height(): number {
    return SCREEN_H;
  }
}
