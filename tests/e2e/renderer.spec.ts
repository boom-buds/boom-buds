// The game's picture is as sharp as it was: the present pass (src/engine/gl/Renderer.ts: colours once at 640 x 480,
// then one filtered read per screen pixel) gives the picture the former one-pass shader gave (index and palette read
// for four neighbours at every screen pixel, kept below as the reference), within 1/255 per channel, at the size of
// a Google TV Streamer's page (1920 x 1080, scale 2.25) and at 3840 x 2160 (scale 4.5). The new pass was made for
// speed (5 December 2026: rounds at 35 pictures a second on that box); this keeps it from ever softening the picture.
import { test, expect } from '@playwright/test';

const REF_VS = `#version 300 es
precision highp float;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const REF_FS = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uIndex;
uniform sampler2D uPalette; // 256x1 RGBA8
uniform vec2 uSrcSize;
uniform vec4 uViewport;      // x, y, w, h of the game image inside the canvas (device pixels)
uniform float uScale;        // device pixels per source pixel
uniform vec4 uBorder;        // border color
uniform int uSharp;
out vec4 outColor;
vec3 col(ivec2 p) {
  p = clamp(p, ivec2(0), ivec2(uSrcSize) - 1);
  int idx = int(texelFetch(uIndex, ivec2(p.x, int(uSrcSize.y) - 1 - p.y), 0).r * 255.0 + 0.5);
  return texelFetch(uPalette, ivec2(idx, 0), 0).rgb;
}
void main() {
  vec2 frag = gl_FragCoord.xy;
  vec2 rel = (frag - uViewport.xy);
  if (rel.x < 0.0 || rel.y < 0.0 || rel.x >= uViewport.z || rel.y >= uViewport.w) { outColor = uBorder; return; }
  // source pixel coords, y down
  vec2 src = vec2(rel.x, uViewport.w - rel.y) / uScale;
  if (uSharp == 0) { outColor = vec4(col(ivec2(floor(src))), 1.0); return; }
  vec2 s = src - 0.5;
  vec2 base = floor(s);
  vec2 f = s - base;
  // sharpen: only blend within ~1 device pixel around the texel edge
  vec2 r = clamp((f - 0.5) * uScale + 0.5, 0.0, 1.0);
  ivec2 b = ivec2(base);
  vec3 c00 = col(b), c10 = col(b + ivec2(1, 0)), c01 = col(b + ivec2(0, 1)), c11 = col(b + ivec2(1, 1));
  vec3 c = mix(mix(c00, c10, r.x), mix(c01, c11, r.x), r.y);
  outColor = vec4(c, 1.0);
}`;

for (const [label, width, height] of [['1920x1080', 960, 540], ['3840x2160', 1920, 1080]] as const) {
  test.describe(`the picture at ${label}`, () => {
    test.use({ viewport: { width, height }, deviceScaleFactor: 2 });
    test('the same pixels as the former sharp shader, within 1/255', async ({ page }) => {
      await page.goto('/?1997');
      await page.waitForFunction(() => !!(window as unknown as { __boombuds?: unknown }).__boombuds);
      // (the title picture, drawn on the canvas)
      await page.waitForTimeout(2500);
      const r = await page.evaluate(
        ([VS, FS]) => {
          type R = { gl: WebGL2RenderingContext; needsPresent: boolean; endFrame(): void; viewportPx: { x: number; y: number; w: number; h: number; scale: number }; indexTex: WebGLTexture; paletteTex: WebGLTexture; presentVao: WebGLVertexArrayObject };
          const R = (window as unknown as { __boombuds: { app: { renderer: R } } }).__boombuds.app.renderer;
          const gl = R.gl;
          const W = gl.drawingBufferWidth;
          const H = gl.drawingBufferHeight;
          const read = () => {
            const a = new Uint8Array(W * H * 4);
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
            gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, a);
            return a;
          };
          R.needsPresent = true;
          R.endFrame();
          const now = read();
          const sh = (t: number, src: string) => {
            const s = gl.createShader(t)!;
            gl.shaderSource(s, src);
            gl.compileShader(s);
            return s;
          };
          const p = gl.createProgram()!;
          gl.attachShader(p, sh(gl.VERTEX_SHADER, VS));
          gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS));
          gl.linkProgram(p);
          const v = R.viewportPx;
          gl.bindFramebuffer(gl.FRAMEBUFFER, null);
          gl.viewport(0, 0, W, H);
          gl.useProgram(p);
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, R.indexTex);
          gl.activeTexture(gl.TEXTURE1);
          gl.bindTexture(gl.TEXTURE_2D, R.paletteTex);
          gl.activeTexture(gl.TEXTURE0);
          const u = (n: string) => gl.getUniformLocation(p, n);
          gl.uniform1i(u('uIndex'), 0);
          gl.uniform1i(u('uPalette'), 1);
          gl.uniform2f(u('uSrcSize'), 640, 480);
          gl.uniform4f(u('uViewport'), v.x, H - v.y - v.h, v.w, v.h);
          gl.uniform1f(u('uScale'), v.scale);
          gl.uniform4f(u('uBorder'), 0, 0, 0, 1);
          gl.uniform1i(u('uSharp'), Math.abs(v.scale - Math.round(v.scale)) < 1e-6 ? 0 : 1);
          gl.bindVertexArray(R.presentVao);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
          gl.bindVertexArray(null);
          const ref = read();
          let max = 0;
          let distinct = 0;
          for (let i = 0; i < now.length; i += 4) {
            for (let c = 0; c < 3; c++) max = Math.max(max, Math.abs(now[i + c] - ref[i + c]));
            if (i > 0 && ref[i] !== ref[i - 4]) distinct++;
          }
          return { W, H, scale: v.scale, max, distinct };
        },
        [REF_VS, REF_FS],
      );
      expect(r.W).toBe(width * 2);
      expect(r.distinct).toBeGreaterThan(1000); // (a picture, not a blank screen)
      expect(r.max).toBeLessThanOrEqual(1);
    });
  });
}

test('the index buffer read back without waiting for the GPU is the same as the synchronous read', async ({ page }) => {
  await page.goto('/?1997');
  await page.waitForFunction(() => !!(window as unknown as { __boombuds?: unknown }).__boombuds);
  await page.waitForTimeout(2500);
  const r = await page.evaluate(async () => {
    type R = { beginFrame(): void; fillRect(x: number, y: number, w: number, h: number, c: number): void; readIndices(): Uint8Array; readIndicesAsync(): Promise<Uint8Array> };
    const R = (window as unknown as { __boombuds: { app: { renderer: R } } }).__boombuds.app.renderer;
    R.beginFrame();
    for (let i = 0; i < 40; i++) R.fillRect((i * 37) % 600, (i * 53) % 440, 40, 30, 1 + i * 5);
    const sync = R.readIndices();
    const pending = R.readIndicesAsync();
    R.fillRect(0, 0, 640, 480, 0); // drawing on after the read must not change what it returns
    const late = await pending;
    let diff = 0;
    for (let i = 0; i < sync.length; i++) if (sync[i] !== late[i]) diff++;
    return { diff, len: late.length, nonzero: sync.some((v) => v !== 0) };
  });
  expect(r.len).toBe(640 * 480);
  expect(r.nonzero).toBe(true);
  expect(r.diff).toBe(0);
});
