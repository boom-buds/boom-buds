// HD pipeline, step 2: ask the model (Antigravity, tools/dev/agy-image.mjs; with --api the paid Gemini API,
// tools/dev/gemini-image.mjs, GEMINI_API_KEY, 2K) for each job's HD picture, from its
// reference (tools/hd/plan.ts) and, for a subject that has one, its style anchor. Jobs already done are skipped, so
// it can be stopped and run again; a job that fails (the model's quota exhausted, say) is tried again later, waiting
// longer each time. Each answer is kept as it came, tools/hd/cache/gen/<job>.<n>.png, with a log line in
// tools/hd/cache/gen/log.jsonl (job, prompt, references, seconds, outcome).
//
//   node tools/hd/generate.ts [--only <job id prefix>] [--parallel 2] [--again <job id>,<job id>...] [--api]
import { spawn } from 'node:child_process';
import { existsSync, appendFileSync, copyFileSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CACHE, ensureDir, jobs } from './lib.ts';
import { promptFor } from './prompts.ts';
import { takes as takesIn } from './takes.ts';

const args = process.argv.slice(2);
const opt = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const only = opt('--only');
const parallel = Number(opt('--parallel') ?? 2);
const api = args.includes('--api');
const SCRIPT = api ? 'tools/dev/gemini-image.mjs' : 'tools/dev/agy-image.mjs';
const again = new Set((opt('--again') ?? '').split(',').filter(Boolean));
const GEN = ensureDir(join(CACHE, 'gen'));
const LOG = join(GEN, 'log.jsonl');

const takes = (id: string) => takesIn(GEN, id);

function run(out: string, aspect: string, prompt: string, refs: string[]): Promise<{ ok: boolean; text: string; secs: number; code: number | null }> {
  const t0 = Date.now();
  return new Promise((done) => {
    const child = spawn(process.execPath, [SCRIPT, out, aspect, prompt, ...refs], { windowsHide: true });
    let text = '';
    child.stdout.on('data', (d) => (text += d));
    child.stderr.on('data', (d) => (text += d));
    const timer = setTimeout(() => child.kill(), 12 * 60_000);
    child.on('exit', (code) => {
      clearTimeout(timer);
      done({ code, ok: code === 0 && existsSync(out), text: text.trim().split('\n').slice(-3).join(' | '), secs: Math.round((Date.now() - t0) / 1000) });
    });
  });
}

/** what is seen most first: the bomber walking, bombs and flames, power-ups, the arenas, then the rest */
const ORDER = ['bomber-move', 'bombs', 'flames', 'powerups', 'extras', 'arena', 'field', 'bomber-action', 'bomber-death', 'bomber-idle', 'effects', 'aliens', 'bomber-head'];
const rank = (s: string) => {
  const i = ORDER.findIndex((o) => s.startsWith(o));
  return i < 0 ? ORDER.length : i;
};
const all = jobs()
  .filter((j) => (!only || j.id.startsWith(only)) && (again.has(j.id) || !takes(j.id).length))
  .sort((a, b) => rank(a.subject) - rank(b.subject));
console.log(`${all.length} jobs to do, with ${api ? 'the Gemini API' : 'Antigravity'}`);
let next = 0;
let wait = 0;
/** The take copied into the cache, tried again for a while if the file is held (Dropbox syncing). */
async function keep(from: string, to: string): Promise<void> {
  for (let i = 0; ; i++) {
    try {
      copyFileSync(from, to);
      unlinkSync(from);
      return;
    } catch (e) {
      if (i >= 20) throw e;
      await new Promise((d) => setTimeout(d, 3000));
    }
  }
}

async function worker(): Promise<void> {
  for (;;) {
    const j = all[next++];
    if (!j) return;
    const ref = join(CACHE, 'ref', `${j.id}.png`);
    const anchor = join(CACHE, `anchor-${j.subject.startsWith('bomber') ? 'bomber' : j.subject}.png`);
    const refs = [ref, ...(existsSync(anchor) ? [anchor] : [])];
    const prompt = promptFor(j.subject) + (refs.length > 1 ? ' The second picture shows the same subject already remastered: match its style, materials and lighting exactly, but take every shape, pose and position from the first picture only.' : '');
    for (let attempt = 1; ; attempt++) {
      const n = takes(j.id).length;
      const tmp = join(tmpdir(), `boombuds-hd-${j.id}.png`); // out of Dropbox, which may hold a new file a while
      const r = await run(tmp, j.aspect, prompt, refs);
      appendFileSync(LOG, JSON.stringify({ job: j.id, by: api ? 'api' : 'agy', attempt, at: new Date().toISOString(), secs: r.secs, ok: r.ok, refs, prompt, out: r.text }) + '\n');
      if (r.ok) {
        await keep(tmp, join(GEN, `${j.id}.${n}.png`));
        console.log(`${j.id}: done (${r.secs} s)`);
        wait = 0;
        break;
      }
      if (r.code === 2) {
        console.log(r.text); // not set up (no API key): no use trying again
        process.exit(1);
      }
      // the quota: wait until it says it resets; a passing failure: longer and longer (up to 20 minutes)
      const reset = /resets?\s+(?:in|after)\s*~?\s*(?:(\d+)\s*h)?\s*(?:(\d+)\s*m)?\s*(?:(\d+)\s*s)?/i.exec(r.text);
      if (reset && (reset[1] || reset[2] || reset[3])) wait = (Number(reset[1] ?? 0) * 3600 + Number(reset[2] ?? 0) * 60 + Number(reset[3] ?? 0)) + 30;
      else wait = Math.min(1200, Math.max(60, wait * 2));
      console.log(`${j.id}: failed (${r.text.slice(0, 160)}), again in ${wait} s`);
      await new Promise((d) => setTimeout(d, wait * 1000));
    }
  }
}
await Promise.all(Array.from({ length: parallel }, worker));
console.log('all done');
