import * as THREE from 'three';
import { Fluid } from './fluid';

const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const mobile = window.matchMedia('(max-width: 760px), (pointer: coarse)').matches;
const SIDE = mobile ? 128 : 512;
const COUNT = SIDE * SIDE;
const TINT = new THREE.Vector3(0.45, 0.55, 1.0);

/* ---------------- shared GLSL ---------------- */
const SDF = /* glsl */ `
vec3 qrot(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
float sdfShape(vec3 p) {
  float r = length(p);
  if (r > 0.8) return r - 0.7;
  p.z = sqrt(p.z * p.z + 0.0215) - sqrt(0.012);
  p = qrot(vec4(0.5, 0.5, 0.5, 0.5), p);
  float a = atan(p.z, p.x);
  vec2 q = vec2(length(p.xz) - 0.4 - 0.05 * sin(a * 2.0 + 0.6), p.y + 0.06 * sin(a * 3.0));
  float c = cos(a * 1.5 + 0.4), s = sin(a * 1.5 + 0.4);
  q = mat2(c, -s, s, c) * q;
  q.x *= 0.72;
  float tube = 0.15 + 0.07 * sin(a * 2.0 + 1.0) + 0.035 * sin(a * 5.0 - 0.7);
  return (length(q) - tube) * 0.8;
}
vec3 sdfNormal(vec3 p) {
  const float e = 0.001;
  return normalize(vec3(
    sdfShape(p + vec3(e, 0, 0)) - sdfShape(p - vec3(e, 0, 0)),
    sdfShape(p + vec3(0, e, 0)) - sdfShape(p - vec3(0, e, 0)),
    sdfShape(p + vec3(0, 0, e)) - sdfShape(p - vec3(0, 0, e))) + 1e-6);
}
vec3 potential(vec3 p) {
  return vec3(
    sin(p.y * 2.1 + 1.3) + sin(p.z * 3.7 + 0.4) * 0.5 + sin((p.x + p.y) * 5.3) * 0.25,
    sin(p.z * 2.3 + 2.1) + sin(p.x * 3.1 + 1.7) * 0.5 + sin((p.y + p.z) * 4.9) * 0.25,
    sin(p.x * 1.9 + 0.7) + sin(p.y * 3.3 + 2.9) * 0.5 + sin((p.z + p.x) * 5.1) * 0.25);
}
vec3 curlNoise(vec3 p) {
  const float e = 0.01;
  vec3 dx = vec3(e, 0, 0), dy = vec3(0, e, 0), dz = vec3(0, 0, e);
  vec3 px0 = potential(p - dx), px1 = potential(p + dx);
  vec3 py0 = potential(p - dy), py1 = potential(p + dy);
  vec3 pz0 = potential(p - dz), pz1 = potential(p + dz);
  vec3 c = vec3(py1.z - py0.z - pz1.y + pz0.y, pz1.x - pz0.x - px1.z + px0.z, px1.y - px0.y - py1.x + py0.x);
  return normalize(c / (2.0 * e) + 1e-6);
}`;

const simFrag = /* glsl */ `
uniform sampler2D tPos, tOrigin, tVel, tDen;
uniform float uTime, uHZ, uMouse;
uniform mat4 uProj, uModel;
uniform mat3 uCamRot;
varying vec2 vUv;
${SDF}
void main() {
  vec3 pos = texture2D(tPos, vUv).xyz;
  vec3 origin = texture2D(tOrigin, vUv).xyz;
  if (length(pos) > 0.7) pos /= 2.0;
  pos += curlNoise(pos * 0.1 + uTime * 0.05) * 0.0002 * uHZ;
  vec3 n = sdfNormal(pos);
  float d = sdfShape(pos);
  pos += cross(normalize(pos + 1e-5), n) * 0.0005 * uHZ;
  pos -= n * d * 0.03 * uHZ;
  pos += (origin - pos) * 0.0002 * uHZ;
  vec4 clip = uProj * uModel * vec4(pos, 1.0);
  vec2 suv = clip.xy / clip.w * 0.5 + 0.5;
  if (suv.x > 0.0 && suv.x < 1.0 && suv.y > 0.0 && suv.y < 1.0) {
    vec3 flow = uCamRot * vec3(texture2D(tVel, suv).xy, 0.0);
    float m = clamp(texture2D(tDen, suv).r, 0.0, 1.0);
    pos += flow * 0.0001 * uHZ * uMouse * m;
  }
  gl_FragColor = vec4(pos, 1.0);
}`;

