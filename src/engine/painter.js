import * as THREE from 'three';
import { UV_VERT, PARTS_FN, NOISE } from './glsl.js';
import { brushCanvas, brushColorCanvas } from './brushes.js';

const MAX_DABS = 24;
export const WORLD_UNIT = 0.002; // brush "px" -> model units when size is fixed on the model

// Converts pointer input into brush dabs and splats them into the stroke buffer in UV space.
// Projection modes:
//  - screen:  every texel is projected to the screen and tested against the dab (depth + facing tested)
//  - surface: the dab is a decal lying on the surface plane at the hit point (follows face angle)
export class Painter {
  constructor(gpu) {
    this.gpu = gpu;
    this.queue = [];
    this.brushTex = new THREE.Texture(); this.brushAlpha = null;
    const arr = () => { const a = []; for (let i = 0; i < MAX_DABS; i++) a.push(new THREE.Vector4()); return a; };
    const uniforms = {
        uParts: { value: null }, uMode: { value: 0 }, uVP: { value: new THREE.Matrix4() }, uCam: { value: new THREE.Vector3() },
        uVPSize: { value: new THREE.Vector2() }, uDepth: { value: null }, uNear: { value: 0.1 }, uFar: { value: 100 }, uOrtho: { value: false },
        uAngleFade: { value: 0.15 }, uView2D: { value: new THREE.Vector4() }, uSym: { value: false }, uTile: { value: false }, uRestrict: { value: false }, uSurface: { value: false },
        uCount: { value: 0 }, uDabA: { value: arr() }, uDabB: { value: arr() }, uDabW: { value: arr() }, uDabN: { value: arr() }, uDabT: { value: arr() },
        uBrush: { value: this.brushTex }, uRound: { value: true }, uHard: { value: 0.8 }, uGrain: { value: 0 }, uGrainScale: { value: 20 },
        uSmart: { value: 0 }, uSmartTh: { value: 0.5 }, uSmartSoft: { value: 0.1 }, uSmartInv: { value: false }, uAO: { value: null }, uEdge: { value: null },
        uBrushRGB: { value: null }, uRelief: { value: 0 }, uLightDir: { value: new THREE.Vector3(-0.5, 0.7, 0.5).normalize() }, uRelColor: { value: new THREE.Vector3(1, 1, 1) },
      };
    this.uniforms = uniforms;
    const make = (colorPass) => new THREE.ShaderMaterial({
      defines: colorPass ? { COLOR_PASS: '' } : {},
      vertexShader: UV_VERT,
      fragmentShader: `
        ${PARTS_FN}
        ${NOISE}
        uniform int uMode; uniform mat4 uVP; uniform vec3 uCam; uniform vec2 uVPSize; uniform sampler2D uDepth;
        uniform float uNear; uniform float uFar; uniform float uAngleFade; uniform bool uOrtho;
        uniform vec4 uView2D; uniform bool uSym; uniform bool uRestrict; uniform bool uSurface; uniform bool uTile;
        uniform int uCount; uniform vec4 uDabA[${MAX_DABS}]; uniform vec4 uDabB[${MAX_DABS}];
        uniform vec4 uDabW[${MAX_DABS}]; uniform vec4 uDabN[${MAX_DABS}]; uniform vec4 uDabT[${MAX_DABS}];
        uniform sampler2D uBrush; uniform bool uRound; uniform float uHard; uniform float uGrain; uniform float uGrainScale;
        uniform int uSmart; uniform float uSmartTh; uniform float uSmartSoft; uniform bool uSmartInv; uniform sampler2D uAO; uniform sampler2D uEdge;
        uniform sampler2D uBrushRGB; uniform float uRelief; uniform vec3 uLightDir; uniform vec3 uRelColor;
        varying vec3 vPos; varying vec3 vNrm; varying vec2 vUv; varying float vPart;
        float lin(float d){ float z = d*2.0-1.0; return uOrtho ? d : (2.0*uNear*uFar)/(uFar+uNear - z*(uFar-uNear)); }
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
        float tip(vec2 q, float rpx){
          if(abs(q.x) > 1.0 || abs(q.y) > 1.0) return 0.0;
          if(uRound){
            float l = length(q); float aa = 1.5 / max(rpx, 1.0);
            float inner = min(clamp(uHard,0.0,1.0), 1.0 - aa);
            return 1.0 - smoothstep(inner, 1.0, l);
          }
          return texture2D(uBrush, q*0.5+0.5).r;
        }
        vec2 rot(vec2 d, float a, float round){ float c = cos(a), s = sin(a); vec2 r = vec2(c*d.x + s*d.y, -s*d.x + c*d.y); r.y /= max(round, 0.05); return r; }
        // RGBA stamp color; optional relief: brush texture alpha used as height, lit by uLightDir (in dab space)
        vec3 stampColor(vec2 q, float ang){
          vec2 uv = q*0.5+0.5; vec3 col = texture2D(uBrushRGB, uv).rgb;
          if(uRelief > 0.0){
            float e = 1.0/256.0;
            float hx = texture2D(uBrush, uv + vec2(e,0.0)).g - texture2D(uBrush, uv - vec2(e,0.0)).g;
            float hy = texture2D(uBrush, uv + vec2(0.0,e)).g - texture2D(uBrush, uv - vec2(0.0,e)).g;
            vec3 n = normalize(vec3(-hx*uRelief*40.0, -hy*uRelief*40.0, 1.0));
            float c = cos(ang), s = sin(ang); vec3 L = vec3(c*uLightDir.x + s*uLightDir.y, -s*uLightDir.x + c*uLightDir.y, uLightDir.z);
            float d = dot(n, normalize(L)); col *= mix(1.0, 0.45 + 0.75*d, clamp(uRelief,0.0,1.0)); col += pow(max(d,0.0), 24.0)*0.35*uRelief;
          }
          return col * uRelColor;
        }
        vec4 accumScreen(vec2 sp, float w){
          float R = 0.0, A = 0.0; vec4 C = vec4(0.0);
          if(w <= 0.0) return vec4(0.0);
          for(int i=0;i<${MAX_DABS};i++){
            if(i>=uCount) break;
            vec2 q = rot(sp - uDabA[i].xy, uDabA[i].w, uDabB[i].z) / uDabA[i].z;
            float a = tip(q, uDabA[i].z) * w;
            #ifdef COLOR_PASS
              if(a > 0.0){ float aa = a*uDabB[i].x; C = vec4(stampColor(q, uDabA[i].w)*aa, aa) + C*(1.0-aa); }
            #else
              R = 1.0 - (1.0-R)*(1.0 - a*uDabB[i].x);
              A = max(A, a*uDabB[i].y);
            #endif
          }
          #ifdef COLOR_PASS
            return C;
          #else
            return vec4(R, A, 0.0, 0.0);
          #endif
        }
        vec4 accumSurface(vec3 p, vec3 n){
          float R = 0.0, A = 0.0; vec4 C = vec4(0.0); n = normalize(n);
          for(int i=0;i<${MAX_DABS};i++){
            if(i>=uCount) break;
            vec3 Cc = uDabW[i].xyz; float rw = uDabW[i].w; vec3 N = uDabN[i].xyz; vec3 T = uDabT[i].xyz; vec3 B = cross(N, T);
            vec3 d = p - Cc;
            float hgt = dot(d, N);
            if(abs(hgt) > rw*0.9) continue;
            float f = dot(n, N);
            if(f <= 0.05) continue;
            vec2 q = rot(vec2(dot(d,T), dot(d,B)), uDabA[i].w, uDabB[i].z) / rw;
            float a = tip(q, uDabA[i].z) * smoothstep(0.05, 0.05 + uAngleFade, f) * (1.0 - smoothstep(rw*0.6, rw*0.9, abs(hgt)));
            #ifdef COLOR_PASS
              if(a > 0.0){ float aa = a*uDabB[i].x; C = vec4(stampColor(q, uDabA[i].w)*aa, aa) + C*(1.0-aa); }
            #else
              R = 1.0 - (1.0-R)*(1.0 - a*uDabB[i].x);
              A = max(A, a*uDabB[i].y);
            #endif
          }
          #ifdef COLOR_PASS
            return C;
          #else
            return vec4(R, A, 0.0, 0.0);
          #endif
        }
        float smartMask(){
          if(uSmart == 0) return 1.0;
          float v;
          if(uSmart == 1) v = clamp(1.0 - (1.0 - texture2D(uEdge, vUv).r) * 2.5, 0.0, 1.0);
          else if(uSmart == 2) v = clamp(1.0 - (1.0 - texture2D(uEdge, vUv).g) * 2.5, 0.0, 1.0);
          else if(uSmart == 3) v = normalize(vNrm).y*0.5+0.5;
          else v = 1.0 - texture2D(uAO, vUv).r;
          float m = smoothstep(uSmartTh - uSmartSoft, uSmartTh + uSmartSoft + 1e-3, v);
          return uSmartInv ? 1.0 - m : m;
        }
        void main(){
          vec4 st = partState(vPart);
          if(st.r < 0.5) discard;
          if(uRestrict && st.g < 0.5) discard;
          vec4 res;
          if(uMode == 0){
            if(uSurface){
              res = accumSurface(vPos, vNrm);
              if(uSym) res = max(res, accumSurface(vec3(-vPos.x, vPos.y, vPos.z), vec3(-vNrm.x, vNrm.y, vNrm.z)));
            } else {
              vec3 a = proj(vPos, vNrm);
              res = accumScreen(a.xy, a.z);
              if(uSym){ vec3 b = proj(vec3(-vPos.x, vPos.y, vPos.z), vec3(-vNrm.x, vNrm.y, vNrm.z)); res = max(res, accumScreen(b.xy, b.z)); }
            }
          } else {
            vec2 sp = uView2D.xy + vUv*uView2D.z;
            res = accumScreen(sp, 1.0);
            if(uTile){ for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ if(i==0&&j==0) continue; res = max(res, accumScreen(sp + vec2(float(i),float(j))*uView2D.z, 1.0)); } }
            if(uSym){ res = max(res, accumScreen(uView2D.xy + vec2(1.0-vUv.x, vUv.y)*uView2D.z, 1.0)); }
          }
          float sm = smartMask();
          #ifdef COLOR_PASS
            if(res.a <= 0.0) discard;
            gl_FragColor = res * sm;
          #else
          res.xy *= sm;
          if(uGrain > 0.0){
            float g = fbm01(vPos*uGrainScale, 3);
            g = smoothstep(0.2, 0.8, g);
            res.x *= mix(1.0, g, uGrain);
          }
          if(res.x <= 0.0 && res.y <= 0.0) discard;
          gl_FragColor = vec4(res.x, res.x, res.x, res.y);
          #endif
        }`,
      uniforms,
      side: THREE.DoubleSide, depthTest: false, depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcColorFactor,
      blendEquationAlpha: THREE.MaxEquation, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor,
      ...(colorPass ? { blendDst: THREE.OneMinusSrcAlphaFactor, blendEquationAlpha: THREE.AddEquation, blendDstAlpha: THREE.OneMinusSrcAlphaFactor } : {}),
    });
    this.mat = make(false);
    this.colMat = make(true);
  }

