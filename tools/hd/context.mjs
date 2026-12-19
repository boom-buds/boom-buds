// HD pipeline: the screenshots of the game given to the model beside some reference sheets (prompts.ts CONTEXT), so
// that it knows what the sprites are: a demo round on each arena, with the HD artwork on in true colour, three and a half seconds
// in (before any block is blown up), shrunk to 1024 x 768. The game has to be served (npm run dev) with the HD artwork built.
//
//   node tools/hd/context.mjs <base url, e.g. http://localhost:5173> [arena...]   -> tools/hd/cache/context/arena<n>.png
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const [base, ...arenas] = process.argv.slice(2);
if (!base) throw new Error('usage: node tools/hd/context.mjs <base url> [arena...]');
const out = 'tools/hd/cache/context';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
for (const level of arenas.length ? arenas : ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10']) {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1440 }, deviceScaleFactor: 1 });
  await page.addInitScript(() => {
    const s = JSON.parse(localStorage.getItem('boombuds.settings.v1') || '{}');
    Object.assign(s, { hd: 1, hdColours: 1, introMovie: 0 });
    localStorage.setItem('boombuds.settings.v1', JSON.stringify(s));
  });
  await page.goto(`${base}/?bench=4&level=${level}`);
  await page.waitForTimeout(3500);
  const tmp = join(out, `arena${level}-full.png`);
  await page.screenshot({ path: tmp });
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', tmp, '-vf', 'scale=1024:768:flags=lanczos', join(out, `arena${level}.png`)]);
  rmSync(tmp);
  console.log(`arena ${level}`);
  await page.close();
}
await browser.close();
