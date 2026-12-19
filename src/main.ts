import { Fibres, type Uniforms } from './fibres';
import { track, ramp, piecewise, clamp01, lerp } from './tracks';

const PALETTE = { stage: '#04050a', hi: '#e8edff', main: '#6d84ff', deep: '#2c3cb0' };

const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = <T extends HTMLElement = HTMLElement>(s: string, c: ParentNode = document) => c.querySelector(s) as T;
const $$ = <T extends HTMLElement = HTMLElement>(s: string, c: ParentNode = document) => Array.from(c.querySelectorAll(s)) as T[];

/* ---------------- scramble text ---------------- */
const GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

class Scramble {
  private lines: { el: HTMLElement; text: string; start: number }[];
  private t0 = -1;
  private lastShuffle = 0;
  private done = true;
  constructor(root: HTMLElement) {
    let h = 0;
    this.lines = $$('.scr-t', root).map((el) => {
      const isHeading = !!el.closest('.h');
      const start = isHeading ? 0.27 * h++ : 0;
      return { el, text: el.textContent || '', start };
    });
  }
  start(now: number) {
    this.t0 = now;
    this.done = false;
    if (reduce) this.finish();
  }
  reset() {
    this.t0 = -1;
    this.done = true;
  }
  finish() {
    this.lines.forEach((l) => (l.el.textContent = l.text));
    this.done = true;
  }
  tick(now: number) {
    if (this.done || this.t0 < 0) return;
    const shuffle = now - this.lastShuffle > 55;
    if (shuffle) this.lastShuffle = now;
    const el = (now - this.t0) / 1000;
    let all = true;
    for (const l of this.lines) {
      const k = Math.floor((el - l.start) / 0.028);
      if (k >= l.text.length) {
        if (l.el.textContent !== l.text) l.el.textContent = l.text;
        continue;
      }
      all = false;
      if (!shuffle) continue;
      const n = Math.max(0, k);
      let rest = '';
      for (let i = n; i < l.text.length; i++) {
        rest += l.text[i] === ' ' ? ' ' : GLYPHS[(Math.random() * GLYPHS.length) | 0];
      }
      l.el.innerHTML = esc(l.text.slice(0, n)) + '<span class="scr">' + rest + '</span>';
    }
    if (all) this.done = true;
  }
}

/* ---------------- DOM ---------------- */
const nav = $('#nav');
const story = $('#story');
const hero = $('#hero');
const secB = $('#secB');
const secC = $('#secC');
const dashWrap = $('#dashWrap');
const dash = $('#dash');
const hint = $('#hint');
const heroPill = $('.pill-white', hero);
const heroDemo = $('.pill-dark', hero);
const heroLead = $('.lead', hero);

const scrHero = new Scramble(hero);
const blocks = [
  { el: secB, scr: new Scramble(secB), at: 4.8, on: false, leadTimer: 0 },
  { el: secC, scr: new Scramble(secC), at: 14.0, on: false, leadTimer: 0 },
];

/* ---------------- story timing ---------------- */
const S_MAX = 18;
const toTau = piecewise([0, 2.5, 3.0, 10.5, 11.1, 18.0], [3.2, 5.7, 7.0, 14.5, 15.7, 22.6]);

