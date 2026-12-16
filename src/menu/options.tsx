// Options: sound, display, game, and 1997 mode: the original's menus, mouse and waits, all at once for one
// visit, or one at a time for good.

import type { JSX } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { useMenu } from './ctx.ts';
import { Modal, Stepper, Toggle } from './ui.tsx';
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
import { isTouchDevice, TOUCH_LAYOUT_AUTO, TOUCH_LAYOUT_BUTTONS, TOUCH_LAYOUT_KEYS, TOUCH_LAYOUT_ZONES } from '../engine/touch.ts';

/** the hint under each choice of On-screen controls (Settings.touchLayout) */
const TOUCH_HINTS = [
  'keys on a tablet-sized screen, a stick and buttons on a phone',
  'a stick and two buttons at the sides',
  'in a round, a finger anywhere on your side is the stick; tap to drop a bomb',
  'arrow keys, bomb and special, at the bottom of your side',
];

const VOLUMES = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1];

export function Options(): JSX.Element {
  const { g, back, exit, save, go } = useMenu();
  const [schemes, setSchemes] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  const [tracks, setTracks] = useState(false);
  const [hdNote, setHdNote] = useState('');
  const [voices, setVoices] = useState(false);
  const st = g.settings;
  const app = g.app;
  const [, redraw] = useState(0);
  const change = (f: () => void) => {
    f();
    save();
    redraw((x) => x + 1);
  };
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
          <Toggle label="Music during rounds" value={!st.disable_game_music} onChange={(v) => change(() => (st.disable_game_music = v ? 0 : 1))} />
          <div class="setting">
            <label>
              Round music
              <div class="small muted">{trackSummary(tickedTracks(st).length, !!st.trackShuffle)}</div>
            </label>
            <button class="btn small" disabled={!!st.disable_game_music} onClick={() => setTracks(true)}>Choose…</button>
          </div>
          <div class="setting">
            <label>
              Sounds &amp; Voices
              <div class="small muted">every recording of the CD, 1,056 of them never used by the game: listen, and choose what plays</div>
            </label>
            <button class="btn small" onClick={() => setVoices(true)}>Open…</button>
          </div>
          <h2>Display</h2>
          <Toggle
            label="HD artwork"
            hint={mode1997() ? 'not in 1997 mode' : hdNote || 'the bombers, bombs, flames, power-ups and arenas remastered with three times the detail (a few MB more to load)'}
            value={!!st.hd}
            onChange={(v) => change(() => {
              st.hd = v ? 1 : 0;
              void app.applyHd().then((ok) => setHdNote(ok ? '' : 'could not be loaded: check the connection'));
            })}
          />
          <Toggle label="Sharp pixels only (whole-number scaling)" hint="smaller picture, no blending between pixels" value={!!st.integerScale} onChange={(v) => change(() => { st.integerScale = v ? 1 : 0; app.layout(); })} />
          <Toggle
            label="Frame rate and input delay"
            hint="how long a press takes to reach a drawn frame here: compare one screen with another"
            value={!!st.diagnostics}
            onChange={(v) => change(() => { st.diagnostics = v ? 1 : 0; showDiag(v); })}
          />
          <div class="setting">
            <label>Full screen</label>
            <button
              class="btn small"
              onClick={() => {
                if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
                else void document.documentElement.requestFullscreen?.().catch(() => {});
              }}
            >
              Toggle (Alt+Enter)
            </button>
          </div>
        </div>
        <div class="panel scroll">
          <h2>Game</h2>
          <Toggle
            label="Fast-forward when only computer players are left"
            hint="rounds run four times as fast once every player of this device is out"
            value={!!st.fastForward}
            onChange={(v) => change(() => (st.fastForward = v ? 1 : 0))}
          />
          <Toggle
            label="Poop bombs"
            hint="a bomb laid during a Poops disease looks like a poop (only on this device; it is still a bomb)"
            value={!!st.poopBombs}
            onChange={(v) => change(() => (st.poopBombs = v ? 1 : 0))}
          />
          <Toggle
            label="Vibration"
            hint="gamepads that can rumble, and phones played on their touch screen, feel what happens to their bomber"
            value={!!st.rumble}
            onChange={(v) => change(() => (st.rumble = v ? 1 : 0))}
          />
          {(app.isTouch || isTouchDevice()) && (
            <Stepper
              label="On-screen controls"
              hint={TOUCH_HINTS[st.touchLayout | 0] ?? TOUCH_HINTS[0]}
              value={st.touchLayout | 0}
              options={[
                { value: TOUCH_LAYOUT_AUTO, label: 'Automatic' },
                { value: TOUCH_LAYOUT_BUTTONS, label: 'Buttons' },
                { value: TOUCH_LAYOUT_KEYS, label: 'Keys' },
                { value: TOUCH_LAYOUT_ZONES, label: 'Drag anywhere' },
              ]}
              onChange={(v) => change(() => { st.touchLayout = v; app.layout(); })}
            />
          )}
          <Toggle label="Computer players take over lost network players" value={!!st.lost_net_revert_ai} onChange={(v) => change(() => (st.lost_net_revert_ai = v ? 1 : 0))} />
          <h2>1997 mode</h2>
          <div class="small muted">
            Play exactly like the original game: its menus, pixel for pixel, its hidden mouse, its waits between
            rounds and its slippery ice. Just for this visit: your settings stay as they are, and the Back to today button brings you
            back.
          </div>
          <button
            class="btn"
            onClick={() => {
              enter1997();
              exit({ kind: 'classic' });
            }}
          >
            Play like it's 1997
          </button>
          <details class="ways">
            <summary>Keep some of the original's ways</summary>
            <Toggle
              label="Start with the original menus"
              hint="with its level editor and campaign mode"
              value={!!st.classicMenus}
              onChange={(v) => change(() => (st.classicMenus = v ? 1 : 0))}
            />
            <Toggle
              label="Original mouse in those menus"
              hint="no cursor outside dialogs, clicks ignored"
              value={!!st.classicMouse}
              onChange={(v) => change(() => (st.classicMouse = v ? 1 : 0))}
            />
            <Toggle
              label="Original waits between rounds"
              hint="the next screen can only be reached after a moment"
              value={!!st.classicWaits}
              onChange={(v) => change(() => (st.classicWaits = v ? 1 : 0))}
            />
            <Toggle
              label="Original ice on the Hockey Rink"
              hint="your bomber starts, stops and turns a quarter of a second after you do (in network games, the host's choice)"
              value={!!st.classicIce}
              onChange={(v) => change(() => (st.classicIce = v ? 1 : 0))}
            />
            <Toggle
              label="Intro movie of the 1997 CD"
              hint="when the original menus start, once per visit; any key skips it"
              value={!!st.introMovie}
              onChange={(v) => change(() => (st.introMovie = v ? 1 : 0))}
            />
          </details>
          <h2>Extras</h2>
          <div class="row">
            <button class="btn small" onClick={() => exit({ kind: 'editor' })}>Scheme editor</button>
            <button class="btn small" onClick={() => setSchemes(true)}>My schemes</button>
            <button class="btn small" onClick={() => exit({ kind: 'campaign' })}>Campaign mode</button>
          </div>
          <h2>About</h2>
          <div class="small muted">
            Boom Buds is a fan remake of Atomic Bomberman (Interplay / Hudson Soft, 1997), running the original game data
            through a re-implementation of its rules. Network games meet through public relays and then play directly
            between the players' browsers.
          </div>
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
              hint="basic usage of the website, to make the game better"
              value={usageStatsOn()}
              onChange={(v) => change(() => setUsageStats(v))}
            />
          )}
          <div class="setting">
            <label>
              Reset all settings
              <div class="small muted">controls, rules, line-ups and options back to how they came; your schemes{hasUsageStats() ? ' and your usage statistics choice' : ''} stay</div>
            </label>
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
          </div>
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
  if (!n) return 'no music: every track is unticked';
  const which = n === ROUND_TRACKS.length ? 'all the tracks' : n === 1 ? '1 track' : `${n} tracks`;
  return shuffle ? `${which}, in random order` : `each arena its own (${which})`;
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
      <div class="small muted">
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