const quadVert = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const pointVert = /* glsl */ `
uniform sampler2D tPos; uniform float uDPR, uIntro;
attribute vec4 rnd;
varying vec4 vR; varying float vScale;
void main() {
  vec3 p = texture2D(tPos, position.xy).xyz;
  p *= mix(1.0, 1.5, pow(rnd.y, 150.0));
  p *= 1.0 + (1.0 - uIntro) * (0.6 + rnd.x * 2.4);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float dist = length(mv.xyz);
  vScale = smoothstep(3.0, 15.0, dist) * mix(0.5, 1.0, rnd.z);
  vR = rnd;
  gl_PointSize = 0.04 * uDPR * 2.0 * vScale * (1000.0 / dist);
  gl_Position = projectionMatrix * mv;
}`;

const pointFrag = /* glsl */ `
uniform sampler2D tMatcap; uniform float uTime, uDim; uniform vec3 uTint;
varying vec4 vR; varying float vScale;
vec3 softLight(vec3 a, vec3 b) { return mix(2.0 * a * b + a * a * (1.0 - 2.0 * b), sqrt(a) * (2.0 * b - 1.0) + 2.0 * a * (1.0 - b), step(0.5, b)); }
vec3 overlay(vec3 a, vec3 b) { return mix(2.0 * a * b, 1.0 - 2.0 * (1.0 - a) * (1.0 - b), step(0.5, a)); }
void main() {
  vec2 c = gl_PointCoord * 2.0 - 1.0;
  if (dot(c, c) > 1.0 || vScale < 0.1) discard;
  vec3 base = mix(vec3(mix(0.0, 0.2, vR.x)), uTint, pow(vR.z, 100.0));
  base *= 0.5 + (0.4 + sin(uTime * 4.0 + vR.y * 20.0)) * pow(vR.z, 10.0) * 2.5;
  float a = sin(uTime + vR.z * 20.0) * 0.5 + 1.0;
  vec2 rc = mat2(cos(a), -sin(a), sin(a), cos(a)) * c;
  vec3 mc = texture2D(tMatcap, rc * 0.5 + 0.5).rgb;
  vec3 col = mix(base, softLight(base, mc), 0.8);
  col = mix(col, overlay(col, mc), 0.2) * 0.62 * uDim;
  gl_FragColor = vec4(col, 1.0);
}`;

/* ---------------- setup ---------------- */
const canvas = document.getElementById('bg') as HTMLCanvasElement;
let renderer: THREE.WebGLRenderer | null = null;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
} catch {
  renderer = null;
}
if (renderer) start(renderer);

function matcap() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(24, 22, 2, 32, 32, 34);
  grd.addColorStop(0, '#f2f2f2');
  grd.addColorStop(0.45, '#9a9a9a');
  grd.addColorStop(0.85, '#3a3a3a');
  grd.addColorStop(1, '#1a1a1a');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

