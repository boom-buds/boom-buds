// Options: sound, display, game, and 1997 mode: the original's menus, mouse and waits, all at once for one
// visit, or one at a time for good.

import type { JSX } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { useMenu } from './ctx.ts';
import { Item, Modal, Stepper, Toggle } from './ui.tsx';
import { enter1997, mode1997 } from '../app/modes.ts';
import { resetSettings } from '../app/settings.ts';
import { showDiag } from '../app/diag.ts';
import { REPO_URL } from '../ui/helpViewer.ts';
import { isTvApp } from '../app/controls.ts';
import { GitHubMark } from './home.tsx';
import { MySchemes } from './schemes.tsx';
import { ROUND_TRACKS, tickedTracks } from '../app/music.ts';
import { SoundsVoices } from './sounds.tsx';
import { hasUsageStats, setUsageStats, usageStatsOn } from '../app/analytics.ts';
import { isTouchDevice, TOUCH_LAYOUT_AUTO, TOUCH_LAYOUT_BUTTONS, TOUCH_LAYOUT_KEYS, TOUCH_LAYOUT_ZONES, touchRoom } from '../engine/touch.ts';
import { HD_COLOURS_256, HD_COLOURS_TRUE, hdColoursTc, retryTrueColour, trueColourFailed } from '../app/hdColours.ts';
import type { HdStatus } from '../engine/gfx.ts';

/** the HD artwork's sizes to download (public/data/hd, tools/hd/pack.ts): its sprites at once, its screens as they come */
const HD_SIZES = { tc: { sprites: 16, screens: 19 }, c256: { sprites: 12, screens: 38 } };

const mb = (bytes: number) => `${Math.max(1, Math.round(bytes / 1e6))} MB`;

/** what the HD artwork's line says: what it is, or how far it has loaded */
function hdHint(st: HdStatus, tc: boolean): string {
  const size = tc ? HD_SIZES.tc : HD_SIZES.c256;
  if (!st.on) return `Remastered bombers, arenas and screens (${size.sprites} MB, ${size.screens} MB more as you play)`;
  if (!st.ready) return st.total ? `Loading… ${Math.min(99, Math.floor((st.got / st.total) * 100))} %` : 'Loading…';
  if (st.screens < st.screensTotal) return `Bombers and sprites loaded; arenas and screens ${st.screens} of ${st.screensTotal}`;
  return st.bytes ? `All loaded (${mb(st.bytes)})` : 'All loaded';
}

/** the hint under each choice of On-screen controls (Settings.touchLayout) */
const TOUCH_HINTS = [
  'Keys on a tablet, a stick and buttons on a phone',
  'A stick, bomb and special at the bottom of your side',
  'In a round, drag anywhere on your side; bomb and special keys',
  'Arrow keys, bomb and special at the bottom of your side',
];
/** the same on a phone, where two players always drag (touch.ts touchRoom) */
const PHONE_TOUCH_HINTS = [
  'A stick and buttons; two players drag anywhere',
  'A stick, bomb and special under the picture; two players drag anywhere',
  'In a round, drag anywhere on your side; bomb and special keys',
  'Arrow keys, bomb and special under the picture; two players drag anywhere',
];

const VOLUMES = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1];

