/*
 * Boom Buds on Android TV: the TV app's controllers, presented to the shared game as standard gamepads.
 *
 * The WebView has no Gamepad API, so MainActivity forwards the key and stick events of gamepads and of the TV
 * remote (window.BoomBudsAndroid.onInput, and whatever is still waiting is fetched by this adapter itself when
 * the game samples its controllers: AndroidHost.drainInput) and this adapter answers navigator.getGamepads(), in the
 * standard mapping the game already reads (A = bomb / select, B = special / back, Start = pause, d-pad and left
 * stick = move). The remote is one gamepad: its arrows move, OK is A, and Back is B in the menus and on the
 * screens between rounds, and Start during a round (it pauses). Keyboards and mice are left to the WebView. Loaded before the game (android/
 * app/build.gradle adds it to the packaged index.html); the website never loads it.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BoomBudsTv = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';

  /** Android key names -> standard-mapping button index */
  const BUTTONS = {
    BUTTON_A: 0, DPAD_CENTER: 0, ENTER: 0, NUMPAD_ENTER: 0, BUTTON_B: 1, BUTTON_X: 2, BUTTON_C: 2, BUTTON_Y: 3, BUTTON_Z: 3,
    BUTTON_L1: 4, BUTTON_R1: 5, BUTTON_L2: 6, BUTTON_R2: 7, BUTTON_SELECT: 8, BUTTON_START: 9, MENU: 9,
    MEDIA_PLAY_PAUSE: 9, BUTTON_THUMBL: 10, BUTTON_THUMBR: 11,
    DPAD_UP: 12, DPAD_DOWN: 13, DPAD_LEFT: 14, DPAD_RIGHT: 15, BUTTON_MODE: 16,
  };
  /**
   * a direction of the d-pad pressed again this soon after it was let go (ms) is a bounce of the contact (as a worn
   * d-pad can make), not a press: it is not seen, so that a bomber never takes a second step for it. A release is
   * seen at once (a tap must not read longer than it was)
   */
  const BOUNCE_MS = 24;
  /**
   * the page asks the app for its waiting events only this long after the last one (ms): each ask waits for the app
   * (1.5 to 1.9 ms a picture on a Google TV Streamer), and with nobody pressing anything there is nothing to gain; the
   * first press after a pause comes by the app's own message, a picture later at most
   */
  const ACTIVE_MS = 1000;
  const REMOTE = 'remote';
  /** the d-pad's buttons on the hat axes: [button, axis (0 x, 1 y), direction] */
  const HAT_DIRS = [[12, 1, -1], [13, 1, 1], [14, 0, -1], [15, 0, 1]];

  /**
   * The gamepads, from the forwarded events. `backButton()` says which button Back is right now (B in the
   * menus, Start during a round).
   */
  class Pads {
    constructor(now, backButton) {
      this.now = now;
      this.backButton = backButton || (() => 1);
      this.pads = []; // index -> pad or null
      this.byKey = new Map(); // device key -> pad
      this.places = new Map(); // device key -> the place its gamepad had, once it went away
      this.listeners = [];
      /** display frames so far (install() counts them) */
      this.frame = 0;
      /** the last snapshot, for the rest of its display frame (the game reads the gamepads many times a frame) */
      this.cache = null;
      this.cacheFrame = -1;
      this.cacheAt = 0;
      /** fetches the events still waiting in the app, called before a new snapshot is made (install sets it) */
      this.pull = null;
      this.pulling = false;
      /** the display frame of the last fetch */
      this.pulledFrame = -1;
      /** fetches are made until then (a second after the last controller event, and at the start) */
      this.activeUntil = now() + ACTIVE_MS;
      /** the last press, for the diagnostics overlay: {seq, time (the app's clock), recv (the page's)} */
      this.edge = { seq: 0, time: 0, recv: 0 };
      /** makes a controller vibrate: (device id, ms, strong 0..1, weak 0..1); install sets it */
      this.vibrate = null;
    }

    /** A gamepad's vibrationActuator (the Gamepad API's dual-rumble), for a controller the app says can vibrate. */
    actuator(p) {
      if (!p.rumble || !this.vibrate) return null;
      if (!p.actuator) {
        const go = (ms, strong, weak) => {
          try {
            this.vibrate(p.deviceId, ms, strong, weak);
          } catch {
            /* (the app is gone) */
          }
          return Promise.resolve('complete');
        };
        p.actuator = {
          type: 'dual-rumble',
          effects: ['dual-rumble'],
          playEffect: (type, params) => go(Math.max(0, Math.round((params && params.duration) || 0)), +(params && params.strongMagnitude) || 0, +(params && params.weakMagnitude) || 0),
          reset: () => go(0, 0, 0),
        };
      }
      return p.actuator;
    }

    on(fn) {
      this.listeners.push(fn);
    }

    emit(type, pad) {
      for (const fn of this.listeners) fn(type, pad);
    }

    /**
     * All remotes (they often show up as several input devices) are one gamepad, "TV remote". A controller is
     * known by its Android descriptor, which stays the same for the same physical controller, while its device id
     * changes at every reconnection (a controller that went to sleep, the box waking up): the controller then gets
     * back its own gamepad and place, and so its player. Keyed by device id, a returning controller was a new
     * gamepad, at a new place when its old place was never freed (a removal the app never got while frozen in the
     * background) (10 December 2026, two Xbox controllers on a Google TV Streamer, in Capsule).
     */
    keyOf(device) {
      if (device && device.remote) return REMOTE;
      return device && device.descriptor ? 'd:' + device.descriptor : 'id:' + (device ? device.id : -1);
    }

    pad(device, create = true) {
      const key = this.keyOf(device);
      let p = this.byKey.get(key);
      if (p) {
        if (device && device.id !== undefined && !device.remote) p.deviceId = device.id;
        if (device && device.rumble !== undefined) p.rumble = !!device.rumble;
        return p;
      }
      if (!create) return null;
      // the place this controller had before it went away, when it is still free
      let index = this.places.has(key) && !this.pads[this.places.get(key)] ? this.places.get(key) : this.pads.findIndex((x) => !x);
      if (index < 0) index = this.pads.length;
      p = {
        key, index, deviceId: device ? device.id : -1, id: key === REMOTE ? 'TV remote' : (device && device.name) || 'Gamepad',
        held: new Array(17).fill(false), tap: new Array(17).fill(false), analog: new Array(17).fill(0),
        released: new Array(17).fill(-1e9), bounced: new Array(17).fill(false),
        axes: [0, 0, 0, 0], flick: [0, 0, 0, 0], rest: [0, 0, 0, 0], hat: [0, 0], timestamp: this.now(),
        rumble: !!(device && device.rumble && !device.remote), actuator: null,
      };
      this.pads[index] = p;
      this.byKey.set(key, p);
      this.emit('connected', p);
      return p;
    }

    remove(device) {
      if (device && device.remote) return; // the remote gamepad stays: other remote devices may remain
      let p = this.byKey.get(this.keyOf(device));
      // (a removal may carry only the device id)
      if (!p && device) p = this.pads.find((x) => x && x.key !== REMOTE && x.deviceId === device.id) || null;
      if (!p) return;
      // the removal of a device id the controller no longer has: it is already back under a new one
      if (device && device.id !== undefined && p.deviceId !== device.id) return;
      this.byKey.delete(p.key);
      this.pads[p.index] = null;
      this.places.set(p.key, p.index);
      this.emit('disconnected', p);
    }

    /** `ids`: the input devices Android has now. A controller whose device is not among them is gone. */
    keepOnly(ids) {
      const now = new Set(ids);
      for (const p of this.pads.slice()) if (p && p.key !== REMOTE && !now.has(p.deviceId)) this.remove({ id: p.deviceId });
    }

    /** Let go of everything (the app went to the background). */
    release() {
      for (const p of this.pads) if (p) { p.held.fill(false); p.tap.fill(false); p.analog.fill(0); p.released.fill(-1e9); p.bounced.fill(false); p.axes = [0, 0, 0, 0]; p.flick = [0, 0, 0, 0]; p.rest = [0, 0, 0, 0]; p.hat = [0, 0]; }
    }

    /** One forwarded event; returns the button pressed, if any. */
    input(e) {
      this.cache = null;
      this.activeUntil = this.now() + ACTIVE_MS;
      const pressed = this.apply(e);
      // (a 'connected' listener may have read the gamepads before the event's button went down)
      this.cache = null;
      return pressed;
    }

    apply(e) {
      const now = this.now();
      // the box's own input devices (a Google TV Streamer's "virtual-search", "virtual-remote"): never a gamepad of
      // their own; MainActivity sends them as part of the TV remote (remote: true), as their keys are a remote's
      if (e.device && e.device.system && !e.device.remote) return -1;
      if (e.type === 'device') {
        if (e.action === 'disconnected') this.remove(e.device);
        // (the remote is there from the start: the menus can offer it as the first player)
        else if (e.device && e.device.bridged) this.pad(e.device);
        return -1;
      }
      if (e.type === 'lifecycle') {
        if (e.action === 'pause') this.release();
        // (the app back in front: the controllers that went away meanwhile, should their removal have been lost)
        if (Array.isArray(e.devices)) this.keepOnly(e.devices);
        return -1;
      }
      if (e.type === 'key') {
        let b = e.code === 'BACK' ? this.backButton() : BUTTONS[e.code];
        if (b === undefined) return -1;
        const p = this.pad(e.device);
        p.timestamp = now;
        if (e.action === 'down') {
          if (!p.held[b]) {
            // (a direction pressed again right after it was let go: a bounce, not seen, see BOUNCE_MS)
            if (b >= 12 && now < p.released[b] + BOUNCE_MS) p.bounced[b] = true;
            else { p.tap[b] = true; this.pressed(e, now); }
          }
          p.held[b] = true;
          return e.repeat ? -1 : b;
        }
        // Back changes meaning with the screen: release whichever it pressed
        if (e.code === 'BACK') for (const k of [1, 9]) p.held[k] = false;
        else {
          if (p.held[b] && b >= 12 && !p.bounced[b]) p.released[b] = now;
          p.held[b] = false;
          p.bounced[b] = false;
        }
        return -1;
      }
      if (e.type === 'motion' && e.axes) {
        const p = this.pad(e.device);
        const a = e.axes;
        p.timestamp = now;
        // the right stick: Z and RZ on Android's gamepads; RX and RY on those without Z / RZ (MainActivity only
        // sends the axes a device has: a trigger on RX must not read as a stick pushed left), and on those whose
        // Z and RZ are triggers (a gamepad without its own key layout: both rest at -1 together, which no stick does)
        if ('rx' in a && 'z' in a && a.z <= -0.95 && a.rz <= -0.95) p.zTriggers = true;
        const zx = 'z' in a && !p.zTriggers, zy = 'rz' in a && !p.zTriggers;
        const was = p.axes;
        p.axes = [a.x || 0, a.y || 0, (zx ? a.z : a.rx) || 0, (zy ? a.rz : a.ry) || 0];
        // a stick pushed past half way from rest is seen by the next picture's readings even if it is already back (a
        // flick between two pictures), as a key's tap is: the farthest it went since the last picture. (From rest:
        // under 0.3 before, where the game lets go of a stick; a stick that wobbles while held is no new push.)
        for (let i = 0; i < 4; i++) {
          if (Math.abs(p.axes[i]) > 0.5 && (p.flick[i] || Math.abs(p.rest[i]) < 0.3) && Math.abs(p.axes[i]) > Math.abs(p.flick[i])) p.flick[i] = p.axes[i];
        }
        // a d-pad on the hat axes: a direction pressed is seen by the next picture, as a key's is (press and release
        // can both come between two display frames); a bounce of its contact is not a press (BOUNCE_MS)
        const hat = [a.hatX || 0, a.hatY || 0];
        for (const [b, axis, sign] of HAT_DIRS) {
          const on = hat[axis] * sign > 0.5;
          const wasOn = p.hat[axis] * sign > 0.5;
          if (on && !wasOn) {
            if (now < p.released[b] + BOUNCE_MS) p.bounced[b] = true;
            else { p.tap[b] = true; this.pressed(e, now); }
          }
          if (!on && wasOn) {
            if (!p.bounced[b]) p.released[b] = now;
            p.bounced[b] = false;
          }
        }
        // a stick pushed past half way counts as a press too (the menus and the bombers read it as a direction)
        const far = (v) => Math.abs(v || 0) > 0.5;
        if ([0, 1, 2, 3].some((i) => far(p.axes[i]) && !far(was[i]))) this.pressed(e, now);
        p.hat = hat;
        const trigger = (v) => (p.zTriggers && v !== undefined ? (v + 1) / 2 : 0);
        p.analog[6] = Math.max(a.ltrigger || 0, a.brake || 0, trigger(a.z));
        p.analog[7] = Math.max(a.rtrigger || 0, a.gas || 0, trigger(a.rz));
      }
      return -1;
    }

    /** Note a press for the diagnostics overlay (src/app/diag.ts): when the app saw it, when the page did. */
    pressed(e, now) {
      this.edge = { seq: this.edge.seq + 1, time: e.time || 0, recv: now };
    }

    /** navigator.getGamepads(), standard mapping (the same snapshot again within a display frame, until an event) */
    snapshot() {
      // whatever the app has for us, now that the game is looking: a press is in the frame that follows it. Once a
      // display frame, and only while somebody presses things: the game reads its gamepads many times a frame, and
      // each fetch is a call into the app that waits for it (until 5 December 2026 every read made one, about twice
      // a picture, 2 to 3 ms of each picture on a Google TV Streamer)
      if (this.pull && !this.pulling && this.pulledFrame !== this.frame && this.now() < this.activeUntil) {
        this.pulling = true;
        this.pulledFrame = this.frame;
        try {
          this.pull();
        } finally {
          this.pulling = false;
        }
      }
      const now = this.now();
      if (this.cache && this.cacheFrame === this.frame && now - this.cacheAt < 50) return this.cache;
      this.cacheFrame = this.frame;
      this.cacheAt = now;
      this.cache = this.pads.map((p) => {
        if (!p) return null;
        const buttons = p.held.map((h, i) => {
          let value = (h && !p.bounced[i]) || p.tap[i] ? 1 : 0;
          if (i === 6 || i === 7) value = Math.max(value, p.analog[i]);
          if (!p.bounced[i]) {
            if (i === 12 && p.hat[1] < -0.5) value = 1;
            if (i === 13 && p.hat[1] > 0.5) value = 1;
            if (i === 14 && p.hat[0] < -0.5) value = 1;
            if (i === 15 && p.hat[0] > 0.5) value = 1;
          }
          return { pressed: value > 0.5, touched: value > 0, value };
        });
        // (a flick already back: its farthest point, once; a stick still pushed that way: where it is)
        const axes = p.axes.map((v, i) => (p.flick[i] && !(v * p.flick[i] > 0 && Math.abs(v) > 0.5) ? p.flick[i] : v));
        return { id: p.id, index: p.index, connected: true, mapping: 'standard', timestamp: p.timestamp, axes, buttons, vibrationActuator: this.actuator(p) };
      });
      // A press is seen by this picture's readings even if it was already let go (it is not lost between two
      // frames), then it is what the button is: a tap is held as long as a key's. (Until 5 December 2026 a tap read
      // as pressed for 60 ms and two display frames: a quick tap of the d-pad walked a bomber three or four ticks,
      // a key's one.)
      // (`rest`: where each stick axis was at this picture, for the next flick)
      for (const p of this.pads) if (p) { p.tap.fill(false); p.flick = [0, 0, 0, 0]; p.rest = p.axes.slice(); }
      return this.cache;
    }
  }

  /**
   * What Back means now: B (back) in the menus and on the screens between rounds (where it asks whether to leave
   * the match), Start during a round (pause; in the pause menu, or that question, it stays).
   */
  function backButtonFor(doc, game) {
    if (doc.getElementById('pause-root')?.classList.contains('open')) return 9;
    if (doc.getElementById('menu-root')?.classList.contains('open')) return 1;
    return game && game.runner && game.runner.inRound ? 9 : 1;
  }

  /** Install in the TV app's page (the website never loads this file). */
  function install(win) {
    const doc = win.document;
    const game = () => win.__boombuds && win.__boombuds.game;
    const pads = new Pads(() => win.performance.now(), () => backButtonFor(doc, game()));
    Object.defineProperty(win.navigator, 'getGamepads', { configurable: true, value: () => pads.snapshot() });
    const frame = () => { pads.frame++; win.requestAnimationFrame(frame); };
    win.requestAnimationFrame(frame);
    pads.on((type, p) => {
      const ev = new win.Event(type === 'connected' ? 'gamepadconnected' : 'gamepaddisconnected');
      ev.gamepad = pads.snapshot()[p.index] || { id: p.id, index: p.index, connected: false };
      win.dispatchEvent(ev);
    });
    let unlocked = false;
    /** One forwarded event, however it arrived: pushed by the app, or fetched by `pads.pull`. */
    const handle = (e) => {
      const pressed = pads.input(e);
      if (pressed < 0) return;
      // a controller press is a gesture for the game's sound
      if (!unlocked) {
        unlocked = true;
        win.__boombuds?.app?.audio?.unlock?.();
      }
      const g = game();
      // (a page that failed to start, or is still loading, has nothing to go back in: Back leaves, as TV apps do)
      if (e.code === 'BACK' && !g) {
        win.AndroidHost?.exit?.();
        return;
      }
      if (e.code === 'BACK' && pressed === 1 && g && g.menus && g.menus.screen === 'home' && !doc.querySelector('.modal-wrap') &&
        doc.getElementById('menu-root')?.classList.contains('open')) {
        win.AndroidHost?.exit?.(); // Back on the main screen leaves the app, as TV apps do
        return;
      }
      // OK on a text field: the on-screen keyboard (the forwarded key no longer opens it)
      const el = doc.activeElement;
      if (pressed === 0 && el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) win.AndroidHost?.showKeyboard?.();
    };
    // Reading the controllers takes the events waiting in the app: the fastest path from a press to the frame
    // that acts on it (the app also sends them on its own, for whatever is not sampling them).
    pads.pull = () => {
      let batch = '';
      try {
        batch = win.AndroidHost?.drainInput?.() || '';
      } catch {
        return; // (the app is gone)
      }
      if (!batch) return;
      let events;
      try {
        events = JSON.parse(batch);
      } catch {
        return;
      }
      for (const e of events) handle(e);
    };
    pads.vibrate = (id, ms, strong, weak) => win.AndroidHost?.vibrate?.(id, ms, strong, weak);
    win.BoomBudsAndroid = { pads, onInput: handle };
    const ready = () => win.AndroidHost?.ready?.();
    if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', ready);
    else ready();
    return pads;
  }

  if (typeof window !== 'undefined' && window.AndroidHost) install(window);
  return { Pads, BUTTONS, backButtonFor, install };
});
