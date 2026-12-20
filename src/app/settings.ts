// Persistent options: the original options.ini fields plus the web version's own.

import { addMissingBuiltins, defaultControlPrefs, type ControlPrefs } from './controls.ts';
import { roomForHd } from './hdColours.ts';

export interface KeyDefs {
  /** keydef[set][action] = DIK scancode; actions: up, right, down, left, action1, action2 (+4 unused) */
  sets: number[][];
}

export interface Settings {
  /** the arena: 0-10, or random: -1 any (the original's choice), -2 an arena with something special, -3 one of levelList */
  levelno: number;
  num_to_win_match: number;
  enclosement_depth: number;
  conveyor_speed: number;
  team_play: number;
  random_start: number;
  stomped_bombs_detonate: number;
  win_by_kills: number;
  goldman: number;
  schemefilename: string;
  playtime: number; // seconds: 60, 90, 120, 150, 180, 240, 300, 600 or 1001 (= infinite)
  assign_keyboards: number;
  diseases_destroyable: number;
  lost_net_revert_ai: number;
  disable_game_music: number;
  nodename: string;
  modemport: number;
  modembaud: number;
  modemirq: number;
  modemdial: string;
  netprotocol: number;
  smallmemory: number;
  /** options.ini keydefs, kept as stored: the original menus now use the keyboard sets right and left as KEY 0
   * and KEY 1 (src/app/controls.ts classicLayouts) */
  keydefs: KeyDefs;
  /** web additions */
  sfxVolume: number;
  musicVolume: number;
  integerScale: number;
  aiLevel: number;
  /** the on-screen controls (src/engine/touch.ts): 0 keys on large screens (tablets) and fixed buttons on phones,
   * 1 fixed buttons, 2 drag anywhere (in rounds), 3 keys */
  touchLayout: number;
  /** control sets (src/app/controls.ts) */
  controls: ControlPrefs;
  /** 1997 ways (src/app/modes.ts): the original menus instead of the modern ones */
  classicMenus: number;
  /** 1997 ways: no mouse cursor in the original menus (except in dialogs), and clicks ignored there */
  classicMouse: number;
  /** 1997 ways: the original's minimum waits before the screens between rounds can be left */
  classicWaits: number;
  /** 1997 ways: the original's control delay on ice (the Hockey Rink) */
  classicIce: number;
  /** 1997 ways: the CD's intro movie when the original menus start (src/app/intro.ts) */
  introMovie: number;
  /** rounds run four times as fast once only computer players are left */
  fastForward: number;
  /** Options > Sounds & Voices (src/app/voices.ts): 0 the original's recordings, 1 their other takes too, 2 voices off */
  soundSet: number;
  /** ticks changed by hand on top of the set: "<event>:<NAME>" -> 1 plays, 0 does not */
  soundTicks: Record<string, number>;
  /** Revenge Carts (src/game/sim/carts.ts): 0 off, 1 throw bombs, 2 throw & return; a match rule, the host's in network games */
  revengeCarts: number;
  /** a bomb laid during a Poops disease is drawn as a poop (not in 1997 mode) */
  poopBombs: number;
  /** controllers that can vibrate do when something happens to their player's bomber (src/app/rumble.ts) */
  rumble: number;
  /** the HD artwork (tools/hd/, src/engine/gfx.ts setHd); not in 1997 mode */
  hd: number;
  /** its colours (src/app/hdColours.ts): 0 as the device suits, 1 true colour, 2 the game's 256 colours */
  hdColours: number;
  /** 1 once `hd` has been set as the device suits (src/app/hdColours.ts roomForHd): on by default from 1.0.36, for
   *  settings stored before too; from then on as the player leaves it */
  hdDefault: number;
  /** the arenas' tracks that may play during rounds (SOUNDLST ids, src/app/music.ts) */
  roundTracks: number[];
  /** 1: rounds play any ticked track at random; 0: each arena its own (a random ticked one when its own is not) */
  trackShuffle: number;
  /** show the frame rate and the delay from a press to a drawn frame (src/app/diag.ts) */
  diagnostics: number;
  /** the last Local Game players' chosen colours and teams (by player, then by computer player; -1: none) */
  localLooks: { players: Look[]; bots: Look[] };
  /** the last Local Game line-up: control set of each human player, skill of each computer player */
  localPlayers: string[];
  localBots: number[];
  /** network games: list this machine's games on the local network */
  lanVisible: number;
  /** the arenas a match picks from with levelno -3, and the name of that list ('' when not saved) */
  levelList: number[];
  levelListName: string;
  /** arena lists saved in the modern menus (src/menu/rules.tsx) */
  arenaLists: ArenaList[];
  /** the stored line-up was looked at since the original's computer player became the default */
  botsOriginal: number;
}

/** A named list of arenas: a match on it plays them in random order. */
export interface ArenaList {
  name: string;
  levels: number[];
}

/** Arena numbers 0-11 (11: Boom Buds' Toy Box), each once. */
export function cleanLevels(v: unknown): number[] {
  if (!Array.isArray(v)) return [];
  return [...new Set(v.filter((x): x is number => Number.isInteger(x) && x >= 0 && x <= 11))].sort((a, b) => a - b);
}

/** A player's chosen colour (0-9, the bomber of that slot) and team (0 white, 1 red); -1 when not chosen. */
export interface Look {
  color: number;
  team: number;
}

export const DEFAULT_KEYDEFS: number[][] = [
  [0xc8, 0xcd, 0xd0, 0xcb, 0x39, 0x1c, 0, 0, 0, 0], // cursor keys, space, enter (manual defaults)
  [0x13, 0x22, 0x21, 0x20, 0x1f, 0x1e, 0, 0, 0, 0], // R G F D, S A
];

