import * as THREE from 'three';
import { BLEND, UV_VERT, PARTS_FN } from './glsl.js';
import { generatorMaterial, applyParams, defaultParams, GENERATORS, hexToVec3 } from './generators.js';
import { pixelsToCanvas } from './gpu.js';
import { ADJUSTMENTS, adjustMaterial, applyAdjParams, adjDefaults, fxMaterial } from './adjust.js';

let LAYER_ID = 1;

// Texture transform of a "texture layer": the layer keeps its source image (L.src) and shows it scaled / repeated /
// moved / rotated in UV space; what is painted on the layer stays on top of it (L.content).
export const XF_DEFAULT = { sx: 1, sy: 1, lock: true, ox: 0, oy: 0, rot: 0, tile: true };
export function xfOf(L) { return { ...XF_DEFAULT, ...(L.xf || {}) }; }
const XF_GLSL = `
  uniform sampler2D uSrc; uniform bool uHasSrc; uniform vec4 uXfA; uniform vec2 uXfB;
  vec4 xfSample(vec2 uv){
    vec2 d = uv - 0.5 - uXfA.xy; float c = cos(uXfB.x), s = sin(uXfB.x);
    d = vec2(c*d.x + s*d.y, -s*d.x + c*d.y);
    vec2 q = d / uXfA.zw + 0.5;
    vec2 gx = dFdx(q), gy = dFdy(q);
    if (uXfB.y < 0.5 && (q.x < 0.0 || q.y < 0.0 || q.x > 1.0 || q.y > 1.0)) return vec4(0.0);
    return textureGrad(uSrc, q, gx, gy);
  }`;
export function bumpLayerId(n) { if (n >= LAYER_ID) LAYER_ID = n + 1; }

// Shared GLSL for applying the live stroke buffer to a layer (content or mask).
// Smart mask: a generator-driven mask combined with the painted mask.
export const MG = {
  glsl: `
  uniform bool uHasMG; uniform sampler2D uMG; uniform int uMGMode; uniform float uMGAmt; uniform float uMGSoft;
  float applyMG(float m, ivec2 p){
    if(!uHasMG) return m;
    vec4 g = texelFetch(uMG, p, 0);
    if(uMGMode == 0) return m * g.r;
    if(uMGMode == 1) return max(m, g.r);
    if(uMGMode == 2) return g.r;
    float amt = clamp(m*2.0, 0.0, 2.0); float t = 1.0 - uMGAmt*amt;
    return smoothstep(t - uMGSoft, t + uMGSoft, g.g) * step(0.004, amt);
  }`,
  uniforms: () => ({ uHasMG: { value: false }, uMG: { value: null }, uMGMode: { value: 0 }, uMGAmt: { value: 0.5 }, uMGSoft: { value: 0.1 } }),
};

export const STROKE = {
  glsl: `
  uniform sampler2D uStroke; uniform sampler2D uSCol; uniform bool uUseCol; uniform bool uTint; uniform vec3 uSColor; uniform int uSMode; uniform float uSMaskV;
  uniform sampler2D uCloneSrc; uniform ivec2 uCloneOff; uniform sampler2D uLayerSrc; uniform int uBlurR; uniform sampler2D uSNear; uniform bool uSHard; uniform sampler2D uSel; uniform bool uSelOn;
  vec4 sFetchPad(sampler2D t, ivec2 q){ ivec2 ts = textureSize(t,0); q = clamp(q, ivec2(0), ts-1); vec4 nm = texelFetch(uSNear, q, 0); if(nm.b>0.5) q += ivec2(floor(nm.rg*255.0+0.5)) - 128; return texelFetch(t, q, 0); }
  vec4 overS(vec4 L, vec3 col, float c){ float a = c + L.a*(1.0-c); L.rgb = a>0.0 ? (col*c + L.rgb*L.a*(1.0-c))/a : col; L.a = a; return L; }
  void applyStroke(inout vec4 L, inout float m, ivec2 p){
    vec4 s = texelFetch(uStroke, p, 0); float c = clamp(min(s.r, s.a), 0.0, 1.0);
    if(uSelOn) c *= texelFetch(uSel, p, 0).r;
    if(uSHard) c = step(0.25, c);
    if(c <= 0.0) return;
    if(uSMode==0){ vec3 col = uSColor; if(uUseCol){ vec4 t = texelFetch(uSCol, p, 0); if(t.a > 0.001) col = t.rgb/t.a * (uTint ? uSColor : vec3(1.0)); } L = overS(L, col, c); }
    else if(uSMode==1){ L.a *= (1.0-c); }
    else if(uSMode==2){ m = mix(m, uSMaskV, c); }
    else if(uSMode==3){ vec3 col = sFetchPad(uCloneSrc, p + uCloneOff).rgb; L = overS(L, col, c); }
    else {
      vec4 acc = vec4(0.0); float n = 0.0; int R = uBlurR; int st = max(1, R/3);
      for(int j=-12;j<=12;j++){ if(j<-R||j>R||(j%st)!=0) continue; for(int i=-12;i<=12;i++){ if(i<-R||i>R||(i%st)!=0) continue; vec4 q = sFetchPad(uLayerSrc, p+ivec2(i,j)); acc += uSMode==4 ? vec4(q.rgb*q.a, q.a) : vec4(q.r); n += 1.0; } }
      acc /= n;
      if(uSMode==4){ vec4 Lp = vec4(L.rgb*L.a, L.a); Lp = mix(Lp, acc, c); L = Lp.a > 0.0 ? vec4(Lp.rgb/Lp.a, Lp.a) : vec4(L.rgb, 0.0); }
      else m = mix(m, acc.r, c);
    }
  }`,
  uniforms: () => ({
    uStroke: { value: null }, uSCol: { value: null }, uUseCol: { value: false }, uTint: { value: false }, uSColor: { value: new THREE.Vector3() },
    uSMode: { value: 0 }, uSMaskV: { value: 1 }, uCloneSrc: { value: null }, uCloneOff: { value: [0, 0] }, uLayerSrc: { value: null }, uBlurR: { value: 3 }, uSNear: { value: null }, uSHard: { value: false }, uSel: { value: null }, uSelOn: { value: false },
  }),
};

const BAYER8 = [0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54, 22, 3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21];

