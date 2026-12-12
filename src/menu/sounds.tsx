// Options > Sounds & Voices: every recording of the CD, the 971 the game plays and the 1,056 it never used, by
// event. A tick says whether a recording plays in its event (src/app/voices.ts); ▶ plays it here.

import type { JSX } from 'preact';
import { useState } from 'preact/hooks';
import { useMenu } from './ctx.ts';
import { Modal, Stepper } from './ui.tsx';
import { SOUND_EVENTS, SOUND_SETS, ticked, type SoundEvent } from '../app/voices.ts';

interface Take {
  name: string;
  /** seconds */
  len: number;
  /** in the game's own list */
  original: boolean;
}

export function SoundsVoices(props: { onClose: () => void }): JSX.Element {
  const { g, save } = useMenu();
  const st = g.settings;
  const audio = g.app.audio;
  const [open, setOpen] = useState<SoundEvent | 'unused' | null>(null);
  const [, redraw] = useState(0);
  const seconds = (name: string) => (audio.manifest[name]?.samples ?? 0) / 22050;
  const takesOf = (e: SoundEvent): Take[] => {
    const out: Take[] = [];
    const seen = new Set<string>();
    for (let id = e.base; id <= e.last; id++) {
      const n = audio.originalList[id];
      if (!n || seen.has(n) || (!e.series && id > e.base && !audio.originalList[id - 1])) continue;
      seen.add(n);
      out.push({ name: n, len: seconds(n), original: true });
    }
    for (const [n, x] of Object.entries(audio.extras)) if (x.event === e.base) out.push({ name: n, len: seconds(n), original: false });
    return out;
  };
  const apply = () => {
    save();
    g.app.applySounds();
    redraw((x) => x + 1);
  };
  const setTick = (e: SoundEvent, t: Take, on: boolean) => {
    st.soundTicks = { ...st.soundTicks, [`${e.base}:${t.name}`]: on ? 1 : 0 };
    apply();
  };
  const row = (t: Take, e: SoundEvent | null) => {
    const on = e ? ticked(st, e, t.name, t.original, false) : false;
    return (
      <div class="setting take" key={t.name}>
        <button class="btn small ghost" aria-label={`Listen to ${t.name}`} onClick={() => audio.preview(t.name)}>
          ▶
        </button>
        <label>
          {t.name.toLowerCase()}
          <span class="small muted">
            {' '}
            {t.len.toFixed(1)} s{t.original ? '' : e ? ' · another take' : ''}
          </span>
        </label>
        {e && (
          <button class={`toggle ${on ? 'on' : ''}`} role="switch" aria-checked={on} aria-label={t.name} onClick={() => setTick(e, t, !on)} />
        )}
      </div>
    );
  };
  if (open === 'unused') {
    const list = Object.entries(audio.extras)
      .filter(([, x]) => x.event === undefined)
      .map(([n]) => ({ name: n, len: seconds(n), original: false }))
      .sort((a, b) => a.name.localeCompare(b.name));
    return (
      <Modal title="Lines the game never used" onClose={() => setOpen(null)} wide>
        <div class="small muted">
          Recorded for the game but never in its list: lines left out, sound effects, and lines with words the game kept out. They are
          here to be heard only.
        </div>
        <div class="track-list">{list.map((t) => row(t, null))}</div>
      </Modal>
    );
  }
  if (open) {
    const e = open;
    const takes = takesOf(e);
    return (
      <Modal title={e.name} onClose={() => setOpen(null)} wide>
        <div class="small muted">
          A ticked recording can play when this happens{e.series ? ' (the game picks a few of them at random for each half hour of play)' : ''}.
        </div>
        <div class="track-list">{takes.map((t) => row(t, e))}</div>
      </Modal>
    );
  }
  const unused = Object.values(audio.extras).filter((x) => x.event === undefined).length;
  return (
    <Modal title="Sounds & Voices" onClose={props.onClose} wide>
      <Stepper
        label="Set"
        value={st.soundSet}
        options={SOUND_SETS.map((label, value) => ({ value, label }))}
        onChange={(v) => {
          st.soundSet = v;
          st.soundTicks = {};
          apply();
        }}
      />
      <div class="small muted">
        The CD has 2,027 recordings and the game plays 971 of them. Most of the others are the actors' other takes of the same lines: the
        Extended set plays those too. Your own ticks stay on top of the set; choosing a set again clears them. 1997 mode always plays the
        original set.
      </div>
      <div class="track-list">
        {SOUND_EVENTS.map((e) => {
          const takes = takesOf(e);
          const on = takes.filter((t) => ticked(st, e, t.name, t.original, false)).length;
          return (
            <div class="setting" key={e.base}>
              <label>
                {e.name}
                <span class="small muted">
                  {' '}
                  {on} of {takes.length}
                </span>
              </label>
              <button class="btn small" onClick={() => setOpen(e)}>
                Open
              </button>
            </div>
          );
        })}
        <div class="setting">
          <label>
            Lines the game never used
            <span class="small muted"> {unused}</span>
          </label>
          <button class="btn small" onClick={() => setOpen('unused')}>
            Open
          </button>
        </div>
      </div>
    </Modal>
  );
}