function start(r: THREE.WebGLRenderer) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  r.setPixelRatio(dpr);
  r.setClearColor(0x000000, 1);
  r.setSize(window.innerWidth, window.innerHeight, false);

  const camera = new THREE.PerspectiveCamera(30, window.innerWidth / window.innerHeight, 0.1, 1000);
  const base = new THREE.Vector3(-1.17, 0, 6);
  camera.position.copy(base);
  camera.lookAt(0, 0, 0);

  const scene = new THREE.Scene();
  const group = new THREE.Group();
  group.position.set(0.343, 0.16, -1);
  const deg = THREE.MathUtils.degToRad;
  group.rotation.set(deg(-28.4), deg(390), deg(4.92));
  group.scale.set(5, 5, 6);
  scene.add(group);

  /* simulation targets */
  const ft = r.capabilities.isWebGL2 && r.extensions.has('EXT_color_buffer_float') ? THREE.FloatType : THREE.HalfFloatType;
  const mkRT = () =>
    new THREE.WebGLRenderTarget(SIDE, SIDE, { type: ft, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
  let rtA = mkRT();
  let rtB = mkRT();
  const origin = new Float32Array(COUNT * 4);
  for (let i = 0; i < COUNT; i++) {
    origin[i * 4] = Math.random() * 2 - 1;
    origin[i * 4 + 1] = Math.random() * 2 - 1;
    origin[i * 4 + 2] = Math.random() * 2 - 1;
    origin[i * 4 + 3] = 1;
  }
  const originTex = new THREE.DataTexture(origin, SIDE, SIDE, THREE.RGBAFormat, THREE.FloatType);
  originTex.needsUpdate = true;

  const fluid = new Fluid(r, mobile ? 128 : 256, mobile ? 256 : 512);
  const simScene = new THREE.Scene();
  const simCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const simMat = new THREE.ShaderMaterial({
    vertexShader: quadVert,
    fragmentShader: simFrag,
    uniforms: {
      tPos: { value: originTex },
      tOrigin: { value: originTex },
      tVel: { value: null },
      tDen: { value: null },
      uTime: { value: 0 },
      uHZ: { value: 1 },
      uMouse: { value: 0.4 },
      uProj: { value: new THREE.Matrix4() },
      uModel: { value: new THREE.Matrix4() },
      uCamRot: { value: new THREE.Matrix3() },
    },
    depthTest: false,
    depthWrite: false,
  });
  const simQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), simMat);
  simQuad.frustumCulled = false;
  simScene.add(simQuad);

  /* points */
  const geo = new THREE.BufferGeometry();
  const uvs = new Float32Array(COUNT * 3);
  const rnd = new Float32Array(COUNT * 4);
  for (let i = 0; i < COUNT; i++) {
    uvs[i * 3] = ((i % SIDE) + 0.5) / SIDE;
    uvs[i * 3 + 1] = (Math.floor(i / SIDE) + 0.5) / SIDE;
    for (let k = 0; k < 4; k++) rnd[i * 4 + k] = Math.random();
  }
  geo.setAttribute('position', new THREE.BufferAttribute(uvs, 3));
  geo.setAttribute('rnd', new THREE.BufferAttribute(rnd, 4));
  const ptsMat = new THREE.ShaderMaterial({
    vertexShader: pointVert,
    fragmentShader: pointFrag,
    uniforms: { tPos: { value: originTex }, tMatcap: { value: matcap() }, uTime: { value: 0 }, uDPR: { value: dpr }, uTint: { value: TINT }, uDim: { value: 1 }, uIntro: { value: reduce ? 1 : 0 } },
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthTest: true,
    depthWrite: false,
  });
  const points = new THREE.Points(geo, ptsMat);
  points.frustumCulled = false;
  group.add(points);

  /* scroll: turn the ring and dim it behind content */
  const baseRotY = group.rotation.y;
  const scrollState = () => {
    const vh = window.innerHeight;
    const max = Math.max(1, document.documentElement.scrollHeight - vh);
    return { p: window.scrollY / max, first: Math.min(1, window.scrollY / vh) };
  };

  /* input */
  const mouse = new THREE.Vector2(window.innerWidth / 2, window.innerHeight / 2);
  const last = mouse.clone();
  let lastSplat = 0;
  const setMouse = (x: number, y: number) => mouse.set(x, y);
  window.addEventListener('pointermove', (e) => setMouse(e.clientX, e.clientY), { passive: true });
  window.addEventListener('touchstart', (e) => setMouse(e.touches[0].clientX, e.touches[0].clientY), { passive: true });
  window.addEventListener('touchmove', (e) => setMouse(e.touches[0].clientX, e.touches[0].clientY), { passive: true });
  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    r.setSize(window.innerWidth, window.innerHeight, false);
  });

  const mapc = (v: number, a: number, b: number, c: number, d: number) => c + (d - c) * Math.min(1, Math.max(0, (v - a) / (b - a)));
  const target = new THREE.Vector3();
  const pA = new THREE.Vector2();
  const pB = new THREE.Vector2();
  const force = new THREE.Vector2();
  const projView = new THREE.Matrix4();

  let prev = performance.now();
  let t = 0;
  let raf = 0;
  document.addEventListener('visibilitychange', () => {
    if (reduce) return;
    cancelAnimationFrame(raf);
    if (!document.hidden) {
      prev = performance.now();
      raf = requestAnimationFrame(frame);
    }
  });

  function simStep(hz: number) {
    group.updateMatrixWorld();
    camera.updateMatrixWorld();
    projView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const u = simMat.uniforms;
    u.tVel.value = fluid.velocity.read.texture;
    u.tDen.value = fluid.density.read.texture;
    u.uTime.value = t;
    u.uHZ.value = hz;
    u.uProj.value.copy(projView);
    u.uModel.value.copy(group.matrixWorld);
    u.uCamRot.value.setFromMatrix4(camera.matrixWorld);
    r.setRenderTarget(rtB);
    r.render(simScene, simCam);
    [rtA, rtB] = [rtB, rtA];
    u.tPos.value = rtA.texture;
    ptsMat.uniforms.tPos.value = rtA.texture;
  }

  const born = performance.now();
  function draw() {
    /* opening: the cloud gathers from a wide scatter as the cover lifts */
    const k = reduce ? 1 : Math.min(1, Math.max(0, (performance.now() - born) / 1000 - 1.2) / 2.6);
    const intro = 1 - Math.pow(1 - k, 4);
    ptsMat.uniforms.uIntro.value = intro;
    ptsMat.uniforms.uDim.value = (1 - 0.45 * scrollState().first) * (0.15 + 0.85 * intro);
    ptsMat.uniforms.uTime.value = t;
    r.setRenderTarget(null);
    r.render(scene, camera);
  }

  if (reduce) {
    /* settle the cloud onto its shape once, then draw a still frame only when the page changes */
    let dirty = true;
    let settled = 0;
    const mark = () => {
      if (dirty) return;
      dirty = true;
      requestAnimationFrame(() => {
        dirty = false;
        draw();
      });
    };
    window.addEventListener('scroll', mark, { passive: true });
    window.addEventListener('resize', mark);
    const settle = () => {
      for (let i = 0; i < 8 && settled < 240; i++, settled++) simStep(1);
      if (settled < 240) {
        raf = requestAnimationFrame(settle);
        return;
      }
      dirty = false;
      draw();
    };
    raf = requestAnimationFrame(settle);
    return;
  }

  function frame(now: number) {
    const dt = Math.min(0.05, (now - prev) / 1000);
    prev = now;
    t += dt;
    const w = window.innerWidth;
    const h = window.innerHeight;

    /* gaze camera */
    target.set(base.x + ((mouse.x / w) * 2 - 1) * -1, base.y + ((mouse.y / h) * 2 - 1) * 2, base.z);
    camera.position.lerp(target, 0.05);
    camera.lookAt(0, 0, 0);

    /* fluid */
    const len = mouse.distanceTo(last);
    if (len > 0.01) {
      const radius = mapc(len, 0, 5, 0, 60) * (mobile ? 0.48 : 0.6);
      const mult = mapc(len, 0, 15, 0, 10);
      const from = now - lastSplat > 50 ? mouse : last;
      pA.set(from.x / w, 1 - from.y / h);
      pB.set(mouse.x / w, 1 - mouse.y / h);
      force.set((mouse.x - last.x) * mult, -(mouse.y - last.y) * mult);
      fluid.splat(pA, pB, force, (radius / 200) * 0.25 + 1e-4, w / h);
      lastSplat = now;
    }
    last.copy(mouse);
    fluid.step(1 / 60);

    /* particles */
    group.rotation.y = baseRotY + scrollState().p * 1.4;
    simStep(dt * 60);
    draw();
    raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);
}

