// WebGL2 indexed-color renderer.
//
// The original game renders into a 640x480 8-bit palettized DirectDraw surface. We reproduce that
// exactly: every draw writes palette indices into an R8 offscreen target ("index buffer"), sprites are
// stored as palette indices (index 0 = transparent), per-draw remap tables emulate the player color
// remapping (.RMP files), and a final pass converts indices to RGB through the current palette and
// scales the image to the canvas. Because every quad is axis aligned, unscaled and positioned on whole
// pixels, the GPU produces bit-identical results to a software blitter.

import { SCREEN_W, SCREEN_H } from '../constants.ts';

export const DrawMode = {
  /** Sprite: discard index 0, then remap through table `remap`. */
  Sprite: 0,
  /** Opaque blit: copy indices as-is (index 0 included), remap applied. */
  Opaque: 1,
  /** Solid fill with palette index `color` (stored in remap field). */
  Fill: 2,
  /** Mask: draw palette index `color` where the source texel is non-zero (fonts, silhouettes). */
  Mask: 3,
} as const;
export type DrawMode = (typeof DrawMode)[keyof typeof DrawMode];

export interface TextureHandle {
  tex: WebGLTexture;
  w: number;
  h: number;
  layers: number;
  /** texels per pixel of the game (HD pictures: the HD scale; everything else 1) */
  scale?: number;
  /**
   * HD artwork in true colour (setHdScale's `tc`): the texture is itself in true colour (RGBA, tools/hd/colour.ts
   * encodeTc: coverage in 7 bits of alpha, 128 added on the player's colour), drawn blended over the picture.
   */
  tc?: boolean;
  /** a true-colour picture beside the indices (an HD screen, a snapshot): RGBA, premultiplied, `rgbaScale` texels per pixel of the game */
  rgba?: WebGLTexture;
  rgbaScale?: number;
  /**
   * With `tc`: a picture of coverage only (its alpha), drawn as a mask in a palette colour, blended at its soft edge
   * (the HD text: uKind 4).
   */
  tint?: boolean;
}

const INSTANCE_INTS = 8; // dstX, dstY, w, h, srcX, srcY, layer, (mode << 12 | param)
const MAX_INSTANCES = 16384;

const SPRITE_VS = `#version 300 es
precision highp float;
precision highp int;
layout(location=0) in ivec4 aDst;   // x, y, w, h
layout(location=1) in ivec4 aSrc;   // sx, sy, layer, modeParam
uniform vec2 uTarget;
flat out ivec4 vSrc;
out vec2 vLocal;
void main() {
  int vid = gl_VertexID;
  vec2 corner = vec2(float(vid & 1), float((vid >> 1) & 1));
  vec2 pos = vec2(aDst.xy) + corner * vec2(aDst.zw);
  // The target is y-up (GL), source rows are top-down: local y runs from h (bottom) to 0 (top).
  vLocal = vec2(corner.x, 1.0 - corner.y) * vec2(aDst.zw);
  vSrc = aSrc;
  vec2 ndc = pos / uTarget * 2.0 - 1.0;
  gl_Position = vec4(ndc.x, ndc.y, 0.0, 1.0);
}`;

const SPRITE_FS = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2DArray;
precision highp sampler2D;
uniform sampler2DArray uAtlas;
uniform sampler2D uRemap;   // 256 x N, R8
flat in ivec4 vSrc;
in vec2 vLocal;
out vec4 outColor;
void main() {
  int mode = vSrc.w >> 12;
  int param = vSrc.w & 4095;
  if (mode == 2) { outColor = vec4(float(param) / 255.0, 0.0, 0.0, 1.0); return; }
  ivec2 local = ivec2(floor(vLocal));
  ivec3 tc = ivec3(vSrc.x + local.x, vSrc.y + local.y, vSrc.z);
  int idx = int(texelFetch(uAtlas, tc, 0).r * 255.0 + 0.5);
  if (mode == 3) {
    if (idx == 0) discard;
    outColor = vec4(float(param) / 255.0, 0.0, 0.0, 1.0);
    return;
  }
  if (mode == 0 && idx == 0) discard;
  int mapped = int(texelFetch(uRemap, ivec2(idx, param), 0).r * 255.0 + 0.5);
  outColor = vec4(float(mapped) / 255.0, 0.0, 0.0, 1.0);
}`;

/**
 * The HD picture (Options > Display > HD artwork): the index buffer is `scale` times the game's size both ways, every
 * quad is enlarged as much, and a texture is read at its own scale: an HD picture (scale texels a pixel) texel for
 * texel, any other one (the original sprites and screens, fonts, dialogs) each texel repeated scale x scale times.
 * uDiv is target pixels per texel: 1 for HD pictures, the scale for the others. Compiled only when HD is turned on,
 * so the game's own picture keeps the program above.
 */
const SPRITE_HD_FS = SPRITE_FS.replace('uniform sampler2D uRemap;', 'uniform sampler2D uRemap;\nuniform int uDiv;').replace(
  'ivec2 local = ivec2(floor(vLocal));',
  'ivec2 local = ivec2(floor(vLocal)) / uDiv;',
);

/**
 * The HD picture in true colour (Options > Display > HD colours): beside the indices, a second target holds colours,
 * premultiplied by their coverage, over the indices' colours. An HD frame in true colour (uKind 2) is blended onto it
 * alone (the indices under its soft edge stay, and show through); anything drawn in indices (uKind 0) sets the colour
 * to nothing there, so it covers what was under it; an HD screen or a snapshot (uKind 1) writes both. A silhouette
 * of a true-colour frame (uKind 3) is drawn in indices where it is at least half covered; a mask of coverage (uKind 4:
 * the HD text) is blended onto the colours in a palette colour, unfaded (uBasePal), as they all are. The player's colour: a
 * pixel so marked goes through a colour table of the draw's remap row (uPlayer: one colour transform fitted to the
 * row: buildPlayerColours).
 */
const SPRITE_TC_FS = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2DArray;
precision highp sampler2D;
precision highp sampler3D;
uniform sampler2DArray uAtlas;
uniform sampler2D uRemap;
uniform sampler2DArray uRgba;
uniform sampler3D uPlayer;
uniform sampler2D uBasePal;
uniform float uPlayerRows;
uniform int uDiv;
uniform int uDivC;
uniform int uCScale;
uniform int uKind;
flat in ivec4 vSrc;
in vec2 vLocal;
layout(location=0) out vec4 outIndex;
layout(location=1) out vec4 outColor;
void main() {
  int mode = vSrc.w >> 12;
  int param = vSrc.w & 4095;
  if (mode == 2) { outIndex = vec4(float(param) / 255.0, 0.0, 0.0, 1.0); outColor = vec4(0.0); return; }
  ivec2 lp = ivec2(floor(vLocal));
  if (uKind == 4) {
    float cov = texelFetch(uRgba, ivec3(vSrc.x + lp.x / uDiv, vSrc.y + lp.y / uDiv, vSrc.z), 0).a;
    if (cov <= 0.0) discard;
    outIndex = vec4(0.0);
    outColor = vec4(texelFetch(uBasePal, ivec2(param, 0), 0).rgb * cov, cov);
    return;
  }
  if (uKind >= 2) {
    vec4 t = texelFetch(uRgba, ivec3(vSrc.x + lp.x / uDiv, vSrc.y + lp.y / uDiv, vSrc.z), 0);
    int a8 = int(t.a * 255.0 + 0.5);
    float cov = float(a8 & 127) / 127.0;
    if (uKind == 3) {
      if (cov < 0.5) discard;
      outIndex = vec4(float(param) / 255.0, 0.0, 0.0, 1.0);
      outColor = vec4(0.0);
      return;
    }
    if (a8 == 0) discard;
    vec3 c = t.rgb;
    if (a8 >= 128 && param > 0) {
      vec3 p = c * (31.0 / 32.0) + 0.5 / 32.0;
      float z = (float(param - 1) * 32.0 + c.b * 31.0 + 0.5) / (32.0 * uPlayerRows);
      c = texture(uPlayer, vec3(p.r, p.g, z)).rgb;
    }
    outIndex = vec4(0.0);
    outColor = vec4(c * cov, cov);
    return;
  }
  ivec3 tc = ivec3(vSrc.x + lp.x / uDiv, vSrc.y + lp.y / uDiv, vSrc.z);
  int idx = int(texelFetch(uAtlas, tc, 0).r * 255.0 + 0.5);
  if (mode == 3) {
    if (idx == 0) discard;
    outIndex = vec4(float(param) / 255.0, 0.0, 0.0, 1.0);
    outColor = vec4(0.0);
    return;
  }
  if (mode == 0 && idx == 0) discard;
  int mapped = int(texelFetch(uRemap, ivec2(idx, param), 0).r * 255.0 + 0.5);
  outIndex = vec4(float(mapped) / 255.0, 0.0, 0.0, 1.0);
  outColor = uKind == 1 ? texelFetch(uRgba, ivec3(vSrc.x * uCScale + lp.x / uDivC, vSrc.y * uCScale + lp.y / uDivC, vSrc.z), 0) : vec4(0.0);
}`;

