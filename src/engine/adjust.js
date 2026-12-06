import * as THREE from 'three';
import { BLEND } from './glsl.js';
import { hexToVec3 } from './generators.js';

// Adjustment layers: operate on everything below them (inside their group), with mask + opacity.
// Body: vec3 adj(vec3 c, ivec2 p)  — B(p) fetches the padded base at texel p.
export const ADJUSTMENTS = {
  expo: { name: 'Exposição', icon: 'sun', params: [
    { k: 'expo', t: 'range', v: 0, min: -4, max: 4, step: 0.01, label: 'Exposição (stops)' },
    { k: 'off', t: 'range', v: 0, min: -0.5, max: 0.5, step: 0.005, label: 'Deslocamento (preto)' },
    { k: 'gamma', t: 'range', v: 1, min: 0.2, max: 3, step: 0.01, label: 'Gama' }],
    body: `vec3 x = c*exp2(p_expo) + p_off; return clamp(pow(max(x, vec3(0.0)), vec3(1.0/p_gamma)), 0.0, 1.0);` },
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
  pbr: { name: 'Shader gravado (metal / rugosidade / relevo)', icon: 'gem', params: [
    { k: 'metal', t: 'range', v: 1, min: 0, max: 1, step: 0.01, label: 'Metálico' },
    { k: 'rough', t: 'range', v: 0.35, min: 0.02, max: 1, step: 0.01, label: 'Rugosidade' },
    { k: 'bump', t: 'range', v: 0.5, min: 0, max: 3, step: 0.01, label: 'Relevo da pintura (normal)' },
    { k: 'bumpR', t: 'range', v: 1.5, min: 0.5, max: 6, step: 0.1, label: 'Raio do relevo' },
    { k: 'bumpInv', t: 'select', v: 0, options: ['Claro = alto', 'Escuro = alto'], label: 'Altura' },
    { k: 'bevel', t: 'range', v: 0.5, min: 0, max: 1, step: 0.01, label: 'Quinas arredondadas' },
    { k: 'az', t: 'range', v: -40, min: -180, max: 180, step: 1, label: 'Luz: direção', unit: '°' },
    { k: 'el', t: 'range', v: 50, min: -10, max: 90, step: 1, label: 'Luz: altura', unit: '°' },
    { k: 'lightC', t: 'color', v: '#fff3dc', label: 'Luz' },
    { k: 'sky', t: 'color', v: '#dcdfe2', label: 'Céu (reflexo)' },
    { k: 'ground', t: 'color', v: '#2a2522', label: 'Chão (reflexo)' },
    { k: 'ambient', t: 'range', v: 0.45, min: 0, max: 1.5, step: 0.01, label: 'Ambiente' },
    { k: 'expo', t: 'range', v: 1.5, min: 0.3, max: 4, step: 0.01, label: 'Exposição' },
    { k: 'spec', t: 'range', v: 1, min: 0, max: 3, step: 0.01, label: 'Brilho especular' },
    { k: 'ao', t: 'range', v: 0.6, min: 0, max: 1, step: 0.01, label: 'Oclusão' },
    { k: 'steps', t: 'range', v: 0, min: 0, max: 8, step: 1, label: 'Faixas (cel)' },
    { k: 'keep', t: 'range', v: 0, min: 0, max: 1, step: 0.01, label: 'Manter cor original' }],
    body: `
      vec2 ts = vec2(textureSize(uBase, 0));
      vec2 uv = (vec2(p) + 0.5) / ts;
      vec3 N = normalize(texture(uNrmM, uv).xyz * 2.0 - 1.0);
      vec3 P0 = texture(uPosM, uv).xyz * 2.0 - 1.0;
      // tangent frame from the position map
      float e = p_bumpR;
      vec3 Pu = texture(uPosM, uv + vec2(e, 0.0)/ts).xyz * 2.0 - 1.0 - P0;
      vec3 Pv = texture(uPosM, uv + vec2(0.0, e)/ts).xyz * 2.0 - 1.0 - P0;
      vec3 T = normalize(Pu - N*dot(Pu, N) + 1e-6); vec3 Bt = normalize(Pv - N*dot(Pv, N) + 1e-6);
      // height from the painted colour below (the paint itself becomes the normal map)
      int r = int(p_bumpR + 0.5);
      float hc = dot(c, vec3(0.299,0.587,0.114));
      float hx = dot(B(p + ivec2(r,0)), vec3(0.299,0.587,0.114)) - dot(B(p - ivec2(r,0)), vec3(0.299,0.587,0.114));
      float hy = dot(B(p + ivec2(0,r)), vec3(0.299,0.587,0.114)) - dot(B(p - ivec2(0,r)), vec3(0.299,0.587,0.114));
      float sgn = p_bumpInv > 0.5 ? -1.0 : 1.0;
      vec3 Nb = normalize(N - (T*hx + Bt*hy) * p_bump * 2.0 * sgn);
      // rounded edges: near convex edges lean the normal toward the edge (fake bevel)
      float ed = texture(uEdgeM, uv).r; ed = clamp(1.0 - (1.0 - ed) * 2.5, 0.0, 1.0);
      float ex = texture(uEdgeM, uv + vec2(2.0,0.0)/ts).r - texture(uEdgeM, uv - vec2(2.0,0.0)/ts).r;
      float ey = texture(uEdgeM, uv + vec2(0.0,2.0)/ts).r - texture(uEdgeM, uv - vec2(0.0,2.0)/ts).r;
      Nb = normalize(Nb + (T*ex + Bt*ey) * p_bevel * 6.0 * ed);
      vec3 L = normalize(vec3(cos(radians(p_el))*sin(radians(p_az)), sin(radians(p_el)), cos(radians(p_el))*cos(radians(p_az))));
      vec3 V = normalize(Nb + vec3(0.0, 0.15, 0.0));
      vec3 H = normalize(L + V);
      float a2 = pow(p_rough, 4.0);
      float nh = max(dot(Nb, H), 0.0); float dd = nh*nh*(a2 - 1.0) + 1.0; float D = a2 / (3.14159 * dd*dd);
      float nl = max(dot(Nb, L), 0.0);
      float aoV = mix(1.0, texture(uAOM, uv).r, p_ao);
      vec3 albedo = c;
      vec3 F0 = mix(vec3(0.04), albedo, p_metal);
      // stylised environment: sky above, dark ground below, blurred by roughness
      vec3 R = reflect(-V, Nb);
      float hz = smoothstep(-0.05 - p_rough*0.6, 0.1 + p_rough*0.6, R.y);
      vec3 env = mix(p_ground, p_sky, hz);
      float fres = pow(1.0 - max(dot(Nb, V), 0.0), 5.0);
      vec3 F = F0 + (1.0 - F0) * fres * (1.0 - p_rough);
      vec3 diff = albedo * (1.0 - p_metal) * (p_lightC * nl + mix(p_ground, p_sky, Nb.y*0.5+0.5) * p_ambient);
      vec3 specL = p_lightC * D * nl * F * p_spec * 0.25;
      vec3 specE = env * F * mix(1.2, 0.45, p_rough);
      vec3 col = (diff + specE * (p_metal*0.85 + 0.15) + specL) * aoV * p_expo;
      if (p_steps > 0.5) { float lum = dot(col, vec3(0.299,0.587,0.114)); float q = (floor(lum * p_steps) + 0.5) / p_steps; col *= q / max(lum, 1e-3); }
      col = mix(col, c, p_keep);
      return clamp(col, 0.0, 1.0);` },
};
export const ADJ_ORDER = ['pbr', 'expo', 'hsv', 'levels', 'bc', 'gradmap', 'tint', 'posterize', 'blur', 'sharpen', 'invert'];

