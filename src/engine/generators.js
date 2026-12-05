import * as THREE from 'three';
import { NOISE, UV_VERT } from './glsl.js';
import { envTexture } from './env.js';

// Procedural generators evaluated in UV space using exact object-space position
// (seamless across UV seams), baked AO and the sharp-edge distance map.
// Param types: color | range | select | seed
export const GENERATORS = {
  fill: {
    name: 'Cor sólida', icon: 'paint-bucket', blend: 0, opacity: 1,
    params: [{ k: 'color', t: 'color', v: '#8a8a8a', label: 'Cor' }],
    body: `return vec4(p_color, 1.0);`,
  },
  light: {
    name: 'Luz estilizada', icon: 'sun', blend: 3, opacity: 0.85,
    desc: 'Luz limpa de cel-shading gravada na cor: rampa de 3 tons, terminador nítido, rim light e brilho estilizado. No modo Sobrepor, meio-tom cinza = cor original.',
    params: [
      { k: 'light', t: 'color', v: '#fff1cf', label: 'Luz' },
      { k: 'mid', t: 'color', v: '#86817c', label: 'Meio-tom' },
      { k: 'shadow', t: 'color', v: '#2c2640', label: 'Sombra' },
      { k: 'az', t: 'range', v: -45, min: -180, max: 180, step: 1, label: 'Direção', unit: '°' },
      { k: 'el', t: 'range', v: 45, min: -10, max: 90, step: 1, label: 'Altura', unit: '°' },
      { k: 'term', t: 'range', v: 0.15, min: -0.8, max: 0.8, step: 0.01, label: 'Posição do terminador' },
      { k: 'hard', t: 'range', v: 0.75, min: 0, max: 1, step: 0.01, label: 'Dureza do terminador' },
      { k: 'midW', t: 'range', v: 0.35, min: 0, max: 1, step: 0.01, label: 'Largura do meio-tom' },
      { k: 'steps', t: 'range', v: 0, min: 0, max: 6, step: 1, label: 'Faixas cel extras' },
      { k: 'rim', t: 'range', v: 0.35, min: 0, max: 1, step: 0.01, label: 'Rim light' },
      { k: 'rimW', t: 'range', v: 0.25, min: 0.02, max: 0.8, step: 0.01, label: 'Largura do rim' },
      { k: 'spec', t: 'range', v: 0.25, min: 0, max: 1, step: 0.01, label: 'Brilho estilizado' },
      { k: 'specS', t: 'range', v: 0.12, min: 0.01, max: 0.6, step: 0.01, label: 'Tamanho do brilho' },
      { k: 'ao', t: 'range', v: 0.5, min: 0, max: 1, step: 0.01, label: 'Oclusão' },
    ],
    body: `
      vec3 L = dirFromAngles(p_az, p_el);
      float d = dot(N, L);
      float sw = mix(0.6, 0.01, p_hard);
      float lit = smoothstep(p_term - sw, p_term + sw, d);
      float midE = p_term + p_midW*(1.0 - p_term);
      float hi = smoothstep(midE - sw, midE + sw, d);
      if(p_steps > 0.5){ float t = clamp((d - p_term)/(1.0 - p_term), 0.0, 1.0); float q = floor(t*(p_steps+1.0))/(p_steps+1.0); hi = mix(hi, q, 0.6)*lit; }
      vec3 col = mix(p_shadow, p_mid, lit);
      col = mix(col, p_light, hi);
      float ao = mix(1.0, smoothstep(0.25, 0.85, AO), p_ao);
      col = mix(p_shadow, col, ao);
      vec3 Lb = normalize(vec3(-L.x, 0.35, -L.z) + 1e-4);
      float rimM = smoothstep(1.0 - p_rimW, 1.0 - p_rimW + sw*0.5 + 0.01, dot(N, Lb));
      col = mix(col, p_light, rimM * p_rim);
      float sp = smoothstep(1.0 - p_specS, 1.0 - p_specS + sw*0.2 + 0.005, dot(N, normalize(L*1.3 + vec3(0.0,0.2,0.0))));
      col = mix(col, vec3(1.0), sp * p_spec);
      return vec4(col, 1.0);`,
  },
  gradient: {
    name: 'Gradiente', icon: 'blend', blend: 4, opacity: 0.7,
    params: [
      { k: 'top', t: 'color', v: '#ffffff', label: 'Topo' },
      { k: 'bottom', t: 'color', v: '#202020', label: 'Base' },
      { k: 'mode', t: 'select', v: 1, options: ['Normal (virado p/ cima)', 'Altura do modelo'], label: 'Modo' },
      { k: 'offset', t: 'range', v: 0, min: -1, max: 1, step: 0.01, label: 'Deslocar' },
      { k: 'contrast', t: 'range', v: 1, min: 0.2, max: 6, step: 0.01, label: 'Contraste' },
      { k: 'steps', t: 'range', v: 0, min: 0, max: 8, step: 1, label: 'Faixas' },
    ],
    body: `
      float t = p_mode < 0.5 ? N.y*0.5+0.5 : P.y*0.5+0.5;
      t = clamp((t - 0.5 + p_offset)*p_contrast + 0.5, 0.0, 1.0);
      t = post(t, p_steps);
      return vec4(mix(p_bottom, p_top, t), 1.0);`,
  },
  ao: {
    name: 'Oclusão (AO)', icon: 'circle-dot', blend: 1, opacity: 1,
    params: [
      { k: 'color', t: 'color', v: '#1a140f', label: 'Cor' },
      { k: 'amount', t: 'range', v: 1, min: 0, max: 2, step: 0.01, label: 'Intensidade' },
      { k: 'contrast', t: 'range', v: 1.2, min: 0.3, max: 4, step: 0.01, label: 'Contraste' },
    ],
    body: `
      float o = pow(clamp(1.0 - AO, 0.0, 1.0), 1.0/p_contrast) * p_amount;
      return vec4(mix(vec3(1.0), p_color, clamp(o,0.0,1.0)), 1.0);`,
  },
  dirt: {
    name: 'Sujeira', icon: 'cloud-fog', blend: 0, opacity: 0.9,
    params: [
      { k: 'color', t: 'color', v: '#3a2c1c', label: 'Cor' },
      { k: 'color2', t: 'color', v: '#1f170f', label: 'Cor escura' },
      { k: 'amount', t: 'range', v: 0.45, min: 0, max: 1, step: 0.01, label: 'Quantidade' },
      { k: 'aoW', t: 'range', v: 1, min: 0, max: 2, step: 0.01, label: 'Nas sombras' },
      { k: 'cav', t: 'range', v: 0.8, min: 0, max: 2, step: 0.01, label: 'Nas cavidades' },
      { k: 'scale', t: 'range', v: 4, min: 0.5, max: 40, step: 0.1, label: 'Escala do ruído' },
      { k: 'noise', t: 'range', v: 0.7, min: 0, max: 2, step: 0.01, label: 'Quebra' },
      { k: 'contrast', t: 'range', v: 3, min: 0.5, max: 20, step: 0.1, label: 'Contraste' },
      { k: 'seed', t: 'seed', v: 1, label: 'Semente' },
    ],
    body: `
      float base = (1.0-AO)*p_aoW + E.g*p_cav;
      float n = fbm01(P*p_scale + SEED, 5);
      float m = levels(base + (n-0.5)*p_noise, 1.0-p_amount, p_contrast);
      float v = fbm01(P*p_scale*3.0 + SEED + 5.0, 4);
      return vec4(mix(p_color2, p_color, v), m);`,
  },
  edgewear: {
    name: 'Desgaste de borda', icon: 'scissors-line-dashed', blend: 0, opacity: 1,
    desc: 'Lascas e tinta gasta nas quinas. Use máscara preta e pinte onde quiser.',
    params: [
      { k: 'color', t: 'color', v: '#b9b3a6', label: 'Cor' },
      { k: 'width', t: 'range', v: 0.25, min: 0, max: 1, step: 0.005, label: 'Largura' },
      { k: 'rough', t: 'range', v: 0.8, min: 0, max: 2, step: 0.01, label: 'Irregularidade' },
      { k: 'scale', t: 'range', v: 9, min: 1, max: 60, step: 0.1, label: 'Escala' },
      { k: 'sharp', t: 'range', v: 0.8, min: 0, max: 1, step: 0.01, label: 'Dureza' },
      { k: 'outline', t: 'range', v: 0.35, min: 0, max: 1, step: 0.01, label: 'Contorno escuro' },
      { k: 'seed', t: 'seed', v: 3, label: 'Semente' },
    ],
    body: `
      float n = fbm(P*p_scale + SEED, 5);
      float c = E.r + n*p_rough*p_width*0.6;
      float th = 1.0 - p_width;
      float band = mix(0.25, 0.012, p_sharp) * max(p_width, 0.05);
      float m = smoothstep(th, th + band, c) * step(0.001, p_width);
      float rim = smoothstep(th - band*3.0, th, c) - m;
      vec3 col = p_color * (0.9 + 0.2*fbm01(P*p_scale*5.0 + SEED, 3));
      vec3 outl = vec3(0.08,0.07,0.06);
      float a = max(m, clamp(rim,0.0,1.0)*p_outline);
      return vec4(mix(outl, col, m/(a+1e-4)), a);`,
  },
  rust: {
    name: 'Ferrugem', icon: 'droplets', blend: 0, opacity: 1,
    params: [
      { k: 'dark', t: 'color', v: '#4a2210', label: 'Cor escura' },
      { k: 'light', t: 'color', v: '#b4561e', label: 'Cor clara' },
      { k: 'amount', t: 'range', v: 0.4, min: 0, max: 1, step: 0.01, label: 'Quantidade' },
      { k: 'scale', t: 'range', v: 3, min: 0.5, max: 30, step: 0.1, label: 'Escala' },
      { k: 'drips', t: 'range', v: 0.6, min: 0, max: 2, step: 0.01, label: 'Escorrido' },
      { k: 'cav', t: 'range', v: 0.6, min: 0, max: 2, step: 0.01, label: 'Nas cavidades' },
      { k: 'edges', t: 'range', v: 0.4, min: 0, max: 2, step: 0.01, label: 'Nas bordas' },
      { k: 'seed', t: 'seed', v: 7, label: 'Semente' },
    ],
    body: `
      float n = fbm01(P*p_scale + SEED, 6);
      float drip = fbm01(vec3(P.x*p_scale*4.0, P.y*p_scale*0.3, P.z*p_scale*4.0) + SEED*1.7, 4);
      float s = n + (E.g + (1.0-AO))*p_cav*0.4 + E.r*p_edges*0.4 + (drip-0.5)*p_drips*0.7;
      float m = levels(s, 1.0 - p_amount*0.9, 7.0);
      float v = fbm01(P*p_scale*5.0 + SEED + 11.0, 4);
      vec3 col = mix(p_dark, p_light, smoothstep(0.25, 0.85, v));
      col *= 0.8 + 0.35*voronoi(P*p_scale*9.0 + SEED).x;
      return vec4(col, m);`,
  },
  metal: {
    name: 'Metal estilizado', icon: 'gem', blend: 0, opacity: 1,
    desc: 'Metal "pintado": céu claro, horizonte escuro e brilho nas quinas já gravados na cor. Fica bonito sem PBR.',
    params: [
      { k: 'base', t: 'color', v: '#6f7782', label: 'Base' },
      { k: 'high', t: 'color', v: '#eef2f6', label: 'Brilho' },
      { k: 'shadow', t: 'color', v: '#1b1f25', label: 'Reflexo escuro' },
      { k: 'az', t: 'range', v: 30, min: -180, max: 180, step: 1, label: 'Direção', unit: '°' },
      { k: 'el', t: 'range', v: 40, min: 0, max: 90, step: 1, label: 'Altura', unit: '°' },
      { k: 'horizon', t: 'range', v: 0.05, min: -0.8, max: 0.8, step: 0.01, label: 'Horizonte' },
      { k: 'soft', t: 'range', v: 0.12, min: 0.01, max: 0.6, step: 0.01, label: 'Suavidade' },
      { k: 'edge', t: 'range', v: 0.75, min: 0, max: 1, step: 0.01, label: 'Brilho na quina' },
      { k: 'streaks', t: 'range', v: 0.5, min: 0, max: 2, step: 0.01, label: 'Escovado' },
      { k: 'ao', t: 'range', v: 0.5, min: 0, max: 1, step: 0.01, label: 'Oclusão' },
      { k: 'steps', t: 'range', v: 0, min: 0, max: 8, step: 1, label: 'Faixas' },
      { k: 'seed', t: 'seed', v: 1, label: 'Semente' },
    ],
    body: `
      vec3 L = dirFromAngles(p_az, p_el);
      float t = dot(N, L);
      float h0 = p_horizon;
      float up = clamp((t - h0)/(1.0 - h0 + 1e-3), 0.0, 1.0);
      vec3 sky = mix(p_base*1.2, p_high, pow(up, 1.4));
      float dn = clamp((h0 - t)/(1.0 + h0 + 1e-3), 0.0, 1.0);
      vec3 ground = mix(p_shadow, p_base*0.9, smoothstep(0.0, 0.7, dn));
      vec3 col = mix(ground, sky, smoothstep(-p_soft, p_soft, t - h0));
      float side = 1.0 - abs(N.y);
      vec3 q = P + SEED;
      float st = mix(snoise(vec3(q.x*1.5, q.y*30.0, q.z*30.0)), snoise(vec3(q.x*30.0, q.y*1.5, q.z*30.0)), side);
      col *= 1.0 + st*0.09*p_streaks;
      float e = smoothstep(0.7, 0.97, E.r);
      col = mix(col, p_high, e*p_edge);
      col *= mix(1.0, AO, p_ao);
      if(p_steps > 1.5){ float l = dot(col, vec3(0.299,0.587,0.114)); float qv = post(l, p_steps); col *= qv/max(l,1e-3); }
      return vec4(col, 1.0);`,
  },
  hdr: {
    name: 'Reflexo HDR', icon: 'aperture', blend: 0, opacity: 1,
    desc: 'Grava o reflexo de um ambiente HDR na cor (metal cromado, pintado). Use máscara para limitar ao metal.',
    params: [
      { k: 'env', t: 'env', v: 'studio', label: 'Ambiente' },
      { k: 'tint', t: 'color', v: '#c9d1da', label: 'Cor do metal' },
      { k: 'exposure', t: 'range', v: 1.1, min: 0.1, max: 4, step: 0.01, label: 'Exposição' },
      { k: 'blur', t: 'range', v: 0.25, min: 0, max: 1, step: 0.01, label: 'Rugosidade (borrar)' },
      { k: 'rot', t: 'range', v: 0, min: -180, max: 180, step: 1, label: 'Girar ambiente', unit: '°' },
      { k: 'vaz', t: 'range', v: 30, min: -180, max: 180, step: 1, label: 'Visto de (direção)', unit: '°' },
      { k: 'vel', t: 'range', v: 20, min: -89, max: 89, step: 1, label: 'Visto de (altura)', unit: '°' },
      { k: 'contrast', t: 'range', v: 1.1, min: 0.3, max: 3, step: 0.01, label: 'Contraste' },
      { k: 'fresnel', t: 'range', v: 0.4, min: 0, max: 1, step: 0.01, label: 'Fresnel' },
      { k: 'edge', t: 'range', v: 0.5, min: 0, max: 1, step: 0.01, label: 'Brilho na quina' },
      { k: 'ao', t: 'range', v: 0.5, min: 0, max: 1, step: 0.01, label: 'Oclusão' },
      { k: 'steps', t: 'range', v: 0, min: 0, max: 8, step: 1, label: 'Faixas' },
    ],
    actions: [{ id: 'cam', label: 'Usar ângulo da câmera', icon: 'camera' }, { id: 'load', label: 'Carregar HDR / panorama', icon: 'image-plus' }],
    body: `
      vec3 V = dirFromAngles(p_vaz, p_vel);
      vec3 R = reflect(-V, N);
      float a = radians(p_rot); R = vec3(cos(a)*R.x + sin(a)*R.z, R.y, -sin(a)*R.x + cos(a)*R.z);
      vec2 euv = vec2(atan(R.x, -R.z)/6.2831853 + 0.5, 0.5 + asin(clamp(R.y,-1.0,1.0))/3.14159265);
      vec3 env = textureLod(p_env, euv, p_blur*7.0).rgb * p_exposure;
      env = 1.0 - exp(-env*1.4);
      env = clamp((env - 0.5)*p_contrast + 0.5, 0.0, 1.0);
      float fr = pow(1.0 - max(dot(N, V), 0.0), 4.0);
      vec3 col = env * mix(p_tint, vec3(1.0), fr*p_fresnel);
      col = mix(col, vec3(1.0), smoothstep(0.75, 0.98, E.r)*p_edge);
      col *= mix(1.0, AO, p_ao);
      if(p_steps > 1.5){ float l = dot(col, vec3(0.299,0.587,0.114)); float q = post(l, p_steps); col *= q/max(l,1e-3); }
      return vec4(col, 1.0);`,
  },
  dust: {
    name: 'Poeira', icon: 'wind', blend: 0, opacity: 0.8,
    params: [
      { k: 'color', t: 'color', v: '#b2a283', label: 'Cor' },
      { k: 'amount', t: 'range', v: 0.4, min: 0, max: 1, step: 0.01, label: 'Quantidade' },
      { k: 'up', t: 'range', v: 1.5, min: 0, max: 4, step: 0.01, label: 'Só em cima' },
      { k: 'scale', t: 'range', v: 6, min: 0.5, max: 40, step: 0.1, label: 'Escala' },
      { k: 'contrast', t: 'range', v: 2.5, min: 0.5, max: 20, step: 0.1, label: 'Contraste' },
      { k: 'seed', t: 'seed', v: 2, label: 'Semente' },
    ],
    body: `
      float up = pow(clamp(N.y*0.5+0.5, 0.0, 1.0), p_up*2.0);
      float n = fbm01(P*p_scale + SEED, 5);
      float m = levels(up*0.7 + (n-0.5)*0.6 + (1.0-AO)*0.2, 1.0-p_amount, p_contrast);
      return vec4(p_color*(0.9+0.2*n), m);`,
  },
  grunge: {
    name: 'Grunge', icon: 'sparkles', blend: 1, opacity: 0.6,
    params: [
      { k: 'color', t: 'color', v: '#3d342a', label: 'Cor' },
      { k: 'type', t: 'select', v: 0, options: ['Nuvem', 'Manchas', 'Escorrido vertical', 'Granulado'], label: 'Tipo' },
      { k: 'amount', t: 'range', v: 0.5, min: 0, max: 1, step: 0.01, label: 'Quantidade' },
      { k: 'scale', t: 'range', v: 5, min: 0.5, max: 80, step: 0.1, label: 'Escala' },
      { k: 'contrast', t: 'range', v: 2, min: 0.5, max: 20, step: 0.1, label: 'Contraste' },
      { k: 'seed', t: 'seed', v: 4, label: 'Semente' },
    ],
    body: `
      float n;
      if(p_type < 0.5) n = fbm01(P*p_scale + SEED, 6);
      else if(p_type < 1.5) n = 1.0 - smoothstep(0.0, 0.6, voronoi(P*p_scale + SEED).x) * (0.6 + 0.4*fbm01(P*p_scale*2.0+SEED,3));
      else if(p_type < 2.5) n = fbm01(vec3(P.x*p_scale*3.0, P.y*p_scale*0.25, P.z*p_scale*3.0) + SEED, 5);
      else n = hash13(floor(P*p_scale*40.0) + SEED) * 0.6 + fbm01(P*p_scale+SEED,3)*0.4;
      float m = levels(n, 1.0-p_amount, p_contrast);
      return p_blendMul > 0.5 ? vec4(mix(vec3(1.0), p_color, m), 1.0) : vec4(p_color, m);`,
    extra: [{ k: 'blendMul', t: 'hidden', v: 1 }],
  },
  scratches: {
    name: 'Arranhões', icon: 'slash', blend: 0, opacity: 0.9,
    params: [
      { k: 'color', t: 'color', v: '#d6d1c6', label: 'Cor' },
      { k: 'density', t: 'range', v: 0.5, min: 0, max: 1, step: 0.01, label: 'Densidade' },
      { k: 'len', t: 'range', v: 0.45, min: 0.05, max: 1.5, step: 0.01, label: 'Comprimento' },
      { k: 'width', t: 'range', v: 0.03, min: 0.005, max: 0.15, step: 0.001, label: 'Espessura' },
      { k: 'scale', t: 'range', v: 6, min: 1, max: 60, step: 0.1, label: 'Escala' },
      { k: 'seed', t: 'seed', v: 5, label: 'Semente' },
    ],
    body: `
      float m = scratchField(P*p_scale + SEED, p_len, p_width, p_density);
      m = max(m, scratchField(P*p_scale*2.3 + SEED + 40.0, p_len, p_width*0.7, p_density*0.7)*0.8);
      return vec4(p_color, m);`,
  },
  handpaint: {
    name: 'Variação pintada', icon: 'brush', blend: 3, opacity: 0.5,
    desc: 'Pinceladas sutis de valor e cor, pra quebrar o "digital" e dar cara de handpaint.',
    params: [
      { k: 'light', t: 'color', v: '#fff4dd', label: 'Claro' },
      { k: 'dark', t: 'color', v: '#2b2238', label: 'Escuro' },
      { k: 'scale', t: 'range', v: 5, min: 0.5, max: 40, step: 0.1, label: 'Escala' },
      { k: 'stretch', t: 'range', v: 5, min: 1, max: 20, step: 0.1, label: 'Esticar pincelada' },
      { k: 'angle', t: 'range', v: 20, min: -90, max: 90, step: 1, label: 'Ângulo', unit: '°' },
      { k: 'steps', t: 'range', v: 4, min: 0, max: 8, step: 1, label: 'Faixas' },
      { k: 'contrast', t: 'range', v: 1.5, min: 0.2, max: 6, step: 0.01, label: 'Contraste' },
      { k: 'seed', t: 'seed', v: 9, label: 'Semente' },
    ],
    body: `
      float a = radians(p_angle);
      vec3 d = normalize(vec3(cos(a), sin(a), 0.35));
      vec3 u = normalize(cross(d, vec3(0.0,0.0,1.0)+vec3(0.001)));
      vec3 w = cross(d, u);
      vec3 q = P*p_scale;
      vec3 r = vec3(dot(q,d)/p_stretch, dot(q,u), dot(q,w));
      float n = fbm01(r + SEED, 4);
      n = clamp((n-0.5)*p_contrast+0.5, 0.0, 1.0);
      n = post(n, p_steps);
      return vec4(mix(p_dark, p_light, n), 1.0);`,
  },
  edges: {
    name: 'Quinas e cavidades', icon: 'square-dashed', blend: 0, opacity: 0.8,
    desc: 'Contorno clássico de handpaint: quinas claras, cavidades escuras.',
    params: [
      { k: 'light', t: 'color', v: '#f4e7c8', label: 'Quina' },
      { k: 'dark', t: 'color', v: '#1c1612', label: 'Cavidade' },
      { k: 'width', t: 'range', v: 0.12, min: 0, max: 1, step: 0.005, label: 'Largura quina' },
      { k: 'cwidth', t: 'range', v: 0.2, min: 0, max: 1, step: 0.005, label: 'Largura cavidade' },
      { k: 'soft', t: 'range', v: 0.5, min: 0, max: 1, step: 0.01, label: 'Suavidade' },
      { k: 'hiA', t: 'range', v: 0.8, min: 0, max: 1, step: 0.01, label: 'Força quina' },
      { k: 'loA', t: 'range', v: 0.8, min: 0, max: 1, step: 0.01, label: 'Força cavidade' },
    ],
    body: `
      float hi = smoothstep(1.0-p_width, 1.0-p_width*(1.0-p_soft)*0.999, E.r) * step(0.001,p_width) * p_hiA;
      float lo = smoothstep(1.0-p_cwidth, 1.0-p_cwidth*(1.0-p_soft)*0.999, E.g) * step(0.001,p_cwidth) * p_loA;
      float a = max(hi, lo);
      return vec4(mix(p_light, p_dark, lo/(hi+lo+1e-4)), a);`,
  },
};