const PRESENT_VS = `#version 300 es
precision highp float;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

// Converts indices to colors and scales with "sharp bilinear" filtering: nearest neighbour inside
// source pixels, a one-output-pixel wide linear blend at pixel boundaries. This keeps pixels crisp at
// non-integer scale factors without uneven pixel widths.
/**
 * The picture's colours, once per pixel of the game (640 x 480): the palette entry of each index. The present pass
 * then reads colours, one filtered read per pixel of the screen. (Until 5 December 2026 the present pass looked up
 * index and palette for four neighbours at every pixel of the screen: eight dependent reads at each of 2 million
 * pixels a frame, which held a Google TV Streamer's rounds at 37 pictures a second.)
 */
const COLOR_FS = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uIndex;
uniform sampler2D uPalette; // 256x1 RGBA8
out vec4 outColor;
void main() {
  int idx = int(texelFetch(uIndex, ivec2(gl_FragCoord.xy), 0).r * 255.0 + 0.5);
  outColor = vec4(texelFetch(uPalette, ivec2(idx, 0), 0).rgb, 1.0);
}`;

/** COLOR_FS in true colour: the colours over the indices' (uFade: the palette's fade, which the colours take too) */
const COLOR_TC_FS = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uIndex;
uniform sampler2D uPalette;
uniform sampler2D uTc;
uniform float uFade;
out vec4 outColor;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  int idx = int(texelFetch(uIndex, p, 0).r * 255.0 + 0.5);
  vec4 c = texelFetch(uTc, p, 0);
  outColor = vec4(c.rgb * uFade + (1.0 - c.a) * texelFetch(uPalette, ivec2(idx, 0), 0).rgb, 1.0);
}`;

const PRESENT_FS = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uColor;    // the game's picture in colour (COLOR_FS), stored bottom-up, linear filtering
uniform vec2 uSrcSize;
uniform vec4 uViewport;      // x, y, w, h of the game image inside the canvas (device pixels)
uniform float uScale;        // device pixels per source pixel
uniform vec4 uBorder;        // border color
uniform int uSharp;
out vec4 outColor;
void main() {
  vec2 frag = gl_FragCoord.xy;
  vec2 rel = (frag - uViewport.xy);
  if (rel.x < 0.0 || rel.y < 0.0 || rel.x >= uViewport.z || rel.y >= uViewport.w) { outColor = uBorder; return; }
  vec2 src = vec2(rel.x, uViewport.w - rel.y) / uScale;
  if (uSharp == 0) {
    ivec2 p = clamp(ivec2(floor(src)), ivec2(0), ivec2(uSrcSize) - 1);
    outColor = vec4(texelFetch(uColor, ivec2(p.x, int(uSrcSize.y) - 1 - p.y), 0).rgb, 1.0);
    return;
  }
  // sharp edges: each game pixel solid, only the last screen pixel before a seam mixed with the next one. The mix of
  // the four game pixels around this point (weights r) is one filtered read at the point between their centres
  // where the weights are r (rows stored bottom-up: one row lower on the screen is one row up in the texture)
  vec2 s = src - 0.5;
  vec2 base = floor(s);
  vec2 f = s - base;
  vec2 r = clamp((f - 0.5) * uScale + 0.5, 0.0, 1.0);
  vec2 t = vec2(base.x + 0.5 + r.x, uSrcSize.y - 0.5 - base.y - r.y);
  outColor = vec4(texture(uColor, t / uSrcSize).rgb, 1.0);
}`;

function compile(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const sh = gl.createShader(type)!;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    throw new Error('shader compile failed: ' + gl.getShaderInfoLog(sh) + '\n' + src);
  }
  return sh;
}