const T = {
  introLen: track([[0.2, 0], [0.4, 0.26], [0.6, 0.43], [1.0, 0.72], [1.5, 0.9], [2.1, 1]]),
  introDens: ramp(0.3, 2.0),
  settle: ramp(1.9, 3.0),
  bokehIn: ramp(0.9, 1.8),
  bokehOut: ramp(3.3, 4.6),
  dolly: track([[3.2, 0], [3.6, 0.5], [4.0, 2.4], [4.4, 3.2], [5.4, 3.5]]),
  yaw: ramp(3.2, 4.4),
  heroDrop: ramp(3.2, 4.6),
  heroWave: track([[3.2, 0.05], [4.6, 0.23], [7.0, 0.23], [8.4, 0.07]]),
  heroCurl: track([[3.2, 0], [4.6, 0.35], [7.0, 0.35], [8.4, 0.12]]),
  wallX: track([[3.2, 0.47], [3.6, 0.48], [4.6, 0.53], [7.0, 0.55]]),
  wallLight: ramp(3.2, 3.4),
  heroThin: ramp(7.0, 8.4),
  heroGlowOut: ramp(7.2, 8.2),
  heroShift: ramp(9.2, 11.6),
  heroFade: ramp(10.6, 11.6),
  heroExit: ramp(3.6, 3.95),
  stem: ramp(4.15, 4.6),
  node: ramp(4.4, 4.6),
  nodeOut: ramp(9.0, 9.8),
  brushRev: track([[4.6, 0], [4.7, 0.2], [4.85, 0.38], [5.0, 0.52], [5.2, 0.68], [5.5, 0.86], [5.9, 1]]),
  brushW: track([[7.0, 2.8], [8.2, 1.9]]),
  brushFocus: ramp(7.0, 8.0),
  brushDroop: track([[6.9, 2.2], [7.0, 2.0], [7.6, 0.9], [8.2, 0.2], [9.2, 0.1]]),
  brushSpread: track([[6.9, 1.0], [7.0, 1.1], [8.2, 1.8], [9.4, 2.2]]),
  nodeX: track([[7.0, 0.605], [9.8, 1.08]]),
  nodeY: track([[7.0, 0.5], [9.8, 0.18]]),
  w2On: ramp(8.4, 8.6),
  w2Soft: track([[8.5, 0.3], [9.05, 0.015]]),
  w2X: track([[8.5, 0.38], [9.1, 0.49], [9.25, 0.52], [9.8, 0.58], [10.5, 0.62], [11.5, 0.7]]),
  w2Glow: ramp(8.55, 9.0),
  w2GlowOut: ramp(10.4, 11.2),
  brushFade: ramp(10.8, 12.0),
  secBExit: ramp(7.0, 7.9),
  beamIn: ramp(8.95, 9.2),
  beamRev: track([[9.0, 0], [9.3, 0.2], [9.6, 0.45], [10.0, 0.8], [10.4, 1]]),
  beamX: track([[9.0, 0.52], [9.6, 0.58], [10.0, 0.62], [10.4, 0.66], [12.0, 0.5]]),
  hornR: track([[9.0, 0.04], [10.4, 0.4], [12.0, 0.09], [12.8, 0.3], [13.4, 0.62]]),
  roll: track([[9, 0], [12, 0.17], [12.4, 0.26], [12.8, 0.35], [13.1, 0.575], [13.4, 0.9], [13.7, 1.31], [14.0, 1.55], [14.5, Math.PI / 2]]),
  toCenter: ramp(12.4, 13.9),
  mixH: ramp(13.35, 13.95),
  snap: ramp(13.4, 13.9),
  blurBand: track([[12.9, 0], [13.2, 1], [13.5, 1], [13.85, 0]]),
  ringR: track([[13.4, 0.62], [13.9, 1.0], [14.5, 1.35], [15.7, 1.35], [16.4, 0.03]]),
  twist: track([[13.5, 0.6], [14.5, 2.75]]),
  beamW: track([[9, 1.5], [12, 1.9], [13.4, 3.6], [14.5, 2.9], [16.0, 2.2]]),
  tiltHG: track([[13.6, 0], [14.5, 0.32], [15.7, 0.32], [16.4, 0]]),
  secCExit: ramp(15.75, 16.45),
  mixT: ramp(16.0, 16.8),
  satin: ramp(16.0, 16.6),
  bundleR: track([[16.0, 0.045], [18.4, 0.05]]),
  tubeScale: track([[15.7, 1], [16.0, 0.7], [16.4, 0.82], [16.8, 0.98], [17.2, 1.08], [17.6, 1.22], [18.0, 1.5], [18.4, 1.9]]),
  tubeZ: track([[16.0, 0], [16.4, 0.6], [16.8, 0.9], [17.2, 1.4], [17.8, 3.0], [18.4, 4.4]]),
  tubeDrift: ramp(16.0, 18.4),
  tubeFade: ramp(18.2, 18.6),
  irisIn: track([[18.6, 0.03], [18.8, 0.04], [19.2, 0.09], [19.6, 0.16], [20.2, 0.32]]),
  irisOut: track([[18.6, 0.05], [18.8, 0.09], [19.2, 0.19], [19.6, 0.45], [20.2, 0.95]]),
  irisTilt: track([[18.6, 0.8], [20.2, 0.5]]),
  irisY: track([[18.6, 0.5], [20.2, 0.4]]),
  irisAlpha: ramp(18.5, 18.8),
  dashIn: ramp(19.3, 19.9),
  dashRise: track([[19.3, 0], [20.2, 0.45], [21.4, 0.85], [22.6, 1]]),
};

