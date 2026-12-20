// HD pipeline, step 2 at half price: the jobs still to do (or those given with --again) sent to the paid Gemini API's
// Batch API in one go (Nano Banana 3, gemini-nano-banana-3, 2K: about $0.025 a picture, December 2026), the same
// prompts and references as generate.ts. Results come back within 24 hours (often minutes); each is kept as the job's
// next take, cache/gen/<job>.<n>.png, with a log line in cache/gen/log.jsonl, as generate.ts does.
//
//   GEMINI_API_KEY=... node tools/hd/batch.ts [--only <job id prefix>] [--again <job>,<job>...] [--all] [--skip <job>,...] [--max <n>]
//   GEMINI_API_KEY=... node tools/hd/batch.ts --resume batches/<id>     (fetch a batch sent before)
//   ... --prompts <file.json> [--no-anchor]   (to try other wordings: each job sent once per prompt of the file's array,
//       in place of prompts.ts's, or of its entry for the job when it is an object { "<job>": [...] }; "" sends the
//       reference alone, with no text)
//   ... --out <dir>   (the takes and their log there, not in cache/gen: to try a prompt or reference on a few jobs first)
//   ... --refs ref-blur   (the references from another folder of cache/: by default ref-soft, the original's colours
//       blurred within a less blurred outline (soft.ts), from which the model draws every edge and detail itself;
//       ref-blur, all blurred a little, whose dithered shading it traces as facets (prompts.ts REF_OF: for some jobs the
//       better one); ref-nn, its pixels only repeated,
//       it copies block for block, dust and dithering included; ref, smoothly enlarged with xBR, it copies, grain and all)
//   ... --anchor   (every job with its subject's style anchor, not only those of prompts.ts ANCHORED)
//   ... --no-context   (without prompts.ts CONTEXT's screenshot of the game)
//
// Goes through curl; the house proxy (for Google's location gate), when it runs, only to create the batch.
// --all: every job again (the Antigravity takes were 1K; the API's 2K takes are sharper and more faithful).
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, appendFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { join } from 'node:path';
import net from 'node:net';
import { CACHE, ensureDir, jobs } from './lib.ts';
import { promptFor, subjectOf, ANCHORED, CONTEXT, REF_OF } from './prompts.ts';
import { takes as takesIn, nextTake } from './takes.ts';

const args = process.argv.slice(2);
const opt = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const KEY = process.env.GEMINI_API_KEY;
if (!KEY) throw new Error('GEMINI_API_KEY is not set');
const MODEL = process.env.GEMINI_IMAGE_MODEL || 'gemini-nano-banana-3';
const SIZE = process.env.GEMINI_IMAGE_SIZE || '2K';
const API = 'https://generativelanguage.googleapis.com';
const GEN = ensureDir(opt('--out') ?? join(CACHE, 'gen'));
const LOG = join(GEN, 'log.jsonl');
const takes = (id: string) => takesIn(GEN, id);
const TMP = mkdtempSync(join(tmpdir(), 'boombuds-batch-'));
// (it holds the key's header file: gone however the script ends, an error included)
process.on('exit', () => rmSync(TMP, { recursive: true, force: true }));

const proxy = await new Promise<boolean>((res) => {
  const s = net.connect({ host: '127.0.0.1', port: 10809 });
  s.setTimeout(400);
  s.once('connect', () => (s.destroy(), res(true)));
  s.once('error', () => res(false));
  s.once('timeout', () => (s.destroy(), res(false)));
});
// the key goes in a header file, not on the command line
const hdr = join(TMP, 'h.txt');
writeFileSync(hdr, `x-goog-api-key: ${KEY}\n`);

/** One HTTP call through curl: the body sent from a file, the answer's body (and headers if asked) returned. */
function curl(method: string, url: string, opts: { body?: string; headers?: string[]; out?: string; viaProxy?: boolean } = {}): { status: number; body: string; headers: string } {
  const out = opts.out ?? join(TMP, 'resp');
  const hout = join(TMP, 'resp-h');
  const a = ['-sS', '--max-time', '1800', '-X', method, url, '-H', `@${hdr}`, '-o', out, '-D', hout, '-w', '%{http_code}'];
  if (proxy && opts.viaProxy) a.push('-x', 'http://127.0.0.1:10809'); // only where the location gate is (the proxy uploads at ~70 kB/s)
  for (const h of opts.headers ?? []) a.push('-H', h);
  if (opts.body) a.push('--data-binary', `@${opts.body}`);
  for (let i = 0; ; i++) {
    try {
      const status = Number(execFileSync('curl', a, { encoding: 'utf8', windowsHide: true }).trim());
      if (status >= 500 && i < 5) throw new Error(`HTTP ${status}`);
      // Google's location gate, which comes and goes: the same call again through the house proxy
      if (status === 400 && proxy && !opts.viaProxy && /location is not supported/.test(readFileSync(out, 'utf8').slice(0, 2000))) return curl(method, url, { ...opts, viaProxy: true });
      return { status, body: opts.out ? '' : readFileSync(out, 'utf8'), headers: readFileSync(hout, 'utf8') };
    } catch (e) {
      if (i >= 5) throw e;
      execFileSync(process.execPath, ['-e', 'setTimeout(()=>{},10000)']);
    }
  }
}