function link(gl: WebGL2RenderingContext, vs: string, fs: string): WebGLProgram {
  const p = gl.createProgram()!;
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('link failed: ' + gl.getProgramInfoLog(p));
  return p;
}

export class Renderer {
  readonly gl: WebGL2RenderingContext;
  readonly canvas: HTMLCanvasElement;
  private spriteProg: WebGLProgram;
  /** SPRITE_HD_FS, made the first time HD is turned on */
  private spriteHdProg: WebGLProgram | null = null;
  private uDivLoc: WebGLUniformLocation | null = null;
  private uTargetHdLoc: WebGLUniformLocation | null = null;
  /** target pixels per pixel of the game (1, or the HD scale) */
  private S = 1;
  private div = 1;
  /** the HD picture in true colour (SPRITE_TC_FS, COLOR_TC_FS): its programs, their uniforms, the colour target */
  private tc = false;
  private spriteTcProg: WebGLProgram | null = null;
  private colorTcProg: WebGLProgram | null = null;
  private tcLocs: Record<string, WebGLUniformLocation | null> = {};
  private tcTex: WebGLTexture | null = null;
  private playerTex: WebGLTexture | null = null;
  /** the draws queued: 0 indices, 1 indices and colours, 2 true colour, 3 silhouette of true colour, 4 coverage in a
   *  palette colour (SPRITE_TC_FS uKind) */
  private kind = 0;
  private kindSet = -1;
  private remapCopy: Uint8Array[] = [];
  /** the game palette without its fade (the player's colours of true-colour frames), and the fade (0..1) */
  private basePalette = new Uint8Array(768);
  /** basePalette as a 256 x 1 texture, on texture unit 4 (uBasePal) */
  private basePalTex: WebGLTexture | null = null;
  private fade = 1;
  private presentProg: WebGLProgram;
  /** the picture in colour (COLOR_FS): its program, its texture and framebuffer */
  private colorProg: WebGLProgram;
  private colorTex: WebGLTexture;
  private colorFbo: WebGLFramebuffer;
  private vao: WebGLVertexArrayObject;
  private presentVao: WebGLVertexArrayObject;
  private instBuf: WebGLBuffer;
  private inst = new Int16Array(MAX_INSTANCES * INSTANCE_INTS);
  private count = 0;
  private curTex: TextureHandle | null = null;
  private indexTex: WebGLTexture;
  private fbo: WebGLFramebuffer;
  private paletteTex: WebGLTexture;
  private remapTex: WebGLTexture;
  private remapRows = 1;
  private uTargetLoc: WebGLUniformLocation;
  private presentLocs: Record<string, WebGLUniformLocation | null> = {};
  readonly palette = new Uint8Array(256 * 4);
  private paletteDirty = true;
  /** Placement of the 640x480 image inside the canvas, CSS pixels (for input mapping). */
  viewport = { x: 0, y: 0, w: SCREEN_W, h: SCREEN_H, scale: 1 };
  sharp = true;
  drawCalls = 0;
  /** Clip rectangle (x0,y0,x1,y1) in screen pixels, applied with scissor. */
  private clip: [number, number, number, number] | null = null;