/* ---------------- UI ---------------- */
const chips = Array.from(document.querySelectorAll<HTMLButtonElement>('#clips .chips button'));
const cards = Array.from(document.querySelectorAll<HTMLElement>('.card'));
const counter = document.getElementById('count')!;
const setCount = (n: number) => (counter.textContent = String(n).padStart(2, '0'));
setCount(cards.length);
chips.forEach((chip) =>
  chip.addEventListener('click', () => {
    chips.forEach((c) => c.setAttribute('aria-pressed', String(c === chip)));
    const tag = chip.dataset.tag;
    let n = 0;
    cards.forEach((card) => {
      const show = tag === 'all' || (card.dataset.tags || '').split(' ').includes(tag || '');
      card.hidden = !show;
      if (show) n++;
    });
    setCount(n);
  }),
);

const sec = document.getElementById('sec')!;
const navLinks = Array.from(document.querySelectorAll<HTMLAnchorElement>('nav.top a'));
const io = new IntersectionObserver(
  (entries) =>
    entries.forEach((e) => {
      if (!e.isIntersecting) return;
      const el = e.target as HTMLElement;
      sec.textContent = el.dataset.n || '00';
      navLinks.forEach((a) => a.classList.toggle('on', a.getAttribute('href') === `#${el.id}`));
    }),
  { rootMargin: '-45% 0px -45% 0px' },
);
document.querySelectorAll<HTMLElement>('main section').forEach((el) => io.observe(el));

/* tiles rise in as they enter the viewport */
const revealIO = new IntersectionObserver(
  (entries) =>
    entries.forEach((e) => {
      if (!e.isIntersecting) return;
      e.target.classList.add('in');
      revealIO.unobserve(e.target);
    }),
  { rootMargin: '0px 0px -8% 0px' },
);
document.documentElement.classList.add('reveal');
document.querySelectorAll<HTMLElement>('[data-r]').forEach((el) => revealIO.observe(el));

function copyFallback(text: string) {
  const prev = document.activeElement as HTMLElement | null;
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.cssText = 'position:fixed;opacity:0';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  ta.remove();
  prev?.focus();
  return ok;
}

document.querySelectorAll<HTMLButtonElement>('.copy').forEach((b) =>
  b.addEventListener('click', async () => {
    const text = b.dataset.copy || '';
    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch {
      ok = copyFallback(text);
    }
    b.textContent = ok ? 'Copied' : 'Select & copy';
    window.setTimeout(() => (b.textContent = 'Copy'), 1600);
  }),
);

if (reduce) {
  document.querySelectorAll<HTMLVideoElement>('.thumb video').forEach((v) => {
    v.autoplay = false;
    v.pause();
    v.controls = true;
  });
}
