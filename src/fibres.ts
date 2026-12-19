/* WebGL2 light-fibre renderer: instanced ribbon strands, bead sprites, two-level bloom. */

export type Uniforms = Record<string, number | number[] | Float32Array>;

export interface Palette {
  stage: string;
  hi: string;
  main: string;
  deep: string;
}

const COMMON = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
uniform mat4 uVP;
uniform vec2 uRes;
uniform float uDpr, uTime;
uniform vec3 uHi, uGold, uDeep;
uniform int uMode;
uniform float uCount, uDensity, uAlpha, uWidth, uFocus, uDof;
uniform vec3 uPos;
uniform float uYaw, uObjZ;
uniform vec2 uOrigin, uStemStart;
uniform float uLen, uSpread, uDroop, uWave, uCurl, uReveal, uStemReveal, uLayers, uLensFrac, uZSpread;
uniform float uWallX, uWallSoft, uWallFloor, uWallOn;
uniform float uRoll, uTiltHG, uTilt, uScale, uHornLen, uHornR, uRingR, uRingH, uTwist, uMixH, uMixT, uBundleR, uSnap, uSatin;
uniform vec3 uPath[16];
uniform float uIrisIn, uIrisOut;

const float TAU = 6.2831853;

vec3 rotX(vec3 p, float a){ float c = cos(a), s = sin(a); return vec3(p.x, c*p.y - s*p.z, s*p.y + c*p.z); }
vec3 rotZ(vec3 p, float a){ float c = cos(a), s = sin(a); return vec3(c*p.x - s*p.y, s*p.x + c*p.y, p.z); }

float fanLen(vec4 a, vec4 b){ return uLen * (0.72 + 0.42*b.x); }
float ragged(vec4 a){ return (fract(a.y*13.7 + a.w*3.1) - 0.5) * 0.035; }

vec3 objXform(vec3 q){
  float c = cos(uYaw), s = sin(uYaw);
  vec3 r = vec3(c*q.x + s*q.z, q.y, -s*q.x + c*q.z);
  r.z += uObjZ;
  return r;
}

vec3 fanLocal(vec4 a, vec4 b, float s){
  float L = fanLen(a, b);
  float v = a.x*2.0 - 1.0;
  v = sign(v) * pow(abs(v), 0.62);
  if (a.y < uLayers) v = (floor((v*0.5 + 0.5)*6.0 + 0.5)/6.0)*2.0 - 1.0 + (a.z - 0.5)*0.05;
  float th = v * uSpread * 0.5;
  float s0 = L * (0.08 + 0.16*a.w);
  float freq = 1.6 + 2.0*b.z;
  float ph = b.w * TAU;
  float spd = 0.5 + 0.8*a.z;
  float amp = uWave * (0.45 + 0.55*fract(b.z*7.13 + a.w));
  float curl = b.w * (1.0 - b.z) * th * 0.55 * uCurl * (0.4 + 1.2*fract(a.z*5.3));
  vec2 p = vec2(0.0);
  float ds = s / 20.0;
  for (int i = 0; i < 20; i++) {
    float si = (float(i) + 0.5) * ds;
    float u = si / L;
    float k = si / s0;
    float bend = mix(1.0 - exp(-k), 1.0 - exp(-k*k), b.y);
    float h = th*bend + curl*min(u*2.2, 2.0);
    h += amp * sin(si*freq + ph - uTime*spd*1.4) * smoothstep(0.0, 0.35, u);
    if (h > -1.62) h = max(h - uDroop*u*u*1.6, -1.62);
    p += vec2(cos(h), sin(h)) * ds;
  }
  p.x = -p.x;
  float az = (a.z - 0.5) * 1.4 * uZSpread;
  float z = p.x * sin(az) * 0.45;
  if (fract(a.w*7.31 + b.y*3.7) < uLensFrac) z += 3.0 + 1.4*fract(b.x*13.1);
  return vec3(p, z);
}

