// Boom Buds' own sound effects (things the 1997 game has no sound for), made from formulas with ffmpeg so anyone can
// make them again: public/data/audio/boombuds/<name>.ogg, Opus like the original's (tools/extract.ts). The game
// knows them by the ids in src/engine/audio.ts OWN_SOUNDS.
//
//   node tools/brand/sounds.ts
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';

const DIR = 'public/data/audio/boombuds';
/** name -> [seconds, ffmpeg aevalsrc expression of t] */
const SOUNDS: Record<string, [number, string]> = {
  // the Toy Box's wind-up car being wound: a ratchet's clicks, 13 a second, each a short burst of noise and a tick
  toywind: [1.2, '(random(0)*2-1)*exp(-mod(t,0.075)*260)*0.55+sin(2*PI*2300*t)*exp(-mod(t,0.075)*420)*0.35'],
  // the car crashing: a spring's boing, wobbling and dying away
  toycrash: [0.7, 'sin(2*PI*190*t+5*sin(2*PI*13*t))*exp(-t*5)*0.8+(random(0)*2-1)*exp(-t*40)*0.5'],
  // a bomber bumped by the car: a light knock
  toybump: [0.25, 'sin(2*PI*(420-600*t)*t)*exp(-t*18)*0.9+(random(0)*2-1)*exp(-t*60)*0.4'],
};

mkdirSync(DIR, { recursive: true });
for (const [name, [secs, expr]] of Object.entries(SOUNDS)) {
  const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `aevalsrc=${expr.replace(/,/g, '\\,')}:s=22050:d=${secs}`,
    '-ac', '2', '-c:a', 'libopus', '-b:a', '64k', '-vbr', 'on', '-application', 'audio', `${DIR}/${name}.ogg`], { stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`ffmpeg failed for ${name}`);
  console.log(`${DIR}/${name}.ogg: ${secs} s, ${Math.round(secs * 22050)} samples`);
}