export function Options(): JSX.Element {
  const { g, back, exit, save, go, inGame } = useMenu();
  const [schemes, setSchemes] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  const [tracks, setTracks] = useState(false);
  const [hdNote, setHdNote] = useState('');
  const [, hdTick] = useState(0);
  // (a small phone has no arrow keys to offer: chosen on it before, they are Automatic's stick)
  const room = touchRoom();
  // the HD artwork's progress, shown as it loads (one redraw a display frame at most)
  useEffect(() => {
    const gfx = g.app.gfx;
    let pending = 0;
    gfx.onHdStatus = () => {
      if (!pending) pending = requestAnimationFrame(() => { pending = 0; hdTick((x) => x + 1); });
    };
    return () => {
      gfx.onHdStatus = null;
      if (pending) cancelAnimationFrame(pending);
    };
  }, []);
  const [voices, setVoices] = useState(false);
  const st = g.settings;
  const touchLayout = st.touchLayout === TOUCH_LAYOUT_KEYS && !room.arrows ? TOUCH_LAYOUT_AUTO : st.touchLayout | 0;
  const app = g.app;
  const [, redraw] = useState(0);
  const change = (f: () => void) => {
    f();
    save();
    redraw((x) => x + 1);
  };
  // HD colours only matter with the HD artwork on, Sharp pixels only without it (the HD picture is drawn smooth)
  const hdOn = !!st.hd && !mode1997();
  const pct = (v: number) => ({ value: v, label: v ? `${Math.round(v * 100)} %` : 'Off' });
  return (
    <div class="screen">
      <div class="topbar">
        <button class="btn" data-autofocus="" onClick={back}>◀ Back</button>
        <h1>Options</h1>
        <span style={{ width: 'calc(var(--tap) * 2)' }} />
      </div>
      <div class="body cols-2">
        <div class="panel scroll">
          <h2>Sound</h2>
          <Stepper label="Music" value={st.musicVolume} wrap={false} options={VOLUMES.map(pct)} onChange={(v) => change(() => { st.musicVolume = v; app.audio.setMusicVolume(v); })} />
          <Stepper label="Sound effects" value={st.sfxVolume} wrap={false} options={VOLUMES.map(pct)} onChange={(v) => change(() => { st.sfxVolume = v; app.audio.setSfxVolume?.(v); app.audio.playGroup(20); })} />
          <Toggle
            label="Music during rounds"
            value={!st.disable_game_music}
            onChange={(v) => change(() => {
              st.disable_game_music = v ? 0 : 1;
              // over a paused round: its music stops or starts now
              if (inGame) g.runner?.playRoundMusic();
            })}
          />
          <Item label="Round music" hint={trackSummary(tickedTracks(st).length, !!st.trackShuffle)}>
            <button class="btn small" disabled={!!st.disable_game_music} onClick={() => setTracks(true)}>Choose…</button>
          </Item>
          <Item label="Sounds & Voices" hint="Hear every recording of the CD and choose what plays">
            <button class="btn small" onClick={() => setVoices(true)}>Open…</button>
          </Item>
          <h2>Display</h2>
          <Toggle
            label="HD artwork"
            hint={mode1997() ? 'Not in 1997 mode' : hdNote || hdHint(app.gfx.hdStatus, hdColoursTc(st))}
            value={!!st.hd}
            onChange={(v) => change(() => {
              st.hd = v ? 1 : 0;
              setHdNote('');
              void app.applyHd().then((ok) => setHdNote(ok ? '' : 'Could not be loaded: check the connection'));
            })}
          />
          {hdOn && (<Stepper
            label="HD colours"
            hint={
              app.gfx.hdTcFailed
                ? 'True colour did not fit in this device’s graphics memory: 256 colours'
                : hdColoursTc(st)
                  ? 'Smooth shading and soft edges; needs a device with 1 GB of memory'
                  : trueColourFailed() && st.hdColours !== HD_COLOURS_256
                    ? 'True colour stopped the game last time: 256 colours'
                    : 'The game’s own 256 colours, finely dithered; light on memory'
            }
            value={hdColoursTc(st) && !app.gfx.hdTcFailed ? HD_COLOURS_TRUE : HD_COLOURS_256}
            options={[
              { value: HD_COLOURS_TRUE, label: 'True colour' },
              { value: HD_COLOURS_256, label: '256 colours' },
            ]}
            onChange={(v) => change(() => {
              st.hdColours = v;
              if (v === HD_COLOURS_TRUE) retryTrueColour();
              setHdNote('');
              void app.applyHd().then((ok) => setHdNote(ok ? '' : 'Could not be loaded: check the connection'));
            })}
          />)}
          {!hdOn && (<Toggle
            label="Sharp pixels"
            hint="Whole-number scaling: a smaller picture, no blending"
            value={!!st.integerScale}
            onChange={(v) => change(() => { st.integerScale = v ? 1 : 0; app.layout(); })}
          />)}
          <Toggle
            label="Frame rate and input delay"
            hint="Shows how long a press takes to reach the screen"
            value={!!st.diagnostics}
            onChange={(v) => change(() => { st.diagnostics = v ? 1 : 0; showDiag(v); })}
          />
          <Item label="Full screen" hint="Or press Alt+Enter">
            <button
              class="btn small"
              onClick={() => {
                if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
                else void document.documentElement.requestFullscreen?.().catch(() => {});
              }}
            >
              Toggle
            </button>
          </Item>
        </div>
        <div class="panel scroll">
          <h2>Game</h2>
          <Toggle
            label="Fast-forward"
            hint="4× speed once all players of this device are out"
            value={!!st.fastForward}
            onChange={(v) => change(() => (st.fastForward = v ? 1 : 0))}
          />
          <Toggle
            label="Poop bombs"
            hint="With the Poops disease, bombs look like poops here"
            value={!!st.poopBombs}
            onChange={(v) => change(() => (st.poopBombs = v ? 1 : 0))}
          />
          <Toggle
            label="Vibration"
            hint="Gamepads and phones rumble with the action"
            value={!!st.rumble}
            onChange={(v) => change(() => (st.rumble = v ? 1 : 0))}
          />
          {(app.isTouch || isTouchDevice()) && (
            <Stepper
              label="On-screen controls"
              hint={(room.panels ? TOUCH_HINTS : PHONE_TOUCH_HINTS)[touchLayout] ?? TOUCH_HINTS[0]}
              value={touchLayout}
              options={[
                { value: TOUCH_LAYOUT_AUTO, label: 'Automatic' },
                { value: TOUCH_LAYOUT_BUTTONS, label: 'Buttons' },
                ...(room.arrows ? [{ value: TOUCH_LAYOUT_KEYS, label: 'Keys' }] : []),
                { value: TOUCH_LAYOUT_ZONES, label: 'Drag anywhere' },
              ]}
              onChange={(v) => change(() => { st.touchLayout = v; app.layout(); })}
            />
          )}
          <Toggle label="Computer takes over lost players" hint="In network games, when a player's connection is lost" value={!!st.lost_net_revert_ai} onChange={(v) => change(() => (st.lost_net_revert_ai = v ? 1 : 0))} />
          <h2>1997 mode</h2>
          {/* (over a paused round: nothing that leaves it) */}
          {!inGame && (
            <>
              <p class="note">
                Play exactly like the original game: its menus pixel for pixel, its hidden mouse, its waits between rounds
                and its slippery ice. Only for this visit: your settings stay, and Back to today brings you back.
              </p>
              <button
                class="btn"
                onClick={() => {
                  enter1997();
                  exit({ kind: 'classic' });
                }}
              >
                Play like it's 1997
              </button>
            </>
          )}
          <details class="ways">
            <summary>Keep some of the original's ways</summary>
            <Toggle
              label="Start with the original menus"
              hint="With its level editor and campaign mode"
              value={!!st.classicMenus}
              onChange={(v) => change(() => (st.classicMenus = v ? 1 : 0))}
            />
            <Toggle
              label="Original mouse in those menus"
              hint="No cursor outside dialogs, clicks ignored"
              value={!!st.classicMouse}
              onChange={(v) => change(() => (st.classicMouse = v ? 1 : 0))}
            />
            <Toggle
              label="Original waits between rounds"
              hint="The next screen comes only after a moment"
              value={!!st.classicWaits}
              onChange={(v) => change(() => (st.classicWaits = v ? 1 : 0))}
            />
            <Toggle
              label="Original ice on the Hockey Rink"
              hint="Your bomber reacts ¼ s late; online, the host decides"
              value={!!st.classicIce}
              onChange={(v) => change(() => (st.classicIce = v ? 1 : 0))}
            />
            <Toggle
              label="Intro movie of the 1997 CD"
              hint="Once per visit with the original menus; any key skips"
              value={!!st.introMovie}
              onChange={(v) => change(() => (st.introMovie = v ? 1 : 0))}
            />
          </details>
          {!inGame && (
            <>
              <h2>Extras</h2>
              <div class="row">
                <button class="btn small" onClick={() => exit({ kind: 'editor' })}>Scheme editor</button>
                <button class="btn small" onClick={() => setSchemes(true)}>My schemes</button>
                <button class="btn small" onClick={() => exit({ kind: 'campaign' })}>Campaign mode</button>
              </div>
            </>
          )}
          <h2>About</h2>
          <p class="note">
            Boom Buds is a fan remake of Atomic Bomberman (Interplay / Hudson Soft, 1997). It runs the original game data
            through a re-implementation of its rules. Network games meet through public relays, then play directly
            between the players' browsers.
          </p>
          <div class="row">
            {/* (the TV app has no browser: it shows the policy itself) */}
            {isTvApp() ? (
              <button class="btn small" onClick={() => setPrivacy(true)}>Privacy policy</button>
            ) : (
              <>
                <a class="btn small" href={REPO_URL} target="_blank" rel="noopener">
                  <GitHubMark />
                  <span>Boom Buds on GitHub</span>
                </a>
                <a class="btn small" href={`${import.meta.env.BASE_URL}privacy.html`} target="_blank" rel="noopener">
                  Privacy policy
                </a>
              </>
            )}
          </div>
          {hasUsageStats() && (
            <Toggle
              label="Usage statistics"
              hint="Basic website usage, to make the game better"
              value={usageStatsOn()}
              onChange={(v) => change(() => setUsageStats(v))}
            />
          )}
          {!inGame && <Item label="Reset all settings" hint={hasUsageStats() ? 'All as it came, except schemes and statistics choice' : 'All as it came, except your schemes'}>
            <button
              class="btn small ghost"
              onClick={() => {
                if (!resetting) return setResetting(true);
                resetSettings();
                location.reload();
              }}
            >
              {resetting ? 'Sure? Reset' : 'Reset'}
            </button>
          </Item>}
        </div>
      </div>
      {schemes && (
        <MySchemes
          onClose={() => setSchemes(false)}
          onPlay={(file) => {
            st.schemefilename = file;
            save();
            setSchemes(false);
            go('local');
          }}
        />
      )}
      {privacy && <PrivacyPolicy onClose={() => setPrivacy(false)} />}
      {tracks && <RoundMusic onClose={() => setTracks(false)} />}
      {voices && <SoundsVoices onClose={() => setVoices(false)} />}
    </div>
  );
}