  /**
   * `lowLatency`: a desynchronized canvas (pictures past the browser's compositor, a frame sooner on a computer). Not
   * in the TV app: in Android's WebView that path kept a Google TV Streamer's graphics busy 98 % of the time in a
   * round (30 % without it, the same 60 pictures a second).
   */
  constructor(canvas: HTMLCanvasElement, lowLatency = true) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: false,
      powerPreference: 'high-performance',
      desynchronized: lowLatency,
    });
    if (!gl) throw new Error('WebGL2 is not available');
    this.gl = gl;
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);

    this.spriteProg = link(gl, SPRITE_VS, SPRITE_FS);
    this.presentProg = link(gl, PRESENT_VS, PRESENT_FS);
    this.colorProg = link(gl, PRESENT_VS, COLOR_FS);
    gl.useProgram(this.colorProg);
    gl.uniform1i(gl.getUniformLocation(this.colorProg, 'uIndex'), 0);
    gl.uniform1i(gl.getUniformLocation(this.colorProg, 'uPalette'), 1);
    this.uTargetLoc = gl.getUniformLocation(this.spriteProg, 'uTarget')!;
    gl.useProgram(this.spriteProg);
    gl.uniform1i(gl.getUniformLocation(this.spriteProg, 'uAtlas'), 0);
    gl.uniform1i(gl.getUniformLocation(this.spriteProg, 'uRemap'), 1);
    for (const n of ['uColor', 'uSrcSize', 'uViewport', 'uScale', 'uBorder', 'uSharp']) {
      this.presentLocs[n] = gl.getUniformLocation(this.presentProg, n);
    }

    this.instBuf = gl.createBuffer()!;
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instBuf);
    gl.bufferData(gl.ARRAY_BUFFER, this.inst.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribIPointer(0, 4, gl.SHORT, INSTANCE_INTS * 2, 0);
    gl.vertexAttribDivisor(0, 1);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribIPointer(1, 4, gl.SHORT, INSTANCE_INTS * 2, 8);
    gl.vertexAttribDivisor(1, 1);
    gl.bindVertexArray(null);
    this.presentVao = gl.createVertexArray()!;

    this.fbo = gl.createFramebuffer()!;
    this.colorFbo = gl.createFramebuffer()!;
    [this.indexTex, this.colorTex] = this.makeTargets(1);

    this.paletteTex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.paletteTex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 256, 1);
    this.setNearest(gl.TEXTURE_2D);


    this.remapTex = gl.createTexture()!;
    this.setRemapTables([identityTable()]);
    // Dummy texture so that fills drawn before any sprite still have a complete sampler bound.
    this.dummy = this.createIndexedTexture(1, 1, [new Uint8Array(1)]);
  }

  private dummy: TextureHandle;

  /** The index buffer and the picture in colour at `s` times the game's size, attached to their framebuffers. */
  private makeTargets(s: number): [WebGLTexture, WebGLTexture] {
    const gl = this.gl;
    const index = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, index);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R8, SCREEN_W * s, SCREEN_H * s);
    this.setNearest(gl.TEXTURE_2D);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, index, 0);
    if (this.tcTex) gl.deleteTexture(this.tcTex);
    this.tcTex = null;
    if (this.tc) {
      this.tcTex = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, this.tcTex);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, SCREEN_W * s, SCREEN_H * s);
      this.setNearest(gl.TEXTURE_2D);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, this.tcTex, 0);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      gl.clearBufferfv(gl.COLOR, 1, [0, 0, 0, 0]);
    } else {
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, null, 0);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
    }
    const color = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, color);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, SCREEN_W * s, SCREEN_H * s);
    this.setNearest(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.colorFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, color, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return [index, color];
  }

  /** target pixels per pixel of the game: 1, or the HD scale */
  get hdScale(): number {
    return this.S;
  }

  /**
   * HD on (`s` > 1: the picture `s` times the game's size, HD textures drawn texel for texel) or off (1). What was
   * drawn so far is lost: the caller draws the screen again.
   */
  setHdScale(s: number, tc = false): void {
    s = Math.max(1, Math.round(s));
    tc = tc && s > 1;
    if (s === this.S && tc === this.tc) return;
    const gl = this.gl;
    this.flush();
    if (this.inFrame) this.endFrame();
    this.tc = tc;
    if (tc && !this.spriteTcProg) {
      const p = (this.spriteTcProg = link(gl, SPRITE_VS, SPRITE_TC_FS));
      gl.useProgram(p);
      const units: Record<string, number> = { uAtlas: 0, uRemap: 1, uRgba: 2, uPlayer: 3, uBasePal: 4 };
      for (const [n, u] of Object.entries(units)) gl.uniform1i(gl.getUniformLocation(p, n), u);
      for (const n of ['uTarget', 'uDiv', 'uDivC', 'uCScale', 'uKind', 'uPlayerRows']) this.tcLocs[n] = gl.getUniformLocation(p, n);
      const c = (this.colorTcProg = link(gl, PRESENT_VS, COLOR_TC_FS));
      gl.useProgram(c);
      gl.uniform1i(gl.getUniformLocation(c, 'uIndex'), 0);
      gl.uniform1i(gl.getUniformLocation(c, 'uPalette'), 1);
      gl.uniform1i(gl.getUniformLocation(c, 'uTc'), 2);
      this.tcLocs.uFade = gl.getUniformLocation(c, 'uFade');
    }
    if (tc) this.buildPlayerColours(), this.uploadBasePalette();
    if (s > 1 && !this.spriteHdProg) {
      this.spriteHdProg = link(gl, SPRITE_VS, SPRITE_HD_FS);
      gl.useProgram(this.spriteHdProg);
      gl.uniform1i(gl.getUniformLocation(this.spriteHdProg, 'uAtlas'), 0);
      gl.uniform1i(gl.getUniformLocation(this.spriteHdProg, 'uRemap'), 1);
      this.uDivLoc = gl.getUniformLocation(this.spriteHdProg, 'uDiv');
      this.uTargetHdLoc = gl.getUniformLocation(this.spriteHdProg, 'uTarget');
    }
    gl.deleteTexture(this.indexTex);
    gl.deleteTexture(this.colorTex);
    this.S = s;
    [this.indexTex, this.colorTex] = this.makeTargets(s);
    this.needsPresent = true;
  }

  private setNearest(target: number): void {
    const gl = this.gl;
    gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(target, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(target, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  /** Upload remap tables (each 256 entries). Row 0 should be the identity table. */
  setRemapTables(tables: Uint8Array[]): void {
    const gl = this.gl;
    this.flush();
    const data = new Uint8Array(256 * tables.length);
    tables.forEach((t, i) => data.set(t, i * 256));
    gl.bindTexture(gl.TEXTURE_2D, this.remapTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 256, tables.length, 0, gl.RED, gl.UNSIGNED_BYTE, data);
    this.setNearest(gl.TEXTURE_2D);
    this.remapRows = tables.length;
    this.remapCopy = tables.map((t) => t.slice());
    if (this.tc) this.buildPlayerColours();
  }

  /**
   * The game palette without its fade (the colours true-colour frames take as each player's), and the fade (0..1):
   * the palette set with setPalette is already faded; true colours are faded as they are shown (COLOR_TC_FS).
   */
  setBasePalette(rgb: Uint8Array, fade: number): void {
    this.fade = fade;
    let changed = false;
    for (let i = 0; i < 768; i++) if (this.basePalette[i] !== rgb[i]) { changed = true; break; }
    if (changed) {
      this.basePalette.set(rgb.subarray(0, 768));
      if (this.tc) this.buildPlayerColours(), this.uploadBasePalette();
    }
    this.needsPresent = true;
  }

  /** basePalette onto its texture (uBasePal, texture unit 4) */
  private uploadBasePalette(): void {
    const gl = this.gl;
    this.flush();
    const data = new Uint8Array(256 * 4);
    for (let i = 0; i < 256; i++) data.set([this.basePalette[i * 3], this.basePalette[i * 3 + 1], this.basePalette[i * 3 + 2], 255], i * 4);
    gl.activeTexture(gl.TEXTURE4);
    if (!this.basePalTex) {
      this.basePalTex = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, this.basePalTex);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 256, 1);
      this.setNearest(gl.TEXTURE_2D);
    } else gl.bindTexture(gl.TEXTURE_2D, this.basePalTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, 1, gl.RGBA, gl.UNSIGNED_BYTE, data);
    gl.activeTexture(gl.TEXTURE0);
  }

  /**
   * The player's colours of true-colour frames (SPRITE_TC_FS uPlayer): for each remap row past the first, a 32 x 32 x 32
   * table from a colour to the one it takes: the colour transform (r, g, b, 1 to r, g, b) that best takes the colours the
   * row changes (the bomber's greens) to theirs, by least squares. One smooth transform, so that a shaded sphere stays
   * smooth: until 18 December 2026 each colour took the colour of its nearest changed index, made as light, and as the
   * original's remaps give neighbouring greens unrelated colours (one yellowish green blue, the next violet), the HD
   * bombs and bombers came out in bands, with rings around their highlights.
   */
  private buildPlayerColours(): void {
    const gl = this.gl;
    const rows = Math.max(1, this.remapCopy.length - 1);
    const pal = this.basePalette;
    const changed: number[] = [];
    for (let j = 1; j < 256; j++) if (this.remapCopy.some((t) => t[j] !== j)) changed.push(j);
    const data = new Uint8Array(32 * 32 * 32 * rows * 4);
    for (let k = 1; k <= rows; k++) {
      const t = this.remapCopy[k];
      const m = t && changed.length ? fitColours(changed.map((i) => [pal[i * 3], pal[i * 3 + 1], pal[i * 3 + 2], pal[t[i] * 3], pal[t[i] * 3 + 1], pal[t[i] * 3 + 2]])) : null;
      for (let b = 0; b < 32; b++) for (let g = 0; g < 32; g++) for (let r = 0; r < 32; r++) {
        const o = (((k - 1) * 32 + b) * 32 * 32 + g * 32 + r) * 4;
        const v = [(r * 255) / 31, (g * 255) / 31, (b * 255) / 31];
        for (let c = 0; c < 3; c++) data[o + c] = Math.max(0, Math.min(255, Math.round(m ? v[0] * m[0][c] + v[1] * m[1][c] + v[2] * m[2][c] + 255 * m[3][c] : v[c])));
        data[o + 3] = 255;
      }
    }
    this.flush();
    if (!this.playerTex) this.playerTex = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_3D, this.playerTex);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, 32, 32, 32 * rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    for (const w of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, w, gl.CLAMP_TO_EDGE);
    gl.activeTexture(gl.TEXTURE0);
    this.playerRows = rows;
  }

  private playerRows = 1;

  get remapCount(): number {
    return this.remapRows;
  }

  /** Create an indexed texture array (R8) with the given layers (each w*h indices). */
  createIndexedTexture(w: number, h: number, layers: Uint8Array[]): TextureHandle {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.R8, w, h, layers.length);
    layers.forEach((data, i) => {
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, w, h, 1, gl.RED, gl.UNSIGNED_BYTE, data);
    });
    this.setNearest(gl.TEXTURE_2D_ARRAY);
    return { tex, w, h, layers: layers.length };
  }