/* Loop path for the tube: enters low left, loops up, curls down, exits right. Units of (HW, HH). */
const PATH: [number, number, number][] = [
  [-1.35, -0.75, 0], [-0.95, -0.6, 0.05], [-0.55, -0.38, 0.1], [-0.2, -0.05, 0.12], [0.02, 0.32, 0.1], [-0.02, 0.66, 0.04],
  [-0.28, 0.82, -0.05], [-0.55, 0.66, -0.1], [-0.58, 0.34, -0.08], [-0.34, 0.12, -0.02], [0.05, 0.06, 0.05],
  [0.42, -0.04, 0.1], [0.72, -0.26, 0.08], [0.98, -0.48, 0.04], [1.3, -0.6, 0], [1.7, -0.66, 0],
];

/* ---------------- matrices ---------------- */
function viewProj(aspect: number) {
  const f = 1 / Math.tan((30 * Math.PI) / 360);
  const n = 0.05;
  const fa = 60;
  // perspective * translate(0,0,-6), column-major
  const m = new Float32Array(16);
  m[0] = f / aspect;
  m[5] = f;
  m[10] = (fa + n) / (n - fa);
  m[11] = -1;
  m[14] = (2 * fa * n) / (n - fa) + -6 * m[10];
  m[15] = 6;
  return m;
}

/* ---------------- state ---------------- */
const canvas = $('#gl') as unknown as HTMLCanvasElement;
const gl = Fibres.create(canvas, PALETTE);
let vw = window.innerWidth;
let vh = window.innerHeight;
let K = 0.22 * vh;
let storyTop = 0;
let storyLen = 0;
let portrait = false;
let narrow = false;
let dashFit = 1;
let dashShift = 0;
let sSm = 0;
let lastNow = performance.now();
const t0 = performance.now();

function layout() {
  vw = window.innerWidth;
  vh = window.innerHeight;
  K = 0.22 * vh;
  story.style.height = `${S_MAX * K + vh}px`;
  storyTop = story.getBoundingClientRect().top + window.scrollY;
  storyLen = S_MAX * K;
  portrait = vw <= 820 || vw / vh < 1;
  narrow = vw < 600;
  if (gl) gl.resize(vw, vh);
  const top = dashWrap.offsetTop;
  const h = dashWrap.offsetHeight;
  const minTop = 72;
  dashFit = Math.min(1, (vh - 16 - minTop) / h);
  dashShift = Math.max(minTop - top, Math.min(0, vh - 16 - (top + h * dashFit)));
}
layout();
window.addEventListener('resize', layout);

function targetS() {
  return Math.min(S_MAX, Math.max(0, (window.scrollY - storyTop) / K));
}
sSm = targetS();

