// Dev utility: generate one picture with the paid Gemini API (Nano Banana 3, gemini-nano-banana-3, Interactions API),
// the same arguments as agy-image.mjs, so tools/hd/generate.ts can use either (--api). About $0.05 a picture at 2K
// (December 2026). Needs GEMINI_API_KEY (a key with billing on: the model has no free tier). Size: GEMINI_IMAGE_SIZE,
// 1K, 2K (default), 4K or 8K. Goes through curl, so the house proxy (for Google's location gate) is used if it runs.
//   node tools/dev/gemini-image.mjs <out.png> <aspect 16:9|1:1|4:3|3:2|...> "<prompt>" [reference images (max 3)]
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, unlinkSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, extname } from 'node:path';
import net from 'node:net';

const [out, aspect, prompt, ...refs] = process.argv.slice(2);
if (!out || !aspect || !prompt) {
  console.error('usage: node tools/dev/gemini-image.mjs <out.png> <aspect> "<prompt>" [refs...]');
  process.exit(1);
}
const key = process.env.GEMINI_API_KEY;
if (!key) {
  console.log('FAILED: GEMINI_API_KEY is not set');
  process.exit(2);
}
const size = process.env.GEMINI_IMAGE_SIZE || '2K';
const portOpen = (port) =>
  new Promise((res) => {
    const s = net.connect({ host: '127.0.0.1', port });
    s.setTimeout(400);
    s.once('connect', () => { s.destroy(); res(true); });
    s.once('error', () => res(false));
    s.once('timeout', () => { s.destroy(); res(false); });
  });
const env = { ...process.env };
if (await portOpen(10809)) {
  Object.assign(env, { HTTPS_PROXY: 'http://127.0.0.1:10809', HTTP_PROXY: 'http://127.0.0.1:10809', NO_PROXY: '127.0.0.1,localhost' });
  console.log('using the house proxy on 10809');
}
const mime = (p) => ({ '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' })[extname(p).toLowerCase()] ?? 'image/png';
const body = {
  model: process.env.GEMINI_IMAGE_MODEL || 'gemini-nano-banana-3',
  input: [{ type: 'text', text: prompt }, ...refs.map((p) => ({ type: 'image', mime_type: mime(p), data: readFileSync(p).toString('base64') }))],
  response_format: { type: 'image', aspect_ratio: aspect, image_size: size },
  generation_config: { thinking_level: 'minimal' },
};
const stamp = `${process.pid}-${Date.now()}`;
const reqFile = join(tmpdir(), `gemini-image-req-${stamp}.json`);
const respFile = join(tmpdir(), `gemini-image-resp-${stamp}.json`);
writeFileSync(reqFile, JSON.stringify(body));
// the key goes in a header file, not on the command line (where other programs could see it)
const hdrFile = join(tmpdir(), `gemini-image-hdr-${stamp}.txt`);
writeFileSync(hdrFile, `x-goog-api-key: ${key}\nContent-Type: application/json\nApi-Revision: 2026-05-20\n`);
const t0 = Date.now();
const status = await new Promise((done) => {
  const child = spawn('curl', ['-sS', '--max-time', '600', '-X', 'POST', 'https://generativelanguage.googleapis.com/v1beta/interactions', '-H', `@${hdrFile}`, '--data-binary', `@${reqFile}`, '-o', respFile, '-w', '%{http_code}'], { windowsHide: true, env });
  let s = '';
  child.stdout.on('data', (d) => (s += d));
  child.stderr.on('data', (d) => (s += d));
  child.on('exit', () => done(s.trim()));
});
for (const f of [reqFile, hdrFile]) unlinkSync(f);
const text = existsSync(respFile) ? readFileSync(respFile, 'utf8') : '';
if (existsSync(respFile)) unlinkSync(respFile);
let resp = {};
try {
  resp = JSON.parse(text);
} catch {
  /* not JSON: reported below */
}
/** the last image block anywhere in the answer (steps[].content[] of type image, base64 data) */
function findImage(v) {
  let found = null;
  const walk = (x) => {
    if (Array.isArray(x)) x.forEach(walk);
    else if (x && typeof x === 'object') {
      if (x.type === 'image' && typeof x.data === 'string' && x.data.length > 100) found = x;
      else if (x.inlineData?.data) found = { data: x.inlineData.data };
      Object.values(x).forEach(walk);
    }
  };
  walk(v);
  return found;
}
const img = status === '200' ? findImage(resp) : null;
if (img) {
  writeFileSync(out, Buffer.from(img.data, 'base64'));
  const u = resp.usage ?? resp.usageMetadata;
  console.log(`OK ${out} (${((Date.now() - t0) / 1000).toFixed(0)} s)${u ? ` usage ${JSON.stringify(u)}` : ''}`);
} else {
  // a 429 (quota or rate) says so, so that generate.ts waits; its retry delay, when given, is passed on
  const msg = resp.error?.message ?? text.slice(0, 600);
  const retry = /"retryDelay":\s*"(\d+)s"/.exec(text);
  console.log(`FAILED, HTTP ${status}: ${String(msg).replace(/\s+/g, ' ').slice(0, 600)}${retry ? ` (resets in ${retry[1]}s)` : ''}`);
  process.exitCode = 1;
}
