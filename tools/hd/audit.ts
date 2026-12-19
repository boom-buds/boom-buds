// HD pipeline: the audit. Every HD cel and screen as it ships (cache/cels-tc, cache/screens-tc), measured for the
// original's blocks (grid.ts): the jobs over GRID_MAX are listed, worst first, to be drawn again; and the cels that
// registration dropped (the original smoothly enlarged, which is no remaster either). Exits 1 if any.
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
const report: Record<string, { cels: { frame: number; kept: boolean; from?: string }[] }> = JSON.parse(readFileSync(join(CACHE, 'qa', 'report.json'), 'utf8'));
const bad: string[] = [];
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
  const dropped = (report[j.id]?.cels ?? []).filter((c) => !c.kept).length;
  if (over || dropped) bad.push(`${j.id}: ${over}/${n} over ${GRID_MAX} (worst ${worst.toFixed(2)}), ${dropped} dropped`);
}
console.log(bad.length ? bad.join('\n') : 'every cel and screen drawn anew');
process.exit(bad.length ? 1 : 0);
