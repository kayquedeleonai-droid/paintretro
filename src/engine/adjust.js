import * as THREE from 'three';
import { BLEND } from './glsl.js';
import { hexToVec3 } from './generators.js';

// Adjustment layers: operate on everything below them (inside their group), with mask + opacity.
// Body: vec3 adj(vec3 c, ivec2 p)  — B(p) fetches the padded base at texel p.
export const ADJUSTMENTS = {
  hsv: { name: 'Matiz / Saturação', icon: 'palette', params: [
    { k: 'hue', t: 'range', v: 0, min: -180, max: 180, step: 1, label: 'Matiz', unit: '°' },
    { k: 'sat', t: 'range', v: 1, min: 0, max: 2, step: 0.01, label: 'Saturação' },
    { k: 'val', t: 'range', v: 1, min: 0, max: 2, step: 0.01, label: 'Luminosidade' }],
    body: `vec3 h = rgb2hsv(c); h.x = fract(h.x + p_hue/360.0); h.y = clamp(h.y*p_sat, 0.0, 1.0); h.z = clamp(h.z*p_val, 0.0, 1.0); return hsv2rgb(h);` },
  levels: { name: 'Níveis', icon: 'chart-no-axes-column', params: [
    { k: 'inB', t: 'range', v: 0, min: 0, max: 1, step: 0.01, label: 'Entrada preto' },
    { k: 'inW', t: 'range', v: 1, min: 0, max: 1, step: 0.01, label: 'Entrada branco' },
    { k: 'gamma', t: 'range', v: 1, min: 0.2, max: 3, step: 0.01, label: 'Gama (meios-tons)' },
    { k: 'outB', t: 'range', v: 0, min: 0, max: 1, step: 0.01, label: 'Saída preto' },
    { k: 'outW', t: 'range', v: 1, min: 0, max: 1, step: 0.01, label: 'Saída branco' }],
    body: `vec3 x = clamp((c - p_inB)/max(p_inW - p_inB, 1e-3), 0.0, 1.0); x = pow(x, vec3(1.0/p_gamma)); return mix(vec3(p_outB), vec3(p_outW), x);` },
  bc: { name: 'Brilho / Contraste', icon: 'sun-medium', params: [
    { k: 'bright', t: 'range', v: 0, min: -0.5, max: 0.5, step: 0.01, label: 'Brilho' },
    { k: 'contrast', t: 'range', v: 1, min: 0, max: 3, step: 0.01, label: 'Contraste' }],
    body: `return clamp((c + p_bright - 0.5)*p_contrast + 0.5, 0.0, 1.0);` },
  gradmap: { name: 'Mapa de gradiente', icon: 'blend', params: [
    { k: 'c1', t: 'color', v: '#1d1a2b', label: 'Sombras' },
    { k: 'c2', t: 'color', v: '#8a6a4f', label: 'Meios-tons' },
    { k: 'c3', t: 'color', v: '#f2e3c2', label: 'Luzes' },
    { k: 'mid', t: 'range', v: 0.5, min: 0.05, max: 0.95, step: 0.01, label: 'Ponto médio' },
    { k: 'keep', t: 'range', v: 0, min: 0, max: 1, step: 0.01, label: 'Manter cor original' }],
    body: `float l = dot(c, vec3(0.299,0.587,0.114)); vec3 g = l < p_mid ? mix(p_c1, p_c2, l/p_mid) : mix(p_c2, p_c3, (l-p_mid)/(1.0-p_mid)); return mix(g, c*g/max(l,0.05), p_keep);` },
  tint: { name: 'Tingir', icon: 'droplet', params: [
    { k: 'color', t: 'color', v: '#5a7a96', label: 'Cor' },
    { k: 'mode', t: 'select', v: 0, options: ['Colorir (mantém luz)', 'Multiplicar', 'Sobrepor'], label: 'Modo' }],
    body: `if(p_mode < 0.5){ vec3 hb = rgb2hsv(c); vec3 hs = rgb2hsv(p_color); return hsv2rgb(vec3(hs.x, hs.y, hb.z)); } if(p_mode < 1.5) return c*p_color; return blendMode(c, p_color, 3);` },
  posterize: { name: 'Posterizar', icon: 'layers', params: [
    { k: 'levels', t: 'range', v: 6, min: 2, max: 32, step: 1, label: 'Níveis' }],
    body: `return floor(c*(p_levels-0.0001))/(p_levels-1.0);` },
  blur: { name: 'Desfoque', icon: 'droplets', params: [
    { k: 'radius', t: 'range', v: 3, min: 1, max: 24, step: 1, label: 'Raio (texels)' }],
    body: `vec3 s = vec3(0.0); float n = 0.0; int R = int(p_radius); int st = max(1, R/4);
      for(int j=-24;j<=24;j++){ if(j<-R||j>R||(j%st)!=0) continue; for(int i=-24;i<=24;i++){ if(i<-R||i>R||(i%st)!=0) continue; if(i*i+j*j>R*R) continue; s += B(p+ivec2(i,j)); n += 1.0; } }
      return s/n;` },
  sharpen: { name: 'Nitidez', icon: 'focus', params: [
    { k: 'amount', t: 'range', v: 0.6, min: 0, max: 3, step: 0.01, label: 'Quantidade' },
    { k: 'radius', t: 'range', v: 1, min: 1, max: 6, step: 1, label: 'Raio' }],
    body: `int R = int(p_radius); vec3 bl = (B(p+ivec2(R,0)) + B(p-ivec2(R,0)) + B(p+ivec2(0,R)) + B(p-ivec2(0,R)))*0.25; return clamp(c + (c-bl)*p_amount, 0.0, 1.0);` },
  invert: { name: 'Inverter', icon: 'contrast', params: [], body: `return 1.0 - c;` },
};
export const ADJ_ORDER = ['hsv', 'levels', 'bc', 'gradmap', 'tint', 'posterize', 'blur', 'sharpen', 'invert'];

