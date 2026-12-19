import * as THREE from 'three';

const baseVert = /* glsl */ `
uniform vec2 texelSize;
varying vec2 vUv, vL, vR, vT, vB;
void main() {
  vUv = uv;
  vL = vUv - vec2(texelSize.x, 0.0);
  vR = vUv + vec2(texelSize.x, 0.0);
  vT = vUv + vec2(0.0, texelSize.y);
  vB = vUv - vec2(0.0, texelSize.y);
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const frag = {
  splat: `
uniform sampler2D uTarget; uniform float aspectRatio, radius; uniform vec3 color; uniform vec2 pA, pB;
varying vec2 vUv;
void main() {
  vec2 pa = vUv - pA, ba = pB - pA;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-8), 0.0, 1.0);
  vec2 d = pa - ba * h; d.x *= aspectRatio;
  vec3 s = exp(-dot(d, d) / (radius * radius)) * color;
  gl_FragColor = vec4(texture2D(uTarget, vUv).xyz + s, 1.0);
}`,
  curl: `
uniform sampler2D uVelocity; varying vec2 vUv, vL, vR, vT, vB;
void main() {
  float L = texture2D(uVelocity, vL).y, R = texture2D(uVelocity, vR).y;
  float T = texture2D(uVelocity, vT).x, B = texture2D(uVelocity, vB).x;
  gl_FragColor = vec4(0.5 * (R - L - T + B), 0.0, 0.0, 1.0);
}`,
  vorticity: `
uniform sampler2D uVelocity, uCurl; uniform float curl, dt; varying vec2 vUv, vL, vR, vT, vB;
void main() {
  float L = texture2D(uCurl, vL).x, R = texture2D(uCurl, vR).x, T = texture2D(uCurl, vT).x, B = texture2D(uCurl, vB).x;
  float C = texture2D(uCurl, vUv).x;
  vec2 force = 0.5 * vec2(abs(T) - abs(B), abs(R) - abs(L));
  force /= length(force) + 1e-4;
  force *= curl * C; force.y *= -1.0;
  vec2 v = texture2D(uVelocity, vUv).xy + force * dt;
  gl_FragColor = vec4(clamp(v, -1000.0, 1000.0), 0.0, 1.0);
}`,
  divergence: `
uniform sampler2D uVelocity; varying vec2 vUv, vL, vR, vT, vB;
void main() {
  float L = texture2D(uVelocity, vL).x, R = texture2D(uVelocity, vR).x;
  float T = texture2D(uVelocity, vT).y, B = texture2D(uVelocity, vB).y;
  vec2 C = texture2D(uVelocity, vUv).xy;
  if (vL.x < 0.0) L = -C.x; if (vR.x > 1.0) R = -C.x; if (vT.y > 1.0) T = -C.y; if (vB.y < 0.0) B = -C.y;
  gl_FragColor = vec4(0.5 * (R - L + T - B), 0.0, 0.0, 1.0);
}`,
  clear: `
uniform sampler2D uTexture; uniform float value; varying vec2 vUv;
void main() { gl_FragColor = value * texture2D(uTexture, vUv); }`,
  pressure: `
uniform sampler2D uPressure, uDivergence; varying vec2 vUv, vL, vR, vT, vB;
void main() {
  float L = texture2D(uPressure, vL).x, R = texture2D(uPressure, vR).x;
  float T = texture2D(uPressure, vT).x, B = texture2D(uPressure, vB).x;
  float div = texture2D(uDivergence, vUv).x;
  gl_FragColor = vec4((L + R + B + T - div) * 0.25, 0.0, 0.0, 1.0);
}`,
  gradient: `
uniform sampler2D uPressure, uVelocity; varying vec2 vUv, vL, vR, vT, vB;
void main() {
  float L = texture2D(uPressure, vL).x, R = texture2D(uPressure, vR).x;
  float T = texture2D(uPressure, vT).x, B = texture2D(uPressure, vB).x;
  vec2 v = texture2D(uVelocity, vUv).xy - vec2(R - L, T - B);
  gl_FragColor = vec4(v, 0.0, 1.0);
}`,
  advect: `