/* ---------------- scene ---------------- */
function scene(tau: number, tI: number, time: number) {
  if (!gl) return;
  const aspect = vw / vh;
  const HH = Math.tan((15 * Math.PI) / 180) * 6;
  const HW = HH * aspect;
  const wx = (sx: number) => (sx - 0.5) * 2 * HW;
  const wy = (sy: number) => (0.5 - sy) * 2 * HH;
  const P = portrait;
  const lenMul = P ? 1.5 : 1;
  const spreadMul = P ? 0.85 : 1;
  const objScale = P ? 0.68 : 1;
  const beadScale = narrow ? 0.7 : 1;

  gl.begin({ uVP: viewProj(aspect), uTime: time });

  /* hero fan */
  const dolly = T.dolly(tau);
  const introLen = reduce ? 1 : T.introLen(tI);
  const settle = reduce ? 1 : T.settle(tI);
  const thin = T.heroThin(tau);
  const oy = (P ? 0.36 : 0.55) + 0.25 * T.heroDrop(tau);
  const ox = 1.0 + 0.45 * T.heroShift(tau);
  const heroAlpha = 0.15 * (1 - 0.25 * thin) * (1 - T.heroFade(tau));
  const hero: Uniforms = {
    uMode: 0,
    uOrigin: [wx(ox), wy(oy)],
    uStemStart: [wx(ox), wy(oy)],
    uYaw: 0.18 * T.yaw(tau),
    uObjZ: dolly,
    uLen: 2.1 * HW * lenMul,
    uSpread: 2.05 * spreadMul * (1 - 0.62 * thin),
    uDroop: 0.12,
    uWave: T.heroWave(tau),
    uCurl: T.heroCurl(tau),
    uReveal: introLen,
    uStemReveal: 0,
    uLayers: 0.55,
    uLensFrac: 0.035,
    uZSpread: 1,
    uDensity: (reduce ? 1 : 0.3 + 0.7 * T.introDens(tI)) * (1 - 0.7 * thin),
    uAlpha: heroAlpha,
    uWidth: 1.5,
    uFocus: 6 - dolly * 0.9,
    uDof: 2.4,
    uWallX: T.wallX(tau),
    uWallSoft: 0.012,
    uWallFloor: 0.3,
    uWallOn: settle * (1 - T.heroGlowOut(tau) * 0.6),
  };
  gl.strands(hero, 300);
  gl.beads(gl.beadWall, 0, {
    ...hero,
    uBeadGlow: settle * (0.75 + 0.25 * T.wallLight(tau)) * (1 - T.heroGlowOut(tau)),
    uBeadScale: beadScale,
  });

  /* bokeh */
  gl.beads(gl.beadBokeh, 1, {
    uBeadGlow: (reduce ? 1 : T.bokehIn(tI)) * (1 - T.bokehOut(tau)),
    uBeadScale: beadScale,
    uParallax: (tau - 3.2) * 0.04,
  });

  /* line → brush → main fan */
  const nX = T.nodeX(tau);
  const nY = T.nodeY(tau);
  const stemX = Math.max(1.06, nX + 0.06);
  const brushOn = tau > 4.1 && tau < 12.1;
  if (brushOn) {
    const brush: Uniforms = {
      uMode: 0,
      uOrigin: [wx(nX), wy(nY)],
      uStemStart: [wx(stemX), wy(nY)],
      uYaw: 0,
      uObjZ: 0,
      uLen: 1.3 * HW * lenMul,
      uSpread: T.brushSpread(tau) * spreadMul,
      uDroop: T.brushDroop(tau),
      uWave: 0.07,
      uCurl: 0.2,
      uReveal: T.brushRev(tau),
      uStemReveal: T.stem(tau),
      uLayers: 0.3,
      uLensFrac: 0,
      uZSpread: 0.8,
      uDensity: 1,
      uAlpha: 0.075 * (1 - T.brushFade(tau)),
      uWidth: T.brushW(tau),
      uFocus: 6 + 2.8 * (1 - T.brushFocus(tau)),
      uDof: 2.0,
      uWallX: T.w2X(tau),
      uWallSoft: T.w2Soft(tau),
      uWallFloor: 0,
      uWallOn: T.w2On(tau),
    };
    gl.strands(brush, 460);
    gl.beads(gl.beadWall2, 0, { ...brush, uBeadGlow: T.w2Glow(tau) * (1 - T.w2GlowOut(tau)), uBeadScale: beadScale });
    gl.beads(gl.beadNode, 2, {
      uNodeWorld: [wx(nX), wy(nY), 0],
      uNodeSize: 30,
      uBeadGlow: 1.4 * T.node(tau) * (1 - T.nodeOut(tau)),
    });
  }

  /* beam → hourglass → tube */
  if (tau > 8.9 && tau < 18.7) {
    const hgY = P ? 0.36 : 0.4;
    const c = T.toCenter(tau);
    const drift = T.tubeDrift(tau);
    const pos = [
      lerp(wx(T.beamX(tau)), wx(0.5), c) - 0.7 * drift,
      lerp(wy(0.5), wy(hgY), c) - 0.35 * drift,
      T.tubeZ(tau),
    ];
    const pts: number[] = [];
    for (const p of PATH) pts.push(p[0] * HW * 0.62, p[1] * HH * 0.62, p[2]);
    const beam: Uniforms = {
      uMode: 1,
      uPos: pos,
      uRoll: T.roll(tau),
      uTiltHG: T.tiltHG(tau),
      uTilt: 0.9 * drift,
      uScale: T.tubeScale(tau) * objScale,
      uHornLen: 0.95 * HW,
      uHornR: T.hornR(tau),
      uRingR: T.ringR(tau) * 0.8,
      uRingH: 0.85,
      uTwist: T.twist(tau),
      uMixH: T.mixH(tau),
      uMixT: T.mixT(tau),
      uBundleR: T.bundleR(tau),
      uSnap: T.snap(tau),
      uSatin: T.satin(tau),
      uPath: pts,
      uReveal: T.beamRev(tau),
      uDensity: 1,
      uAlpha: 0.13 * T.beamIn(tau) * (1 - T.tubeFade(tau)),
      uWidth: T.beamW(tau) * (T.mixH(tau) > 0 ? lerp(1, 0.8, T.mixH(tau)) : 1),
      uFocus: 6 + 9 * T.blurBand(tau),
      uDof: 1.1,
    };
    gl.strands(beam, 250);
  }

  /* iris */
  if (tau > 18.45) {
    const iris: Uniforms = {
      uMode: 2,
      uPos: [0, wy(T.irisY(tau)), 0],
      uTilt: T.irisTilt(tau),
      uScale: objScale,
      uIrisIn: T.irisIn(tau),
      uIrisOut: T.irisOut(tau),
      uDensity: 1,
      uAlpha: 0.1 * T.irisAlpha(tau),
      uWidth: 1.3,
      uFocus: 6,
      uDof: 1.0,
    };
    gl.strands(iris, 720);
  }

  gl.end();
}