float stemLen(){ return length(uOrigin - uStemStart); }

vec3 fanWorld(vec4 a, vec4 b, float s){
  float sl = stemLen();
  vec3 q;
  if (s < sl) q = vec3(mix(uStemStart, uOrigin, s / max(sl, 1e-4)), 0.0);
  else q = vec3(uOrigin, 0.0) + fanLocal(a, b, s - sl);
  return objXform(q);
}

vec3 pathAt(float x){
  float f = clamp(x, 0.0, 1.0) * 15.0;
  int i = int(min(floor(f), 14.0));
  float u = f - float(i);
  vec3 p0 = uPath[max(i - 1, 0)], p1 = uPath[i], p2 = uPath[i + 1], p3 = uPath[min(i + 2, 15)];
  return 0.5 * ((2.0*p1) + (-p0 + p2)*u + (2.0*p0 - 5.0*p1 + 4.0*p2 - p3)*u*u + (-p0 + 3.0*p1 - 3.0*p2 + p3)*u*u*u);
}

float gSatin = 1.0;

vec3 tubeWorld(vec4 a, vec4 b, float t){
  float ph = a.x * TAU;
  ph = mix(ph, floor(a.x*72.0)/72.0*TAU, uSnap);
  float wob = sin(t*9.0 + b.w*TAU - uTime*(0.8 + a.z)) * 0.03 * (1.0 - uMixH);
  float rr = mix(0.012, uHornR, pow(t, 1.35)) * mix(0.3, 1.0, sqrt(b.y));
  vec3 pH = vec3(-t*uHornLen, rr*cos(ph) + wob*t, rr*sin(ph));
  vec3 A = vec3(uRingH, uRingR*cos(ph), uRingR*sin(ph));
  vec3 B = vec3(-uRingH, uRingR*cos(ph + uTwist), uRingR*sin(ph + uTwist));
  vec3 pG = mix(A, B, t);
  pG.yz += vec2(sin(uTime*0.9 + b.w*TAU), cos(uTime*0.7 + a.w*TAU)) * 0.006;
  vec3 pHG = rotX(rotZ(mix(pH, pG, uMixH), uRoll), uTiltHG);
  vec3 p = pHG;
  gSatin = 1.0;
  if (uMixT > 0.0) {
    vec3 c0 = pathAt(t), c1 = pathAt(t + 0.003), cm = pathAt(t - 0.003);
    vec3 T = normalize(c1 - cm + vec3(1e-5, 0.0, 0.0));
    vec3 N = normalize(cross(T, vec3(0.0, 0.0, 1.0)));
    vec3 Bn = cross(T, N);
    float br = uBundleR * (0.55 + 0.45*b.y);
    vec3 pT = c0 + br*(cos(ph)*N + sin(ph)*Bn);
    float rim = cos(ph)*cos(ph);
    gSatin = mix(1.0, mix(1.5, 0.12, rim), uSatin);
    p = mix(pHG, pT, uMixT);
  }
  return rotX(p, uTilt) * uScale + uPos;
}

vec3 irisWorld(vec4 a, vec4 b, float t){
  float ang = a.x*TAU + uTime*0.03;
  float ro = uIrisOut * (0.86 + 0.24*b.x);
  float r = mix(uIrisIn * (0.9 + 0.2*b.y), ro, t);
  vec3 p = vec3(r*cos(ang), r*sin(ang), -t*ro*0.35 + sin(uTime*0.7 + b.w*TAU)*0.01);
  return rotX(p, uTilt) * uScale + uPos;
}
`;

const STRAND_VS = COMMON + /* glsl */ `
in vec2 aV;
in vec4 aA;
in vec4 aB;
out float vX;
out vec3 vCol;
out float vAlpha;

vec3 P(float t){
  if (uMode == 0) {
    float vis = uStemReveal*stemLen() + uReveal*fanLen(aA, aB);
    return fanWorld(aA, aB, t*vis);
  }
  if (uMode == 1) return tubeWorld(aA, aB, t*uReveal);
  return irisWorld(aA, aB, t);
}

