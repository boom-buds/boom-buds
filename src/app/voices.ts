// Options > Sounds & Voices: which recordings the game plays for each event. The CD has 2,027 sound files and the
// game's list (SOUNDLST.RES) names 971 of them; most of the others are the voice actors' other takes of the lines
// the game uses, and the rest lines that were never used at all (tools/extract.ts, step voices).
//
// Each event is a SOUNDLST series or group. A recording plays in an event when it is ticked: by default the
// original's recordings are, and with the Extended set the other takes of the same lines too (the default; 1997
// mode plays the original's set only). Ticks changed by hand are kept on top of the set (settings.soundTicks).

import type { Settings } from './settings.ts';

export interface SoundEvent {
  /** the SOUNDLST id the game plays it by (a group's first id) */
  base: number;
  /** the last id of the event's range (its takes may go anywhere from base to last) */
  last: number;
  name: string;
  /** a voice (the Voices off set leaves these silent) */
  voice: boolean;
  /** a series the game culls to a few recordings at start-up and every 30 minutes (src/engine/audio.ts CULL_SERIES) */
  series: boolean;
}

const ev = (base: number, last: number, name: string, voice = true, series = true): SoundEvent => ({ base, last, name, voice, series });

export const SOUND_EVENTS: SoundEvent[] = [
  ev(700, 999, 'Taunt after a death'),
  ev(400, 499, 'Power-up collected'),
  ev(1400, 1699, 'Awesome (every 5th power-up from the 7th)'),
  ev(1200, 1299, 'Dropping the last bomb'),
  ev(2300, 2599, 'Disease caught'),
  ev(3000, 3049, 'Disease: Molasses'),
  ev(3050, 3099, 'Disease: Crack'),
  ev(3100, 3149, 'Disease: Constipation'),
  ev(3150, 3199, 'Disease: Poops'),
  ev(3200, 3249, 'Disease: Short flame'),
  ev(3250, 3299, 'Disease: Crack poops'),
  ev(3300, 3349, 'Disease: Short fuze'),
  ev(3350, 3399, 'Disease: Swap'),
  ev(3400, 3449, 'Disease: Reversed controls'),
  ev(2700, 2799, 'Hurry'),
  ev(1700, 1799, 'Round drawn', true, false),
  ev(2000, 2099, 'Match won', true, false),
  ev(2600, 2699, 'Leaving the game', true, false),
  ev(200, 299, 'Explosion', false),
  ev(100, 109, 'Bomb dropped', false, false),
  ev(120, 129, 'Bomb kicked', false, false),
  ev(130, 134, 'Sliding bomb stops', false, false),
  ev(135, 139, 'Jelly bomb bounces', false, false),
  ev(150, 159, 'Punch', false, false),
  ev(160, 169, 'Thrown bomb lands', false, false),
  ev(170, 179, 'Bomb grabbed', false, false),
  ev(550, 559, 'Bomb forced out (Poops)', false, false),
  ev(1330, 1339, 'Warp hole', false, false),
];

export interface ExtraSound {
  file: string;
  samples: number;
  /** another take of a line this event plays (SoundEvent.base) */
  event?: number;
}

/** 0 the original's recordings, 1 Extended (their other takes too, the default), 2 voices off */
export const SOUND_SETS = ['Original set', 'Extended: the other takes too', 'Voices off'];

/** Whether `name` plays in event `e`; `original`: the game's own list plays it there. */
export function ticked(st: Settings, e: SoundEvent, name: string, original: boolean, classic: boolean): boolean {
  if (classic) return original;
  const own = st.soundTicks?.[`${e.base}:${name}`];
  if (own !== undefined) return !!own;
  if (st.soundSet === 2 && e.voice) return false;
  return original || st.soundSet !== 0;
}

/**
 * The game's sound list with the ticks applied: each event's recordings, the ticked ones only, from its first id on
 * (a group is the run of ids from its base; a culled series is compacted anyway). Ids outside the events are kept.
 */
export function applyTicks(
  full: Record<number, string>,
  extras: Record<string, ExtraSound>,
  st: Settings,
  classic: boolean,
): Record<number, string> {
  const out: Record<number, string> = { ...full };
  for (const e of SOUND_EVENTS) {
    const names: string[] = [];
    if (e.series) {
      for (let id = e.base; id <= e.last; id++) if (full[id]) names.push(full[id]);
    } else {
      for (let id = e.base; id <= e.last && full[id]; id++) names.push(full[id]);
    }
    const list = names.filter((n) => ticked(st, e, n, true, classic));
    for (const [n, x] of Object.entries(extras)) if (x.event === e.base && ticked(st, e, n, false, classic)) list.push(n);
    for (let id = e.base; id <= e.last; id++) {
      if (e.series || names.includes(full[id] ?? '')) delete out[id];
    }
    list.slice(0, e.last - e.base + 1).forEach((n, i) => (out[e.base + i] = n));
  }
  return out;
}