/** The privacy policy (public/privacy.html) in a dialog; the remote's or a gamepad's up / down scroll it. */
function PrivacyPolicy(props: { onClose: () => void }): JSX.Element {
  const [html, setHtml] = useState('');
  useEffect(() => {
    void fetch(`${import.meta.env.BASE_URL}privacy.html`)
      .then((r) => r.text())
      .then((text) => {
        const main = new DOMParser().parseFromString(text, 'text/html').querySelector('main');
        main?.querySelector('h1')?.remove();
        setHtml(main?.innerHTML ?? '');
      });
  }, []);
  const scroll = (e: KeyboardEvent) => {
    const el = e.currentTarget as HTMLElement;
    const d = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    // at either end the arrow moves the focus on, as anywhere else
    if (!d || (d > 0 ? el.scrollHeight - el.clientHeight - el.scrollTop : el.scrollTop) < 2) return;
    e.preventDefault();
    el.scrollBy({ top: d * el.clientHeight * 0.6, behavior: 'smooth' });
  };
  return (
    <Modal title="Privacy policy" onClose={props.onClose} wide>
      <div class="small" tabIndex={0} data-autofocus="" onKeyDown={scroll} style={{ maxHeight: '60vh', overflowY: 'auto' }} dangerouslySetInnerHTML={{ __html: html }} />
    </Modal>
  );
}