export function defaultSettings(): Settings {
  return {
    levelno: -1,
    num_to_win_match: 2,
    enclosement_depth: 1,
    conveyor_speed: 1,
    team_play: 0,
    random_start: 1,
    stomped_bombs_detonate: 1,
    win_by_kills: 0,
    goldman: 0,
    schemefilename: 'BASIC.SCH',
    playtime: 150,
    assign_keyboards: 1,
    diseases_destroyable: 1,
    lost_net_revert_ai: 0,
    disable_game_music: 0,
    nodename: '',
    modemport: 2,
    modembaud: 19200,
    modemirq: 3,
    modemdial: '555-1212',
    netprotocol: 4, // Internet (Boom Buds' addition to the original list)
    smallmemory: 0,
    keydefs: { sets: DEFAULT_KEYDEFS.map((s) => [...s]) },
    sfxVolume: 0.8,
    musicVolume: 0.6,
    integerScale: 0,
    aiLevel: 0,
    touchLayout: 0,
    controls: defaultControlPrefs(),
    classicMenus: 0,
    classicMouse: 0,
    classicWaits: 0,
    classicIce: 0,
    introMovie: 1,
    fastForward: 1,
    roundTracks: [1100, 1101, 1102, 1103, 1104, 1105, 1106, 1107, 1108, 1109, 1110],
    trackShuffle: 0,
    soundSet: 1,
    poopBombs: 0,
    rumble: 1,
    hd: 0,
    hdColours: 0,
    hdDefault: 0,
    revengeCarts: 0,
    soundTicks: {},
    diagnostics: 0,
    localLooks: { players: [], bots: [] },
    localPlayers: [],
    localBots: [0],
    lanVisible: 1,
    levelList: [],
    levelListName: '',
    arenaLists: [],
    botsOriginal: 1,
  };
}

const KEY = 'boombuds.settings.v1';

export function loadSettings(): Settings {
  const s = defaultSettings();
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const saved = JSON.parse(raw);
      // Revenge Carts was called Bad Bomber before 1.0.16
      if (saved && saved.badBomber !== undefined && saved.revengeCarts === undefined) saved.revengeCarts = saved.badBomber;
      if (saved) delete saved.badBomber;
      Object.assign(s, saved);
    }
    // options_load_ini clamps
    // (Boom Buds: -2 and -3 are its random choices among special arenas and among a list)
    if (s.levelno < -3) s.levelno = -1;
    if (s.levelno > 11) s.levelno = 11;
    s.levelList = cleanLevels(s.levelList);
    s.levelListName = typeof s.levelListName === 'string' ? s.levelListName.slice(0, 24) : '';
    if (s.levelno === -3 && !s.levelList.length) s.levelno = -1;
    s.arenaLists = Array.isArray(s.arenaLists)
      ? s.arenaLists.flatMap((l) => (l && typeof l.name === 'string' && cleanLevels(l.levels).length ? [{ name: l.name.slice(0, 24), levels: cleanLevels(l.levels) }] : []))
      : [];
    if (s.num_to_win_match < 1) s.num_to_win_match = 1;
    if (s.enclosement_depth < 0 || s.enclosement_depth > 3) s.enclosement_depth = 1;
    if (s.conveyor_speed < 0 || s.conveyor_speed > 2) s.conveyor_speed = 1;
    if (s.playtime < 60) s.playtime = 60;
    if (s.playtime > 600 && s.playtime !== 1001) s.playtime = 600;
    if (s.team_play) s.win_by_kills = 0;
    // built-in control sets come back if a stored list lost them (or was stored before they existed)
    if (!s.controls || !Array.isArray(s.controls.sets)) s.controls = defaultControlPrefs();
    addMissingBuiltins(s.controls);
    if (![0, 1, 2].includes(s.soundSet)) s.soundSet = 1;
    if (!s.soundTicks || typeof s.soundTicks !== 'object' || Array.isArray(s.soundTicks)) s.soundTicks = {};
    if (!Array.isArray(s.roundTracks)) s.roundTracks = defaultSettings().roundTracks;
    s.roundTracks = s.roundTracks.filter((t) => Number.isInteger(t) && t >= 1100 && t <= 1110);
    if (!Array.isArray(s.localPlayers)) s.localPlayers = [];
    s.localPlayers = s.localPlayers.filter((id) => typeof id === 'string');
    if (!Array.isArray(s.localBots)) s.localBots = [0];
    s.localBots = s.localBots.map((v) => (Number.isInteger(v) ? Math.max(0, Math.min(5, v)) : 0));
    // the original's computer player became the default (2026-10): a line-up left as it came gets it too
    if (!s.botsOriginal) {
      if (s.localBots.length === 1 && s.localBots[0] === 3) s.localBots = [0];
      s.botsOriginal = 1;
    }
    // the HD artwork on by default where the device has room for it (before 1.0.36, off by default)
    if (!s.hdDefault) {
      if (!s.hd) s.hd = roomForHd() ? 1 : 0;
      s.hdDefault = 1;
    }
    if (!s.localLooks || !Array.isArray(s.localLooks.players) || !Array.isArray(s.localLooks.bots)) s.localLooks = { players: [], bots: [] };
  } catch {
    /* storage unavailable */
  }
  return s;
}

/** Forget the stored settings (the page should reload): everything is back to its defaults. */
export function resetSettings(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* storage unavailable */
  }
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable */
  }
}