void main(){
  float t = aV.x;
  float side = aV.y;
  float rank = (float(gl_InstanceID) + 0.5) / uCount;
  float dt = 1.0/96.0;
  vec3 pa = P(max(t - dt, 0.0));
  vec3 pb = P(min(t + dt, 1.0));
  vec3 p = P(t);
  float satin = gSatin;
  vec4 c = uVP * vec4(p, 1.0);
  vec4 ca = uVP * vec4(pa, 1.0);
  vec4 cb = uVP * vec4(pb, 1.0);
  if (c.w < 0.08 || ca.w < 0.08 || cb.w < 0.08) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vAlpha = 0.0; return; }
  vec2 sa = ca.xy/ca.w * 0.5 * uRes;
  vec2 sb = cb.xy/cb.w * 0.5 * uRes;
  vec2 dir = sb - sa;
  if (dot(dir, dir) < 1e-8) dir = vec2(1.0, 0.0);
  vec2 n = normalize(vec2(-dir.y, dir.x));
  float w = c.w;
  float base = uWidth * uDpr * (6.0/w) * (0.55 + 0.9*aB.x);
  float blur = abs(w - uFocus) * uDof * uDpr;
  float tot = base + blur;
  float alpha = uAlpha * (0.55 + 0.9*aB.w) * base / max(tot, 1e-4);
  if (tot < 1.0) { alpha *= tot; tot = 1.0; }
  float half_ = tot * 1.3;
  gl_Position = c + vec4(n * side * half_ / (0.5*uRes) * c.w, 0.0, 0.0);
  vX = side * 1.3;

  float outer = abs(aA.x*2.0 - 1.0);
  float far = smoothstep(0.25, 1.0, t);
  vec3 col = mix(uGold, uDeep, clamp(far*0.85 + (uMode == 0 ? outer*0.35 : 0.0), 0.0, 1.0));
  if (uMode != 2) alpha *= smoothstep(1.0, 0.94, t);
  alpha *= smoothstep(uDensity + 0.02, uDensity - 0.02, rank);
  if (uMode == 0 && uWallOn > 0.0) {
    float sx = c.x/c.w*0.5 + 0.5;
    float edge = uWallX + ragged(aA);
    float f = mix(uWallFloor, 1.0, smoothstep(edge - uWallSoft, edge + uWallSoft, sx));
    alpha *= mix(1.0, f, uWallOn);
  }
  if (uMode == 1) {
    alpha *= satin;
    col = mix(col, uGold, uMixH*0.5);
  }
  if (uMode == 2) {
    col = mix(uHi, mix(uGold, uDeep, t), smoothstep(0.0, 0.35, t));
    alpha *= mix(1.1, 0.7, t);
  }
  vCol = col;
  vAlpha = alpha;
}
`;

const STRAND_FS = /* glsl */ `#version 300 es
precision highp float;
uniform vec3 uHi;
in float vX;
in vec3 vCol;
in float vAlpha;
out vec4 o;
void main(){
  float x = vX;
  float body = exp(-x*x*2.4);
  float core = exp(-x*x*14.0);
  o = vec4((vCol*body + uHi*core*0.55) * vAlpha, 1.0);
}
`;

const BEAD_VS = COMMON + /* glsl */ `
uniform int uBeadMode;
uniform float uBeadGlow, uBeadScale, uParallax, uNodeSize;
uniform vec3 uNodeWorld;
in vec2 aCorner;
in vec4 aA;
in vec4 aB;
in vec4 aC;
in float aRank;
out vec2 vUV;
out vec3 vCol;
out float vA;
out float vSoft;

