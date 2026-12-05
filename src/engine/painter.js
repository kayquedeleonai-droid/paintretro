import * as THREE from 'three';
import { UV_VERT, PARTS_FN, NOISE } from './glsl.js';
import { brushCanvas } from './brushes.js';

const MAX_DABS = 32;

// Converts pointer input into brush dabs and splats them into the stroke buffer in UV space.
// 3D: every texel is projected to the screen and tested against the dabs (projection painting),
// with depth + facing tests, so strokes cross UV seams cleanly.
export class Painter {
  constructor(gpu) {
    this.gpu = gpu;
    this.queue = [];
    this.brushTex = new THREE.Texture(); this.brushAlpha = null;
    const dabA = [], dabB = []; for (let i = 0; i < MAX_DABS; i++) { dabA.push(new THREE.Vector4()); dabB.push(new THREE.Vector4()); }
    this.mat = new THREE.ShaderMaterial({
      vertexShader: UV_VERT,
      fragmentShader: `
        ${PARTS_FN}
        ${NOISE}
        uniform int uMode; uniform mat4 uVP; uniform vec3 uCam; uniform vec2 uVPSize; uniform sampler2D uDepth;
        uniform float uNear; uniform float uFar; uniform float uAngleFade; uniform bool uOrtho;
        uniform vec4 uView2D; uniform bool uSym; uniform bool uRestrict;
        uniform int uCount; uniform vec4 uDabA[${MAX_DABS}]; uniform vec4 uDabB[${MAX_DABS}];
        uniform sampler2D uBrush; uniform bool uRound; uniform float uHard; uniform float uGrain; uniform float uGrainScale;
        varying vec3 vPos; varying vec3 vNrm; varying vec2 vUv; varying float vPart;
        float lin(float d){ float z = d*2.0-1.0; return uOrtho ? d : (2.0*uNear*uFar)/(uFar+uNear - z*(uFar-uNear)); }
        // returns screen pos (xy) and weight (z)
        vec3 proj(vec3 p, vec3 n){
          vec4 c = uVP * vec4(p, 1.0);
          if(c.w <= 0.0) return vec3(0.0);
          vec3 ndc = c.xyz / c.w; vec2 s = ndc.xy*0.5+0.5;
          if(s.x<0.0||s.y<0.0||s.x>1.0||s.y>1.0) return vec3(0.0);
          vec3 V = uOrtho ? normalize(uCam) : normalize(uCam - p);
          float f = dot(normalize(n), V);
          if(f <= 0.0) return vec3(0.0);
          float sd = texture2D(uDepth, s).r;
          float fl = lin(ndc.z*0.5+0.5), sl = lin(sd);
          if(fl > sl + max(0.004, 0.006*fl)) return vec3(0.0);
          return vec3(s*uVPSize, smoothstep(0.0, uAngleFade, f));
        }
        float shape(vec2 d, vec4 A, vec4 B){
          float c = cos(A.w), s = sin(A.w);
          vec2 r = vec2(c*d.x + s*d.y, -s*d.x + c*d.y);
          r.y /= max(B.z, 0.05);
          vec2 q = r / A.z;
          if(abs(q.x) > 1.0 || abs(q.y) > 1.0) return 0.0;
          if(uRound){
            float l = length(q); float aa = 1.5 / max(A.z, 1.0);
            float h = clamp(uHard, 0.0, 1.0);
            float inner = min(h, 1.0 - aa);
            return 1.0 - smoothstep(inner, 1.0, l);
          }
          return texture2D(uBrush, q*0.5+0.5).r;
        }
        vec2 accum(vec2 sp, float w){
          float R = 0.0, A = 0.0;
          if(w <= 0.0) return vec2(0.0);
          for(int i=0;i<${MAX_DABS};i++){
            if(i>=uCount) break;
            float a = shape(sp - uDabA[i].xy, uDabA[i], uDabB[i]) * w;
            R = 1.0 - (1.0-R)*(1.0 - a*uDabB[i].x);
            A = max(A, a*uDabB[i].y);
          }
          return vec2(R, A);
        }
        void main(){
          vec4 st = partState(vPart);
          if(st.r < 0.5) discard;
          if(uRestrict && st.g < 0.5) discard;
          vec2 res;
          if(uMode == 0){
            vec3 a = proj(vPos, vNrm);
            res = accum(a.xy, a.z);
            if(uSym){
              vec3 b = proj(vec3(-vPos.x, vPos.y, vPos.z), vec3(-vNrm.x, vNrm.y, vNrm.z));
              vec2 r2 = accum(b.xy, b.z);
              res = max(res, r2);
            }
          } else {
            vec2 sp = uView2D.xy + vUv*uView2D.z;
            res = accum(sp, 1.0);
            if(uSym){ res = max(res, accum(uView2D.xy + vec2(1.0-vUv.x, vUv.y)*uView2D.z, 1.0)); }
          }
          if(uGrain > 0.0){
            float g = fbm01(vPos*uGrainScale, 3);
            g = smoothstep(0.2, 0.8, g);
            res.x *= mix(1.0, g, uGrain);
          }
          if(res.x <= 0.0 && res.y <= 0.0) discard;
          gl_FragColor = vec4(res.x, res.x, res.x, res.y);
        }`,
      uniforms: {
        uParts: { value: null }, uMode: { value: 0 }, uVP: { value: new THREE.Matrix4() }, uCam: { value: new THREE.Vector3() },
        uVPSize: { value: new THREE.Vector2() }, uDepth: { value: null }, uNear: { value: 0.1 }, uFar: { value: 100 }, uOrtho: { value: false },
        uAngleFade: { value: 0.15 }, uView2D: { value: new THREE.Vector4() }, uSym: { value: false }, uRestrict: { value: false },
        uCount: { value: 0 }, uDabA: { value: dabA }, uDabB: { value: dabB }, uBrush: { value: this.brushTex },
        uRound: { value: true }, uHard: { value: 0.8 }, uGrain: { value: 0 }, uGrainScale: { value: 20 },
      },
      side: THREE.DoubleSide, depthTest: false, depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcColorFactor,
      blendEquationAlpha: THREE.MaxEquation, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor,
    });
  }