// Holds the texture-space document: layers (+masks), mesh maps, composite and display texture.
export class TextureSet {
  constructor(gpu, baker) {
    this.gpu = gpu; this.baker = baker;
    this.layers = []; this.activeId = null; this.editMask = false;
    this.size = 0; this.dirty = true; this.onChange = null; this.precision = 8;
    this.retro = { enabled: false, res: 512, down: 1, posterize: 0, dither: 0, ditherAmt: 0.5, palette: false, palN: 32, pal: [], bright: 0, contrast: 1, sat: 1, hue: 0, temp: 0, gamma: 1, sharpen: 0, noise: 0, noiseScale: 1, noiseMono: true, noiseSeed: 7 };
    this.stroke = { live: false, color: new THREE.Vector3(1, 1, 1), mode: 0, maskValue: 1, layerId: null };
    const N = THREE.NearestFilter;
    this.nOpts = { min: N, mag: N };

    this.compMat = gpu.pass(`
      ${BLEND}
      uniform sampler2D uBase; uniform sampler2D uLayer; uniform sampler2D uMask; uniform bool uHasMask;
      uniform float uOpacity; uniform int uBlend; uniform bool uLive; uniform sampler2D uPre;
      ${STROKE.glsl}
      ${MG.glsl}
      void main(){
        ivec2 p = ivec2(gl_FragCoord.xy);
        vec3 b = texelFetch(uBase, p, 0).rgb;
        vec4 L = texelFetch(uLayer, p, 0);
        float m = uHasMask ? texelFetch(uMask, p, 0).r : 1.0;
        if(uLive) applyStroke(L, m, p);
        m = applyMG(m, p);
        float a = L.a*m*uOpacity;
        vec3 r;
        // additional light: lights the colour as it was BEFORE the main light (keeps its hue), the brighter result wins
        if (uBlend == 15) { vec3 pre = texelFetch(uPre, p, 0).rgb; r = max(b, blendMode(pre, L.rgb, 14)); }
        else r = blendMode(b, L.rgb, uBlend);
        gl_FragColor = vec4(mix(b, r, a), 1.0);
      }`, { uPre: { value: null }, uBase: { value: null }, uLayer: { value: null }, uMask: { value: null }, uHasMask: { value: false }, uOpacity: { value: 1 }, uBlend: { value: 0 }, uLive: { value: false }, ...STROKE.uniforms(), ...MG.uniforms() });
    this.groupMat = gpu.pass(`
      ${BLEND}
      uniform sampler2D uBase; uniform sampler2D uGroup; uniform sampler2D uMask; uniform bool uHasMask;
      uniform float uOpacity; uniform int uBlend; uniform bool uLive;
      ${STROKE.glsl}
      ${MG.glsl}
      void main(){
        ivec2 p = ivec2(gl_FragCoord.xy);
        vec3 b = texelFetch(uBase, p, 0).rgb; vec3 r = texelFetch(uGroup, p, 0).rgb;
        float m = uHasMask ? texelFetch(uMask, p, 0).r : 1.0;
        if(uLive){ vec4 L = vec4(0.0); applyStroke(L, m, p); }
        m = applyMG(m, p);
        gl_FragColor = vec4(mix(b, blendMode(b, r, uBlend), m*uOpacity), 1.0);
      }`, { uBase: { value: null }, uGroup: { value: null }, uMask: { value: null }, uHasMask: { value: false }, uOpacity: { value: 1 }, uBlend: { value: 0 }, uLive: { value: false }, ...STROKE.uniforms(), ...MG.uniforms() });
    this.commitMat = gpu.pass(`
      uniform sampler2D uSrc; uniform bool uIsMask;
      ${STROKE.glsl}
      void main(){
        ivec2 p = ivec2(gl_FragCoord.xy);
        vec4 L = texelFetch(uSrc, p, 0);
        if(uIsMask){ float m = L.r; vec4 d = vec4(0.0); applyStroke(d, m, p); gl_FragColor = vec4(m, m, m, 1.0); }
        else { float m = 1.0; applyStroke(L, m, p); gl_FragColor = L; }
      }`, { uSrc: { value: null }, uIsMask: { value: false }, ...STROKE.uniforms() });
    // a layer's own colour before blending: painted content (+ live stroke) over its transformed source texture
    this.prepMat = gpu.pass(`
      uniform sampler2D uLayer; uniform bool uLive;
      ${STROKE.glsl}
      ${XF_GLSL}
      void main(){
        ivec2 p = ivec2(gl_FragCoord.xy);
        vec4 L = texelFetch(uLayer, p, 0); float m = 1.0;
        if(uLive) applyStroke(L, m, p);
        if(uHasSrc){
          vec2 uv = (vec2(p) + 0.5) / vec2(textureSize(uLayer, 0));
          vec4 t = xfSample(uv);
          float a = L.a + t.a*(1.0 - L.a);
          L = vec4(a > 0.0 ? (L.rgb*L.a + t.rgb*t.a*(1.0 - L.a))/a : L.rgb, a);
        }
        gl_FragColor = L;
      }`, { uLayer: { value: null }, uLive: { value: false }, uSrc: { value: null }, uHasSrc: { value: false }, uXfA: { value: new THREE.Vector4(0, 0, 1, 1) }, uXfB: { value: new THREE.Vector2(0, 1) }, ...STROKE.uniforms() });
    this.pool = []; this.poolUsed = new Set();

    const pal = []; for (let i = 0; i < 64; i++) pal.push(new THREE.Vector3());
    this.postMat = gpu.pass(`
      uniform sampler2D uSrc; uniform sampler2D uNear; uniform ivec2 uSrcSize; uniform vec2 uScale;
      uniform int uDown; uniform bool uRetro; uniform float uPost; uniform int uDither; uniform float uDAmt;
      uniform int uPalN; uniform vec3 uPal[64]; uniform float uBayer[64];
      uniform float uBright; uniform float uContrast; uniform float uSat; uniform float uHue; uniform float uTemp; uniform float uGamma;
      uniform float uSharpen; uniform float uNoise; uniform float uNoiseScale; uniform bool uNoiseMono; uniform float uNoiseSeed;
      vec3 fetchP(ivec2 p){
        p = clamp(p, ivec2(0), uSrcSize - 1);
        vec4 nm = texelFetch(uNear, p, 0);
        if(nm.b > 0.5){ ivec2 off = ivec2(floor(nm.rg*255.0 + 0.5)) - 128; return texelFetch(uSrc, p + off, 0).rgb; }
        return texelFetch(uSrc, p, 0).rgb;
      }
      vec3 sampleOut(vec2 o){
        vec3 c;
        if(uDown==0 || uScale.x <= 1.0){ c = fetchP(ivec2(floor((o + 0.5) * uScale))); }
        else {
          int k = int(uScale.x + 0.5); int st = max(1, k/12); float n = 0.0; c = vec3(0.0);
          ivec2 b = ivec2(o) * k;
          for(int j=0;j<64;j+=1){ if(j>=k) break; if(j%st!=0) continue;
            for(int i=0;i<64;i+=1){ if(i>=k) break; if(i%st!=0) continue; c += fetchP(b + ivec2(i,j)); n += 1.0; } }
          c /= n;
        }
        return c;
      }
      float h21(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
      vec3 hueRot(vec3 c, float a){ const vec3 k = vec3(0.57735); float ca = cos(a); return c*ca + cross(k, c)*sin(a) + k*dot(k, c)*(1.0-ca); }
      void main(){
        vec2 o = gl_FragCoord.xy - 0.5;
        vec3 c = sampleOut(o);
        if(uRetro){
          if(uSharpen > 0.0){
            vec3 bl = (sampleOut(o+vec2(1,0)) + sampleOut(o-vec2(1,0)) + sampleOut(o+vec2(0,1)) + sampleOut(o-vec2(0,1))) * 0.25;
            c = clamp(c + (c - bl)*uSharpen*1.5, 0.0, 1.0);
          }
          c = c + uBright;
          c = (c - 0.5)*uContrast + 0.5;
          float l = dot(c, vec3(0.299,0.587,0.114)); c = mix(vec3(l), c, uSat);
          if(uHue != 0.0) c = hueRot(c, radians(uHue));
          c += vec3(uTemp*0.08, 0.0, -uTemp*0.08);
          c = pow(clamp(c, 0.0, 1.0), vec3(1.0/uGamma));
          if(uNoise > 0.0){
            vec2 np = floor(o / max(uNoiseScale, 1.0)) + uNoiseSeed*17.0;
            vec3 n = uNoiseMono ? vec3(h21(np)) : vec3(h21(np), h21(np+31.7), h21(np+77.1));
            c = clamp(c + (n - 0.5)*uNoise*0.25, 0.0, 1.0);
          }
          ivec2 q = ivec2(o);
          float t = 0.0;
          if(uDither==1){ int x=q.x%4, y=q.y%4; t = (uBayer[(y*2)*8 + x*2] + 0.5)/16.0 - 0.5; }
          else if(uDither==2){ t = (uBayer[(q.y%8)*8 + q.x%8] + 0.5)/64.0 - 0.5; }
          if(uPost > 1.5){ c = floor(clamp(c + t*uDAmt/(uPost-1.0), 0.0, 1.0)*(uPost-0.0001))/(uPost-1.0); }
          else if(uDither>0 && uPalN==0){ c = clamp(c + t*uDAmt/32.0, 0.0, 1.0); }
          if(uPalN > 0){
            vec3 cc = clamp(c + t*uDAmt*0.12, 0.0, 1.0); float bd = 1e9; vec3 best = c;
            for(int i=0;i<64;i++){ if(i>=uPalN) break; vec3 d = (uPal[i]-cc)*vec3(0.30,0.59,0.11); float e = dot(d,d); if(e<bd){bd=e; best=uPal[i];} }
            c = best;
          }
        }
        gl_FragColor = vec4(c, 1.0);
      }`, {
      uSrc: { value: null }, uNear: { value: null }, uSrcSize: { value: [1, 1] }, uScale: { value: new THREE.Vector2(1, 1) },
      uDown: { value: 1 }, uRetro: { value: false }, uPost: { value: 0 }, uDither: { value: 0 }, uDAmt: { value: 0.5 },
      uPalN: { value: 0 }, uPal: { value: pal }, uBayer: { value: BAYER8 },
      uBright: { value: 0 }, uContrast: { value: 1 }, uSat: { value: 1 }, uHue: { value: 0 }, uTemp: { value: 0 }, uGamma: { value: 1 },
      uSharpen: { value: 0 }, uNoise: { value: 0 }, uNoiseScale: { value: 1 }, uNoiseMono: { value: true }, uNoiseSeed: { value: 7 },
    });
    this.partFillMat = new THREE.ShaderMaterial({
      vertexShader: `attribute float partId; attribute float islandId; attribute float meshId;
        varying float vPart; varying float vIsland; varying float vMesh; flat varying int vTri;
        void main(){ vPart = partId; vIsland = islandId; vMesh = meshId; vTri = gl_VertexID / 3; gl_Position = vec4(uv*2.0-1.0, 0.0, 1.0); }`,
      fragmentShader: `${PARTS_FN} uniform float uPart; uniform int uMode; uniform bool uRestrict; varying float vPart; varying float vIsland; varying float vMesh; flat varying int vTri;
        void main(){
          vec4 st = partState(vPart);
          if(st.r < 0.5) discard;
          if(uRestrict && st.g < 0.5) discard;
          if(uMode==0 && abs(vPart-uPart) > 0.5) discard;
          if(uMode==1 && st.g < 0.5) discard;
          if(uMode==2 && abs(vIsland-uPart) > 0.5) discard;
          if(uMode==3 && vTri != int(uPart+0.5)) discard;
          if(uMode==4 && abs(vMesh-uPart) > 0.5) discard;
          gl_FragColor = vec4(1.0); }`,
      uniforms: { uParts: { value: null }, uPart: { value: 0 }, uMode: { value: 0 }, uRestrict: { value: false } },
      side: THREE.DoubleSide, depthTest: false, depthWrite: false,
    });
    this.thumbMat = gpu.pass(`uniform sampler2D uSrc; uniform int uMask; varying vec2 vUv;
      void main(){
        ivec2 ts = textureSize(uSrc, 0); vec2 fp = vUv*vec2(ts); vec2 cell = vec2(ts)/96.0; vec4 c = vec4(0.0);
        for(int j=0;j<4;j++) for(int i=0;i<4;i++){ vec2 q = fp + (vec2(float(i),float(j))/4.0 - 0.375)*cell; vec4 s = texelFetch(uSrc, clamp(ivec2(q), ivec2(0), ts-1), 0); c += vec4(s.rgb*s.a, s.a); }
        c /= 16.0; if(c.a > 0.0) c.rgb /= c.a; vec2 g = floor(vUv*8.0); float ch = mod(g.x+g.y,2.0)*0.08+0.16;
        if(uMask==1){ gl_FragColor = vec4(vec3(c.r),1.0); return; }
        gl_FragColor = vec4(mix(vec3(ch), c.rgb, c.a), 1.0); }`, { uSrc: { value: null }, uMask: { value: 0 } });
  }