function trackSummary(n: number, shuffle: boolean): string {
  if (!n) return 'No music: every track is unticked';
  const which = n === ROUND_TRACKS.length ? 'all the tracks' : n === 1 ? '1 track' : `${n} tracks`;
  return shuffle ? `${which[0].toUpperCase()}${which.slice(1)}, in random order` : `Each arena its own track (${which})`;
}

/**
 * Round music: a tick for each arena's track, and the order. ▶ plays a track here; the menu's music comes back when
 * the dialog closes.
 */
function RoundMusic(props: { onClose: () => void }): JSX.Element {
  const { g, save } = useMenu();
  const st = g.settings;
  const audio = g.app.audio;
  const [, redraw] = useState(0);
  const [playing, setPlaying] = useState(-1);
  useEffect(() => {
    const before = audio.currentMusic;
    return () => {
      if (audio.currentMusic !== before) {
        if (before >= 0) audio.playMusic(before);
        else audio.stopMusic();
      }
    };
  }, []);
  const ticked = tickedTracks(st);
  const set = (list: number[]) => {
    st.roundTracks = ROUND_TRACKS.filter((t) => list.includes(t));
    save();
    redraw((x) => x + 1);
  };
  const play = (t: number) => {
    if (playing === t) {
      audio.stopMusic();
      setPlaying(-1);
    } else {
      audio.playMusic(t);
      setPlaying(t);
    }
  };
  return (
    <Modal title="Round music" onClose={props.onClose}>
      <Stepper
        label="Order"
        value={st.trackShuffle ? 1 : 0}
        options={[
          { value: 0, label: 'Each arena its own' },
          { value: 1, label: 'Shuffle the ticked tracks' },
        ]}
        onChange={(v) => {
          st.trackShuffle = v;
          save();
          redraw((x) => x + 1);
        }}
      />
      <div class="note">
        {st.trackShuffle ? 'Every round plays one of the ticked tracks at random.' : 'An arena whose track is unticked plays one of the ticked tracks instead.'}
      </div>
      <div class="track-list">
        {ROUND_TRACKS.map((t, n) => (
          <div class="setting" key={t}>
            <button class="btn small ghost" aria-label={playing === t ? 'Stop' : 'Listen'} onClick={() => play(t)}>
              {playing === t ? '■' : '▶'}
            </button>
            <label>{g.app.text.messages[150 + n] ?? `Arena ${n + 1}`}</label>
            <button
              class={`toggle ${ticked.includes(t) ? 'on' : ''}`}
              role="switch"
              aria-checked={ticked.includes(t)}
              aria-label={g.app.text.messages[150 + n] ?? `Arena ${n + 1}`}
              onClick={() => set(ticked.includes(t) ? ticked.filter((x) => x !== t) : [...ticked, t])}
            />
          </div>
        ))}
      </div>
      <div class="row">
        <button class="btn small" onClick={() => set(ROUND_TRACKS)}>Tick all</button>
        <button class="btn small ghost" onClick={() => set([])}>Untick all</button>
      </div>
    </Modal>
  );
}