const PROMPTS_FILE: string[] | Record<string, string[]> | undefined = opt('--prompts') ? JSON.parse(readFileSync(opt('--prompts')!, 'utf8')) : undefined;
const promptsOf = (id: string): string[] | undefined => (Array.isArray(PROMPTS_FILE) ? PROMPTS_FILE : PROMPTS_FILE?.[id]);
/** the folder of a job's reference: --refs's, else prompts.ts REF_OF's, else ref-soft */
const refsDir = (id: string) => opt('--refs') ?? REF_OF[id] ?? 'ref-soft';
const contextOf = (j: { id: string }) => (CONTEXT[j.id] && !args.includes('--no-context') ? join(CACHE, 'context', `${CONTEXT[j.id]}.png`) : undefined);
const refsOf = (j: { id: string; subject: string }) => {
  // the style anchor only where prompts.ts asks for it (given one, the model took poses and layout from it too); else
  // a screenshot of the game, where prompts.ts gives one (CONTEXT)
  if (args.includes('--no-anchor') || (!ANCHORED.has(j.id) && !args.includes('--anchor'))) {
    const c = contextOf(j);
    if (c && !existsSync(c)) throw new Error(`${c} is missing: make it with tools/hd/context.mjs`);
    return [join(CACHE, refsDir(j.id), `${j.id}.png`), ...(c ? [c] : [])];
  }
  const anchor = join(CACHE, `anchor-${subjectOf(j).startsWith('bomber') ? 'bomber' : subjectOf(j)}.png`);
  return [join(CACHE, refsDir(j.id), `${j.id}.png`), ...(existsSync(anchor) ? [anchor] : [])];
};
const promptOf = (j: { id: string; subject: string }, refs: string[], k?: number) => (k !== undefined ? promptsOf(j.id)![k] : promptFor(j, refs.length > 1 && !refs[1].includes('context'), /^ref-(blur|soft|dust)/.test(refsDir(j.id)), refs.length > 1 && refs[1].includes('context')));
// a request's key is its job's id, with #<n> when --prompts sends the job several times
const keyOf = (id: string, k?: number) => (k === undefined ? id : `${id}#${k}`);
const parseKey = (key: string) => {
  const [id, k] = String(key).split('#');
  return { id, k: k === undefined ? undefined : Number(k) };
};

let name = opt('--resume');
if (!name) {
  const only = opt('--only');
  const all = args.includes('--all');
  const again = new Set((opt('--again') ?? '').split(',').filter(Boolean));
  const skip = new Set((opt('--skip') ?? '').split(',').filter(Boolean));
  const max = Number(opt('--max') ?? Infinity);
  const todo = jobs()
    // (the flames are drawn by flames.ts)
    .filter((j) => j.subject !== 'flames')
    .filter((j) => (!only || only.split(',').some((o) => j.id === o || (!only.includes(',') && j.id.startsWith(o)))) && !skip.has(j.id) && (all || again.has(j.id) || !takes(j.id).length))
    .slice(0, max);
  if (!todo.length) throw new Error('nothing to do');
  console.log(`${todo.length} jobs: ${todo.map((j) => j.id).join(' ')}`);
  const lines = todo.flatMap((j) => (promptsOf(j.id) ? promptsOf(j.id)!.map((_, k) => k) : [undefined]).map((k) => {
    const refs = refsOf(j);
    const text = promptOf(j, refs, k);
    return JSON.stringify({
      key: keyOf(j.id, k),
      request: {
        contents: [{ parts: [...(text ? [{ text }] : []), ...refs.map((p) => ({ inlineData: { mimeType: 'image/png', data: readFileSync(p).toString('base64') } }))] }],
        generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: j.aspect, imageSize: SIZE }, thinkingConfig: { thinkingLevel: 'MINIMAL' } },
        // the filters a request can turn off (PROHIBITED_CONTENT is not one of them: see prompts.ts)
        safetySettings: ['HARM_CATEGORY_HARASSMENT', 'HARM_CATEGORY_HATE_SPEECH', 'HARM_CATEGORY_SEXUALLY_EXPLICIT', 'HARM_CATEGORY_DANGEROUS_CONTENT', 'HARM_CATEGORY_CIVIC_INTEGRITY'].map((category) => ({ category, threshold: 'OFF' })),
      },
    });
  }));
  const jsonl = join(TMP, 'requests.jsonl');
  writeFileSync(jsonl, lines.join('\n') + '\n');
  const size = readFileSync(jsonl).length;
  // Files API, resumable upload: start, then the bytes
  const start = curl('POST', `${API}/upload/v1beta/files`, {
    body: (writeFileSync(join(TMP, 'meta.json'), JSON.stringify({ file: { display_name: `boombuds-hd-${Date.now()}` } })), join(TMP, 'meta.json')),
    headers: ['X-Goog-Upload-Protocol: resumable', 'X-Goog-Upload-Command: start', `X-Goog-Upload-Header-Content-Length: ${size}`, 'X-Goog-Upload-Header-Content-Type: application/jsonl', 'Content-Type: application/json'],
  });
  const upUrl = /x-goog-upload-url:\s*(\S+)/i.exec(start.headers)?.[1];
  if (!upUrl) throw new Error(`upload start failed: HTTP ${start.status} ${start.body.slice(0, 500)}`);
  const up = curl('POST', upUrl, { body: jsonl, headers: ['X-Goog-Upload-Offset: 0', 'X-Goog-Upload-Command: upload, finalize', `Content-Length: ${size}`] });
  const file = JSON.parse(up.body).file?.name;
  if (!file) throw new Error(`upload failed: HTTP ${up.status} ${up.body.slice(0, 500)}`);
  console.log(`uploaded ${file} (${(size / 1e6).toFixed(1)} MB)`);
  const req = join(TMP, 'batch.json');
  writeFileSync(req, JSON.stringify({ batch: { display_name: `boombuds-hd-${todo.length}`, input_config: { file_name: file } } }));
  const b = curl('POST', `${API}/v1beta/models/${MODEL}:batchGenerateContent`, { body: req, headers: ['Content-Type: application/json'], viaProxy: true });
  name = JSON.parse(b.body).name;
  if (!name) throw new Error(`batch create failed: HTTP ${b.status} ${b.body.slice(0, 1500)}`);
  console.log(`batch ${name} sent (fetch it later with --resume ${name})`);
}