  setBrush(brush) {
    this.brush = brush;
    if (brush.alpha !== this.brushAlpha) {
      this.brushAlpha = brush.alpha;
      const c = brushCanvas(brush.alpha);
      if (c) {
        this.brushTex.dispose();
        this.brushTex = new THREE.CanvasTexture(c); this.brushTex.colorSpace = THREE.NoColorSpace;
        this.brushTex.minFilter = THREE.LinearMipmapLinearFilter; this.brushTex.generateMipmaps = true;
        this.mat.uniforms.uBrush.value = this.brushTex;
      }
    }
  }

  // ctx: { mode: '3d'|'2d', camera, w, h, depthTex, view2D:{ox,oy,scale}, sym, restrict, parts }
  begin(ctx, pt) {
    this.ctx = ctx; this.queue.length = 0;
    this.last = { ...pt }; this.smooth = { ...pt }; this.acc = 0; this.dir = 0; this.started = false;
    this.rand = mulberry(Math.random() * 1e9);
    this.emit(pt);
  }

  move(pt) {
    if (!this.ctx) return;
    const b = this.brush; const sm = Math.min(0.95, b.smoothing || 0);
    const s = this.smooth;
    const nx = s.x + (pt.x - s.x) * (1 - sm), ny = s.y + (pt.y - s.y) * (1 - sm), np = s.p + (pt.p - s.p) * (1 - sm * 0.5);
    const target = { x: nx, y: ny, p: np };
    this.smooth = target;
    const L = this.last;
    let dx = target.x - L.x, dy = target.y - L.y; let dist = Math.hypot(dx, dy);
    if (dist < 1e-3) return;
    const newDir = Math.atan2(dy, dx);
    this.dir = this.started ? lerpAngle(this.dir, newDir, 0.35) : newDir; this.started = true;
    let pos = 0;
    while (true) {
      const p = L.p + (target.p - L.p) * (pos / dist);
      const sp = Math.max(0.5, this.radius(p) * 2 * Math.max(0.01, b.spacing));
      const need = sp - this.acc;
      if (pos + need > dist) { this.acc += dist - pos; break; }
      pos += need; this.acc = 0;
      const t = pos / dist;
      this.emit({ x: L.x + dx * t, y: L.y + dy * t, p: L.p + (target.p - L.p) * t });
    }
    this.last = target;
  }