export function adjDefaults(type) { const o = {}; for (const p of ADJUSTMENTS[type].params) o[p.k] = p.v; return o; }

const cache = {};
export function adjustMaterial(type, gpu, STROKE, MG) {
  if (cache[type]) return cache[type];
  const a = ADJUSTMENTS[type];
  const decl = a.params.map((p) => `uniform ${p.t === 'color' ? 'vec3' : 'float'} p_${p.k};`).join('\n');
  const uniforms = {
    uBase: { value: null }, uMask: { value: null }, uHasMask: { value: false }, uOpacity: { value: 1 }, uNear: { value: null },
    uLive: { value: false }, uPosM: { value: null }, uNrmM: { value: null }, uAOM: { value: null }, uEdgeM: { value: null }, ...STROKE.uniforms(), ...MG.uniforms(),
  };
  for (const p of a.params) uniforms['p_' + p.k] = { value: p.t === 'color' ? new THREE.Vector3() : 0 };
  const mat = gpu.pass(`
    ${BLEND}
    uniform sampler2D uBase; uniform sampler2D uMask; uniform bool uHasMask; uniform float uOpacity; uniform sampler2D uNear; uniform bool uLive;
    uniform sampler2D uPosM; uniform sampler2D uNrmM; uniform sampler2D uAOM; uniform sampler2D uEdgeM;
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

// ---------- per-layer modifiers ----------
// Same adjustments, applied to ONE layer's own colour before it is blended (alpha kept). B(p) reads the layer itself.
export const FX_ORDER = ['expo', 'levels', 'bc', 'hsv', 'tint', 'gradmap', 'posterize', 'sharpen', 'blur', 'invert'];
const fxCache = {};
export function fxMaterial(type, gpu) {
  if (fxCache[type]) return fxCache[type];
  const a = ADJUSTMENTS[type];
  const decl = a.params.map((p) => `uniform ${p.t === 'color' ? 'vec3' : 'float'} p_${p.k};`).join('\n');
  const uniforms = { uBase: { value: null }, uNear: { value: null }, uAmt: { value: 1 } };
  for (const p of a.params) uniforms['p_' + p.k] = { value: p.t === 'color' ? new THREE.Vector3() : 0 };
  const mat = gpu.pass(`
    ${BLEND}
    uniform sampler2D uBase; uniform sampler2D uNear; uniform float uAmt;
    ${decl}
    vec3 B(ivec2 q){ ivec2 ts = textureSize(uBase, 0); q = clamp(q, ivec2(0), ts-1); vec4 nm = texelFetch(uNear, q, 0); if(nm.b > 0.5){ q += ivec2(floor(nm.rg*255.0+0.5)) - 128; } return texelFetch(uBase, q, 0).rgb; }
    vec3 adj(vec3 c, ivec2 p){ ${a.body} }
    void main(){
      ivec2 p = ivec2(gl_FragCoord.xy);
      vec4 b = texelFetch(uBase, p, 0);
      gl_FragColor = vec4(mix(b.rgb, adj(b.rgb, p), uAmt), b.a);
    }`, uniforms);
  fxCache[type] = mat;
  return mat;
}