  setBrush(brush) {
    this.brush = brush;
    if (brush.alpha !== this.brushAlpha) {
      this.brushAlpha = brush.alpha;
      const c = brushCanvas(brush.alpha);
      if (c) {
        this.brushTex.dispose();
        this.brushTex = new THREE.CanvasTexture(c); this.brushTex.colorSpace = THREE.NoColorSpace;
        this.brushTex.minFilter = THREE.LinearMipmapLinearFilter; this.brushTex.generateMipmaps = true; this.brushTex.anisotropy = 4;
        this.uniforms.uBrush.value = this.brushTex;
      }
      const rgb = brushColorCanvas(brush.alpha);
      this.rgbTex?.dispose(); this.rgbTex = null;
      if (rgb) { this.rgbTex = new THREE.CanvasTexture(rgb); this.rgbTex.colorSpace = THREE.NoColorSpace; this.rgbTex.minFilter = THREE.LinearMipmapLinearFilter; this.rgbTex.generateMipmaps = true; this.uniforms.uBrushRGB.value = this.rgbTex; }
    }
  }

  get isColorBrush() { return !!this.rgbTex && this.brush.alpha === this.brushAlpha; }

  get worldMode() { const b = this.brush; return this.ctx?.mode === '3d' && (b.projection === 'surface' || b.worldSize); }