void main(){
  vec4 clip = vec4(2.0, 2.0, 2.0, 1.0);
  float size = 0.0;
  float a = 0.0;
  float soft = 0.0;
  vec3 col = uGold;
  if (uBeadMode == 0) {
    float L = fanLen(aA, aB);
    float sl = stemLen();
    float vis = uStemReveal*sl + uReveal*L;
    float edge = uWallX + ragged(aA) - 0.008;
    vec3 pPrev = fanWorld(aA, aB, sl);
    vec4 cp = uVP * vec4(pPrev, 1.0);
    float xPrev = cp.x/cp.w*0.5 + 0.5;
    float sPrev = sl;
    bool found = false;
    vec3 hit = pPrev;
    float sHit = sl;
    for (int i = 1; i <= 28; i++) {
      float s = mix(sl, vis, float(i)/28.0);
      vec3 p = fanWorld(aA, aB, s);
      vec4 c = uVP * vec4(p, 1.0);
      float x = c.x/c.w*0.5 + 0.5;
      if (!found && x < edge && xPrev >= edge) {
        float u = (xPrev - edge) / max(xPrev - x, 1e-5);
        hit = mix(pPrev, p, u);
        sHit = mix(sPrev, s, u);
        found = true;
      }
      pPrev = p; xPrev = x; sPrev = s;
    }
    if (found) {
      a = 0.7 + 1.2*fract(aC.y*7.7);
      if (aC.x >= 0.62) {
        hit = fanWorld(aA, aB, max(sl, sHit - aC.y*0.22*L));
        a *= 0.35 + 0.65*(0.5 + 0.5*sin(uTime*(1.5 + 2.0*aC.z) + aC.w*40.0));
      }
      hit.x += (aC.z - 0.5) * 0.02;
      clip = uVP * vec4(hit, 1.0);
      float r = aC.z;
      size = min((3.0 + r*r*10.0) * (6.0/clip.w), 13.0) * uBeadScale;
      if (aC.w < 0.07 && aC.x < 0.62) { size = min(size*7.0, 110.0); a = 0.16; soft = 1.0; }
      size *= uDpr;
      a *= uBeadGlow * smoothstep(uDensity + 0.02, uDensity - 0.02, aRank);
      col = mix(uHi, uGold, 0.35);
    }
  } else if (uBeadMode == 1) {
    float x = fract(aC.x - uTime*0.008*(0.4 + aC.y)) * 1.3 - 0.15;
    float y = aC.y + 0.035*sin(uTime*0.4 + aC.z*TAU) - uParallax*(0.3 + aC.w);
    clip = vec4(x*2.0 - 1.0, 1.0 - y*2.0, 0.0, 1.0);
    size = (10.0 + aC.z*aC.z*150.0) * uDpr * uBeadScale;
    a = 0.42 * uBeadGlow * (0.4 + 0.6*aC.w);
    soft = 1.0;
    col = mix(uGold, uDeep, aC.w);
  } else {
    clip = uVP * vec4(uNodeWorld, 1.0);
    size = uNodeSize * uDpr;
    a = uBeadGlow;
    col = uHi;
  }
  gl_Position = clip + vec4(aCorner * size / (0.5*uRes) * clip.w, 0.0, 0.0);
  vUV = aCorner;
  vCol = col;
  vA = a;
  vSoft = soft;
}
`;

const BEAD_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUV;
in vec3 vCol;
in float vA;
in float vSoft;
out vec4 o;
void main(){
  float d = dot(vUV, vUV);
  if (d > 1.0) discard;
  float sharp = exp(-d*5.0) + exp(-d*28.0)*0.9;
  float disc = smoothstep(1.0, 0.55, sqrt(d))*0.75 + exp(-d*3.0)*0.25;
  o = vec4(vCol * mix(sharp, disc, vSoft) * vA, 1.0);
}
`;

const QUAD_VS = /* glsl */ `#version 300 es
in vec2 aP;
out vec2 vUv;
void main(){ vUv = aP*0.5 + 0.5; gl_Position = vec4(aP, 0.0, 1.0); }
`;