  // ---------- setup ----------
  async init(size, model, parts, onProgress) {
    this.ready = false;
    this.disposeAll();
    this.size = size; this.model = model; this.partsTex = parts;
    const g = this.gpu;
    this.near = this.baker.nearestMap(size);
    const bakeSize = Math.min(size, 4096);
    this.nearBake = bakeSize === size ? this.near : this.baker.nearestMap(bakeSize);
    onProgress?.('Calculando bordas…', 0.05);
    const edgeRaw = this.baker.edges(bakeSize, model.edgeGeometry, 0.14 * 2.5) /* wide map: generators remap with EDGE_K */;
    this.edgeMap = this.padded(edgeRaw, this.nearBake, bakeSize); edgeRaw.dispose();
    // geometry maps for the "baked shader" adjustment: object-space position and normal per texel (encoded *0.5+0.5)
    {
      const gs = Math.min(size, 2048);
      const mk = (frag) => { const rt = g.rt(gs, gs, { type: g.halfType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
        const m = new THREE.ShaderMaterial({ vertexShader: UV_VERT, fragmentShader: `varying vec3 vPos; varying vec3 vNrm; varying vec2 vUv; void main(){ ${frag} }`, side: THREE.DoubleSide, depthTest: false, depthWrite: false });
        g.runUV(m, rt, true, [0.5, 0.5, 0.5, 0]); m.dispose(); return rt; };
      this.posMap = mk('gl_FragColor = vec4(vPos*0.5+0.5, 1.0);');
      this.nrmMap = mk('gl_FragColor = vec4(normalize(vNrm)*0.5+0.5, 1.0);');
    }
    onProgress?.('Calculando oclusão (AO)…', 0.1);
    const aoRaw = await this.baker.ao(bakeSize, model.geometry, (p) => onProgress?.('Calculando oclusão (AO)…', 0.1 + p * 0.85), this.aoDirs || 128);
    this.aoMap = this.padded(aoRaw, this.nearBake, bakeSize); aoRaw.dispose();
    this.strokeRT = g.rt(size, size, { type: g.halfType, ...this.nOpts });
    this.strokeColRT = g.rt(size, size, { type: g.halfType, ...this.nOpts });
    g.fill(this.strokeRT, [0, 0, 0, 0]); g.fill(this.strokeColRT, [0, 0, 0, 0]);
    this.makeDisplay();
    this.dirty = true;
    this.ready = true;
  }

  padded(src, near, size) {
    const out = this.gpu.rt(size, size);
    const pm = this.postMat.uniforms;
    pm.uSrc.value = src.texture; pm.uNear.value = near.texture; pm.uSrcSize.value = [size, size];
    pm.uScale.value.set(1, 1); pm.uDown.value = 0; pm.uRetro.value = false;
    this.gpu.run(this.postMat, out, true);
    return out;
  }

  makeDisplay() {
    const r = this.retro;
    const ds = r.enabled && r.res < this.size ? r.res : this.size;
    if (this.display && this.display.width === ds && this.display._nearest === !!this.nearestView) return;
    this.display?.dispose();
    this.display = this.gpu.rt(ds, ds, this.nearestView ? { mips: true, mag: THREE.NearestFilter } : { mips: true });
    if (this.nearestView) this.display.texture.minFilter = THREE.NearestMipmapLinearFilter;
    this.display._nearest = !!this.nearestView;
    this.display.texture.anisotropy = 8;
    this.dirty = true;
    this.onDisplayChanged?.(this.display.texture);
  }

  setNearestView(on) {
    this.nearestView = on;
    if (this.display) this.makeDisplay();
  }

  disposeAll() {
    for (const l of this.layers) { l.content?.dispose(); l.mask?.dispose(); l.mgRT?.dispose(); l.src?.dispose(); }
    this.layers = [];
    this.compA?.dispose(); this.compB?.dispose();
    for (const k of ['near', 'nearBake', 'edgeMap', 'aoMap', 'posMap', 'nrmMap', 'compA', 'compB', 'strokeRT', 'strokeColRT', 'cloneRT', 'cacheRT', 'display']) { if (this[k] && this[k] !== this.near) this[k].dispose?.(); }
    this.near?.dispose?.();
    for (const r of this.pool || []) r.dispose();
    this.pool = []; this.poolUsed = new Set(); this.result = null; this._cacheSig = null;
    this.selRT?.dispose(); this.selRT = null; this.selOn = false;
    this.hpMap?.dispose(); this.hpMap = null; this.hpInfo = null;
    this.near = this.nearBake = this.edgeMap = this.aoMap = this.posMap = this.nrmMap = this.compA = this.compB = this.strokeRT = this.strokeColRT = this.cloneRT = this.cacheRT = this.display = null;
  }

  // ---------- layers ----------
  get active() { return this.layers.find((l) => l.id === this.activeId) || null; }

  get lOpts() { return { ...this.nOpts, type: this.precision === 16 ? this.gpu.halfType : THREE.UnsignedByteType }; }

  createLayer(type = 'paint', genType = null, opts = {}) {
    const g = this.gpu;
    const adjType = opts.adjType || null;
    const L = {
      id: LAYER_ID++, type, genType, adjType, visible: true, locked: false, collapsed: false,
      opacity: opts.opacity ?? (genType ? GENERATORS[genType].opacity : 1),
      blend: opts.blend ?? (genType ? GENERATORS[genType].blend : 0),
      name: opts.name || (genType ? GENERATORS[genType].name : adjType ? ADJUSTMENTS[adjType].name : type === 'group' ? 'Grupo' : 'Camada de pintura'),
      params: genType ? { ...defaultParams(genType), ...(opts.params || {}) } : adjType ? { ...adjDefaults(adjType), ...(opts.params || {}) } : null,
      content: (type === 'paint' || type === 'gen') ? g.rt(this.size, this.size, this.lOpts) : null,
      mask: null, rev: 0, parent: opts.parent ?? null,
    };
    if (type === 'paint') g.fill(L.content, [0, 0, 0, 0]);
    else if (type === 'gen' && !opts.noRegen) this.regenerate(L);
    if (opts.mask === 'black' || opts.mask === 'white') this.addMask(L, opts.mask === 'white' ? 1 : 0);
    return L;
  }

  childrenOf(id) { return this.layers.filter((l) => l.parent === id); }
  descendants(G) { const out = []; const walk = (id) => { for (const c of this.childrenOf(id)) { out.push(c); if (c.type === 'group') walk(c.id); } }; walk(G.id); return out; }
  depthOf(L) { let d = 0; let p = L.parent; while (p != null) { d++; p = this.layers.find((l) => l.id === p)?.parent ?? null; } return d; }

  insertLayer(L, index = null) {
    if (index === null) {
      const ai = this.layers.findIndex((l) => l.id === this.activeId);
      index = ai >= 0 ? ai + 1 : this.layers.length;
      if (L._parentSet !== true && ai >= 0) L.parent = this.layers[ai].parent ?? null;
      // new top-level layers go under the stylized light, so the light keeps shading everything (pass the light to move it)
      const isLight = L.type === 'gen' && L.genType === 'light';
      if (!isLight && (L.parent == null)) { const li = this.layers.findIndex((l) => l.parent == null && l.type === 'gen' && l.genType === 'light' && l.visible); if (li >= 0 && index > li) index = li; }
    }
    this.layers.splice(index, 0, L);
    this.activeId = L.id; this.editMask = false;
    this.changed();
    return index;
  }

  removeLayer(L) {
    const i = this.layers.indexOf(L); if (i < 0) return -1;
    this.layers.splice(i, 1);
    if (this.activeId === L.id) this.activeId = this.layers[Math.max(0, i - 1)]?.id ?? null;
    this.changed();
    return i;
  }

  addMask(L, value = 1) {
    L.mask = this.gpu.rt(this.size, this.size, this.lOpts);
    this.gpu.fill(L.mask, [value, value, value, 1]);
    L.rev++; this.changed();
  }

  hasPrep(L) { return !!(L.src || (L.fx && L.fx.some((f) => f.on !== false))); }

  // Layer colour with its source texture and its own modifiers applied (pooled RT; caller releases). liveContent: the
  // stroke being painted on this layer's content goes in here, so the modifiers apply to it too.
  layerColor(L, liveContent = false) {
    const g = this.gpu; let a = this.tmp();
    const u = this.prepMat.uniforms;
    u.uLayer.value = L.content.texture; u.uLive.value = liveContent; if (liveContent) this.setStrokeUniforms(u);
    u.uHasSrc.value = !!L.src; u.uSrc.value = L.src ? L.src.texture : L.content.texture;
    if (L.src) { const x = xfOf(L); u.uXfA.value.set(x.ox, x.oy, Math.max(1e-4, x.sx), Math.max(1e-4, x.lock ? x.sx : x.sy)); u.uXfB.value.set(THREE.MathUtils.degToRad(x.rot), x.tile ? 1 : 0); }
    g.run(this.prepMat, a, true);
    for (const f of L.fx || []) {
      if (f.on === false || !ADJUSTMENTS[f.type]) continue;
      const mat = fxMaterial(f.type, g); applyAdjParams(mat, f.type, f.params);
      mat.uniforms.uBase.value = a.texture; mat.uniforms.uNear.value = this.near.texture; mat.uniforms.uAmt.value = f.amt ?? 1;
      const b = this.tmp(); g.run(mat, b, true); this.release(a); a = b;
    }
    return a;
  }

  newSrcRT() { const t = this.gpu.rt(this.size, this.size, { type: this.lOpts.type, mips: true }); t.texture.wrapS = t.texture.wrapT = THREE.RepeatWrapping; return t; }

  // Paint layer → texture layer: what is on the layer becomes the repeatable source, the paint starts empty.
  toTextureLayer(L) {
    const src = this.newSrcRT(); this.gpu.copy(L.content, src);
    const old = L.content; L.content = this.gpu.rt(this.size, this.size, this.lOpts); this.gpu.fill(L.content, [0, 0, 0, 0]);
    L.src = src; L.xf = { ...XF_DEFAULT }; L.rev++; this.changed();
    return old;
  }
  // Texture layer → plain paint layer: bakes the transformed texture + paint into the content (modifiers stay live).
  flattenTexture(L) {
    const fx = L.fx; L.fx = null;
    const r = this.layerColor(L); L.fx = fx;
    const dst = this.gpu.rt(this.size, this.size, this.lOpts); this.gpu.copy(r, dst); this.release(r);
    const old = { content: L.content, src: L.src, xf: L.xf };
    L.content = dst; L.src = null; L.xf = null; L.rev++; this.changed();
    return old;
  }

  // opts.preview: render at a quarter of the resolution and stretch it (used while dragging a slider or the light gizmo),
  // the full-resolution pass runs when the change is committed.
  regenerate(L, opts = {}) {
    if (L.type !== 'gen') { this.dirty = true; return; }
    const mat = generatorMaterial(L.genType);
    applyParams(mat, L.genType, L.params, L);
    mat.uniforms.uAO.value = this.aoMap.texture; mat.uniforms.uEdge.value = this.edgeMap.texture; mat.uniforms.uTile.value = !!this.model?.tile; mat.uniforms.uHP.value = this.hpMap?.texture || null;
    const pr = L.params || {};
    mat.uniforms.uSMOn.value = false;
    // relief follows the (first visible) stylized light
    const LL = this.layers.find((l) => l.type === 'gen' && l.genType === 'light' && l.visible);
    if (LL) { const az = THREE.MathUtils.degToRad(LL.params.az), el = THREE.MathUtils.degToRad(LL.params.el); mat.uniforms.uRlL.value.set(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)).normalize(); }
    if (L.genType === 'light' && pr.cast > 0.001 && !this.model?.tile) {
      const az = THREE.MathUtils.degToRad(pr.az), el = THREE.MathUtils.degToRad(pr.el);
      const dir = new THREE.Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)).normalize();
      const sm = this.baker.shadowMap(this.model.geometry, dir, Math.round(pr.ltype || 0), pr.dist ?? 1.6, pr.cone ?? 30);
      const u = mat.uniforms; u.uSM.value = sm.tex; u.uLVP.value.copy(sm.vp); u.uSMOn.value = true; u.uSMTexel.value = sm.texel; u.uSMBias.value = sm.bias; u.uSMEps.value = sm.eps;
    }
    mat.uniforms.uPrev && (mat.uniforms.uPrev.value = !!opts.preview);
    if (opts.preview && this.size > 1024) {
      const ps = Math.max(512, this.size >> 2);
      if (!this._prevRT || this._prevRT.width !== ps) { this._prevRT?.dispose(); this._prevRT = this.gpu.rt(ps, ps, this.lOpts); }
      this.gpu.runUV(mat, this._prevRT, true, [0, 0, 0, 0]);
      this.gpu.copy(this._prevRT, L.content); L._preview = true;
    } else { this.gpu.runUVTiled(mat, L.content, [0, 0, 0, 0], 1024); L._preview = false; }
    L.rev++; this.dirty = true;
    // relief layers follow the light direction: refresh them only when the direction really changed, and not during a drag
    if (L.genType === 'light' && !opts.preview && !this._rlBusy) {
      const sig = `${pr.az}|${pr.el}`;
      if (L._rlSig !== undefined && L._rlSig !== sig) { this._rlBusy = true; for (const o of this.layers) if (o !== L && o.type === 'gen' && o.params?.rl > 0.001 && !(o.params.rlFollow > 0.5)) this.regenerate(o); this._rlBusy = false; }
      L._rlSig = sig;
    }
  }

  changed() { this.dirty = true; this.onChange?.(); }

  // ---------- strokes ----------
  strokeTargetInfo() {
    const L = this.active; if (!L) return null;
    if (this.editMask && L.mask) return { L, target: 'mask' };
    if (L.type !== 'paint') {
      if (!L.mask) return { L, target: 'needmask' };
      return { L, target: 'mask' };
    }
    return { L, target: 'content' };
  }

  // opts: { mode: 'paint'|'clone'|'blur', useCol, tint, cloneOff:[dx,dy], blurR }
  beginLiveStroke(color, erase, opts = {}) {
    const info = this.strokeTargetInfo(); if (!info || info.target === 'needmask') return null;
    const s = this.stroke; const L = info.L;
    s.live = true; s.layerId = L.id; s.target = info.target;
    s.color.copy(color); s.hard = !!opts.hard; s.useCol = !!opts.useCol; s.tint = !!opts.tint; s.blurR = opts.blurR || 4; s.cloneOff = opts.cloneOff || [0, 0];
    s.layerSrc = null;
    if (info.target === 'mask') {
      if (opts.mode === 'blur') { s.mode = 5; s.layerSrc = L.mask.texture; }
      else { s.mode = 2; s.maskValue = (erase ? 0 : 1) ^ (this.maskBlack ? 1 : 0); }
    } else if (opts.mode === 'blur') { s.mode = 4; s.layerSrc = L.content.texture; }
    else if (opts.mode === 'clone') {
      if (!this.cloneRT) this.cloneRT = this.gpu.rt(this.size, this.size, { ...this.nOpts, type: this.gpu.halfType });
      if (this.dirty || !this.result) this.composite();
      this.gpu.copy(this.result, this.cloneRT); s.mode = 3;
    } else s.mode = erase ? 1 : 0;
    this.gpu.fill(this.strokeRT, [0, 0, 0, 0]); this.gpu.fill(this.strokeColRT, [0, 0, 0, 0]);
    this.dirty = true;
    return info;
  }

  setStrokeUniforms(u) {
    const s = this.stroke;
    u.uStroke.value = this.strokeRT.texture; u.uSCol.value = this.strokeColRT.texture; u.uUseCol.value = !!s.useCol; u.uTint.value = !!s.tint;
    u.uSColor.value.copy(s.color); u.uSMode.value = s.mode; u.uSMaskV.value = s.maskValue ?? 1;
    u.uCloneSrc.value = this.cloneRT?.texture || null; u.uCloneOff.value = s.cloneOff || [0, 0];
    u.uLayerSrc.value = s.layerSrc || null; u.uBlurR.value = s.blurR || 4; u.uSNear.value = this.near.texture; u.uSHard.value = !!s.hard; u.uSelOn.value = !!(this.selOn && this.selRT); u.uSel.value = this.selRT?.texture || null;
  }

  // Bakes the stroke buffer into the layer. Returns the previous RT for undo.
  commitStroke() {
    const s = this.stroke; if (!s.live) return null;
    s.live = false;
    const L = this.layers.find((l) => l.id === s.layerId); if (!L) return null;
    const key = s.target === 'mask' ? 'mask' : 'content';
    const src = L[key];
    const dst = this.gpu.rt(this.size, this.size, this.lOpts);
    const u = this.commitMat.uniforms;
    u.uSrc.value = src.texture; u.uIsMask.value = key === 'mask'; this.setStrokeUniforms(u);
    this.gpu.run(this.commitMat, dst, true);
    L[key] = dst; L.rev++;
    this.gpu.fill(this.strokeRT, [0, 0, 0, 0]); this.gpu.fill(this.strokeColRT, [0, 0, 0, 0]);
    this.dirty = true;
    return { layer: L, key, rt: src };
  }

  cancelStroke() { this.stroke.live = false; this.gpu.fill(this.strokeRT, [0, 0, 0, 0]); this.gpu.fill(this.strokeColRT, [0, 0, 0, 0]); this.dirty = true; }

  // Fill one part (mode 0) or the paintable selection (mode 1) through the stroke buffer.
  // modes: 0 part, 1 selection, 2 UV island, 3 face, 4 material/mesh
  fillParts(partId, mode = 0, restrict = false) {
    this.partFillMat.uniforms.uParts.value = this.partsTex; this.partFillMat.uniforms.uRestrict.value = restrict;
    this.partFillMat.uniforms.uPart.value = partId; this.partFillMat.uniforms.uMode.value = mode;
    this.gpu.runUV(this.partFillMat, this.strokeRT, true, [0, 0, 0, 0]);
  }

  // Fill an arbitrary set of triangles (geometry with uv/partId/islandId/meshId) through the stroke buffer.
  fillGeometry(geo, restrict = false) {
    const u = this.partFillMat.uniforms; u.uParts.value = this.partsTex; u.uRestrict.value = restrict; u.uMode.value = -1; u.uPart.value = -1;
    this.gpu.runUV(this.partFillMat, this.strokeRT, true, [0, 0, 0, 0], geo);
  }

  // Build a mask from a list of IDs (parts / materials / UV islands): white where the ID is listed, black elsewhere.
  buildIdMask(ids, mode = 0) {
    const dst = this.gpu.rt(this.size, this.size, this.lOpts);
    this.gpu.fill(dst, [0, 0, 0, 1]);
    const u = this.partFillMat.uniforms; u.uParts.value = this.partsTex; u.uRestrict.value = false; u.uMode.value = mode;
    for (const id of ids) { u.uPart.value = id; this.gpu.runUV(this.partFillMat, dst, false); }
    return dst;
  }

  // ---------- composite ----------
  setMG(u, L) {
    const on = !!(L.mgen && L.mgRT);
    u.uHasMG.value = on; u.uMG.value = on ? L.mgRT.texture : null;
    if (on) { u.uMGMode.value = L.mgen.mode || 0; u.uMGAmt.value = L.mgen.params.amount ?? 0.5; u.uMGSoft.value = 0.5 / Math.max(1, L.mgen.params.contrast ?? 4); }
  }

  // Smart mask generation (generator rendered as mask: r = mask, g = raw field)
  regenMaskGen(L) {
    if (!L.mgen) { L.mgRT?.dispose(); L.mgRT = null; this.dirty = true; return; }
    if (!L.mgRT) L.mgRT = this.gpu.rt(this.size, this.size, this.nOpts);
    const mat = generatorMaterial(L.mgen.type, true);
    applyParams(mat, L.mgen.type, L.mgen.params, L);
    mat.uniforms.uAO.value = this.aoMap.texture; mat.uniforms.uEdge.value = this.edgeMap.texture; mat.uniforms.uTile.value = !!this.model?.tile; mat.uniforms.uHP.value = this.hpMap?.texture || null;
    this.gpu.runUV(mat, L.mgRT, true, [0, 0, 0, 1]);
    L.mgRT._ver = (L.mgRT._ver || 0) + 1; this.dirty = true;
  }

  tmp() {
    let r = this.pool.find((x) => !this.poolUsed.has(x));
    if (!r) { r = this.gpu.rt(this.size, this.size, { ...this.nOpts, type: this.gpu.halfType }); this.pool.push(r); }
    this.poolUsed.add(r); return r;
  }
  release(r) { this.poolUsed.delete(r); }

  sigOf(L) {
    const rs = (rt) => (rt ? rt.texture.uuid + (rt._ver || 0) : '-');
    let s = `${L.id}:${L.visible ? 1 : 0}:${L.opacity}:${L.blend}:${rs(L.content)}:${rs(L.mask)}:${L.rev}:${rs(L.mgRT)}:${L.mgen?.mode}`;
    if (L.type === 'group') s += '[' + this.childrenOf(L.id).map((c) => this.sigOf(c)).join(',') + ']';
    if (L.type === 'adjust') s += JSON.stringify(L.params);
    if (L.src) s += ':src' + rs(L.src) + JSON.stringify(L.xf || {});
    if (L.fx?.length) s += ':fx' + JSON.stringify(L.fx);
    return s;
  }

  composite() {
    const g = this.gpu;
    if (this.result) this.release(this.result);
    const root = this.childrenOf(null);
    const st = this.stroke;
    let startIdx = 0; let a;
    if (st.live) {
      let top = this.layers.find((l) => l.id === st.layerId);
      while (top && top.parent != null) top = this.layers.find((l) => l.id === top.parent);
      const k = root.indexOf(top);
      if (k > 0) {
        const sig = root.slice(0, k).map((L) => this.sigOf(L)).join('|');
        if (!this.cacheRT) this.cacheRT = g.rt(this.size, this.size, { ...this.nOpts, type: g.halfType });
        if (sig !== this._cacheSig) {
          let c = this.tmp(); g.fill(c, [0, 0, 0, 1]);
          c = this.compList(root.slice(0, k), c);
          g.copy(c, this.cacheRT); this.release(c); this._cacheSig = sig;
        }
        a = this.tmp(); g.copy(this.cacheRT, a); startIdx = k;
      }
    }
    if (!a) { a = this.tmp(); g.fill(a, [0, 0, 0, 1]); }
    this._preSet = false;
    this.result = this.compList(root.slice(startIdx), a);
    this.post();
    this.dirty = false;
  }

  compList(items, a) {
    const g = this.gpu; const st = this.stroke;
    for (const L of items) {
      if (!L.visible) continue;
      // remember the unlit colour (before the first lighting layer) for the additional lights
      if (L.type !== 'group' && (L.blend === 14 || L.blend === 15) && !this._preSet) {
        if (!this.preRT || this.preRT.width !== this.size) { this.preRT?.dispose(); this.preRT = g.rt(this.size, this.size, { ...this.nOpts, type: g.halfType }); }
        g.copy(a, this.preRT); this._preSet = true;
      }
      const live = st.live && st.layerId === L.id;
      const b = this.tmp();
      if (L.type === 'group') {
        let inner = this.tmp(); g.copy(a, inner);
        inner = this.compList(this.childrenOf(L.id), inner);
        const u = this.groupMat.uniforms;
        u.uBase.value = a.texture; u.uGroup.value = inner.texture; u.uHasMask.value = !!L.mask; u.uMask.value = L.mask ? L.mask.texture : inner.texture;
        u.uOpacity.value = L.opacity; u.uBlend.value = L.blend; u.uLive.value = live && !!L.mask; if (live) this.setStrokeUniforms(u);
        this.setMG(u, L);
        g.run(this.groupMat, b, true); this.release(inner);
      } else if (L.type === 'adjust') {
        const mat = adjustMaterial(L.adjType, g, STROKE, MG); applyAdjParams(mat, L.adjType, L.params); this.setMG(mat.uniforms, L);
        const u = mat.uniforms;
        u.uBase.value = a.texture; u.uNear.value = this.near.texture; u.uHasMask.value = !!L.mask; u.uMask.value = L.mask ? L.mask.texture : a.texture;
        u.uOpacity.value = L.opacity; u.uLive.value = live && !!L.mask; if (live) this.setStrokeUniforms(u);
        u.uPosM.value = this.posMap?.texture || null; u.uNrmM.value = this.nrmMap?.texture || null; u.uAOM.value = this.aoMap?.texture || null; u.uEdgeM.value = this.edgeMap?.texture || null;
        g.run(mat, b, true);
      } else {
        const u = this.compMat.uniforms;
        const prep = this.hasPrep(L) ? this.layerColor(L, live && st.target === 'content') : null;
        u.uBase.value = a.texture; u.uLayer.value = prep ? prep.texture : L.content.texture;
        u.uHasMask.value = !!L.mask; u.uMask.value = L.mask ? L.mask.texture : L.content.texture;
        u.uOpacity.value = L.opacity; u.uBlend.value = L.blend; u.uPre.value = this.preRT?.texture || a.texture;
        u.uLive.value = live && !(st.target === 'mask' && !L.mask) && !(prep && st.target === 'content'); if (live) this.setStrokeUniforms(u);
        this.setMG(u, L);
        g.run(this.compMat, b, true);
        if (prep) this.release(prep);
      }
      this.release(a); a = b;
    }
    return a;
  }

  setupPost(outSize, retro, down) {
    const pm = this.postMat.uniforms; const r = this.retro;
    pm.uSrc.value = this.result.texture; pm.uNear.value = this.near.texture; pm.uSrcSize.value = [this.size, this.size];
    pm.uScale.value.set(this.size / outSize, this.size / outSize);
    pm.uDown.value = down; pm.uRetro.value = retro;
    pm.uPost.value = r.posterize; pm.uDither.value = r.dither; pm.uDAmt.value = r.ditherAmt;
    pm.uPalN.value = retro && r.palette ? Math.min(r.pal.length, 64) : 0;
    pm.uBright.value = r.bright ?? 0; pm.uContrast.value = r.contrast ?? 1; pm.uSat.value = r.sat ?? 1; pm.uHue.value = r.hue ?? 0; pm.uTemp.value = r.temp ?? 0; pm.uGamma.value = r.gamma ?? 1;
    pm.uSharpen.value = r.sharpen ?? 0; pm.uNoise.value = r.noise ?? 0; pm.uNoiseScale.value = r.noiseScale ?? 1; pm.uNoiseMono.value = r.noiseMono !== false; pm.uNoiseSeed.value = r.noiseSeed ?? 7;
    r.pal.forEach((c, i) => { if (i < 64) pm.uPal.value[i].set(c[0], c[1], c[2]); });
  }

  post() {
    this.makeDisplay();
    const r = this.retro;
    this.setupPost(this.display.width, r.enabled, r.enabled ? r.down : 1);
    this.gpu.run(this.postMat, this.display, true);
  }

  // ---------- export / io ----------
  renderOutput(size, retro, down) {
    if (this.dirty || !this.result) this.composite();
    const out = this.gpu.rt(size, size, this.nOpts);
    this.setupPost(size, retro, down);
    this.gpu.run(this.postMat, out, true);
    const px = this.gpu.read(out); out.dispose();
    return pixelsToCanvas(px, size, size);
  }

  computePalette(n) {
    const c = this.renderOutput(128, false, 1);
    const d = c.getContext('2d').getImageData(0, 0, 128, 128).data;
    const px = []; for (let i = 0; i < d.length; i += 4) px.push([d[i], d[i + 1], d[i + 2]]);
    const boxes = [px];
    while (boxes.length < n) {
      let bi = -1, br = -1, bc = 0;
      boxes.forEach((b, i) => {
        if (b.length < 2) return;
        for (let ch = 0; ch < 3; ch++) { let mn = 255, mx = 0; for (const p of b) { if (p[ch] < mn) mn = p[ch]; if (p[ch] > mx) mx = p[ch]; } if (mx - mn > br) { br = mx - mn; bi = i; bc = ch; } }
      });
      if (bi < 0 || br <= 0) break;
      const b = boxes[bi].sort((p, q) => p[bc] - q[bc]); const m = b.length >> 1;
      boxes.splice(bi, 1, b.slice(0, m), b.slice(m));
    }
    this.retro.pal = boxes.filter((b) => b.length).map((b) => { const s = [0, 0, 0]; for (const p of b) { s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; } return s.map((v) => v / b.length / 255); });
    this.dirty = true;
    return this.retro.pal;
  }

  layerToCanvas(L, key = 'content') {
    const px = this.gpu.read(L[key]);
    return pixelsToCanvas(px, this.size, this.size);
  }

  // Upload an image/canvas (top-down) into a render target.
  uploadImage(img, rt, flip = true) {
    const tex = new THREE.Texture(img); tex.flipY = flip; tex.colorSpace = THREE.NoColorSpace; tex.needsUpdate = true;
    tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false;
    this.gpu.copy(tex, rt); tex.dispose(); rt._ver = (rt._ver || 0) + 1;
  }

  thumbnail(L, key, size = 96) {
    if (!L[key]) return null;
    if (!this._thumbRT) this._thumbRT = this.gpu.rt(size, size);
    const prep = key === 'content' && L.content && this.hasPrep(L) && this.near ? this.layerColor(L) : null;
    this.thumbMat.uniforms.uSrc.value = prep ? prep.texture : L[key].texture; this.thumbMat.uniforms.uMask.value = key === 'mask' ? 1 : 0;
    this.gpu.run(this.thumbMat, this._thumbRT, true);
    if (prep) this.release(prep);
    return pixelsToCanvas(this.gpu.read(this._thumbRT), size, size);
  }

  pickColor(uv) {
    if (!this.result) return null;
    const x = Math.floor(uv.x * this.size), y = Math.floor(uv.y * this.size);
    const px = Math.max(0, Math.min(this.size - 1, x)), py = Math.max(0, Math.min(this.size - 1, y));
    if (this.result.texture.type === THREE.HalfFloatType) {
      const b = new Uint16Array(4); this.gpu.r.readRenderTargetPixels(this.result, px, py, 1, 1, b);
      return [0, 1, 2].map((i) => Math.max(0, Math.min(1, THREE.DataUtils.fromHalfFloat(b[i]))));
    }
    const b = this.gpu.read(this.result, px, py, 1, 1);
    return [b[0] / 255, b[1] / 255, b[2] / 255];
  }

  setPrecision(bits) {
    if (bits === this.precision) return;
    this.precision = bits;
    for (const L of this.layers) {
      for (const key of ['content', 'mask']) {
        if (!L[key]) continue;
        const n = this.gpu.rt(this.size, this.size, this.lOpts); this.gpu.copy(L[key], n); L[key].dispose(); L[key] = n;
      }
      if (L.src) { const n = this.newSrcRT(); this.gpu.copy(L.src, n); L.src.dispose(); L.src = n; }
      L.rev++;
    }
    this.changed();
  }

  vramEstimate() {
    const px = this.size * this.size; let b = 0;
    for (const L of this.layers) { const bpp = this.precision === 16 ? 8 : 4; b += px * bpp * ((L.content ? 1 : 0) + (L.mask ? 1 : 0) + (L.src ? 1.34 : 0)); }
    b += px * 8 * 3 + px * 4 * 2; return b;
  }

  resample(src, dst) {
    if (!this._resMat) this._resMat = this.gpu.pass(`uniform sampler2D uSrc; varying vec2 vUv;
      void main(){ ivec2 ts = textureSize(uSrc,0); vec2 p = vUv*vec2(ts) - 0.5; ivec2 i = ivec2(floor(p)); vec2 f = fract(p);
        vec4 a = texelFetch(uSrc, clamp(i, ivec2(0), ts-1), 0), b = texelFetch(uSrc, clamp(i+ivec2(1,0), ivec2(0), ts-1), 0);
        vec4 c = texelFetch(uSrc, clamp(i+ivec2(0,1), ivec2(0), ts-1), 0), d = texelFetch(uSrc, clamp(i+ivec2(1,1), ivec2(0), ts-1), 0);
        gl_FragColor = mix(mix(a,b,f.x), mix(c,d,f.x), f.y); }`, { uSrc: { value: null } });
    this._resMat.uniforms.uSrc.value = src.texture; this.gpu.run(this._resMat, dst, true);
  }

  async resize(newSize, onProgress) {
    const old = this.layers.map((L) => ({ L, c: L.content, m: L.mask, s: L.src }));
    this.layers = [];
    const tmp = this.layers;
    await this.init(newSize, this.model, this.partsTex, onProgress);
    for (const { L, c, m, s } of old) {
      if (s) { L.src = this.newSrcRT(); this.resample(s, L.src); s.dispose(); }
      if (c) { L.content = this.gpu.rt(newSize, newSize, this.lOpts); if (L.type === 'gen') this.regenerate(L); else this.resample(c, L.content); }
      if (m) { L.mask = this.gpu.rt(newSize, newSize, this.lOpts); this.resample(m, L.mask); }
      c?.dispose(); m?.dispose(); L.mgRT?.dispose(); L.mgRT = null;
      tmp.push(L);
    }
    this.layers = tmp;
    for (const L of this.layers) if (L.mgen) this.regenMaskGen(L);
    this.changed();
  }
}

export { hexToVec3 };