uniform sampler2D uVelocity, uSource; uniform vec2 texelSize; uniform float dt, dissipation; varying vec2 vUv;
void main() {
  vec2 coord = vUv - dt * texture2D(uVelocity, vUv).xy * texelSize;
  gl_FragColor = vec4(dissipation * texture2D(uSource, coord).rgb, 1.0);
}`,
};

type Pass = THREE.ShaderMaterial;

class DoubleFBO {
  read: THREE.WebGLRenderTarget;
  write: THREE.WebGLRenderTarget;
  constructor(w: number, h: number, type: THREE.TextureDataType) {
    const mk = () =>
      new THREE.WebGLRenderTarget(w, h, {
        type,
        format: THREE.RGBAFormat,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer: false,
        wrapS: THREE.ClampToEdgeWrapping,
        wrapT: THREE.ClampToEdgeWrapping,
      });
    this.read = mk();
    this.write = mk();
  }
  swap() {
    [this.read, this.write] = [this.write, this.read];
  }
}

export class Fluid {
  readonly velocity: DoubleFBO;
  readonly density: DoubleFBO;
  private pressure: DoubleFBO;
  private curlT: THREE.WebGLRenderTarget;
  private div: THREE.WebGLRenderTarget;
  private scene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private quad: THREE.Mesh;
  private p: Record<keyof typeof frag, Pass>;
  private simTexel: THREE.Vector2;
  private renderer: THREE.WebGLRenderer;

  constructor(renderer: THREE.WebGLRenderer, simRes = 256, dyeRes = 512) {
    this.renderer = renderer;
    const type = THREE.HalfFloatType;
    this.velocity = new DoubleFBO(simRes, simRes, type);
    this.density = new DoubleFBO(dyeRes, dyeRes, type);
    this.pressure = new DoubleFBO(simRes, simRes, type);
    const single = () => new DoubleFBO(simRes, simRes, type).read;
    this.curlT = single();
    this.div = single();
    this.simTexel = new THREE.Vector2(1 / simRes, 1 / simRes);
    const mk = (src: string, uniforms: Record<string, THREE.IUniform>) =>
      new THREE.ShaderMaterial({
        vertexShader: baseVert,
        fragmentShader: src,
        uniforms: { texelSize: { value: this.simTexel }, ...uniforms },
        depthTest: false,
        depthWrite: false,
      });
    const u = (v: unknown = null) => ({ value: v });
    this.p = {
      splat: mk(frag.splat, { uTarget: u(), aspectRatio: u(1), radius: u(0.01), color: u(new THREE.Vector3()), pA: u(new THREE.Vector2()), pB: u(new THREE.Vector2()) }),
      curl: mk(frag.curl, { uVelocity: u() }),
      vorticity: mk(frag.vorticity, { uVelocity: u(), uCurl: u(), curl: u(30), dt: u(1 / 60) }),
      divergence: mk(frag.divergence, { uVelocity: u() }),
      clear: mk(frag.clear, { uTexture: u(), value: u(0.95) }),
      pressure: mk(frag.pressure, { uPressure: u(), uDivergence: u() }),
      gradient: mk(frag.gradient, { uPressure: u(), uVelocity: u() }),
      advect: mk(frag.advect, { uVelocity: u(), uSource: u(), dt: u(1 / 60), dissipation: u(1) }),
    };
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.p.curl);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  private run(m: Pass, target: THREE.WebGLRenderTarget) {
    this.quad.material = m;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.scene, this.cam);
  }

  splat(a: THREE.Vector2, b: THREE.Vector2, force: THREE.Vector2, radius: number, aspect: number) {
    const s = this.p.splat.uniforms;
    s.pA.value.copy(a);
    s.pB.value.copy(b);
    s.radius.value = radius;
    s.aspectRatio.value = aspect;
    s.uTarget.value = this.velocity.read.texture;
    s.color.value.set(force.x, force.y, 1);
    this.run(this.p.splat, this.velocity.write);
    this.velocity.swap();
    s.uTarget.value = this.density.read.texture;
    s.color.value.set(1, 1, 1);
    this.run(this.p.splat, this.density.write);
    this.density.swap();
  }

  step(dt = 1 / 60) {
    const { p } = this;
    p.curl.uniforms.uVelocity.value = this.velocity.read.texture;
    this.run(p.curl, this.curlT);
    p.vorticity.uniforms.uVelocity.value = this.velocity.read.texture;
    p.vorticity.uniforms.uCurl.value = this.curlT.texture;
    p.vorticity.uniforms.dt.value = dt;
    this.run(p.vorticity, this.velocity.write);
    this.velocity.swap();
    p.divergence.uniforms.uVelocity.value = this.velocity.read.texture;
    this.run(p.divergence, this.div);
    p.clear.uniforms.uTexture.value = this.pressure.read.texture;
    p.clear.uniforms.value.value = 0.95;
    this.run(p.clear, this.pressure.write);
    this.pressure.swap();
    p.pressure.uniforms.uDivergence.value = this.div.texture;
    for (let i = 0; i < 5; i++) {
      p.pressure.uniforms.uPressure.value = this.pressure.read.texture;
      this.run(p.pressure, this.pressure.write);
      this.pressure.swap();
    }
    p.gradient.uniforms.uPressure.value = this.pressure.read.texture;
    p.gradient.uniforms.uVelocity.value = this.velocity.read.texture;
    this.run(p.gradient, this.velocity.write);
    this.velocity.swap();
    const a = p.advect.uniforms;
    a.dt.value = dt;
    a.texelSize.value = this.simTexel;
    a.uVelocity.value = this.velocity.read.texture;
    a.uSource.value = this.velocity.read.texture;
    a.dissipation.value = 0.98;
    this.run(p.advect, this.velocity.write);
    this.velocity.swap();
    a.uVelocity.value = this.velocity.read.texture;
    a.uSource.value = this.density.read.texture;
    a.dissipation.value = 0.97;
    this.run(p.advect, this.density.write);
    this.density.swap();
    this.renderer.setRenderTarget(null);
  }
}