/* ---------------- DOM per frame ---------------- */
function dom(tau: number, tI: number, now: number) {
  const it = reduce ? 9 : tI;
  nav.style.opacity = String(clamp01((it - 0.067) / 0.063));
  nav.classList.toggle('solid', window.scrollY > storyTop + storyLen + vh * 0.4);

  // hero intro + exit
  if (it >= 0.13 && !hero.classList.contains('on')) {
    hero.classList.add('on');
    scrHero.start(now);
  }
  const wipe = clamp01((it - 0.83) / 0.3);
  const e = 1 - Math.pow(1 - wipe, 3);
  heroPill.style.clipPath = `inset(0 ${(1 - e) * 100}% 0 0 round 999px)`;
  heroLead.style.opacity = String(clamp01((it - 0.97) / 0.33));
  heroDemo.style.opacity = String(clamp01((it - 1.17) / 0.13));
  const hx = T.heroExit(tau);
  hero.style.transform = `translate3d(0,${-hx * 0.75 * vh}px,0)`;
  hero.style.opacity = String(1 - hx);
  hero.style.pointerEvents = hx > 0.5 ? 'none' : '';
  hero.inert = hx > 0.5;
  scrHero.tick(now);

  // section blocks
  const exits = [T.secBExit(tau), T.secCExit(tau)];
  blocks.forEach((b, i) => {
    const on = tau >= b.at;
    if (on && !b.on) {
      b.on = true;
      b.el.classList.add('on');
      b.scr.start(now);
      window.clearTimeout(b.leadTimer);
      b.leadTimer = window.setTimeout(() => b.el.classList.add('lead-on'), reduce ? 0 : 250);
    } else if (!on && b.on) {
      b.on = false;
      window.clearTimeout(b.leadTimer);
      b.el.classList.remove('on', 'lead-on');
      b.scr.reset();
    }
    const x = exits[i];
    b.el.style.opacity = b.on ? String(1 - x) : '0';
    b.el.style.transform = `translate3d(0,${-x * 0.3 * vh}px,0)`;
    b.el.style.pointerEvents = b.on && x < 0.5 ? '' : 'none';
    b.scr.tick(now);
  });

  // dashboard
  const rise = T.dashRise(tau);
  dashWrap.style.opacity = String(T.dashIn(tau));
  dashWrap.style.transform = `translate3d(0,${(1 - rise) * 0.62 * vh + dashShift}px,0) scale(${dashFit})`;
  dash.style.transform = `rotateX(${48 * (1 - rise)}deg)`;
  dashWrap.classList.toggle('live', rise > 0.9);

  hint.style.opacity = it > 2.2 && tau < 3.4 ? '1' : '0';
}

/* ---------------- loop ---------------- */
function frame(now: number) {
  const dt = Math.min(100, now - lastNow);
  lastNow = now;
  const target = targetS();
  sSm = reduce ? target : target + (sSm - target) * Math.exp(-dt / 150);
  if (Math.abs(sSm - target) < 1e-4) sSm = target;
  const tau = toTau(sSm);
  const tI = (now - t0) / 1000;
  dom(tau, tI, now);
  const inView = window.scrollY < storyTop + storyLen + vh;
  if (inView) scene(tau, tI, reduce ? 0 : now / 1000);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

/* ---------------- page sections ---------------- */
const rv = $$('.rv');
if (reduce || !('IntersectionObserver' in window)) rv.forEach((el) => el.classList.add('in'));
else {
  const io = new IntersectionObserver(
    (entries) =>
      entries.forEach((en) => {
        if (en.isIntersecting) {
          en.target.classList.add('in');
          io.unobserve(en.target);
        }
      }),
    { rootMargin: '0px 0px -8% 0px', threshold: 0.08 },
  );
  rv.forEach((el) => io.observe(el));
}

$$('.qa-item').forEach((item, _i, items) => {
  const btn = $('.qa-btn', item);
  btn.addEventListener('click', () => {
    const was = item.classList.contains('open');
    items.forEach((o) => {
      o.classList.remove('open');
      $('.qa-btn', o).setAttribute('aria-expanded', 'false');
    });
    if (!was) {
      item.classList.add('open');
      btn.setAttribute('aria-expanded', 'true');
    }
  });
});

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

$$<HTMLButtonElement>('.copy').forEach((b) =>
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