export const GEN_ORDER = ['light', 'hdr', 'metal', 'edgewear', 'edges', 'dirt', 'rust', 'dust', 'scratches', 'grunge', 'handpaint', 'ao', 'gradient', 'fill'];

export function defaultParams(type) {
  const g = GENERATORS[type]; const o = {};
  for (const p of [...g.params, ...(g.extra || [])]) o[p.k] = p.v;
  return o;
}

export function hexToVec3(hex) {
  const n = parseInt(hex.slice(1), 16);
  return new THREE.Vector3(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

const cache = {};
export function generatorMaterial(type) {
  if (cache[type]) return cache[type];
  const g = GENERATORS[type];
  const all = [...g.params, ...(g.extra || [])];
  const decl = all.map((p) => `uniform ${p.t === 'color' ? 'vec3' : p.t === 'env' ? 'sampler2D' : 'float'} p_${p.k};`).join('\n');
  const uniforms = { uAO: { value: null }, uEdge: { value: null } };
  for (const p of all) uniforms['p_' + p.k] = { value: p.t === 'color' ? new THREE.Vector3() : p.t === 'env' ? null : 0 };
  const mat = new THREE.ShaderMaterial({
    vertexShader: UV_VERT,
    fragmentShader: `
      uniform sampler2D uAO; uniform sampler2D uEdge;
      ${decl}
      varying vec3 vPos; varying vec3 vNrm; varying vec2 vUv;
      ${NOISE}
      vec3 P; vec3 N; vec2 UV; float AO; vec4 E; vec3 SEED;
      float levels(float x, float t, float c){ return clamp((x-t)*c+0.5, 0.0, 1.0); }
      vec3 dirFromAngles(float az, float el){ az=radians(az); el=radians(el); return normalize(vec3(cos(el)*sin(az), sin(el), cos(el)*cos(az))); }
      float post(float x, float s){ return s > 1.5 ? floor(clamp(x,0.0,1.0)*(s-0.0001))/(s-1.0) : x; }
      vec4 gen(){ ${g.body} }
      void main(){
        P = vPos; N = normalize(vNrm); UV = vUv;
        AO = texture2D(uAO, vUv).r; E = texture2D(uEdge, vUv);
        ${all.some((p) => p.t === 'seed') ? `SEED = vec3(p_seed*1.37, p_seed*2.11, p_seed*0.73) * 3.17;` : 'SEED = vec3(0.0);'}
        vec4 c = gen();
        gl_FragColor = vec4(clamp(c.rgb, 0.0, 1.0), clamp(c.a, 0.0, 1.0));
      }`,
    uniforms, side: THREE.DoubleSide, depthTest: false, depthWrite: false,
  });
  cache[type] = mat;
  return mat;
}

export function applyParams(mat, type, params, layer) {
  const g = GENERATORS[type];
  for (const p of [...g.params, ...(g.extra || [])]) {
    const v = params[p.k] ?? p.v;
    if (p.t === 'env') mat.uniforms['p_' + p.k].value = (v === 'custom' && layer?.envTex) ? layer.envTex : envTexture(v === 'custom' ? 'studio' : v);
    else if (p.t === 'color') mat.uniforms['p_' + p.k].value.copy(hexToVec3(v));
    else mat.uniforms['p_' + p.k].value = +v;
  }
}