const BLUR_FS = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec2 uDir;
in vec2 vUv;
out vec4 o;
void main(){
  float w[5] = float[](0.2270270, 0.1945946, 0.1216216, 0.0540541, 0.0162162);
  vec3 c = texture(uTex, vUv).rgb * w[0];
  for (int i = 1; i < 5; i++) {
    c += texture(uTex, vUv + uDir*float(i)).rgb * w[i];
    c += texture(uTex, vUv - uDir*float(i)).rgb * w[i];
  }
  o = vec4(c, 1.0);
}
`;

const COPY_FS = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec2 uTexel;
in vec2 vUv;
out vec4 o;
void main(){
  vec3 c = texture(uTex, vUv + uTexel*vec2(-1.0,-1.0)).rgb + texture(uTex, vUv + uTexel*vec2(1.0,-1.0)).rgb
         + texture(uTex, vUv + uTexel*vec2(-1.0,1.0)).rgb + texture(uTex, vUv + uTexel*vec2(1.0,1.0)).rgb;
  o = vec4(c*0.25, 1.0);
}
`;

const COMPOSITE_FS = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D uSharp, uB4, uB8;
uniform vec3 uStage;
uniform float uExposure;
in vec2 vUv;
out vec4 o;
void main(){
  vec3 c = texture(uSharp, vUv).rgb + texture(uB4, vUv).rgb*0.26 + texture(uB8, vUv).rgb*0.34;
  vec3 m = 1.0 - exp(-c*0.95*uExposure);
  vec3 lin = uStage + m*(1.0 - uStage);
  o = vec4(sqrt(lin), 1.0);
}
`;

function hexLin(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', ''), 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  return [r * r, g * g, b * b];
}

function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Prog {
  p: WebGLProgram;
  loc: Map<string, WebGLUniformLocation | null>;
  types: Map<string, number>;
}

interface Target {
  fb: WebGLFramebuffer;
  tex: WebGLTexture;
  w: number;
  h: number;
}

export interface BeadLayer {
  vao: WebGLVertexArrayObject;
  count: number;
}

export class Fibres {
  gl: WebGL2RenderingContext;
  canvas: HTMLCanvasElement;
  dpr = 1;
  w = 0;
  h = 0;
  private strand: Prog;
  private bead: Prog;
  private blur: Prog;
  private copy: Prog;
  private comp: Prog;
  private strandVao: WebGLVertexArrayObject;
  private quadVao: WebGLVertexArrayObject;
  beadWall: BeadLayer;
  beadWall2: BeadLayer;
  beadBokeh: BeadLayer;
  beadNode: BeadLayer;
  private half: boolean;
  private targets: Record<string, Target> = {};
  private palette: Record<string, [number, number, number]>;
  readonly maxStrands = 720;

  static create(canvas: HTMLCanvasElement, palette: Palette): Fibres | null {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, premultipliedAlpha: false, powerPreference: 'high-performance' });
    if (!gl) return null;
    try {
      return new Fibres(canvas, gl, palette);
    } catch (e) {
      console.warn('fibres disabled:', e);
      return null;
    }
  }

  private constructor(canvas: HTMLCanvasElement, gl: WebGL2RenderingContext, palette: Palette) {
    this.canvas = canvas;
    this.gl = gl;
    this.half = !!gl.getExtension('EXT_color_buffer_float');
    this.palette = {
      uStage: hexLin(palette.stage),
      uHi: hexLin(palette.hi),
      uGold: hexLin(palette.main),
      uDeep: hexLin(palette.deep),
    };
    this.strand = this.program(STRAND_VS, STRAND_FS);
    this.bead = this.program(BEAD_VS, BEAD_FS);
    this.blur = this.program(QUAD_VS, BLUR_FS);
    this.copy = this.program(QUAD_VS, COPY_FS);
    this.comp = this.program(QUAD_VS, COMPOSITE_FS);

    const rnd = mulberry(20261219);
    const seeds = new Float32Array(this.maxStrands * 8);
    for (let i = 0; i < seeds.length; i++) seeds[i] = rnd();
    const seedBuf = this.buffer(seeds);

    const verts = new Float32Array(97 * 4);
    for (let i = 0; i <= 96; i++) {
      verts.set([i / 96, -1, i / 96, 1], i * 4);
    }
    this.strandVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.strandVao);
    this.attrib(this.strand.p, 'aV', this.buffer(verts), 2, 8, 0, 0);
    this.attrib(this.strand.p, 'aA', seedBuf, 4, 32, 0, 1);
    this.attrib(this.strand.p, 'aB', seedBuf, 4, 32, 16, 1);
    gl.bindVertexArray(null);

    const makeBeads = (count: number, strands: number, seed: number): BeadLayer => {
      const r = mulberry(seed);
      const data = new Float32Array(count * 13);
      for (let i = 0; i < count; i++) {
        const j = Math.floor(r() * strands);
        data.set(seeds.subarray(j * 8, j * 8 + 8), i * 13);
        data.set([r(), r(), r(), r(), (j + 0.5) / strands], i * 13 + 8);
      }
      const buf = this.buffer(data);
      const vao = gl.createVertexArray()!;
      gl.bindVertexArray(vao);
      this.attrib(this.bead.p, 'aCorner', this.buffer(new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1])), 2, 8, 0, 0);
      this.attrib(this.bead.p, 'aA', buf, 4, 52, 0, 1);
      this.attrib(this.bead.p, 'aB', buf, 4, 52, 16, 1);
      this.attrib(this.bead.p, 'aC', buf, 4, 52, 32, 1);
      this.attrib(this.bead.p, 'aRank', buf, 1, 52, 48, 1);
      gl.bindVertexArray(null);
      return { vao, count };
    };
    this.beadWall = makeBeads(300, 300, 7);
    this.beadWall2 = makeBeads(300, 460, 11);
    this.beadBokeh = makeBeads(30, 300, 13);
    this.beadNode = makeBeads(1, 1, 17);

    this.quadVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.quadVao);
    for (const pr of [this.blur, this.copy, this.comp]) {
      this.attrib(pr.p, 'aP', this.buffer(new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1])), 2, 8, 0, 0);
    }
    gl.bindVertexArray(null);
  }

  private buffer(data: Float32Array) {
    const gl = this.gl;
    const b = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    return b;
  }

  private attrib(p: WebGLProgram, name: string, buf: WebGLBuffer, size: number, stride: number, offset: number, divisor: number) {
    const gl = this.gl;
    const loc = gl.getAttribLocation(p, name);
    if (loc < 0) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, offset);
    gl.vertexAttribDivisor(loc, divisor);
  }

  private program(vs: string, fs: string): Prog {
    const gl = this.gl;
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader');
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, sh(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'link');
    const loc = new Map<string, WebGLUniformLocation | null>();
    const types = new Map<string, number>();
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) as number;
    for (let i = 0; i < n; i++) {
      const info = gl.getActiveUniform(p, i)!;
      const name = info.name.replace(/\[0\]$/, '');
      loc.set(name, gl.getUniformLocation(p, info.name));
      types.set(name, info.type);
    }
    return { p, loc, types };
  }

  private set(pr: Prog, u: Uniforms) {
    const gl = this.gl;
    for (const k in u) {
      const l = pr.loc.get(k);
      if (!l) continue;
      const v = u[k];
      const t = pr.types.get(k);
      if (t === gl.INT || t === gl.SAMPLER_2D) gl.uniform1i(l, v as number);
      else if (t === gl.FLOAT) gl.uniform1f(l, v as number);
      else if (t === gl.FLOAT_VEC2) gl.uniform2fv(l, v as number[]);
      else if (t === gl.FLOAT_VEC3) gl.uniform3fv(l, v as number[]);
      else if (t === gl.FLOAT_MAT4) gl.uniformMatrix4fv(l, false, v as Float32Array);
    }
  }

  private target(name: string, w: number, h: number): Target {
    const gl = this.gl;
    const old = this.targets[name];
    if (old && old.w === w && old.h === h) return old;
    if (old) {
      gl.deleteFramebuffer(old.fb);
      gl.deleteTexture(old.tex);
    }
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    if (this.half) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fb = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    const t = { fb, tex, w, h };
    this.targets[name] = t;
    return t;
  }

  resize(cssW: number, cssH: number, maxDpr = 1.6) {
    this.dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    this.w = Math.max(1, Math.round(cssW * this.dpr));
    this.h = Math.max(1, Math.round(cssH * this.dpr));
    if (this.canvas.width !== this.w) this.canvas.width = this.w;
    if (this.canvas.height !== this.h) this.canvas.height = this.h;
  }

  /** Starts a frame: clears the HDR target and sets globals for both programs. */
  begin(globals: Uniforms) {
    const gl = this.gl;
    const main = this.target('main', this.w, this.h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, main.fb);
    gl.viewport(0, 0, this.w, this.h);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    const g = { ...globals, ...this.palette, uRes: [this.w, this.h], uDpr: this.dpr };
    gl.useProgram(this.bead.p);
    this.set(this.bead, g);
    gl.useProgram(this.strand.p);
    this.set(this.strand, g);
  }

  strands(u: Uniforms, count: number) {
    if (count <= 0 || (u.uAlpha as number) <= 0.0005) return;
    const gl = this.gl;
    gl.useProgram(this.strand.p);
    this.set(this.strand, { ...u, uCount: count });
    gl.bindVertexArray(this.strandVao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 194, count);
  }

  beads(layer: BeadLayer, mode: number, u: Uniforms) {
    if ((u.uBeadGlow as number) <= 0.0005) return;
    const gl = this.gl;
    gl.useProgram(this.bead.p);
    this.set(this.bead, { ...u, uBeadMode: mode });
    gl.bindVertexArray(layer.vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, layer.count);
  }

  /** Bloom + tone map to the canvas. */
  end(exposure = 1) {
    const gl = this.gl;
    gl.disable(gl.BLEND);
    gl.bindVertexArray(this.quadVao);
    const main = this.targets.main;
    const w4 = Math.max(1, Math.round(this.w / 4));
    const h4 = Math.max(1, Math.round(this.h / 4));
    const w8 = Math.max(1, Math.round(this.w / 8));
    const h8 = Math.max(1, Math.round(this.h / 8));
    const a4 = this.target('a4', w4, h4);
    const b4 = this.target('b4', w4, h4);
    const a8 = this.target('a8', w8, h8);
    const b8 = this.target('b8', w8, h8);

    const pass = (pr: Prog, src: Target, dst: Target, u: Uniforms) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fb);
      gl.viewport(0, 0, dst.w, dst.h);
      gl.useProgram(pr.p);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, src.tex);
      this.set(pr, { uTex: 0, ...u });
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };
    pass(this.copy, main, a4, { uTexel: [1 / main.w, 1 / main.h] });
    for (let i = 0; i < 2; i++) {
      pass(this.blur, a4, b4, { uDir: [1 / w4, 0] });
      pass(this.blur, b4, a4, { uDir: [0, 1 / h4] });
    }
    pass(this.copy, a4, a8, { uTexel: [0.5 / w4, 0.5 / h4] });
    for (let i = 0; i < 2; i++) {
      pass(this.blur, a8, b8, { uDir: [1 / w8, 0] });
      pass(this.blur, b8, a8, { uDir: [0, 1 / h8] });
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.w, this.h);
    gl.useProgram(this.comp.p);
    const tex = [main, a4, a8];
    tex.forEach((t, i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, t.tex);
    });
    this.set(this.comp, { uSharp: 0, uB4: 1, uB8: 2, uStage: this.palette.uStage, uExposure: exposure });
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}