  radius(p) {
    const b = this.brush;
    const ps = b.pressureSize ? (b.minSize + (1 - b.minSize) * p) : 1;
    return Math.max(0.5, b.size * 0.5 * ps);
  }

  emit(pt) {
    const b = this.brush; const r = this.rand;
    let rad = this.radius(pt.p) * (1 - (b.sizeJitter || 0) * r());
    let x = pt.x, y = pt.y;
    if (b.scatter) { const a = r() * 6.283, d = Math.sqrt(r()) * b.scatter * rad * 2; x += Math.cos(a) * d; y += Math.sin(a) * d; }
    let ang = (b.angle || 0) * Math.PI / 180;
    if (b.angleMode === 1) ang += this.dir;
    if (b.angleJitter) ang += (r() - 0.5) * 2 * Math.PI * b.angleJitter;
    const flow = Math.max(0, (b.flow ?? 1) * (b.pressureFlow ? Math.max(0.05, pt.p) : 1) * (1 - (b.flowJitter || 0) * r()));
    const cap = (b.opacity ?? 1) * (b.pressureOpacity ? Math.max(0.05, pt.p) : 1);
    const round = b.roundness ?? 1;
    if (b.pixel) { x = Math.round(x); y = Math.round(y); }
    this.queue.push([x, y, rad, ang, flow, cap, round]);
  }

  end() { this.ctx = null; }

  get pending() { return this.queue.length > 0; }

  flush(strokeRT, partsTex) {
    if (!this.queue.length || !this._ctx()) { this.queue.length = 0; return; }
    const c = this.lastCtx; const u = this.mat.uniforms; const b = this.brush;
    u.uParts.value = partsTex;
    u.uMode.value = c.mode === '3d' ? 0 : 1;
    u.uVPSize.value.set(c.w, c.h);
    if (c.mode === '3d') {
      const cam = c.camera;
      u.uVP.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
      u.uCam.value.copy(cam.position); u.uNear.value = cam.near; u.uFar.value = cam.far; u.uOrtho.value = !!cam.isOrthographicCamera;
      u.uDepth.value = c.depthTex;
    } else {
      u.uView2D.value.set(c.view2D.ox, c.view2D.oy, c.view2D.scale, 0);
    }
    u.uSym.value = !!c.sym; u.uRestrict.value = !!c.restrict;
    u.uRound.value = b.alpha === 'round'; u.uHard.value = b.hardness ?? 0.8;
    u.uGrain.value = b.grain || 0; u.uGrainScale.value = b.grainScale || 20;
    u.uAngleFade.value = b.angleFade ?? 0.15;
    for (let i = 0; i < this.queue.length; i += MAX_DABS) {
      const n = Math.min(MAX_DABS, this.queue.length - i);
      for (let k = 0; k < n; k++) {
        const d = this.queue[i + k];
        u.uDabA.value[k].set(d[0], d[1], d[2], d[3]);
        u.uDabB.value[k].set(d[4], d[5], d[6], 0);
      }
      u.uCount.value = n;
      this.gpu.runUV(this.mat, strokeRT, false);
    }
    this.queue.length = 0;
  }

  _ctx() { if (this.ctx) this.lastCtx = this.ctx; return this.lastCtx; }
}

function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function lerpAngle(a, b, t) { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return a + d * t; }
