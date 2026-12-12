// Boom Buds' choice of the music during rounds (Options > Sound > Round music): which of the arenas' tracks play,
// each arena its own (the original's way; an arena whose track is unticked plays a random ticked one) or any ticked
// one at random. 1997 mode plays the original's: each arena its own track.

import type { Settings } from './settings.ts';
import { mode1997 } from './modes.ts';
import { TOY_BOX, TOY_BOX_TRACK } from '../game/levels.ts';

/** the arenas' tracks (SOUNDLST 1100 + arena; the Sewers' arena 10 plays 1110 too) */
export const ROUND_TRACKS = [1100, 1101, 1102, 1103, 1104, 1105, 1106, 1107, 1108, 1109, 1110];

/** The tracks that may play during rounds (settings.roundTracks, all by default). */
export function tickedTracks(st: Settings): number[] {
  return Array.isArray(st.roundTracks) ? ROUND_TRACKS.filter((t) => st.roundTracks.includes(t)) : ROUND_TRACKS;
}

/**
 * The track of a round on `level` (-1: none). `rand` is a presentation random source (never the simulation's), and
 * `has` tells which tracks the game data has.
 */
export function roundMusic(st: Settings, level: number, rand: () => number, has: (id: number) => boolean): number {
  const own = level === TOY_BOX ? TOY_BOX_TRACK : has(1100 + level) ? 1100 + level : 1120;
  if (st.disable_game_music) return -1;
  if (mode1997()) return own;
  const ticked = tickedTracks(st).filter(has);
  if (!ticked.length) return -1;
  if (!st.trackShuffle && ticked.includes(own)) return own;
  return ticked[rand() % ticked.length];
}
