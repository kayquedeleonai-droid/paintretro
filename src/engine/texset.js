import * as THREE from 'three';
import { BLEND, UV_VERT, PARTS_FN } from './glsl.js';
import { generatorMaterial, applyParams, defaultParams, GENERATORS, hexToVec3 } from './generators.js';
import { pixelsToCanvas } from './gpu.js';

let LAYER_ID = 1;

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
      uniform float uOpacity; uniform int uBlend;
      uniform bool uLive; uniform sampler2D uStroke; uniform vec3 uSColor; uniform int uSMode; uniform float uSMaskV;
      void main(){
        ivec2 p = ivec2(gl_FragCoord.xy);
        vec3 b = texelFetch(uBase, p, 0).rgb;
        vec4 L = texelFetch(uLayer, p, 0);
        float m = uHasMask ? texelFetch(uMask, p, 0).r : 1.0;
        if(uLive){
          vec4 s = texelFetch(uStroke, p, 0); float c = clamp(min(s.r, s.a), 0.0, 1.0);
          if(uSMode==0){ float a = c + L.a*(1.0-c); L.rgb = a>0.0 ? (uSColor*c + L.rgb*L.a*(1.0-c))/a : uSColor; L.a = a; }
          else if(uSMode==1){ L.a *= (1.0-c); }
          else { m = mix(m, uSMaskV, c); }
        }
        float a = L.a*m*uOpacity;
        gl_FragColor = vec4(mix(b, blendMode(b, L.rgb, uBlend), a), 1.0);
      }`, {
      uBase: { value: null }, uLayer: { value: null }, uMask: { value: null }, uHasMask: { value: false },
      uOpacity: { value: 1 }, uBlend: { value: 0 }, uLive: { value: false }, uStroke: { value: null },
      uSColor: { value: new THREE.Vector3() }, uSMode: { value: 0 }, uSMaskV: { value: 1 },
    });
    this.commitMat = gpu.pass(`
      uniform sampler2D uSrc; uniform sampler2D uStroke; uniform vec3 uSColor; uniform int uSMode; uniform float uSMaskV;
      void main(){
        ivec2 p = ivec2(gl_FragCoord.xy);
        vec4 L = texelFetch(uSrc, p, 0);
        vec4 s = texelFetch(uStroke, p, 0); float c = clamp(min(s.r, s.a), 0.0, 1.0);
        if(uSMode==0){ float a = c + L.a*(1.0-c); L.rgb = a>0.0 ? (uSColor*c + L.rgb*L.a*(1.0-c))/a : uSColor; L.a = a; }
        else if(uSMode==1){ L.a *= (1.0-c); }
        else { float m = mix(L.r, uSMaskV, c); L = vec4(m,m,m,1.0); }
        gl_FragColor = L;
      }`, { uSrc: { value: null }, uStroke: { value: null }, uSColor: { value: new THREE.Vector3() }, uSMode: { value: 0 }, uSMaskV: { value: 1 } });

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
      vertexShader: UV_VERT,
      fragmentShader: `${PARTS_FN} uniform float uPart; uniform int uMode; varying float vPart;
        void main(){
          vec4 st = partState(vPart);
          if(st.r < 0.5) discard;
          if(uMode==0 && abs(vPart-uPart) > 0.5) discard;
          if(uMode==1 && st.g < 0.5) discard;
          gl_FragColor = vec4(1.0); }`,
      uniforms: { uParts: { value: null }, uPart: { value: 0 }, uMode: { value: 0 } },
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
    const edgeRaw = this.baker.edges(bakeSize, model.edgeGeometry, 0.14);
    this.edgeMap = this.padded(edgeRaw, this.nearBake, bakeSize); edgeRaw.dispose();
    onProgress?.('Calculando oclusão (AO)…', 0.1);
    const aoRaw = await this.baker.ao(bakeSize, model.geometry, (p) => onProgress?.('Calculando oclusão (AO)…', 0.1 + p * 0.85), this.aoDirs || 128);
    this.aoMap = this.padded(aoRaw, this.nearBake, bakeSize); aoRaw.dispose();
    this.compA = g.rt(size, size, { ...this.nOpts, type: g.halfType }); this.compB = g.rt(size, size, { ...this.nOpts, type: g.halfType });
    this.strokeRT = g.rt(size, size, { type: g.halfType, ...this.nOpts });
    g.fill(this.strokeRT, [0, 0, 0, 0]);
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
    for (const l of this.layers) { l.content?.dispose(); l.mask?.dispose(); }
    this.layers = [];
    for (const k of ['near', 'nearBake', 'edgeMap', 'aoMap', 'compA', 'compB', 'strokeRT', 'display']) { if (this[k] && this[k] !== this.near) this[k].dispose?.(); }
    this.near?.dispose?.();
    this.near = this.nearBake = this.edgeMap = this.aoMap = this.compA = this.compB = this.strokeRT = this.display = null;
  }

  // ---------- layers ----------
  get active() { return this.layers.find((l) => l.id === this.activeId) || null; }

  get lOpts() { return { ...this.nOpts, type: this.precision === 16 ? this.gpu.halfType : THREE.UnsignedByteType }; }

  createLayer(type = 'paint', genType = null, opts = {}) {
    const g = this.gpu;
    const L = {
      id: LAYER_ID++, type, genType, visible: true, locked: false,
      opacity: opts.opacity ?? (genType ? GENERATORS[genType].opacity : 1),
      blend: opts.blend ?? (genType ? GENERATORS[genType].blend : 0),
      name: opts.name || (genType ? GENERATORS[genType].name : 'Camada de pintura'),
      params: genType ? { ...defaultParams(genType), ...(opts.params || {}) } : null,
      content: g.rt(this.size, this.size, this.lOpts), mask: null, rev: 0, parent: null, adjType: opts.adjType || null,
    };
    if (type === 'paint') g.fill(L.content, [0, 0, 0, 0]);
    else if (!opts.noRegen) this.regenerate(L);
    if (opts.mask === 'black' || opts.mask === 'white') this.addMask(L, opts.mask === 'white' ? 1 : 0);
    return L;
  }

  insertLayer(L, index = null) {
    if (index === null) {
      const ai = this.layers.findIndex((l) => l.id === this.activeId);
      index = ai >= 0 ? ai + 1 : this.layers.length;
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

  regenerate(L) {
    if (L.type !== 'gen') return;
    const mat = generatorMaterial(L.genType);
    applyParams(mat, L.genType, L.params, L);
    mat.uniforms.uAO.value = this.aoMap.texture; mat.uniforms.uEdge.value = this.edgeMap.texture;
    this.gpu.runUV(mat, L.content, true, [0, 0, 0, 0]);
    L.rev++; this.dirty = true;
  }

  changed() { this.dirty = true; this.onChange?.(); }

  // ---------- strokes ----------
  strokeTargetInfo() {
    const L = this.active; if (!L) return null;
    if (this.editMask && L.mask) return { L, target: 'mask' };
    if (L.type === 'gen') {
      if (!L.mask) return { L, target: 'needmask' };
      return { L, target: 'mask' };
    }
    return { L, target: 'content' };
  }

  beginLiveStroke(color, erase) {
    const info = this.strokeTargetInfo(); if (!info || info.target === 'needmask') return null;
    const s = this.stroke;
    s.live = true; s.layerId = info.L.id; s.target = info.target;
    s.color.copy(color);
    if (info.target === 'mask') { s.mode = 2; s.maskValue = erase ? 0 : 1; }
    else s.mode = erase ? 1 : 0;
    this.gpu.fill(this.strokeRT, [0, 0, 0, 0]);
    this.dirty = true;
    return info;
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
    u.uSrc.value = src.texture; u.uStroke.value = this.strokeRT.texture; u.uSColor.value.copy(s.color); u.uSMode.value = s.mode; u.uSMaskV.value = s.maskValue;
    this.gpu.run(this.commitMat, dst, true);
    L[key] = dst; L.rev++;
    this.gpu.fill(this.strokeRT, [0, 0, 0, 0]);
    this.dirty = true;
    return { layer: L, key, rt: src };
  }

  cancelStroke() { this.stroke.live = false; this.gpu.fill(this.strokeRT, [0, 0, 0, 0]); this.dirty = true; }

  // Fill one part (mode 0) or the paintable selection (mode 1) through the stroke buffer.
  fillParts(partId, mode = 0) {
    this.partFillMat.uniforms.uParts.value = this.partsTex;
    this.partFillMat.uniforms.uPart.value = partId; this.partFillMat.uniforms.uMode.value = mode;
    this.gpu.runUV(this.partFillMat, this.strokeRT, true, [0, 0, 0, 0]);
  }

  // ---------- composite ----------
  composite() {
    const g = this.gpu; const u = this.compMat.uniforms;
    let a = this.compA, b = this.compB;
    g.fill(a, [0, 0, 0, 1]);
    const s = this.stroke;
    for (const L of this.layers) {
      if (!L.visible) continue;
      u.uBase.value = a.texture; u.uLayer.value = L.content.texture;
      u.uHasMask.value = !!L.mask; u.uMask.value = L.mask ? L.mask.texture : L.content.texture;
      u.uOpacity.value = L.opacity; u.uBlend.value = L.blend;
      const live = s.live && s.layerId === L.id;
      u.uLive.value = live;
      if (live) { u.uStroke.value = this.strokeRT.texture; u.uSColor.value.copy(s.color); u.uSMode.value = s.mode; u.uSMaskV.value = s.maskValue; if (s.mode === 2 && !L.mask) u.uLive.value = false; }
      g.run(this.compMat, b, true);
      [a, b] = [b, a];
    }
    this.result = a;
    this.post();
    this.dirty = false;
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
    if (!this._thumbRT) this._thumbRT = this.gpu.rt(size, size);
    this.thumbMat.uniforms.uSrc.value = L[key].texture; this.thumbMat.uniforms.uMask.value = key === 'mask' ? 1 : 0;
    this.gpu.run(this.thumbMat, this._thumbRT, true);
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
      L.rev++;
    }
    this.changed();
  }

  vramEstimate() {
    const px = this.size * this.size; let b = 0;
    for (const L of this.layers) { const bpp = L.content.texture.type === THREE.HalfFloatType ? 8 : 4; b += px * bpp * (L.mask ? 2 : 1); }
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
    const old = this.layers.map((L) => ({ L, c: L.content, m: L.mask }));
    this.layers = [];
    const tmp = this.layers;
    await this.init(newSize, this.model, this.partsTex, onProgress);
    for (const { L, c, m } of old) {
      L.content = this.gpu.rt(newSize, newSize, this.lOpts);
      if (L.type === 'gen') this.regenerate(L); else this.resample(c, L.content);
      if (m) { L.mask = this.gpu.rt(newSize, newSize, this.lOpts); this.resample(m, L.mask); }
      c.dispose(); m?.dispose();
      tmp.push(L);
    }
    this.layers = tmp;
    this.changed();
  }
}

export { hexToVec3 };