// wait for it: every minute at first, then every 5
const t0 = Date.now();
let job: any;
for (let i = 0; ; i++) {
  const r = curl('GET', `${API}/v1beta/${name}`);
  job = JSON.parse(r.body);
  const state = job.metadata?.state ?? job.state ?? job.response?.state;
  if (/SUCCEEDED|FAILED|CANCELLED|EXPIRED/.test(String(state)) || job.done) {
    console.log(`${name}: ${state} after ${Math.round((Date.now() - t0) / 60000)} min`);
    break;
  }
  if (i % 10 === 0) console.log(`${name}: ${state ?? JSON.stringify(job).slice(0, 300)}`);
  execFileSync(process.execPath, ['-e', `setTimeout(()=>{},${i < 30 ? 60000 : 300000})`]);
}

const dest = job.response?.responsesFile ?? job.metadata?.output?.responsesFile ?? job.dest?.fileName ?? job.response?.dest?.fileName;
const inlined = job.response?.inlinedResponses?.inlinedResponses ?? job.dest?.inlinedResponses ?? job.metadata?.output?.inlinedResponses?.inlinedResponses;
let results: any[] = [];
if (dest) {
  const out = join(TMP, 'results.jsonl');
  curl('GET', `${API}/download/v1beta/${dest}:download?alt=media`, { out });
  // line by line: the file is several hundred MB (over a JS string's limit)
  for await (const l of createInterface({ input: createReadStream(out), crlfDelay: Infinity })) if (l.trim()) results.push(JSON.parse(l));
} else if (inlined) results = inlined.map((r: any) => ({ key: r.metadata?.key, ...r }));
else {
  console.log('no results found in', JSON.stringify(job).slice(0, 2000));
  process.exit(1);
}

let ok = 0;
const byId = new Map(jobs().map((j) => [j.id, j]));
for (const r of results) {
  const key = r.key ?? r.metadata?.key;
  const { id, k } = parseKey(key);
  const j = byId.get(id);
  const parts = r.response?.candidates?.[0]?.content?.parts ?? [];
  const img = [...parts].reverse().find((p: any) => p.inlineData?.data)?.inlineData;
  const usage = r.response?.usageMetadata;
  if (j && img) {
    const n = nextTake(GEN, j.id);
    writeFileSync(join(GEN, `${j.id}.${n}.png`), Buffer.from(img.data, 'base64'));
    if (k !== undefined) console.log(`${key}: take ${n}`);
    ok++;
  }
  const refs = j ? refsOf(j) : [];
  appendFileSync(LOG, JSON.stringify({ job: id, by: 'batch', batch: name, at: new Date().toISOString(), ok: !!(j && img), refs, prompt: j ? promptOf(j, refs, k) : '', usage, out: img ? 'ok' : JSON.stringify(r.error ?? r.response?.candidates?.[0]?.finishReason ?? r).slice(0, 600) }) + '\n');
  if (!img) console.log(`${key}: no picture (${JSON.stringify(r.error ?? r.response?.candidates?.[0]?.finishReason ?? r.response?.promptFeedback ?? '').slice(0, 300)})`);
}
console.log(`${ok} of ${results.length} pictures kept`);
rmSync(TMP, { recursive: true, force: true });