export function adjDefaults(type) { const o = {}; for (const p of ADJUSTMENTS[type].params) o[p.k] = p.v; return o; }

const cache = {};
export function adjustMaterial(type, gpu, STROKE, MG) {
  if (cache[type]) return cache[type];
  const a = ADJUSTMENTS[type];
  const decl = a.params.map((p) => `uniform ${p.t === 'color' ? 'vec3' : 'float'} p_${p.k};`).join('\n');
  const uniforms = {
    uBase: { value: null }, uMask: { value: null }, uHasMask: { value: false }, uOpacity: { value: 1 }, uNear: { value: null },
    uLive: { value: false }, ...STROKE.uniforms(), ...MG.uniforms(),
  };
  for (const p of a.params) uniforms['p_' + p.k] = { value: p.t === 'color' ? new THREE.Vector3() : 0 };
  const mat = gpu.pass(`
    ${BLEND}
    uniform sampler2D uBase; uniform sampler2D uMask; uniform bool uHasMask; uniform float uOpacity; uniform sampler2D uNear; uniform bool uLive;
    ${STROKE.glsl}
    ${MG.glsl}
    ${decl}
    vec3 B(ivec2 q){ ivec2 ts = textureSize(uBase, 0); q = clamp(q, ivec2(0), ts-1); vec4 nm = texelFetch(uNear, q, 0); if(nm.b > 0.5){ q += ivec2(floor(nm.rg*255.0+0.5)) - 128; } return texelFetch(uBase, q, 0).rgb; }
    vec3 adj(vec3 c, ivec2 p){ ${a.body} }
    void main(){
      ivec2 p = ivec2(gl_FragCoord.xy);
      vec3 b = texelFetch(uBase, p, 0).rgb;
      float m = uHasMask ? texelFetch(uMask, p, 0).r : 1.0;
      if(uLive){ vec4 L = vec4(0.0); applyStroke(L, m, p); }
      m = applyMG(m, p);
      gl_FragColor = vec4(mix(b, adj(b, p), m*uOpacity), 1.0);
    }`, uniforms);
  cache[type] = mat;
  return mat;
}

export function applyAdjParams(mat, type, params) {
  for (const p of ADJUSTMENTS[type].params) {
    const v = params[p.k] ?? p.v;
    if (p.t === 'color') mat.uniforms['p_' + p.k].value.copy(hexToVec3(v)); else mat.uniforms['p_' + p.k].value = +v;
  }
}
