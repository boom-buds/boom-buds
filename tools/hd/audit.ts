// HD pipeline: the audit. Every HD cel and screen as it ships (cache/cels-tc, cache/screens-tc), measured for the
// original's blocks (grid.ts): the jobs over GRID_MAX are listed, worst first, to be drawn again; and the cels that
// registration dropped (the original smoothly enlarged, which is no remaster either); and the cels far further from
// the original than the rest of their sheet (STRAY: a figure the model turned round, a frame it redrew as another,
// which registration's own bound, made for every kind of sheet, lets through). Exits 1 if any.
//
//   node tools/hd/audit.ts
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SCALE as S, CACHE, jobs, manifest, screen } from './lib.ts';
import { readPng } from '../lib/png.ts';
import { gridScore, GRID_MAX, LINES } from './grid.ts';
import { flameFrames, hdBox } from './flames.ts';

const m = manifest();
const FLAMES = flameFrames(m);
const report: Record<string, { cels: { frame: number; kept: boolean; from?: string; diff: number; tol?: number }[] }> = JSON.parse(readFileSync(join(CACHE, 'qa', 'report.json'), 'utf8'));
const bad: string[] = [];
/** a cel strays when its colour difference from the original (register.ts diff) is over twice its sheet's median and
 *  20 over it: in the robot's idle sheet, two figures seen from behind where the original faces front were 51 and 52,
 *  the other 25 frames 16 to 20. Only in the robot's sheets, the frames of one figure: an arena's tiles are too unlike
 *  each other (a block and its blast) for their median to mean anything; nor a cel of specks (register.ts tol), whose
 *  colours, a speck here or there, differ more than a figure's whoever draws them. */
const STRAY = (d: number, median: number) => d > 2 * median && d > median + 20;
for (const j of jobs()) {
  let worst = 0, over = 0, n = 0;
  // (line drawings, on the grid by design: grid.ts LINES)
  if (j.kind === 'sheet' && !LINES.has(j.id)) {
    for (const c of j.cels) {
      const f = join(CACHE, 'cels-tc', `${c.frame}.bin`);
      // (flat bands, taken from the original on purpose: register.ts FLAT)
      if (!existsSync(f) || report[j.id]?.cels.find((r) => r.frame === c.frame)?.from === 'flat') continue;
      const d = readFileSync(f);
      const { w, h } = hdBox(m, c.frame, FLAMES);
      // (the true-colour cel: alpha in 7 bits, the player's flag in the 8th)
      const rgba = new Uint8Array(d.length);
      for (let o = 0; o < d.length / 4; o++) rgba.set([d[o * 4], d[o * 4 + 1], d[o * 4 + 2], Math.round(((d[o * 4 + 3] & 127) * 255) / 127)], o * 4);
      // (to two places, as register.ts reports and judges it)
      const g = Math.round(gridScore(rgba, w * S, h * S) * 100) / 100;
      worst = Math.max(worst, g);
      if (g > GRID_MAX) over++;
      n++;
    }
  } else {
    const f = join(CACHE, 'screens-tc', `${j.screen}.png`);
    if (!existsSync(f)) continue;
    const p = readPng(readFileSync(f));
    // (a field's score box left out: its straight edge lies on the grid)
    const sc = j.subject === 'field' ? screen(j.screen!) : undefined;
    if (sc) for (let o = 0; o < p.w * p.h; o++) if (!sc.px[(((o / p.w) | 0) / S | 0) * sc.w + (((o % p.w) / S) | 0)]) p.rgba[o * 4 + 3] = 0;
    worst = gridScore(p.rgba, p.w, p.h);
    over = worst > GRID_MAX ? 1 : 0;
    n = 1;
  }
  const cels = report[j.id]?.cels ?? [];
  const dropped = cels.filter((c) => !c.kept).length;
  const judged = cels.filter((c) => c.kept && c.from !== 'flat' && c.tol === undefined);
  const diffs = judged.map((c) => c.diff).sort((a, b) => a - b);
  const median = diffs[diffs.length >> 1] ?? 0;
  const strays = !j.id.startsWith('bomber') ? [] : judged.filter((c) => STRAY(c.diff, median)).map((c) => c.frame);
  if (over || dropped || strays.length) bad.push(`${j.id}: ${over}/${n} over ${GRID_MAX} (worst ${worst.toFixed(2)}), ${dropped} dropped${strays.length ? `, strays from the original (frames ${strays.join(' ')})` : ''}`);
}
console.log(bad.length ? bad.join('\n') : 'every cel and screen drawn anew');
process.exit(bad.length ? 1 : 0);