/**
   * An RGBA texture array of `layers` layers (true colour: setHdScale's `tc`), each filled by `fill(layer)` (a w * h * 4
   * array or a picture, closed once on the GPU), one at a time so that only one is held at once. Null when the GPU has
   * no room for it.
   */
  async createRgbaTexture(w: number, h: number, layers: number, fill: (layer: number) => Promise<Uint8Array | ImageBitmap>): Promise<TextureHandle | null> {
    const handle = this.allocRgbaTexture(w, h, layers);
    if (!handle) return null;
    for (let i = 0; i < layers; i++) {
      if (!this.uploadRgbaLayer(handle, i, await fill(i))) {
        this.deleteTexture(handle);
        return null;
      }
    }
    return handle;
  }

  /** An RGBA texture array of `layers` layers, empty (uploadRgbaLayer fills them); null when the GPU has no room for it. */
  allocRgbaTexture(w: number, h: number, layers: number): TextureHandle | null {
    const gl = this.gl;
    this.flush();
    while (gl.getError() !== gl.NO_ERROR) { /* earlier errors are not this one's */ }
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA8, w, h, layers);
    this.setNearest(gl.TEXTURE_2D_ARRAY);
    const oom = gl.getError() === gl.OUT_OF_MEMORY;
    if (this.curTex) gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.curTex.tex);
    if (oom) {
      gl.deleteTexture(tex);
      return null;
    }
    return { tex, w, h, layers, tc: true };
  }

  /** One layer of an RGBA texture array (a w * h * 4 array, or a picture, closed once on the GPU); false: no room. */
  uploadRgbaLayer(handle: TextureHandle, layer: number, data: Uint8Array | ImageBitmap): boolean {
    const gl = this.gl;
    this.flush();
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, handle.tex);
    if (data instanceof Uint8Array) gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, layer, handle.w, handle.h, 1, gl.RGBA, gl.UNSIGNED_BYTE, data);
    else gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, layer, handle.w, handle.h, 1, gl.RGBA, gl.UNSIGNED_BYTE, data);
    if (!(data instanceof Uint8Array)) data.close();
    const oom = gl.getError() === gl.OUT_OF_MEMORY;
    if (this.curTex) gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.curTex.tex);
    return !oom;
  }

  /** An indexed texture array (R8) of `layers` layers, empty (updateIndexedLayer fills them). */
  allocIndexedTexture(w: number, h: number, layers: number): TextureHandle {
    const gl = this.gl;
    this.flush();
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.R8, w, h, layers);
    this.setNearest(gl.TEXTURE_2D_ARRAY);
    if (this.curTex) gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.curTex.tex);
    return { tex, w, h, layers };
  }

  updateIndexedLayer(handle: TextureHandle, layer: number, data: Uint8Array): void {
    const gl = this.gl;
    this.flush();
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, handle.tex);
    gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, layer, handle.w, handle.h, 1, gl.RED, gl.UNSIGNED_BYTE, data);
    if (this.curTex) gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.curTex.tex);
  }

  deleteTexture(handle: TextureHandle): void {
    this.flush();
    if (this.curTex === handle) this.curTex = null;
    this.gl.deleteTexture(handle.tex);
    if (handle.rgba) this.gl.deleteTexture(handle.rgba);
  }

  /** Set palette from 256*3 8-bit RGB values. */
  setPalette(rgb: Uint8Array | number[]): void {
    for (let i = 0; i < 256; i++) {
      this.palette[i * 4] = rgb[i * 3];
      this.palette[i * 4 + 1] = rgb[i * 3 + 1];
      this.palette[i * 4 + 2] = rgb[i * 3 + 2];
      this.palette[i * 4 + 3] = 255;
    }
    this.paletteDirty = true;
  }

  setPaletteEntry(i: number, r: number, g: number, b: number): void {
    this.palette[i * 4] = r;
    this.palette[i * 4 + 1] = g;
    this.palette[i * 4 + 2] = b;
    this.paletteDirty = true;
  }

  markPaletteDirty(): void {
    this.paletteDirty = true;
  }

  private inFrame = false;

  beginFrame(): void {
    const gl = this.gl;
    this.inFrame = true;
    this.drawCalls = 0;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.viewport(0, 0, SCREEN_W * this.S, SCREEN_H * this.S);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.SCISSOR_TEST);
    if (this.tc) {
      gl.useProgram(this.spriteTcProg);
      gl.uniform2f(this.tcLocs.uTarget, SCREEN_W * this.S, SCREEN_H * this.S);
      gl.uniform1f(this.tcLocs.uPlayerRows, this.playerRows);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      this.div = -1;
      this.kindSet = -1;
      this.blendKind = -1;
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_3D, this.playerTex);
    } else if (this.S > 1) {
      gl.useProgram(this.spriteHdProg);
      gl.uniform2f(this.uTargetHdLoc, SCREEN_W * this.S, SCREEN_H * this.S);
      this.div = -1;
    } else {
      gl.useProgram(this.spriteProg);
      gl.uniform2f(this.uTargetLoc, SCREEN_W, SCREEN_H);
    }
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.remapTex);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindVertexArray(this.vao);
    this.curTex = null;
    this.clip = null;
  }

  /** Restrict drawing to a rectangle (screen coords, y down) or pass null to disable. */
  setClip(x0: number, y0: number, x1: number, y1: number): void;
  setClip(none: null): void;
  setClip(x0: number | null, y0 = 0, x1 = 0, y1 = 0): void {
    this.flush();
    const gl = this.gl;
    if (x0 === null) {
      this.clip = null;
      gl.disable(gl.SCISSOR_TEST);
      return;
    }
    this.clip = [x0, y0, x1, y1];
    gl.enable(gl.SCISSOR_TEST);
    // index target is stored y-up in GL; our projection maps screen y down to GL y up via flip below
    const S = this.S;
    gl.scissor(x0 * S, (SCREEN_H - y1) * S, Math.max(0, x1 - x0) * S, Math.max(0, y1 - y0) * S);
  }

  private push(tex: TextureHandle | null, dx: number, dy: number, w: number, h: number, sx: number, sy: number, layer: number, modeParam: number): void {
    if (w <= 0 || h <= 0) return;
    this.needsPresent = true;
    // drawing between frames (e.g. before the first one) goes into the persistent index buffer
    if (!this.inFrame) this.beginFrame();
    if (tex !== this.curTex && tex !== null) {
      this.flush();
      this.curTex = tex;
    }
    if (this.tc) {
      const cur = this.curTex;
      const mode = modeParam >> 12;
      const kind = !cur ? 0 : cur.tc ? (mode === DrawMode.Fill ? 3 : cur.tint ? 4 : mode === DrawMode.Mask ? 3 : 2) : cur.rgba ? 1 : 0;
      if (kind !== this.kind) {
        this.flush();
        this.kind = kind;
      }
    }
    if (this.count >= MAX_INSTANCES) this.flush();
    const o = this.count * INSTANCE_INTS;
    const a = this.inst;
    // flip y so that screen y=0 is the top row of the index buffer as read back by the present pass
    const S = this.S;
    a[o] = dx * S;
    a[o + 1] = (SCREEN_H - dy - h) * S;
    a[o + 2] = w * S;
    a[o + 3] = h * S;
    a[o + 4] = sx;
    a[o + 5] = sy;
    a[o + 6] = layer;
    a[o + 7] = modeParam;
    this.count++;
  }

  /**
   * Draw a w*h region of an indexed texture layer at (dx,dy) (top-left, screen pixels, y down).
   * Source rows are stored top-down in the texture.
   */
  draw(tex: TextureHandle, layer: number, sx: number, sy: number, w: number, h: number, dx: number, dy: number, remap = 0, mode: DrawMode = DrawMode.Sprite): void {
    this.pushFlipped(tex, dx, dy, w, h, sx, sy, layer, (mode << 12) | remap);
  }

  /** Draw with a solid color where the source texel is non-zero. */
  drawMask(tex: TextureHandle, layer: number, sx: number, sy: number, w: number, h: number, dx: number, dy: number, color: number): void {
    this.pushFlipped(tex, dx, dy, w, h, sx, sy, layer, (DrawMode.Mask << 12) | color);
  }

  fillRect(x: number, y: number, w: number, h: number, color: number): void {
    let x0 = Math.max(0, x), y0 = Math.max(0, y);
    const x1 = Math.min(SCREEN_W, x + w), y1 = Math.min(SCREEN_H, y + h);
    if (x1 <= x0 || y1 <= y0) return;
    this.push(this.curTex ?? this.dummy, x0, y0, x1 - x0, y1 - y0, 0, 0, 0, (DrawMode.Fill << 12) | color);
  }

  // Clips against the screen (so negative positions fit Int16 storage) and queues the quad.
  private pushFlipped(tex: TextureHandle, dx: number, dy: number, w: number, h: number, sx: number, sy: number, layer: number, modeParam: number): void {
    // Clip against the screen so that negative positions work with Int16 storage and partial sprites.
    let x0 = dx, y0 = dy, x1 = dx + w, y1 = dy + h;
    const ts = tex.scale ?? 1;
    if (x0 < 0) { sx -= x0 * ts; x0 = 0; }
    if (y0 < 0) { sy -= y0 * ts; y0 = 0; }
    if (x1 > SCREEN_W) x1 = SCREEN_W;
    if (y1 > SCREEN_H) y1 = SCREEN_H;
    if (x1 <= x0 || y1 <= y0) return;
    this.push(tex, x0, y0, x1 - x0, y1 - y0, sx, sy, layer, modeParam);
  }

  flush(): void {
    if (this.count === 0) return;
    const gl = this.gl;
    if (this.tc) {
      this.flushTc();
      return;
    }
    if (this.curTex) {
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.curTex.tex);
      if (this.S > 1) {
        const div = Math.max(1, Math.round(this.S / (this.curTex.scale ?? 1)));
        if (div !== this.div) {
          gl.uniform1i(this.uDivLoc, div);
          this.div = div;
        }
      }
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.inst, 0, this.count * INSTANCE_INTS);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.count);
    this.drawCalls++;
    this.count = 0;
  }

  private blendKind = -1;
  private divC = -1;
  private cScale = -1;

  /** flush() in true colour: the textures, targets and blending of the draws' kind (SPRITE_TC_FS uKind) */
  private flushTc(): void {
    const gl = this.gl;
    const t = this.curTex;
    const kind = this.kind;
    const L = this.tcLocs;
    if (kind !== this.kindSet) {
      gl.uniform1i(L.uKind, kind);
      this.kindSet = kind;
    }
    const blend = kind === 2 || kind === 4 ? 1 : 0;
    if (blend !== this.blendKind) {
      if (blend) {
        gl.drawBuffers([gl.NONE, gl.COLOR_ATTACHMENT1]);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      } else {
        gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
        gl.disable(gl.BLEND);
      }
      this.blendKind = blend;
    }
    if (t) {
      const ts = t.scale ?? 1;
      const div = Math.max(1, Math.round(this.S / ts));
      if (div !== this.div) {
        gl.uniform1i(L.uDiv, div);
        this.div = div;
      }
      if (t.tc) {
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, t.tex);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.dummy.tex);
      } else {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, t.tex);
        if (t.rgba) {
          const rs = t.rgbaScale ?? ts;
          const divC = Math.max(1, Math.round(this.S / rs));
          const cScale = Math.max(1, Math.round(rs / ts));
          if (divC !== this.divC) gl.uniform1i(L.uDivC, (this.divC = divC));
          if (cScale !== this.cScale) gl.uniform1i(L.uCScale, (this.cScale = cScale));
          gl.activeTexture(gl.TEXTURE2);
          gl.bindTexture(gl.TEXTURE_2D_ARRAY, t.rgba);
          gl.activeTexture(gl.TEXTURE0);
        }
      }
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.inst, 0, this.count * INSTANCE_INTS);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.count);
    this.drawCalls++;
    this.count = 0;
  }

  /**
   * Resize the canvas backing store to match its CSS size and compute the game viewport: the largest 4:3 picture in
   * the canvas, or in `box` (CSS pixels: a round played with the on-screen keys leaves them room).
   */
  layout(cssW: number, cssH: number, dpr: number, integerScale = false, box?: { x: number; y: number; w: number; h: number }): void {
    const pw = Math.max(1, Math.round(cssW * dpr));
    const ph = Math.max(1, Math.round(cssH * dpr));
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }
    const bx = box ? Math.round(box.x * dpr) : 0;
    const by = box ? Math.round(box.y * dpr) : 0;
    const bw = box ? Math.max(1, Math.floor(box.w * dpr)) : pw;
    const bh = box ? Math.max(1, Math.floor(box.h * dpr)) : ph;
    let scale = Math.min(bw / SCREEN_W, bh / SCREEN_H);
    if (integerScale && scale >= 1) scale = Math.floor(scale);
    const w = Math.round(SCREEN_W * scale);
    const h = Math.round(SCREEN_H * scale);
    const x = bx + Math.floor((bw - w) / 2);
    const y = by + Math.floor((bh - h) / 2);
    this.viewportPx = { x, y, w, h, scale };
    this.viewport = { x: x / dpr, y: y / dpr, w: w / dpr, h: h / dpr, scale: scale / dpr };
    this.needsPresent = true;
  }

  private viewportPx = { x: 0, y: 0, w: SCREEN_W, h: SCREEN_H, scale: 1 };
  /** something was drawn, or the palette or canvas size changed, since the last present */
  private needsPresent = true;

  endFrame(): void {
    this.flush();
    this.inFrame = false;
    // Display frames without new content (a 120 Hz screen shows each 60 Hz game frame twice) present
    // nothing: the canvas keeps showing the previous picture.
    if (!this.needsPresent && !this.paletteDirty) return;
    this.needsPresent = false;
    const gl = this.gl;
    gl.disable(gl.SCISSOR_TEST);
    if (this.paletteDirty) {
      gl.bindTexture(gl.TEXTURE_2D, this.paletteTex);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, 1, gl.RGBA, gl.UNSIGNED_BYTE, this.palette);
      this.paletteDirty = false;
    }
    // the picture in colour, at the game's size
    gl.disable(gl.BLEND);
    this.blendKind = -1;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.colorFbo);
    gl.viewport(0, 0, SCREEN_W * this.S, SCREEN_H * this.S);
    if (this.tc) {
      gl.useProgram(this.colorTcProg);
      gl.uniform1f(this.tcLocs.uFade, this.fade);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, this.tcTex);
    } else gl.useProgram(this.colorProg);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.indexTex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.paletteTex);
    gl.bindVertexArray(this.presentVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // then enlarged onto the screen
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(this.presentProg);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.colorTex);
    const L = this.presentLocs;
    gl.uniform1i(L.uColor, 0);
    gl.uniform2f(L.uSrcSize, SCREEN_W * this.S, SCREEN_H * this.S);
    const v = this.viewportPx;
    // gl_FragCoord origin is bottom-left
    gl.uniform4f(L.uViewport, v.x, this.canvas.height - v.y - v.h, v.w, v.h);
    const scale = v.scale / this.S;
    gl.uniform1f(L.uScale, scale);
    gl.uniform4f(L.uBorder, 0, 0, 0, 1);
    const integral = Math.abs(scale - Math.round(scale)) < 1e-6;
    gl.uniform1i(L.uSharp, this.sharp && !integral ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
    this.drawCalls += 2;
  }

  /**
   * Copy what has been drawn so far into a 640x480 indexed texture (rows top-down, like every other
   * texture), so that a frozen screen can be redrawn under a modal dialog the way GNW keeps the window
   * contents below it. Pass the previous handle to reuse its storage.
   */
  snapshot(reuse: TextureHandle | null = null): TextureHandle {
    this.flush();
    const gl = this.gl;
    const S = this.S;
    if (reuse && reuse.w !== SCREEN_W * S) {
      this.deleteTexture(reuse);
      reuse = null;
    }
    const handle = reuse ?? this.createIndexedTexture(SCREEN_W * S, SCREEN_H * S, [new Uint8Array(SCREEN_W * SCREEN_H * S * S)]);
    handle.scale = S;
    if (!this.snapFbo) this.snapFbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.fbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.snapFbo);
    gl.framebufferTextureLayer(gl.DRAW_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, handle.tex, 0, 0);
    const scissor = gl.isEnabled(gl.SCISSOR_TEST);
    gl.disable(gl.SCISSOR_TEST);
    // the index target is stored bottom-up: flip while copying
    gl.blitFramebuffer(0, 0, SCREEN_W * S, SCREEN_H * S, 0, SCREEN_H * S, SCREEN_W * S, 0, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    // in true colour, the colours too
    if (this.tc) {
      if (!handle.rgba) {
        handle.rgba = gl.createTexture()!;
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, handle.rgba);
        gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA8, SCREEN_W * S, SCREEN_H * S, 1);
        this.setNearest(gl.TEXTURE_2D_ARRAY);
        if (this.curTex) gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.curTex.tex);
      }
      handle.rgbaScale = S;
      gl.framebufferTextureLayer(gl.DRAW_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, handle.rgba, 0, 0);
      gl.readBuffer(gl.COLOR_ATTACHMENT1);
      gl.blitFramebuffer(0, 0, SCREEN_W * S, SCREEN_H * S, 0, SCREEN_H * S, SCREEN_W * S, 0, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.readBuffer(gl.COLOR_ATTACHMENT0);
    } else if (handle.rgba) {
      gl.deleteTexture(handle.rgba);
      handle.rgba = undefined;
    }
    if (scissor) gl.enable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    return handle;
  }

  private snapFbo: WebGLFramebuffer | null = null;

  /**
   * Read back the current index buffer (for tests). Must be called after drawing, before endFrame. `full`: at the
   * buffer's own size (hdScale times the game's), not one pixel per pixel of the game.
   */
  readIndices(full = false): Uint8Array {
    this.flush();
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    const S = this.S;
    const rgba = new Uint8Array(SCREEN_W * SCREEN_H * S * S * 4);
    gl.readPixels(0, 0, SCREEN_W * S, SCREEN_H * S, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
    return flipIndices(rgba, S, full);
  }

  /** The HD picture is in true colour (setHdScale's `tc`). */
  get trueColour(): boolean {
    return this.tc;
  }

  /** readColoursAsync, waiting for the GPU (as readIndices does). */
  readColours(): Uint8Array | null {
    if (!this.tc) return null;
    this.flush();
    const gl = this.gl;
    const S = this.S, w = SCREEN_W * S, h = SCREEN_H * S;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.readBuffer(gl.COLOR_ATTACHMENT1);
    const rgba = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
    gl.readBuffer(gl.COLOR_ATTACHMENT0);
    const out = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) out.set(rgba.subarray(y * w * 4, (y + 1) * w * 4), (h - 1 - y) * w * 4);
    return out;
  }

  /**
   * In true colour, the colours drawn so far (readIndicesAsync's way), premultiplied RGBA, top row first, at the
   * picture's own size; null when the picture is in indices only.
   */
  async readColoursAsync(): Promise<Uint8Array | null> {
    if (!this.tc) return null;
    this.flush();
    const gl = this.gl;
    const S = this.S, w = SCREEN_W * S, h = SCREEN_H * S;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.readBuffer(gl.COLOR_ATTACHMENT1);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buf);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, w * h * 4, gl.STREAM_READ);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    gl.readBuffer(gl.COLOR_ATTACHMENT0);
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    try {
      for (let i = 0; sync && i < 300; i++) {
        const st = gl.clientWaitSync(sync, 0, 0);
        if (st === gl.ALREADY_SIGNALED || st === gl.CONDITION_SATISFIED || st === gl.WAIT_FAILED) break;
        await new Promise((done) => setTimeout(done, 8));
      }
      const rgba = new Uint8Array(w * h * 4);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buf);
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, rgba);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      // bottom-up to top-down
      const out = new Uint8Array(w * h * 4);
      for (let y = 0; y < h; y++) out.set(rgba.subarray(y * w * 4, (y + 1) * w * 4), (h - 1 - y) * w * 4);
      return out;
    } finally {
      if (sync) gl.deleteSync(sync);
      gl.deleteBuffer(buf);
    }
  }

  /**
   * readIndices without waiting for the GPU: the pixels are copied into a buffer on the GPU side and fetched once
   * a fence says the copy is done (a synchronous readPixels held the main thread for up to 160 ms on a Google TV
   * Streamer while the GPU caught up). Call it after drawing; drawing over the buffer afterwards is safe.
   */
  async readIndicesAsync(full = false): Promise<Uint8Array> {
    this.flush();
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buf);
    const S = this.S;
    gl.bufferData(gl.PIXEL_PACK_BUFFER, SCREEN_W * SCREEN_H * S * S * 4, gl.STREAM_READ);
    gl.readPixels(0, 0, SCREEN_W * S, SCREEN_H * S, gl.RGBA, gl.UNSIGNED_BYTE, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    try {
      for (let i = 0; sync && i < 300; i++) {
        const st = gl.clientWaitSync(sync, 0, 0);
        if (st === gl.ALREADY_SIGNALED || st === gl.CONDITION_SATISFIED || st === gl.WAIT_FAILED) break;
        await new Promise((done) => setTimeout(done, 8));
      }
      const rgba = new Uint8Array(SCREEN_W * SCREEN_H * S * S * 4);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buf);
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, rgba);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      return flipIndices(rgba, S, full);
    } finally {
      if (sync) gl.deleteSync(sync);
      gl.deleteBuffer(buf);
    }
  }
}