  // ctx: { mode, camera, w, h, depthTex, view2D, sym, restrict, right, hit(x,gy) -> {point, normal, wpp} }
  begin(ctx, pt) {
    this.ctx = ctx; this.lastCtx = ctx; this.queue.length = 0;
    this.last = { ...pt }; this.smooth = { ...pt }; this.acc = 0; this.dir = 0; this.started = false; this.lastN = null; this.lastRpx = null;
    this.rand = mulberry(Math.random() * 1e9);
    this.emit(pt);
  }

  move(pt) {
    if (!this.ctx) return;
    const b = this.brush; const sm = Math.min(0.95, b.smoothing || 0);
    const s = this.smooth;
    const target = { ...pt, x: s.x + (pt.x - s.x) * (1 - sm), y: s.y + (pt.y - s.y) * (1 - sm), p: s.p + (pt.p - s.p) * (1 - sm * 0.5) };
    this.smooth = target;
    const L = this.last;
    const dx = target.x - L.x, dy = target.y - L.y; const dist = Math.hypot(dx, dy);
    if (dist < 1e-3) return;
    const newDir = Math.atan2(dy, dx);
    this.dir = this.started ? lerpAngle(this.dir, newDir, 0.35) : newDir; this.started = true;
    let pos = 0;
    for (let guard = 0; guard < 4000; guard++) {
      const p = L.p + (target.p - L.p) * (pos / dist);
      const rpx = (this.lastRpx && this.brush.worldSize) ? this.lastRpx * this.radius(p) / this.radius(1) : this.radius(p);
      const sp = Math.max(0.5, rpx * 2 * Math.max(0.01, b.spacing));
      const need = sp - this.acc;
      if (pos + need > dist) { this.acc += dist - pos; break; }
      pos += need; this.acc = 0;
      const t = pos / dist;
      this.emit({ ...target, x: L.x + dx * t, y: L.y + dy * t, p: L.p + (target.p - L.p) * t });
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
    const rad = this.radius(pt.p) * (1 - (b.sizeJitter || 0) * r());
    let x = pt.x, y = pt.y;
    if (b.scatter) { const a = r() * 6.283, d = Math.sqrt(r()) * b.scatter * rad * 2; x += Math.cos(a) * d; y += Math.sin(a) * d; }
    let ang = (b.angle || 0) * Math.PI / 180;
    if (b.angleMode === 1) ang += this.dir;
    if (b.angleJitter) ang += (r() - 0.5) * 2 * Math.PI * b.angleJitter;
    if (b.tiltAngle && pt.az != null) ang += pt.az;
    if (b.twistAngle && pt.tw != null) ang += pt.tw;
    let round = b.roundness ?? 1;
    if (b.tiltRound && pt.alt != null) round *= 0.25 + 0.75 * Math.sin(pt.alt);
    const flow = Math.max(0, (b.flow ?? 1) * (b.pressureFlow ? Math.max(0.05, pt.p) : 1) * (1 - (b.flowJitter || 0) * r()));
    const cap = (b.opacity ?? 1) * (b.pressureOpacity ? Math.max(0.05, pt.p) : 1);
    if (b.pixel) {
      if (this.ctx?.mode === '2d' && this.ctx.texel) { const t = this.ctx.texel; const v = this.ctx.view2D; x = v.ox + (Math.floor((x - v.ox) / t) + 0.5) * t; y = v.oy + (Math.floor((y - v.oy) / t) + 0.5) * t; }
      else { x = Math.round(x); y = Math.round(y); }
    }
    const d = { x, y, rad, ang, flow, cap, round };
    if (this.worldMode && !this.toWorld(d, b.worldSize)) return;
    this.queue.push(d);
  }

  // Adds world placement to a dab (surface projection / fixed world size). Returns false to drop the dab.
  toWorld(d, worldSize, smoothN = true) {
    const b = this.brush;
    const hit = this.ctx.hit(d.x, d.y);
    if (!hit) return b.projection !== 'surface';
    const rw = worldSize ? d.rad * WORLD_UNIT : d.rad * hit.wpp;
    if (worldSize) d.rad = rw / hit.wpp;
    this.lastRpx = d.rad;
    if (b.projection === 'surface') {
      const n = hit.normal.clone();
      if (smoothN && this.lastN) n.lerp(this.lastN, 0.5).normalize();
      this.lastN = n.clone();
      const right = this.ctx.right; let T = right.clone().addScaledVector(n, -right.dot(n));
      if (T.lengthSq() < 1e-6) T = new THREE.Vector3(0, 0, 1).cross(n);
      T.normalize();
      d.world = [hit.point.x, hit.point.y, hit.point.z, rw]; d.n = [n.x, n.y, n.z]; d.t = [T.x, T.y, T.z];
    }
    return true;
  }

  // Single placed stamp (DragRect): exact position, radius (px) and angle.
  stamp(ctx, x, y, radPx, ang) {
    this.ctx = ctx; this.lastCtx = ctx; this.queue.length = 0; this.lastN = null;
    const b = this.brush;
    const d = { x, y, rad: Math.max(1, radPx), ang, flow: b.flow ?? 1, cap: b.opacity ?? 1, round: 1 };
    let ok = true;
    if (ctx.mode === '3d' && b.projection === 'surface') ok = this.toWorld(d, false, false);
    if (ok) this.queue.push(d);
    this.ctx = null;
    return ok;
  }

  end() { this.ctx = null; }

  get pending() { return this.queue.length > 0; }

  flush(strokeRT, partsTex, maps, colorRT) {
    const c = this.lastCtx;
    if (!this.queue.length || !c) { this.queue.length = 0; return; }
    const u = this.uniforms; const b = this.brush;
    u.uParts.value = partsTex;
    u.uMode.value = c.mode === '3d' ? 0 : 1;
    u.uVPSize.value.set(c.w, c.h);
    const surface = c.mode === '3d' && (b.projection === 'surface' || c.forceSurface);
    u.uSurface.value = surface;
    if (c.mode === '3d') {
      const cam = c.camera;
      u.uVP.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
      u.uCam.value.copy(cam.position); u.uNear.value = cam.near; u.uFar.value = cam.far; u.uOrtho.value = !!cam.isOrthographicCamera;
      u.uDepth.value = c.depthTex;
    } else {
      u.uView2D.value.set(c.view2D.ox, c.view2D.oy, c.view2D.scale, 0);
    }
    u.uSym.value = !!c.sym; u.uRestrict.value = !!c.restrict; u.uTile.value = !!c.tile;
    u.uRound.value = b.alpha === 'round'; u.uHard.value = b.hardness ?? 0.8;
    u.uGrain.value = b.grain || 0; u.uGrainScale.value = b.grainScale || 20;
    u.uAngleFade.value = b.angleFade ?? 0.15;
    u.uSmart.value = b.smart || 0; u.uSmartTh.value = b.smartTh ?? 0.5; u.uSmartSoft.value = b.smartSoft ?? 0.1; u.uSmartInv.value = !!b.smartInv;
    u.uAO.value = maps?.ao || null; u.uEdge.value = maps?.edge || null;
    u.uRelief.value = b.relief || 0; if (b.reliefLight != null) { const a = b.reliefLight * Math.PI / 180; u.uLightDir.value.set(Math.cos(a), Math.sin(a), 0.9).normalize(); } if (b.relColor) u.uRelColor.value.set(...b.relColor); else u.uRelColor.value.set(1, 1, 1);
    const q = surface ? this.queue.filter((d) => d.world) : this.queue;
    for (let i = 0; i < q.length; i += MAX_DABS) {
      const n = Math.min(MAX_DABS, q.length - i);
      for (let k = 0; k < n; k++) {
        const d = q[i + k];
        u.uDabA.value[k].set(d.x, d.y, d.rad, d.ang);
        u.uDabB.value[k].set(d.flow, d.cap, d.round, 0);
        if (d.world) { u.uDabW.value[k].set(...d.world); u.uDabN.value[k].set(...d.n, 0); u.uDabT.value[k].set(...d.t, 0); }
      }
      u.uCount.value = n;
      this.gpu.runUV(this.mat, strokeRT, false);
      if (colorRT && this.isColorBrush) this.gpu.runUV(this.colMat, colorRT, false);
    }
    this.queue.length = 0;
  }
}

function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function lerpAngle(a, b, t) { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return a + d * t; }
