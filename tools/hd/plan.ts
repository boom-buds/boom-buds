// HD pipeline, step 1: the jobs. Every original sprite the game draws in a round, grouped by subject (the bomber, its
// bombs and flames, each arena's tiles, the power-ups, the extras...), is laid out on reference sheets with gutters
// between the frames, each frame cut to its opaque part; the frames of one animation stay together and in order, so
// that the model sees and keeps them as a sequence. Each arena's field (its background) is one job. Writes tools/hd/cache/jobs.json and, for each job, its reference
// picture at the HD size (the 1x sheet enlarged 3x with xBR, so the model starts from smooth shapes, not blocks):
// tools/hd/cache/ref/<job>.png.
//
//   node tools/hd/plan.ts [--only <job id prefix, or ids with commas>]
// --only: the references of those jobs only (jobs.json is written whole all the same)
import { writeFileSync, existsSync, unlinkSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { SCALE, CACHE, ensureDir, manifest, frame, toRgba, gamePalette, screen, type Job, type Cel } from './lib.ts';
import { writeRgbaPng } from '../lib/png.ts';
import { softRef, fillGaps, FIRE, FIRE_BLUR, INNER, EDGE } from './soft.ts';
import { DUST, dustOf } from './dust.ts';
import { GRADIENTS, deband } from './deband.ts';
import { fringed, isFringe, unfringe } from './fringe.ts';
import { flameGuide } from './flames.ts';

const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : undefined;
const onlyIds = only?.includes(',') ? new Set(only.split(',')) : undefined;
const wanted = (id: string) => !only || (onlyIds ? onlyIds.has(id) : id.startsWith(only));

const m = manifest();
const pal = gamePalette();

/** The model's square picture is 1024 x 1024: a sheet at 1x is a third of that. */
const SHEET = Math.floor(1024 / SCALE);
/** gutter between cels, at 1x */
const GAP = 5;
const KEY: [number, number, number] = [255, 0, 255];

/** subject -> the sequences it covers (a sequence name, or a prefix ending in '*') */
const GROUPS: [string, string[]][] = [
  ['bomber-move', ['stand *', 'walk *', 'standbomb *', 'walkbomb *', 'spin']],
  ['bomber-action', ['kick *', 'punch *', 'pickup *']],
  ['bomber-idle', ['idle *']],
  ['bomber-death', ['die *']],
  ['bomber-head', ['cornerhead *']],
  ['bombs', ['bomb *']],
  ['flames', ['flame center *', 'flame mid*', 'flame tip*']],
  // (Boom Buds' Angel tile, lib.ts manifest: a sheet of its own, so that the power-ups' sheet stays as it was drawn)
  ['powerup-angel', ['power angel']],
  ['powerups', ['power *']],
  ['extras', ['extra *']],
  ['aliens', ['ghost *', 'rover *', 'kface *']],
  ['effects', ['hurry', 'ring', 'goldman', 'teamring0', 'teamring1']],
  ['hud', ['numeric font', 'infinity', 'xxx']],
  ...Array.from({ length: 11 }, (_, n): [string, string[]] => [`arena${n}-tiles`, [`tile ${n} *`, `flame brick ${n}`]]),
  ['arena-1-tiles', ['tile -1 *']],
  // (the original menus' blinking cursor, which Options can bring back)
  ['cursor', ['cursor1']],
];

function matches(name: string, pats: string[]): boolean {
  return pats.some((p) => (p.endsWith('*') ? name.startsWith(p.slice(0, -1)) : name === p));
}

/** The opaque bounds of a frame (x, y, w, h); null when it is empty. */
function opaque(f: { w: number; h: number; px: Uint8Array }): [number, number, number, number] | null {
  let x0 = f.w, y0 = f.h, x1 = -1, y1 = -1;
  for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) if (f.px[y * f.w + x]) {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return x1 < 0 ? null : [x0, y0, x1 - x0 + 1, y1 - y0 + 1];
}

const jobs: Job[] = [];
const taken = new Set<number>();
for (const [subject, pats] of GROUPS) {
  const ids: number[] = [];
  for (const [name, states] of Object.entries(m.seqs)) {
    if (!matches(name, pats)) continue;
    for (const st of states) for (const [f] of st) if (!taken.has(f) && f < m.frames.length) { taken.add(f); ids.push(f); }
  }
  // shelf packing, in sequence order
  let cels: Cel[] = [];
  let x = GAP, y = GAP, row = 0, n = 0;
  const flush = () => {
    if (!cels.length) return;
    jobs.push({ id: `${subject}-${n++}`, kind: 'sheet', subject, w: SHEET, h: SHEET, aspect: '1:1', cels });
    cels = [];
    x = GAP;
    y = GAP;
    row = 0;
  };
  for (const id of ids) {
    const f = frame(m, id);
    const b = opaque(f);
    if (!b) continue;
    const [, , w, h] = b;
    if (w + 2 * GAP > SHEET || h + 2 * GAP > SHEET) { console.warn(`frame ${id} (${w}x${h}) too big for a sheet`); continue; }
    if (x + w + GAP > SHEET) { x = GAP; y += row + GAP; row = 0; }
    if (y + h + GAP > SHEET) { flush(); }
    cels.push({ frame: id, crop: b, x, y });
    x += w + GAP;
    row = Math.max(row, h);
  }
  flush();
}

/** Screens: the arenas' fields (Boom Buds' Toy Box has its own HD source) and the pictures between rounds. */
const SCREENS = ['FIELD0', 'FIELD1', 'FIELD2', 'FIELD3', 'FIELD4', 'FIELD5', 'FIELD6', 'FIELD7', 'FIELD8', 'FIELD9', 'FIELD10'];
for (const s of SCREENS) {
  jobs.push({ id: `screen-${s}`, kind: 'screen', subject: 'field', screen: s, w: 640, h: 480, aspect: '4:3', cels: [{ frame: -1, crop: [0, 0, 640, 480], x: 0, y: 0 }] });
}
/** The pictures of the menus (the original menus' title and main menu, which Options can start with, and the
 *  backgrounds of their screens and of those the modern menus open: campaign, editor) and between rounds (results,
 *  a draw, the wheel, the winners). */
const PICTURES: [string, string][] = [
  ['TITLE', 'title'],
  ['MAINMENU', 'mainmenu'],
  ...[0, 1, 2, 3, 4, 5, 6].map((n): [string, string] => [`GLUE${n}`, 'backdrop']),
  ['RESULTS', 'results'],
  ['DRAW', 'draw'],
  ['ROULETTE', 'roulette'],
  ...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((n): [string, string] => [`VICTORY${n}`, 'victory']),
  ['TEAM0', 'victory'],
  ['TEAM1', 'victory'],
];
for (const [s, subject] of PICTURES) {
  jobs.push({ id: `screen-${s}`, kind: 'screen', subject, screen: s, w: 640, h: 480, aspect: '4:3', cels: [{ frame: -1, crop: [0, 0, 640, 480], x: 0, y: 0 }] });
}

ensureDir(join(CACHE, 'ref'));
// the same, its pixels only repeated (cache/ref-nn): the original as it is, for batch.ts --refs ref-nn
ensureDir(join(CACHE, 'ref-nn'));
// blurred over half an original pixel (cache/ref-blur, batch.ts --refs ref-blur): the model traces the original's
// dithered shading as facets, its grain as a maze; the flames, whose edges are all specks, over nearly two
ensureDir(join(CACHE, 'ref-blur'));
const blurOf = (j: Job) => (j.subject === 'flames' ? 5 : 1.6);
// and the reference batch.ts gives by default (cache/ref-soft, soft.ts): the colours blurred over more than an
// original pixel within the outline, the outline over half of one; a job with dust, its dust as grains (dust.ts); for
// the flames, the guide the model paints the fire from (flames.ts)
ensureDir(join(CACHE, 'ref-soft'));
const tmp = join(tmpdir(), `boombuds-hd-${process.pid}-p.png`);
for (const j of jobs) {
  if (!wanted(j.id)) continue;
  const out = join(CACHE, 'ref', `${j.id}.png`);
  const rgba = new Uint8Array(j.w * j.h * 4);
  // a job with dust: its dust pixels (dust.ts), drawn into ref-soft as grains
  const dust = DUST[j.id] ? new Uint8Array(j.w * j.h) : undefined;
  // an arena's tiles: their magenta fringe in their neighbours' colours (fringe.ts), or the model drew it as holes
  const bad = j.kind === 'sheet' && fringed(j.subject) ? new Uint8Array(j.w * j.h) : undefined;
  if (j.kind === 'sheet') {
    for (let i = 0; i < j.w * j.h; i++) rgba.set([...KEY, 255], i * 4);
    for (const c of j.cels) {
      const f = frame(m, c.frame);
      const [cx, cy, cw, ch] = c.crop;
      const d = dust && dustOf(f, DUST[j.id], pal);
      for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
        const v = f.px[(cy + y) * f.w + cx + x];
        if (v) rgba.set([pal[v * 3], pal[v * 3 + 1], pal[v * 3 + 2], 255], ((c.y + y) * j.w + c.x + x) * 4);
        if (v && bad && isFringe(v, pal)) bad[(c.y + y) * j.w + c.x + x] = 1;
        if (d) dust![(c.y + y) * j.w + c.x + x] = d[(cy + y) * f.w + cx + x];
      }
    }
    if (bad) unfringe(rgba, j.w, j.h, bad, (k) => rgba[k * 4] !== KEY[0] || rgba[k * 4 + 1] !== KEY[1] || rgba[k * 4 + 2] !== KEY[2]);
  } else {
    const sc = screen(j.screen!);
    const all = toRgba(sc.px, sc.pal, -1);
    const [cx, cy] = j.cels[0].crop;
    for (let y = 0; y < j.h; y++) rgba.set(all.subarray(((cy + y) * sc.w + cx) * 4, ((cy + y) * sc.w + cx + j.w) * 4), y * j.w * 4);
    // a heading striped in 256 colours: its gradient smoothed (deband.ts)
    if (GRADIENTS[j.id]) deband(rgba, j.w, j.h, GRADIENTS[j.id]);
  }
  writeRgbaPng(tmp, j.w, j.h, rgba);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', tmp, '-vf', `xbr=${SCALE}`, out]);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', tmp, '-vf', `scale=iw*${SCALE}:ih*${SCALE}:flags=neighbor`, join(CACHE, 'ref-nn', `${j.id}.png`)]);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', tmp, '-vf', `scale=iw*${SCALE}:ih*${SCALE}:flags=bicubic,gblur=sigma=${blurOf(j)}`, join(CACHE, 'ref-blur', `${j.id}.png`)]);
  if (j.subject === 'flames') writeRgbaPng(join(CACHE, 'ref-soft', `${j.id}.png`), j.w * SCALE, j.h * SCALE, flameGuide());
  else {
    const [inner, edge] = FIRE.has(j.id) ? FIRE_BLUR : [INNER, EDGE];
    writeRgbaPng(join(CACHE, 'ref-soft', `${j.id}.png`), j.w * SCALE, j.h * SCALE, softRef(FIRE.has(j.id) ? fillGaps(rgba, j.w, j.h, KEY) : rgba, j.w, j.h, j.kind === 'sheet' ? KEY : undefined, inner, edge, dust));
  }
}
if (existsSync(tmp)) unlinkSync(tmp);
writeFileSync(join(CACHE, 'jobs.json'), JSON.stringify(jobs, null, 1));
const sheets = jobs.filter((j) => j.kind === 'sheet');
console.log(`${jobs.length} jobs: ${sheets.length} sheets (${sheets.reduce((a, j) => a + j.cels.length, 0)} frames), ${jobs.length - sheets.length} screens`);
const by: Record<string, number> = {};
for (const j of sheets) by[j.subject] = (by[j.subject] ?? 0) + 1;
console.log(Object.entries(by).map(([k, v]) => `${k} ${v}`).join(', '));