export function identityTable(): Uint8Array {
  const t = new Uint8Array(256);
  for (let i = 0; i < 256; i++) t[i] = i;
  return t;
}

/** The index channel of a bottom-up RGBA read-back, top row first, at the game's size (an HD one: every S-th pixel;
 *  `full`: every pixel). */
function flipIndices(rgba: Uint8Array, S = 1, full = false): Uint8Array {
  if (full && S > 1) {
    const w = SCREEN_W * S, h = SCREEN_H * S;
    const out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      const src = y * w * 4, dst = (h - 1 - y) * w;
      for (let x = 0; x < w; x++) out[dst + x] = rgba[src + x * 4];
    }
    return out;
  }
  const out = new Uint8Array(SCREEN_W * SCREEN_H);
  const rw = SCREEN_W * S;
  for (let y = 0; y < SCREEN_H; y++) {
    for (let x = 0; x < SCREEN_W; x++) {
      out[(SCREEN_H - 1 - y) * SCREEN_W + x] = rgba[((y * S) * rw + x * S) * 4];
    }
  }
  return out;
}

/**
 * The least-squares colour transform of pairs [r, g, b, r', g', b'] (0..255): rows 0..2 the weights of r, g and b in
 * each output channel, row 3 the offset (times 255). A slight ridge keeps it defined with few pairs.
 */
export function fitColours(pairs: number[][]): number[][] {
  const m = Array.from({ length: 4 }, () => new Array<number>(7).fill(0));
  for (const p of pairs) {
    const x = [p[0], p[1], p[2], 255];
    for (let a = 0; a < 4; a++) {
      for (let b = 0; b < 4; b++) m[a][b] += x[a] * x[b];
      for (let c = 0; c < 3; c++) m[a][4 + c] += x[a] * p[3 + c];
    }
  }
  for (let a = 0; a < 4; a++) m[a][a] += 1;
  for (let c = 0; c < 4; c++) {
    let p = c;
    for (let r = c + 1; r < 4; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
    [m[c], m[p]] = [m[p], m[c]];
    for (let r = 0; r < 4; r++) {
      if (r === c) continue;
      const f = m[r][c] / m[c][c];
      for (let q = c; q < 7; q++) m[r][q] -= f * m[c][q];
    }
  }
  return m.map((row, a) => [0, 1, 2].map((c) => row[4 + c] / row[a]));
}
