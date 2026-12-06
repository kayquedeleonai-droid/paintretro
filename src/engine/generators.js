import * as THREE from 'three';
import { imageTexture } from './texlib.js';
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
    name: 'Luz estilizada', icon: 'sun', blend: 14, opacity: 0.85,
    desc: 'Luz limpa de cel-shading gravada na cor: sol, pontual, spot ou retangular, com terminador nítido, rim, brilho e luz de baixo (para o modelo nunca ficar preto por baixo, como nos assets do AC). Mesclagem Iluminação: meio-tom cinza = cor original; a sombra escurece até cores bem claras e saturadas.',
    actions: [{ id: 'top', label: 'Levar para o topo (iluminar tudo)', icon: 'arrow-up-to-line' }, { id: 'gizmo', label: 'Mostrar/esconder alça no 3D', icon: 'move-3d' }, { id: 'cam', label: 'Luz vindo da câmera', icon: 'camera' }],
    params: [
      { k: 'ltype', t: 'select', v: 0, options: ['Sol (direcional)', 'Pontual (lâmpada)', 'Spot (cone)', 'Retangular (janela/painel)'], label: 'Tipo de luz' },
      { k: 'inten', t: 'range', v: 1, min: 0, max: 2.5, step: 0.01, label: 'Intensidade geral' },
      { k: 'litI', t: 'range', v: 1, min: 0, max: 2.5, step: 0.01, label: 'Força da luz' },
      { k: 'shI', t: 'range', v: 1, min: 0, max: 2.5, step: 0.01, label: 'Força da sombra' },
      { k: 'light', t: 'color', v: '#fff1cf', label: 'Luz' },
      { k: 'mid', t: 'color', v: '#86817c', label: 'Meio-tom' },
      { k: 'shadow', t: 'color', v: '#2c2640', label: 'Sombra' },
      { k: 'az', t: 'range', v: -45, min: -180, max: 180, step: 1, label: 'Direção', unit: '°' },
      { k: 'el', t: 'range', v: 45, min: -90, max: 90, step: 1, label: 'Altura', unit: '°' },
      { k: 'dist', t: 'range', v: 1.6, min: 0.2, max: 5, step: 0.01, label: 'Distância (pontual/spot/ret.)' },
      { k: 'range', t: 'range', v: 3, min: 0.3, max: 8, step: 0.01, label: 'Alcance' },
      { k: 'cone', t: 'range', v: 30, min: 3, max: 85, step: 1, label: 'Abertura do spot', unit: '°' },
      { k: 'rw', t: 'range', v: 0.8, min: 0.05, max: 3, step: 0.01, label: 'Largura do retângulo' },
      { k: 'rh', t: 'range', v: 0.5, min: 0.05, max: 3, step: 0.01, label: 'Altura do retângulo' },
      { k: 'rrot', t: 'range', v: 0, min: -180, max: 180, step: 1, label: 'Giro do retângulo', unit: '°' },
      { k: 'edgeS', t: 'range', v: 0.15, min: 0, max: 1, step: 0.01, label: 'Borda do cone/retângulo' },
      { k: 'cast', t: 'range', v: 0, min: 0, max: 1, step: 0.01, label: 'Sombra projetada: opacidade' },
      { k: 'castSoft', t: 'range', v: 0.25, min: 0, max: 1, step: 0.01, label: 'Sombra projetada: suavidade' },
      { k: 'castHard', t: 'range', v: 0.7, min: 0, max: 1, step: 0.01, label: 'Sombra projetada: dureza da borda' },
      { k: 'castBrush', t: 'range', v: 0.4, min: 0, max: 1, step: 0.01, label: 'Sombra projetada: borda pincelada' },
      { k: 'castC', t: 'color', v: '#2c2640', label: 'Cor da sombra projetada' },
      { k: 'term', t: 'range', v: 0.15, min: -0.8, max: 0.8, step: 0.01, label: 'Posição do terminador' },
      { k: 'hard', t: 'range', v: 0.75, min: 0, max: 1, step: 0.01, label: 'Dureza do terminador' },
      { k: 'midW', t: 'range', v: 0.35, min: 0, max: 1, step: 0.01, label: 'Largura do meio-tom' },
      { k: 'steps', t: 'range', v: 0, min: 0, max: 6, step: 1, label: 'Faixas cel extras' },
      { k: 'rim', t: 'range', v: 0.35, min: 0, max: 1, step: 0.01, label: 'Rim light' },
      { k: 'rimW', t: 'range', v: 0.25, min: 0.02, max: 0.8, step: 0.01, label: 'Largura do rim' },
      { k: 'spec', t: 'range', v: 0.25, min: 0, max: 1, step: 0.01, label: 'Brilho estilizado' },
      { k: 'specS', t: 'range', v: 0.12, min: 0.01, max: 0.6, step: 0.01, label: 'Tamanho do brilho' },
      { k: 'ao', t: 'range', v: 0.5, min: 0, max: 1, step: 0.01, label: 'Oclusão' },
      { k: 'fill', t: 'range', v: 0.6, min: 0, max: 1, step: 0.01, label: 'Luz de baixo (rebatida)' },
      { k: 'fillC', t: 'color', v: '#6f6a78', label: 'Cor da luz de baixo' },
      { k: 'fillW', t: 'range', v: 0.55, min: 0.05, max: 1, step: 0.01, label: 'Alcance da luz de baixo' },
      { k: 'bAmt', t: 'range', v: 0.45, min: 0, max: 1, step: 0.01, label: 'Pinceladas: intensidade' },
      { k: 'bL', t: 'range', v: 0.7, min: 0, max: 1, step: 0.01, label: 'Pinceladas na luz' },
      { k: 'bM', t: 'range', v: 0.5, min: 0, max: 1, step: 0.01, label: 'Pinceladas no meio-tom' },
      { k: 'bS', t: 'range', v: 0.5, min: 0, max: 1, step: 0.01, label: 'Pinceladas na sombra' },
      { k: 'bTerm', t: 'range', v: 0.35, min: 0, max: 1, step: 0.01, label: 'Terminador pincelado' },
      { k: 'bScale', t: 'range', v: 10, min: 1, max: 40, step: 0.1, label: 'Tamanho das pinceladas' },
      { k: 'bLen', t: 'range', v: 5, min: 1, max: 10, step: 0.1, label: 'Comprimento das pinceladas' },
      { k: 'bAng', t: 'range', v: 35, min: -90, max: 90, step: 1, label: 'Ângulo das pinceladas', unit: '°' },
      { k: 'grain', t: 'range', v: 0.15, min: 0, max: 1, step: 0.01, label: 'Ruído fino' },
      { k: 'floorV', t: 'range', v: 0.25, min: 0, max: 1, step: 0.01, label: 'Sombra mínima (nunca preto)' },
    ],
    body: `
      vec3 Ldir = dirFromAngles(p_az, p_el);
      vec3 L = Ldir; float att = 1.0; float beam = 1.0;
      if (p_ltype > 0.5) {
        vec3 LP = Ldir * p_dist;
        if (p_ltype > 2.5) {
          // rectangle facing the model centre: closest point on the rectangle, soft-edged beam
          vec3 fw = -Ldir; vec3 up0 = abs(fw.y) > 0.95 ? vec3(0.0,0.0,1.0) : vec3(0.0,1.0,0.0);
          vec3 ax = normalize(cross(up0, fw)); vec3 ay = cross(fw, ax);
          float cr = cos(radians(p_rrot)), sr = sin(radians(p_rrot));
          vec3 rx = ax*cr + ay*sr, ry = -ax*sr + ay*cr;
          vec3 q = P - LP; float lx = dot(q, rx), ly = dot(q, ry), lz = dot(q, fw);
          vec3 cp = LP + rx*clamp(lx, -p_rw*0.5, p_rw*0.5) + ry*clamp(ly, -p_rh*0.5, p_rh*0.5);
          L = normalize(cp - P);
          float e = max(p_edgeS, 0.001) * 0.5 * max(lz, 0.05) + 0.001;
          beam = (1.0 - smoothstep(p_rw*0.5, p_rw*0.5 + e + p_edgeS*0.3, abs(lx))) * (1.0 - smoothstep(p_rh*0.5, p_rh*0.5 + e + p_edgeS*0.3, abs(ly))) * step(0.0, lz);
          att = clamp(1.0 - max(lz, 0.0) / p_range, 0.0, 1.0);
        } else {
          vec3 v = LP - P; float dd = length(v); L = v / max(dd, 1e-4);
          att = clamp(1.0 - dd / p_range, 0.0, 1.0);
          if (p_ltype > 1.5) { float ca = dot(-L, -Ldir); float c0 = cos(radians(p_cone)); float sft = max(p_edgeS, 0.002) * (1.0 - c0 + 0.05);
            beam = smoothstep(c0 - sft, c0 + sft, ca); }
        }
      }
      float sw = mix(0.6, 0.01, p_hard);
      // brush strokes: stretched noise along a direction, stepped a little so it reads as dabs of paint, not smoke
      float ba = radians(p_bAng); vec3 bd = normalize(vec3(cos(ba), sin(ba), 0.3)); vec3 bu = normalize(cross(bd, vec3(0.0,0.0,1.0) + vec3(0.001))); vec3 bw = cross(bd, bu);
      vec3 bq = P * p_bScale; vec3 br = vec3(dot(bq, bd) / p_bLen, dot(bq, bu), dot(bq, bw));
      float bn = 0.65 * fbm01(br + SEED, 3) + 0.35 * fbm01(br * vec3(1.0, 2.7, 2.7) + SEED * 1.7, 2); bn = clamp((bn - 0.5) * 3.2 + 0.5, 0.0, 1.0); bn = floor(bn * 4.0 + 0.5) / 4.0;
      float bv = (bn - 0.5) * 2.0;
      float gn = (fbm01(P * 220.0 + SEED * 3.1, 2) - 0.5) * 2.0;
      // cast shadow: painted-looking edge (brush noise moves the lookup and the threshold), adjustable softness/hardness
      float cv = 1.0;
      if (p_cast > 0.001) {
        vec2 wob = vec2(bv, (fbm01(br.yzx * 1.3 + SEED, 3) - 0.5) * 2.0) * p_castBrush * 4.0;
        float v0 = castVis(P, N, L, 0.5 + p_castSoft * 22.0, wob) + bv * p_castBrush * 0.25;
        float hw = mix(0.5, 0.02, p_castHard);
        cv = mix(1.0, smoothstep(0.5 - hw, 0.5 + hw, v0), p_cast);
      }
      float k = beam * smoothstep(0.0, 0.25 + 0.35*(1.0 - p_hard), att);
      float d = (p_ltype > 0.5 ? dot(N, L) : mix(-1.0, dot(N, L), k)) + bv * p_bTerm * p_bAmt * 0.3;
      float lit = smoothstep(p_term - sw, p_term + sw, d);
      float midE = p_term + p_midW*(1.0 - p_term);
      float hi = smoothstep(midE - sw, midE + sw, d);
      if(p_steps > 0.5){ float t = clamp((d - p_term)/(1.0 - p_term), 0.0, 1.0); float qq = floor(t*(p_steps+1.0))/(p_steps+1.0); hi = mix(hi, qq, 0.6)*lit; }
      vec3 col = mix(p_shadow, p_mid, lit);
      col = mix(col, p_light, hi);
      float wz = p_bL * hi + p_bM * lit * (1.0 - hi) + p_bS * (1.0 - lit);
      col = clamp(col * (1.0 + bv * wz * p_bAmt * 0.32) + gn * p_grain * 0.05, 0.0, 1.0);
      float ao = mix(1.0, smoothstep(0.25, 0.85, AO), p_ao);
      col = mix(p_shadow, col, ao);
      vec3 Lb = normalize(vec3(-Ldir.x, 0.35, -Ldir.z) + 1e-4);
      float rimM = smoothstep(1.0 - p_rimW, 1.0 - p_rimW + sw*0.5 + 0.01, dot(N, Lb)) * (p_ltype > 0.5 ? k : 1.0);
      col = mix(col, p_light, rimM * p_rim);
      float sp = smoothstep(1.0 - p_specS, 1.0 - p_specS + sw*0.2 + 0.005, dot(N, normalize(L*1.3 + vec3(0.0,0.2,0.0)))) * k;
      col = mix(col, vec3(1.0), sp * p_spec);
      // local lights (point / spot / rectangle) only add light where they reach: outside the beam stays neutral
      if (p_ltype > 0.5) col = mix(p_mid, col, k * smoothstep(p_term - sw - 0.1, p_term + sw, d));
      // bounce light from below: faces looking down never go fully black (AssaultCube style)
      float fb = smoothstep(1.0 - p_fillW*1.6, 1.0 - p_fillW*1.6 + sw*0.6 + 0.05, -N.y) * mix(1.0, 0.6, AO < 0.5 ? 1.0 : 0.0);
      col = mix(col, max(col, p_fillC), fb * p_fill);
      // the cast shadow tints toward its own color (on top of the ramp), only where the surface faces the light
      if (p_cast > 0.001) { float facing = smoothstep(p_term - sw - 0.15, p_term + sw, dot(N, L)) * (p_ltype > 0.5 ? beam : 1.0); col = mix(col, mix(p_castC, col, cv), facing); }
      col = max(col, mix(p_shadow, p_mid, p_floorV));
      // intensity: scale the departure from the neutral mid-tone (lights and shadows separately)
      vec3 dv = col - p_mid; float dl = dot(dv, vec3(0.299, 0.587, 0.114));
      col = clamp(p_mid + dv * p_inten * (dl >= 0.0 ? p_litI : p_shI), 0.0, 1.0);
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
    reliefDef: { rl: 0.8, rlSrc: 3, rlSize: 0.003, rlCav: 0.2 },
    desc: 'Lascas e tinta gasta nas quinas. Use máscara preta e pinte onde quiser.',
    params: [
      { k: 'color', t: 'color', v: '#b9b3a6', label: 'Cor' },
      { k: 'width', t: 'range', v: 0.25, min: 0, max: 2.5, step: 0.001, curve: 2.2, label: 'Largura' },
      { k: 'rough', t: 'range', v: 0.8, min: 0, max: 2, step: 0.01, label: 'Irregularidade' },
      { k: 'scale', t: 'range', v: 9, min: 1, max: 60, step: 0.1, label: 'Escala' },
      { k: 'sharp', t: 'range', v: 0.8, min: 0, max: 1, step: 0.01, label: 'Dureza' },
      { k: 'outline', t: 'range', v: 0.35, min: 0, max: 1, step: 0.01, label: 'Contorno escuro' },
      { k: 'seed', t: 'seed', v: 3, label: 'Semente' },
    ],
    body: `
      float n = fbm(P*p_scale + SEED, 5);
      float c = EW.r + n*p_rough*p_width*0.6 + edgeBreak()*p_width*0.6;
      float th = 1.0 - p_width;
      float band = mix(0.25, 0.012, p_sharp) * max(p_width, 0.05);
      float m = smoothstep(th, th + band, c) * step(0.0005, p_width);
      float rim = smoothstep(th - band*3.0, th, c) - m;
      vec3 col = p_color * (0.9 + 0.2*fbm01(P*p_scale*5.0 + SEED, 3));
      vec3 outl = vec3(0.08,0.07,0.06);
      float a = max(m, clamp(rim,0.0,1.0)*p_outline);
      return vec4(mix(outl, col, m/(a+1e-4)), a);`,
  },
  rust: {
    name: 'Ferrugem', icon: 'droplets', blend: 0, opacity: 1,
    reliefDef: { rl: 0.8, rlSrc: 2, rlSize: 0.004, rlCav: 0.3 },
    params: [
      { k: 'dark', t: 'color', v: '#4a2210', label: 'Cor escura' },
      { k: 'light', t: 'color', v: '#b4561e', label: 'Cor clara' },
      { k: 'amount', t: 'range', v: 0.4, min: 0, max: 1, step: 0.01, label: 'Quantidade' },
      { k: 'scale', t: 'range', v: 3, min: 0.5, max: 30, step: 0.1, label: 'Escala' },
      { k: 'drips', t: 'range', v: 0.6, min: 0, max: 2, step: 0.01, label: 'Escorrido' },
      { k: 'gaz', t: 'range', v: 0, min: -180, max: 180, step: 1, label: 'Direção da gravidade', unit: '°' },
      { k: 'gel', t: 'range', v: 90, min: 0, max: 90, step: 1, label: 'Inclinação (90 = reto p/ baixo)', unit: '°' },
      { k: 'cav', t: 'range', v: 0.6, min: 0, max: 2, step: 0.01, label: 'Nas cavidades' },
      { k: 'edges', t: 'range', v: 0.4, min: 0, max: 2, step: 0.01, label: 'Nas bordas' },
      { k: 'seed', t: 'seed', v: 7, label: 'Semente' },
    ],
    body: `
      float n = fbm01(P*p_scale + SEED, 6);
      vec3 Gd = -dirFromAngles(p_gaz, p_gel); vec3 Ga = normalize(cross(Gd, vec3(0.31,0.17,0.93))); vec3 Gb = cross(Gd, Ga);
      float drip = fbm01(vec3(dot(P,Ga)*p_scale*4.0, dot(P,Gd)*p_scale*0.3, dot(P,Gb)*p_scale*4.0) + SEED*1.7, 4);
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
  texproj: {
    name: 'Textura projetada', icon: 'image', blend: 0, opacity: 1,
    reliefDef: { rl: 0.4, rlSrc: 0, rlSize: 0.004, rlCav: 0.3 },
    desc: 'Aplica uma textura da biblioteca (ou sua) no modelo. Triplanar: projeta de 3 lados e mistura nas quinas, sem depender da UV, então não aparecem os cortes da UV.',
    params: [
      { k: 'img', t: 'image', v: 'lib:concrete', label: 'Textura' },
      { k: 'mode', t: 'select', v: 0, options: ['Triplanar (sem cortes de UV)', 'Pela UV', 'De cima (planar)'], label: 'Projeção' },
      { k: 'scale', t: 'range', v: 1.5, min: 0.1, max: 20, step: 0.01, curve: 2, label: 'Repetições' },
      { k: 'rot', t: 'range', v: 0, min: -180, max: 180, step: 1, label: 'Girar', unit: '°' },
      { k: 'ou', t: 'range', v: 0, min: 0, max: 1, step: 0.001, label: 'Deslocar X' },
      { k: 'ov', t: 'range', v: 0, min: 0, max: 1, step: 0.001, label: 'Deslocar Y' },
      { k: 'sharp', t: 'range', v: 6, min: 1, max: 32, step: 0.5, label: 'Mistura nas quinas (dura × suave)' },
      { k: 'breakup', t: 'range', v: 0, min: 0, max: 1, step: 0.01, label: 'Quebrar repetição' },
      { k: 'tint', t: 'color', v: '#ffffff', label: 'Tingir' },
      { k: 'tintA', t: 'range', v: 0, min: 0, max: 1, step: 0.01, label: 'Força do tingir' },
      { k: 'bright', t: 'range', v: 0, min: -0.5, max: 0.5, step: 0.01, label: 'Brilho' },
      { k: 'contrast', t: 'range', v: 1, min: 0, max: 3, step: 0.01, label: 'Contraste' },
      { k: 'sat', t: 'range', v: 1, min: 0, max: 2, step: 0.01, label: 'Saturação' },
      { k: 'seed', t: 'seed', v: 1, label: 'Semente' },
    ],
    body: `
      float a = radians(p_rot); mat2 R = mat2(cos(a), -sin(a), sin(a), cos(a));
      vec2 off = vec2(p_ou, p_ov);
      vec4 tx;
      if (p_mode > 1.5) tx = texture(p_img, R * (P.xz * 0.5 * p_scale) + off);
      else if (p_mode > 0.5) tx = texture(p_img, R * (UV * p_scale) + off);
      else {
        vec3 w = pow(abs(N), vec3(p_sharp)); w /= (w.x + w.y + w.z + 1e-5);
        vec3 q = P * 0.5 * p_scale;
        // breakup: each projection gets a slowly varying offset so the repetition is less visible
        vec2 bo = p_breakup > 0.001 ? (vec2(fbm(P*0.7 + SEED, 2), fbm(P*0.7 + SEED + 5.3, 2))) * p_breakup * 0.6 : vec2(0.0);
        tx = texture(p_img, R * q.zy + off + bo) * w.x + texture(p_img, R * q.xz + off + bo + 0.37) * w.y + texture(p_img, R * q.xy + off + bo + 0.71) * w.z;
      }
      vec3 c = tx.rgb;
      float l = dot(c, vec3(0.299,0.587,0.114));
      c = mix(vec3(l), c, p_sat);
      c = (c - 0.5) * p_contrast + 0.5 + p_bright;
      c = mix(c, c * p_tint * 1.6, p_tintA);
      return vec4(clamp(c, 0.0, 1.0), tx.a);`,
  },
  pbrmat: {
    name: 'Material (metal / rugosidade)', icon: 'gem', blend: 0, opacity: 1,
    desc: 'Material completo gravado na cor: cor base, metálico, rugosidade (com manchas), reflexo de ambiente HDR, brilho da luz e imperfeições. O reflexo e o brilho aparecem de verdade na textura final.',
    params: [
      { k: 'only', t: 'select', v: 0, options: ['Material completo (com cor base)', 'Só brilho e reflexo (usa a cor de baixo)'], label: 'Modo' },
      { k: 'color', t: 'color', v: '#8d949b', label: 'Cor base (no modo só brilho: cor do reflexo)' },
      { k: 'metal', t: 'range', v: 1, min: 0, max: 1, step: 0.01, label: 'Metálico' },
      { k: 'rough', t: 'range', v: 0.35, min: 0.02, max: 1, step: 0.01, label: 'Rugosidade' },
      { k: 'rv', t: 'range', v: 0.25, min: 0, max: 1, step: 0.01, label: 'Manchas de rugosidade' },
      { k: 'rvS', t: 'range', v: 4, min: 0.5, max: 40, step: 0.1, label: 'Tamanho das manchas' },
      { k: 'bump', t: 'range', v: 0.06, min: 0, max: 2, step: 0.01, label: 'Imperfeições (relevo)' },
      { k: 'bumpS', t: 'range', v: 8, min: 1, max: 120, step: 0.5, label: 'Escala das imperfeições' },
      { k: 'env', t: 'env', v: 'sky', label: 'Ambiente (reflexo)' },
      { k: 'exposure', t: 'range', v: 1.8, min: 0.1, max: 4, step: 0.01, label: 'Exposição do reflexo' },
      { k: 'rot', t: 'range', v: 0, min: -180, max: 180, step: 1, label: 'Girar ambiente', unit: '°' },
      { k: 'vaz', t: 'range', v: 30, min: -180, max: 180, step: 1, label: 'Visto de (direção)', unit: '°' },
      { k: 'vel', t: 'range', v: 20, min: -89, max: 89, step: 1, label: 'Visto de (altura)', unit: '°' },
      { k: 'lightC', t: 'color', v: '#fff3dc', label: 'Cor da luz' },
      { k: 'spec', t: 'range', v: 1, min: 0, max: 4, step: 0.01, label: 'Brilho da luz (especular)' },
      { k: 'diffuse', t: 'range', v: 0.8, min: 0, max: 2, step: 0.01, label: 'Luz difusa' },
      { k: 'fresnel', t: 'range', v: 0.6, min: 0, max: 1, step: 0.01, label: 'Fresnel (borda reflete mais)' },
      { k: 'edge', t: 'range', v: 0.3, min: 0, max: 1, step: 0.01, label: 'Brilho na quina' },
      { k: 'ao', t: 'range', v: 0.6, min: 0, max: 1, step: 0.01, label: 'Oclusão' },
      { k: 'steps', t: 'range', v: 0, min: 0, max: 8, step: 1, label: 'Faixas (cel)' },
      { k: 'seed', t: 'seed', v: 3, label: 'Semente' },
    ],
    actions: [{ id: 'cam', label: 'Usar ângulo da câmera', icon: 'camera' }, { id: 'load', label: 'Carregar HDR / panorama', icon: 'image-plus' }],
    body: `
      // micro-imperfections bend the normal (reflections wobble like a real surface)
      vec3 Nn = N;
      if (p_bump > 0.001) {
        float e = 0.6 / p_bumpS; vec3 q = P * p_bumpS + SEED;
        float h0 = fbm(q, 3);
        vec3 g = vec3(fbm(q + vec3(e*p_bumpS,0.0,0.0), 3) - h0, fbm(q + vec3(0.0,e*p_bumpS,0.0), 3) - h0, fbm(q + vec3(0.0,0.0,e*p_bumpS), 3) - h0);
        g -= N * dot(g, N); Nn = normalize(N - g * p_bump * 1.5);
      }
      float r = clamp(p_rough + (fbm01(P * p_rvS + SEED * 1.3, 4) - 0.5) * 2.0 * p_rv, 0.02, 1.0);
      vec3 V = dirFromAngles(p_vaz, p_vel);
      vec3 R = reflect(-V, Nn);
      float a = radians(p_rot);
      vec3 Rr = vec3(cos(a)*R.x + sin(a)*R.z, R.y, -sin(a)*R.x + cos(a)*R.z);
      vec2 euv = vec2(atan(Rr.x, -Rr.z)/6.2831853 + 0.5, 0.5 + asin(clamp(Rr.y,-1.0,1.0))/3.14159265);
      vec3 env = textureLod(p_env, euv, r * 7.0).rgb * p_exposure; env = 1.0 - exp(-env * 1.4);
      vec3 Nr = vec3(cos(a)*Nn.x + sin(a)*Nn.z, Nn.y, -sin(a)*Nn.x + cos(a)*Nn.z);
      vec2 nuv = vec2(atan(Nr.x, -Nr.z)/6.2831853 + 0.5, 0.5 + asin(clamp(Nr.y,-1.0,1.0))/3.14159265);
      vec3 irr = textureLod(p_env, nuv, 8.0).rgb * p_exposure; irr = 1.0 - exp(-irr * 1.4);
      vec3 albedo = p_color;
      vec3 F0 = mix(vec3(0.04), albedo, p_metal);
      float fr = pow(1.0 - max(dot(Nn, V), 0.0), 5.0);
      vec3 F = F0 + (1.0 - F0) * fr * p_fresnel * (1.0 - r * 0.7);
      vec3 L = uRlL; vec3 H = normalize(L + V);
      float nl = max(dot(Nn, L), 0.0); float nh = max(dot(Nn, H), 0.0);
      float a2 = pow(r, 4.0); float dd = nh*nh*(a2 - 1.0) + 1.0; float D = a2 / (3.14159 * dd*dd);
      vec3 diff = albedo * (1.0 - p_metal) * (irr + p_lightC * nl) * p_diffuse;
      vec3 specE = env * F * mix(1.0, 0.55, r);
      vec3 specL = p_lightC * min(D, 40.0) * nl * F * p_spec * 0.25;
      vec3 col = diff + specE + specL;
      if (p_only > 0.5) {
        // highlight-only: just the reflection + specular, composited in "Tela" (screen) over the colour already painted below
        vec3 hl = specE * mix(0.55, 1.0, p_metal) + specL;
        hl = pow(hl, vec3(1.7)) * 1.4; // keep the bright reflections, drop the flat wash so the colour below stays readable
        hl = mix(hl, hl + vec3(0.35) * (1.0 - r), smoothstep(0.75, 0.98, E.r) * p_edge);
        hl *= mix(1.0, AO, p_ao);
        if (p_steps > 1.5) { float l = dot(hl, vec3(0.299,0.587,0.114)); float qq = post(l, p_steps); hl *= qq / max(l, 1e-3); }
        return vec4(clamp(hl, 0.0, 1.0), 1.0);
      }
      col = mix(col, col + vec3(0.35) * (1.0 - r), smoothstep(0.75, 0.98, E.r) * p_edge);
      col *= mix(1.0, AO, p_ao);
      if (p_steps > 1.5) { float l = dot(col, vec3(0.299,0.587,0.114)); float qq = post(l, p_steps); col *= qq / max(l, 1e-3); }
      return vec4(clamp(col, 0.0, 1.0), 1.0);`,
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
  wood: {
    name: 'Madeira', icon: 'trees', blend: 0, opacity: 1,
    reliefDef: { rl: 0.9, rlSrc: 1, rlSize: 0.004, rlCav: 0.5 },
    desc: 'Madeira procedural: tábuas, só fibras, anéis de topo, compensado ou veio largo (catedral). Nós, empeno, variação por tábua, emendas e madeira velha/rachada.',
    params: [
      { k: 'style', t: 'select', v: 0, options: ['Tábuas com anéis', 'Só fibras (veio reto)', 'Anéis de topo (tora cortada)', 'Compensado', 'Veio largo (catedral)'], label: 'Tipo' },
      { k: 'c1', t: 'color', v: '#8a5d36', label: 'Clara' },
      { k: 'c2', t: 'color', v: '#4d301a', label: 'Escura' },
      { k: 'c3', t: 'color', v: '#2e1c0f', label: 'Fibras / nós' },
      { k: 'axis', t: 'select', v: 0, options: ['Veio em X', 'Veio em Y', 'Veio em Z'], label: 'Direção' },
      { k: 'planks', t: 'range', v: 4, min: 0, max: 20, step: 1, label: 'Tábuas' },
      { k: 'gap', t: 'range', v: 0.04, min: 0, max: 0.2, step: 0.005, label: 'Fresta' },
      { k: 'plankLen', t: 'range', v: 0, min: 0, max: 6, step: 0.05, label: 'Emendas no comprimento' },
      { k: 'plankVar', t: 'range', v: 0.35, min: 0, max: 1, step: 0.01, label: 'Variação entre tábuas' },
      { k: 'rings', t: 'range', v: 7, min: 1, max: 30, step: 0.1, label: 'Anéis' },
      { k: 'ringSharp', t: 'range', v: 0.3, min: 0, max: 1, step: 0.01, label: 'Anéis marcados' },
      { k: 'warp', t: 'range', v: 0.35, min: 0, max: 1.5, step: 0.01, label: 'Ondulação do veio' },
      { k: 'grain', t: 'range', v: 0.6, min: 0, max: 2, step: 0.01, label: 'Fibras' },
      { k: 'fiberS', t: 'range', v: 60, min: 5, max: 250, step: 1, label: 'Densidade das fibras' },
      { k: 'fiberLen', t: 'range', v: 1.5, min: 0.2, max: 8, step: 0.05, label: 'Comprimento das fibras' },
      { k: 'knots', t: 'range', v: 0.2, min: 0, max: 1, step: 0.01, label: 'Nós' },
      { k: 'knotS', t: 'range', v: 1.2, min: 0.3, max: 4, step: 0.01, label: 'Tamanho dos nós' },
      { k: 'weather', t: 'range', v: 0, min: 0, max: 1, step: 0.01, label: 'Madeira velha (acinzentada)' },
      { k: 'cracks', t: 'range', v: 0, min: 0, max: 1, step: 0.01, label: 'Rachaduras' },
      { k: 'steps', t: 'range', v: 4, min: 0, max: 8, step: 1, label: 'Faixas (handpaint)' },
      { k: 'seed', t: 'seed', v: 2, label: 'Semente' },
    ],
    body: `
      vec3 q = P + SEED*0.1;
      float a, u, v;
      if(p_axis < 0.5){ a = q.x; u = q.y; v = q.z; } else if(p_axis < 1.5){ a = q.y; u = q.x; v = q.z; } else { a = q.z; u = q.y; v = q.x; }
      // planks + end joints
      float np = max(p_planks, 0.0) * 0.5;
      float pl = np > 0.25 ? floor(u*np) : 0.0;
      float ul = np > 0.25 ? fract(u*np) : fract(u*0.5 + 0.5);
      float seg = 0.0; float al = 0.5;
      if (p_plankLen > 0.01) { float off = hash13(vec3(pl, 9.1, 1.3) + SEED); float t = a*p_plankLen + off; seg = floor(t); al = fract(t); }
      float ph = hash13(vec3(pl, seg*3.7 + 3.1, 7.7) + SEED);
      // wavy grain
      float wv = fbm(vec3(a*0.35, u*1.5, v*1.5) + ph*10.0, 3) * p_warp;
      // knots: rings bend around them
      vec2 kv = voronoi(vec3(a*0.9/p_knotS, u*2.2/p_knotS, v*2.2/p_knotS) + SEED*0.7 + ph*5.0);
      float isK = step(1.0 - p_knots*0.6, kv.y);
      float kd = kv.x * p_knotS;
      float kBend = isK * 0.35 / (kd*6.0 + 0.35);
      // ring coordinate per style
      float rc;
      if (p_style < 0.5)      rc = (v + u*0.3 + wv*0.35 + kBend) * p_rings + ph;
      else if (p_style < 1.5) rc = (u*3.0 + wv*0.15 + kBend*0.5) * p_rings * 0.35 + ph;
      else if (p_style < 2.5) { vec2 c = vec2(hash13(vec3(pl,1.0,2.0)+SEED)-0.5, hash13(vec3(pl,4.0,5.0)+SEED)-0.5)*0.6; rc = length(vec2(u, v) - c) * p_rings * 1.4 + wv*0.4 + ph; }
      else if (p_style < 3.5) rc = (v*0.4 + fbm(vec3(a*0.2, u*0.8, v*0.8) + ph*7.0, 4)*1.2 + kBend) * p_rings * 0.35 + ph;
      else                    rc = (length(vec2((ul - 0.5)*1.6, v + 1.2)) + a*0.06 + wv*0.25 + kBend) * p_rings + ph;
      float r = fract(rc);
      float ring = mix(smoothstep(0.1, 0.9, r), smoothstep(0.55, 0.62, r) * (1.0 - smoothstep(0.92, 1.0, r)), p_ringSharp);
      ring = post(ring, p_steps);
      if (p_style > 0.5 && p_style < 1.5) ring = 0.55 + (ring - 0.5) * 0.18;
      vec3 col = mix(p_c2, p_c1, ring);
      // fibres: long thin dark lines along the grain
      float fs = p_fiberS;
      float fb = abs(snoise(vec3(a*0.6/p_fiberLen, u*fs + wv*2.0, v*fs) + ph*20.0));
      float fline = (1.0 - smoothstep(0.0, 0.16, fb)) * smoothstep(-0.2, 0.6, snoise(vec3(a*0.25/p_fiberLen, u*fs*0.25, v*fs*0.25) + 7.0));
      if (p_style > 1.5 && p_style < 2.5) { float ang = atan(v, u); fline = (1.0 - smoothstep(0.0, 0.1, abs(snoise(vec3(ang*6.0, length(vec2(u,v))*2.0, 1.0) + ph*9.0)))) * 0.6; }
      col = mix(col, p_c3, clamp(fline * p_grain * (p_style > 0.5 && p_style < 1.5 ? 0.9 : 0.6), 0.0, 1.0));
      col *= 1.0 + snoise(vec3(a*0.8, u*fs*0.6, v*fs*0.6) + ph*3.0) * 0.05 * p_grain;
      // per-plank variation
      col *= 1.0 + (ph - 0.5) * 0.5 * p_plankVar;
      col = mix(col, mix(p_c1, p_c2, ph), 0.25 * p_plankVar * hash13(vec3(pl, seg, 2.0) + SEED));
      // knot cores
      col = mix(col, p_c3, isK * (1.0 - smoothstep(0.05, 0.16, kd)) * 0.9);
      // weathered: grey, dry, cracks along the grain
      float gray = dot(col, vec3(0.299, 0.587, 0.114));
      col = mix(col, vec3(gray) * vec3(0.95, 0.97, 1.0) * 1.1, p_weather * 0.75);
      float ck = abs(snoise(vec3(a*0.4, u*fs*0.35, v*fs*0.35) + ph*11.0 + 3.0));
      float crack = (1.0 - smoothstep(0.0, 0.05 + 0.02*p_cracks, ck)) * smoothstep(1.0 - p_cracks, 1.0 - p_cracks + 0.2, fbm01(vec3(a*0.7, u*4.0, v*4.0) + ph*13.0, 3));
      col = mix(col, p_c3 * 0.6, crack * p_cracks);
      // gaps between planks and end joints
      if (np > 0.25) { float g = smoothstep(0.0, p_gap, ul) * smoothstep(1.0, 1.0 - p_gap, ul); col *= mix(0.3, 1.0, g); }
      if (p_plankLen > 0.01) { float g2 = smoothstep(0.0, p_gap*0.6 + 0.004, al) * smoothstep(1.0, 1.0 - p_gap*0.6 - 0.004, al); col *= mix(0.35, 1.0, g2); }
      return vec4(col, 1.0);`,
  },
  diag: {
    name: 'Reflexo diagonal', icon: 'sparkles', blend: 2, opacity: 0.6,
    desc: 'Faixas de reflexo na diagonal, o brilho clássico de metal de jogo antigo. Some com outros metais (modo Tela).',
    params: [
      { k: 'color', t: 'color', v: '#d9e4ee', label: 'Cor do reflexo' },
      { k: 'space', t: 'select', v: 0, options: ['Por face do objeto (3D)', 'Pela UV'], label: 'Espaço' },
      { k: 'angle', t: 'range', v: 35, min: -90, max: 90, step: 1, label: 'Ângulo', unit: '°' },
      { k: 'freq', t: 'range', v: 2.5, min: 0.2, max: 20, step: 0.05, label: 'Quantidade de faixas' },
      { k: 'width', t: 'range', v: 0.18, min: 0.01, max: 0.9, step: 0.005, label: 'Largura' },
      { k: 'soft', t: 'range', v: 0.4, min: 0, max: 1, step: 0.01, label: 'Suavidade' },
      { k: 'double', t: 'range', v: 0.6, min: 0, max: 1, step: 0.01, label: 'Faixa dupla (fina ao lado)' },
      { k: 'jitter', t: 'range', v: 0.35, min: 0, max: 1, step: 0.01, label: 'Irregular' },
      { k: 'fillB', t: 'range', v: 0.7, min: 0, max: 1, step: 0.01, label: 'Faixas presentes' },
      { k: 'breakup', t: 'range', v: 0.3, min: 0, max: 1, step: 0.01, label: 'Quebrar com ruído' },
      { k: 'facing', t: 'range', v: 0, min: 0, max: 1, step: 0.01, label: 'Só nas faces para cima' },
      { k: 'seed', t: 'seed', v: 4, label: 'Semente' },
    ],
    body: `
      vec2 c2;
      if (p_space > 0.5) c2 = UV * 2.0;
      else { vec3 an = abs(N); c2 = an.x > an.y && an.x > an.z ? P.zy : (an.y > an.z ? P.xz : P.xy); }
      float ang = radians(p_angle);
      float d = c2.x*cos(ang) + c2.y*sin(ang);
      float x = d * p_freq + SEED.x;
      float id = floor(x); float h = hash13(vec3(id, 5.0, 2.0) + SEED);
      float f = fract(x) + (h - 0.5) * p_jitter * 0.6;
      float w = p_width * (0.6 + 0.8 * hash13(vec3(id, 1.0, 9.0) + SEED) * p_jitter + (1.0 - p_jitter) * 0.4);
      float sm = 0.002 + p_soft * w * 0.9;
      float b1 = smoothstep(0.5 - w*0.5 - sm, 0.5 - w*0.5 + sm*0.2, f) * (1.0 - smoothstep(0.5 + w*0.5 - sm*0.2, 0.5 + w*0.5 + sm, f));
      float o2 = 0.5 + w*0.5 + w*0.45; float w2 = w*0.22;
      float b2 = smoothstep(o2 - w2 - sm*0.4, o2 - w2, f) * (1.0 - smoothstep(o2 + w2, o2 + w2 + sm*0.4, f)) * p_double;
      float m = max(b1, b2) * step(1.0 - p_fillB, h);
      m *= mix(1.0, smoothstep(0.25, 0.75, fbm01(P*3.0 + SEED, 3)), p_breakup);
      m *= mix(1.0, smoothstep(-0.2, 0.6, N.y), p_facing);
      return vec4(p_color, clamp(m, 0.0, 1.0));`,
  },
  brushed: {
    name: 'Escovado / estrias', icon: 'align-justify', blend: 3, opacity: 0.7,
    reliefDef: { rl: 0.4, rlSrc: 0, rlSize: 0.002, rlCav: 0 },
    desc: 'Estrias finas de metal escovado: reto, circular (torneado) ou pela UV. Modo Sobrepor: clareia e escurece por cima da base.',
    params: [
      { k: 'light', t: 'color', v: '#e6ebf0', label: 'Estria clara' },
      { k: 'dark', t: 'color', v: '#2a2e33', label: 'Estria escura' },
      { k: 'mode', t: 'select', v: 0, options: ['Reto em X', 'Reto em Y', 'Reto em Z', 'Circular (torneado)', 'Pela UV (horizontal)', 'Pela UV (vertical)'], label: 'Direção' },
      { k: 'density', t: 'range', v: 90, min: 5, max: 400, step: 1, label: 'Densidade' },
      { k: 'len', t: 'range', v: 2, min: 0.1, max: 12, step: 0.05, label: 'Comprimento' },
      { k: 'contrast', t: 'range', v: 1, min: 0, max: 3, step: 0.01, label: 'Contraste' },
      { k: 'balance', t: 'range', v: 0.5, min: 0, max: 1, step: 0.01, label: 'Claro × escuro' },
      { k: 'patches', t: 'range', v: 0.35, min: 0, max: 1, step: 0.01, label: 'Manchas de polimento' },
      { k: 'seed', t: 'seed', v: 6, label: 'Semente' },
    ],
    body: `
      vec3 q = P + SEED*0.1; float al, ac1, ac2;
      if (p_mode < 0.5) { al = q.x; ac1 = q.y; ac2 = q.z; }
      else if (p_mode < 1.5) { al = q.y; ac1 = q.x; ac2 = q.z; }
      else if (p_mode < 2.5) { al = q.z; ac1 = q.x; ac2 = q.y; }
      else if (p_mode < 3.5) { vec3 an = abs(N); vec2 pp = an.x > an.y && an.x > an.z ? q.zy : (an.y > an.z ? q.xz : q.xy); al = atan(pp.y, pp.x) * 0.5; ac1 = length(pp); ac2 = 0.0; }
      else if (p_mode < 4.5) { al = UV.x*2.0; ac1 = UV.y*2.0; ac2 = 0.0; }
      else { al = UV.y*2.0; ac1 = UV.x*2.0; ac2 = 0.0; }
      float n = snoise(vec3(al / p_len, ac1 * p_density, ac2 * p_density)) * 0.6 + snoise(vec3(al / p_len * 0.5 + 3.0, ac1 * p_density * 0.35, ac2 * p_density * 0.35)) * 0.4;
      n *= p_contrast;
      float pt = mix(1.0, smoothstep(0.2, 0.8, fbm01(q*2.0 + SEED, 3)), p_patches);
      float t = clamp(0.5 + n * 0.5 * pt + (p_balance - 0.5) * 0.4, 0.0, 1.0);
      vec3 col = t > 0.5 ? mix(vec3(0.5), p_light, (t - 0.5) * 2.0) : mix(p_dark, vec3(0.5), t * 2.0);
      return vec4(col, 1.0);`,
  },
  rope: {
    name: 'Corda', icon: 'cable', blend: 0, opacity: 1,
    reliefDef: { rl: 1.2, rlSrc: 0, rlSize: 0.004, rlCav: 0.6 },
    desc: 'Corda torcida procedural: pernas em espiral, sulcos, fibras e fiapos. Use "Pela UV" quando a corda está aberta ao longo da UV.',
    params: [
      { k: 'mode', t: 'select', v: 0, options: ['Pela UV (comprimento em U)', 'Pela UV (comprimento em V)', 'Eixo X (3D)', 'Eixo Y (3D)', 'Eixo Z (3D)'], label: 'Direção' },
      { k: 'light', t: 'color', v: '#d8bd86', label: 'Clara' },
      { k: 'dark', t: 'color', v: '#7a5f3a', label: 'Escura' },
      { k: 'groove', t: 'color', v: '#33261a', label: 'Sulco' },
      { k: 'strands', t: 'range', v: 3, min: 1, max: 8, step: 1, label: 'Pernas (fios torcidos)' },
      { k: 'twist', t: 'range', v: 24, min: 1, max: 120, step: 0.5, label: 'Torção (voltas)' },
      { k: 'thick', t: 'range', v: 6, min: 0.5, max: 60, step: 0.1, label: 'Repetições na largura' },
      { k: 'gw', t: 'range', v: 0.18, min: 0, max: 0.6, step: 0.01, label: 'Largura do sulco' },
      { k: 'round', t: 'range', v: 0.7, min: 0, max: 1, step: 0.01, label: 'Volume das pernas' },
      { k: 'fibers', t: 'range', v: 0.6, min: 0, max: 1.5, step: 0.01, label: 'Fibras' },
      { k: 'fuzz', t: 'range', v: 0.3, min: 0, max: 1, step: 0.01, label: 'Fiapos / desgaste' },
      { k: 'flip', t: 'select', v: 0, options: ['Torção S', 'Torção Z'], label: 'Sentido' },
      { k: 'steps', t: 'range', v: 0, min: 0, max: 6, step: 1, label: 'Faixas (handpaint)' },
      { k: 'seed', t: 'seed', v: 8, label: 'Semente' },
    ],
    body: `
      float al, ac;
      if (p_mode < 0.5) { al = UV.x; ac = UV.y; }
      else if (p_mode < 1.5) { al = UV.y; ac = UV.x; }
      else { vec3 q = P; vec3 an = abs(N);
        if (p_mode < 2.5) { al = q.x * 0.5; ac = (an.y > an.z ? q.z : q.y) * 0.5; }
        else if (p_mode < 3.5) { al = q.y * 0.5; ac = (an.x > an.z ? q.z : q.x) * 0.5; }
        else { al = q.z * 0.5; ac = (an.x > an.y ? q.y : q.x) * 0.5; } }
      float dirS = p_flip > 0.5 ? -1.0 : 1.0;
      float ph = al * p_twist * dirS + ac * p_thick * p_strands;
      float sid = floor(ph); float s = fract(ph);
      float h = hash13(vec3(sid, 2.0, 7.0) + SEED);
      // strand profile: bulge in the middle, groove at the borders
      float bul = sin(3.14159 * clamp((s - p_gw*0.5) / max(1.0 - p_gw, 0.01), 0.0, 1.0));
      float shade = mix(0.65, pow(bul, 0.6), p_round);
      float t = post(clamp(shade, 0.0, 1.0), p_steps);
      vec3 col = mix(p_dark, p_light, t);
      float gm = 1.0 - smoothstep(0.0, p_gw*0.5 + 0.01, min(s, 1.0 - s));
      col = mix(col, p_groove, gm * 0.9);
      // fibres along the strand direction
      vec2 sd = normalize(vec2(1.0, -p_twist * dirS / max(p_thick * p_strands, 0.01)));
      float fa = dot(vec2(al, ac) * vec2(p_twist, p_thick*p_strands), vec2(-sd.y, sd.x));
      float fb = snoise(vec3(fa * 9.0, ph * 0.5, h * 9.0) + SEED);
      col *= 1.0 + fb * 0.12 * p_fibers;
      col *= 0.93 + 0.14 * h;
      float fz = smoothstep(0.55, 0.9, fbm01(vec3(al*p_twist*3.0, ac*p_thick*6.0, h) + SEED*2.0, 3)) * p_fuzz;
      col = mix(col, p_light * 1.08, fz * (1.0 - gm) * 0.5);
      return vec4(clamp(col, 0.0, 1.0), 1.0);`,
  },
  camo: {
    name: 'Camuflagem', icon: 'shield', blend: 0, opacity: 1,
    params: [
      { k: 'type', t: 'select', v: 0, options: ['Woodland', 'Deserto', 'Digital', 'Tigre'], label: 'Padrão' },
      { k: 'c1', t: 'color', v: '#5a5a3c', label: 'Cor 1' },
      { k: 'c2', t: 'color', v: '#3c4428', label: 'Cor 2' },
      { k: 'c3', t: 'color', v: '#6e5a3c', label: 'Cor 3' },
      { k: 'c4', t: 'color', v: '#1e1e1a', label: 'Cor 4' },
      { k: 'scale', t: 'range', v: 2.5, min: 0.3, max: 20, step: 0.1, label: 'Escala' },
      { k: 'pix', t: 'range', v: 10, min: 2, max: 40, step: 1, label: 'Pixel (digital)' },
      { k: 'seed', t: 'seed', v: 4, label: 'Semente' },
    ],
    body: `
      vec3 q = P*p_scale + SEED;
      if(p_type > 1.5 && p_type < 2.5) q = floor(q*p_pix/p_scale)/(p_pix/p_scale);
      float n1 = fbm01(q, 4), n2 = fbm01(q*1.3 + 7.1, 4), n3 = fbm01(q*0.8 + 13.7, 4);
      vec3 col = p_c1;
      if(p_type < 0.5 || p_type > 1.5 && p_type < 2.5){ if(n1 > 0.52) col = p_c2; if(n2 > 0.56) col = p_c3; if(n3 > 0.6) col = p_c4; }
      else if(p_type < 1.5){ if(n1 > 0.55) col = p_c3; if(n2 > 0.62) col = p_c2; }
      else { col = n1 > 0.5 ? p_c1 : p_c3; float st = sin((q.x + q.z + fbm(q*0.7, 3)*2.5)*5.0); if(st > 0.55) col = p_c4; }
      return vec4(col, 1.0);`,
  },
  peel: {
    name: 'Tinta descascando', icon: 'layers-3', blend: 0, opacity: 1,
    reliefDef: { rl: 1.2, rlSrc: 2, rlSize: 0.003, rlCav: 0.4 },
    desc: 'Placas de tinta soltando, revelando o material de baixo, com contorno e sombra.',
    params: [
      { k: 'under', t: 'color', v: '#8a8f94', label: 'Material de baixo' },
      { k: 'rim', t: 'color', v: '#e8e1cf', label: 'Borda da tinta' },
      { k: 'amount', t: 'range', v: 0.3, min: 0, max: 1, step: 0.01, label: 'Quantidade' },
      { k: 'scale', t: 'range', v: 4, min: 0.5, max: 30, step: 0.1, label: 'Escala' },
      { k: 'edges', t: 'range', v: 0.8, min: 0, max: 2, step: 0.01, label: 'Mais nas quinas' },
      { k: 'seed', t: 'seed', v: 8, label: 'Semente' },
    ],
    body: `
      float n = fbm01(P*p_scale + SEED, 5) + E.r*p_edges*0.35 + (1.0-AO)*0.15 + edgeBreak()*0.25;
      float th = 1.0 - p_amount*0.8;
      float m = smoothstep(th, th + 0.008, n);
      float ring = smoothstep(th - 0.035, th, n) * (1.0 - m);
      float inner = smoothstep(th, th + 0.05, n);
      vec3 col = p_under * (0.85 + 0.3*fbm01(P*p_scale*8.0, 3));
      col *= mix(0.45, 1.0, inner);
      return vec4(mix(p_rim, col, m), max(m, ring*0.9));`,
  },
  moss: {
    name: 'Musgo / limo', icon: 'sprout', blend: 0, opacity: 1,
    params: [
      { k: 'c1', t: 'color', v: '#4f6b2a', label: 'Claro' },
      { k: 'c2', t: 'color', v: '#26381a', label: 'Escuro' },
      { k: 'amount', t: 'range', v: 0.35, min: 0, max: 1, step: 0.01, label: 'Quantidade' },
      { k: 'up', t: 'range', v: 1, min: 0, max: 3, step: 0.01, label: 'Em cima' },
      { k: 'cav', t: 'range', v: 0.8, min: 0, max: 2, step: 0.01, label: 'Nas cavidades' },
      { k: 'scale', t: 'range', v: 5, min: 0.5, max: 40, step: 0.1, label: 'Escala' },
      { k: 'seed', t: 'seed', v: 6, label: 'Semente' },
    ],
    body: `
      float base = pow(clamp(N.y*0.5+0.5,0.0,1.0), 2.0)*p_up*0.5 + ((1.0-AO) + E.g)*p_cav*0.4;
      float n = fbm01(P*p_scale + SEED, 5);
      float m = levels(base + (n-0.5)*0.9, 1.0 - p_amount, 5.0);
      vec3 col = mix(p_c2, p_c1, fbm01(P*p_scale*3.0 + SEED + 3.0, 4));
      return vec4(col, m);`,
  },
  snow: {
    name: 'Neve', icon: 'snowflake', blend: 0, opacity: 1,
    params: [
      { k: 'c1', t: 'color', v: '#f4f8fc', label: 'Neve' },
      { k: 'c2', t: 'color', v: '#a9bcd6', label: 'Sombra' },
      { k: 'amount', t: 'range', v: 0.5, min: 0, max: 1, step: 0.01, label: 'Quantidade' },
      { k: 'soft', t: 'range', v: 0.08, min: 0.005, max: 0.5, step: 0.005, label: 'Borda' },
      { k: 'scale', t: 'range', v: 6, min: 0.5, max: 40, step: 0.1, label: 'Escala' },
      { k: 'seed', t: 'seed', v: 1, label: 'Semente' },
    ],
    body: `
      float up = N.y + (fbm01(P*p_scale + SEED, 4)-0.5)*0.4 + edgeBreak()*0.3;
      float th = 1.0 - p_amount*1.6;
      float m = smoothstep(th, th + p_soft, up);
      vec3 col = mix(p_c2, p_c1, smoothstep(th, th + 0.3, up) * mix(0.6, 1.0, AO));
      return vec4(col, m);`,
  },
  fabric: {
    name: 'Tecido / lona', icon: 'grid-3x3', blend: 0, opacity: 1,
    params: [
      { k: 'c1', t: 'color', v: '#6b6a4a', label: 'Fio 1' },
      { k: 'c2', t: 'color', v: '#56553a', label: 'Fio 2' },
      { k: 'freq', t: 'range', v: 120, min: 10, max: 600, step: 1, label: 'Densidade' },
      { k: 'fiber', t: 'range', v: 0.5, min: 0, max: 1, step: 0.01, label: 'Fibra' },
      { k: 'seed', t: 'seed', v: 5, label: 'Semente' },
    ],
    body: `
      vec3 an = abs(N); vec2 uv = an.x > an.y && an.x > an.z ? P.yz : an.y > an.z ? P.xz : P.xy;
      vec2 f = uv*p_freq; vec2 c = fract(f);
      float a = step(0.5, fract(floor(f.x)*0.5 + floor(f.y)*0.5));
      float t = a > 0.5 ? smoothstep(0.0, 0.3, c.y)*smoothstep(1.0, 0.7, c.y) : smoothstep(0.0, 0.3, c.x)*smoothstep(1.0, 0.7, c.x);
      vec3 col = mix(p_c2, p_c1, a) * mix(0.75, 1.05, t);
      col *= 1.0 + (fbm01(P*30.0 + SEED, 3)-0.5)*0.4*p_fiber;
      return vec4(col, 1.0);`,
  },
  burn: {
    name: 'Queimado / fogo', icon: 'flame', blend: 0, opacity: 1,
    desc: 'Clique em "Adicionar foco" e depois no modelo: o fogo se espalha a partir dali (carvão, marrom, borda em brasa, fuligem). Também dá para pintar a máscara.',
    params: [
      { k: 'pts', t: 'points', v: [], label: 'Focos' },
      { k: 'radius', t: 'range', v: 0.35, min: 0.02, max: 2, step: 0.01, label: 'Tamanho do fogo' },
      { k: 'all', t: 'range', v: 0, min: 0, max: 1, step: 0.01, label: 'Queimar tudo' },
      { k: 'noise', t: 'range', v: 0.6, min: 0, max: 2, step: 0.01, label: 'Irregularidade' },
      { k: 'scale', t: 'range', v: 4, min: 0.5, max: 20, step: 0.1, label: 'Escala do ruído' },
      { k: 'char', t: 'color', v: '#0e0c0b', label: 'Carvão' },
      { k: 'brown', t: 'color', v: '#3d2416', label: 'Queimado' },
      { k: 'ember', t: 'color', v: '#ff6a1f', label: 'Brasa' },
      { k: 'emberA', t: 'range', v: 0.6, min: 0, max: 1, step: 0.01, label: 'Brilho da brasa' },
      { k: 'soot', t: 'range', v: 0.6, min: 0, max: 1, step: 0.01, label: 'Fuligem em volta' },
      { k: 'seed', t: 'seed', v: 9, label: 'Semente' },
    ],
    actions: [{ id: 'addpt', label: 'Adicionar foco (clique no modelo)', icon: 'flame' }, { id: 'clearpts', label: 'Limpar focos', icon: 'x' }],
    body: `
      float heat = p_all;
      float nz = (fbm(P*p_scale + SEED, 5))*p_noise*0.5;
      for(int i=0;i<16;i++){ if(float(i) >= p_ptsN) break; vec4 o = p_pts[i]; float d = length(P - o.xyz) / (o.w*p_radius*2.0 + 1e-4); heat = max(heat, 1.0 - d); }
      heat += nz + (1.0-AO)*0.1 + edgeBreak()*0.2;
      float charM = smoothstep(0.55, 0.6, heat);
      float brownM = smoothstep(0.3, 0.38, heat);
      float edge = smoothstep(0.26, 0.33, heat) * (1.0 - smoothstep(0.36, 0.45, heat));
      float sootM = smoothstep(0.0, 0.3, heat) * p_soot;
      vec3 col = mix(p_brown, p_char, charM);
      col *= 0.8 + 0.4*voronoi(P*p_scale*6.0 + SEED).x;
      float crack = smoothstep(0.08, 0.0, voronoi(P*p_scale*3.0 + SEED*2.0).x) * charM;
      col = mix(col, p_ember, crack*p_emberA*0.8);
      col = mix(col, p_ember, edge*p_emberA);
      float a = max(brownM, max(edge*p_emberA, sootM*0.65));
      vec3 sootC = vec3(0.05,0.045,0.04);
      col = brownM > 0.01 || edge*p_emberA > 0.05 ? col : sootC;
      return vec4(col, clamp(a, 0.0, 1.0));`,
  },
  hpdetail: {
    name: 'Detalhe do high-poly', icon: 'mountain', blend: 3, opacity: 1,
    desc: 'Usa o bake do high-poly: o relevo dele vira luz, sombra, cavidade e brilho de quina estilizados na cor.',
    params: [
      { k: 'mode', t: 'select', v: 0, options: ['Só o detalhe (Sobrepor)', 'Luz completa estilizada'], label: 'Modo' },
      { k: 'light', t: 'color', v: '#fff1cf', label: 'Luz' },
      { k: 'shadow', t: 'color', v: '#2c2640', label: 'Sombra' },
      { k: 'az', t: 'range', v: -45, min: -180, max: 180, step: 1, label: 'Direção', unit: '°' },
      { k: 'el', t: 'range', v: 45, min: -10, max: 90, step: 1, label: 'Altura', unit: '°' },
      { k: 'hard', t: 'range', v: 0.6, min: 0, max: 1, step: 0.01, label: 'Dureza' },
      { k: 'str', t: 'range', v: 1, min: 0, max: 3, step: 0.01, label: 'Força do relevo' },
      { k: 'cav', t: 'range', v: 0.6, min: 0, max: 2, step: 0.01, label: 'Cavidades' },
      { k: 'edge', t: 'range', v: 0.4, min: 0, max: 2, step: 0.01, label: 'Brilho nas quinas' },
      { k: 'steps', t: 'range', v: 0, min: 0, max: 6, step: 1, label: 'Faixas cel' },
    ],
    body: `
      vec4 hp = texture2D(uHP, vUv);
      vec3 Nd = normalize(hp.rgb*2.0 - 1.0);
      vec3 L = dirFromAngles(p_az, p_el);
      float sw = mix(0.5, 0.02, p_hard);
      float ld = smoothstep(-sw, sw, dot(Nd, L)); float lb = smoothstep(-sw, sw, dot(N, L));
      ld = post(ld, p_steps);
      float curv = clamp(length(fwidth(Nd)) * 6.0, 0.0, 1.0);
      float cav = clamp((0.5 - hp.a) * 4.0, 0.0, 1.0) * p_cav;
      float edge = curv * step(0.5, hp.a) * p_edge;
      if(p_mode < 0.5){
        float v = 0.5 + (ld - lb) * 0.5 * p_str - cav * 0.4 + edge * 0.35;
        return vec4(vec3(clamp(v, 0.0, 1.0)), 1.0);
      }
      vec3 col = mix(p_shadow, p_light, ld);
      col = mix(col, p_shadow, clamp(cav, 0.0, 1.0)); col = mix(col, p_light, clamp(edge, 0.0, 1.0));
      return vec4(col, 1.0);`,
  },
  m_edges: {
    name: 'Quinas', icon: 'square-dashed', mask: true,
    params: [
      { k: 'amount', t: 'range', v: 0.25, min: 0, max: 1, step: 0.01, label: 'Quantidade' },
      { k: 'contrast', t: 'range', v: 4, min: 0.5, max: 30, step: 0.1, label: 'Dureza' },
      { k: 'invert', t: 'select', v: 0, options: ['Normal', 'Invertida'], label: 'Inverter' },
      { k: 'break', t: 'range', v: 0.4, min: 0, max: 2, step: 0.01, label: 'Irregularidade' },
      { k: 'scale', t: 'range', v: 8, min: 1, max: 60, step: 0.1, label: 'Escala' },
      { k: 'seed', t: 'seed', v: 1, label: 'Semente' },
    ],
    body: `
      float raw = E.r + (fbm(P*p_scale + SEED, 4))*p_break*0.5;
      if(p_invert > 0.5) raw = 1.0 - raw;
      float m = levels(raw, 1.0 - p_amount, p_contrast);
      return vec4(m, raw, 0.0, 1.0);`,
  },
  m_cavity: {
    name: 'Cavidades', icon: 'circle-dot', mask: true,
    params: [
      { k: 'amount', t: 'range', v: 0.5, min: 0, max: 1, step: 0.01, label: 'Quantidade' },
      { k: 'contrast', t: 'range', v: 4, min: 0.5, max: 30, step: 0.1, label: 'Dureza' },
      { k: 'invert', t: 'select', v: 0, options: ['Normal', 'Invertida'], label: 'Inverter' },
      { k: 'break', t: 'range', v: 0.3, min: 0, max: 2, step: 0.01, label: 'Irregularidade' },
      { k: 'scale', t: 'range', v: 6, min: 1, max: 60, step: 0.1, label: 'Escala' },
      { k: 'seed', t: 'seed', v: 1, label: 'Semente' },
    ],
    body: `
      float raw = clamp(E.g*0.7 + (1.0-AO)*0.7, 0.0, 1.0) + fbm(P*p_scale + SEED, 4)*p_break*0.4;
      if(p_invert > 0.5) raw = 1.0 - raw;
      float m = levels(raw, 1.0 - p_amount, p_contrast);
      return vec4(m, raw, 0.0, 1.0);`,
  },
  m_ao: {
    name: 'Oclusão', icon: 'moon', mask: true,
    params: [
      { k: 'amount', t: 'range', v: 0.5, min: 0, max: 1, step: 0.01, label: 'Quantidade' },
      { k: 'contrast', t: 'range', v: 4, min: 0.5, max: 30, step: 0.1, label: 'Dureza' },
      { k: 'invert', t: 'select', v: 0, options: ['Normal', 'Invertida'], label: 'Inverter' },
      
      { k: 'seed', t: 'seed', v: 1, label: 'Semente' },
    ],
    body: `
      float raw = 1.0 - AO;
      if(p_invert > 0.5) raw = 1.0 - raw;
      float m = levels(raw, 1.0 - p_amount, p_contrast);
      return vec4(m, raw, 0.0, 1.0);`,
  },
  m_dir: {
    name: 'Direção (virado para…)', icon: 'compass', mask: true,
    params: [
      { k: 'amount', t: 'range', v: 0.5, min: 0, max: 1, step: 0.01, label: 'Quantidade' },
      { k: 'contrast', t: 'range', v: 4, min: 0.5, max: 30, step: 0.1, label: 'Dureza' },
      { k: 'invert', t: 'select', v: 0, options: ['Normal', 'Invertida'], label: 'Inverter' },
      { k: 'az', t: 'range', v: 0, min: -180, max: 180, step: 1, label: 'Direção', unit: '°' },
      { k: 'el', t: 'range', v: 90, min: -90, max: 90, step: 1, label: 'Altura (90 = cima, -90 = baixo)', unit: '°' },
      { k: 'break', t: 'range', v: 0.2, min: 0, max: 2, step: 0.01, label: 'Irregularidade' },
      { k: 'scale', t: 'range', v: 5, min: 1, max: 60, step: 0.1, label: 'Escala' },
      { k: 'seed', t: 'seed', v: 1, label: 'Semente' },
    ],
    body: `
      vec3 D = dirFromAngles(p_az, p_el); float raw = dot(N, D)*0.5 + 0.5 + fbm(P*p_scale + SEED, 4)*p_break*0.3;
      if(p_invert > 0.5) raw = 1.0 - raw;
      float m = levels(raw, 1.0 - p_amount, p_contrast);
      return vec4(m, raw, 0.0, 1.0);`,
  },
  m_height: {
    name: 'Altura no modelo', icon: 'arrow-up-from-line', mask: true,
    params: [
      { k: 'amount', t: 'range', v: 0.5, min: 0, max: 1, step: 0.01, label: 'Quantidade' },
      { k: 'contrast', t: 'range', v: 4, min: 0.5, max: 30, step: 0.1, label: 'Dureza' },
      { k: 'invert', t: 'select', v: 0, options: ['Normal', 'Invertida'], label: 'Inverter' },
      { k: 'axis', t: 'select', v: 0, options: ['Vertical (Y)', 'Lateral (X)', 'Profundidade (Z)'], label: 'Eixo' },
      { k: 'offset', t: 'range', v: 0, min: -1, max: 1, step: 0.01, label: 'Deslocar' },
      { k: 'break', t: 'range', v: 0.2, min: 0, max: 2, step: 0.01, label: 'Irregularidade' },
      { k: 'scale', t: 'range', v: 5, min: 1, max: 60, step: 0.1, label: 'Escala' },
      { k: 'seed', t: 'seed', v: 1, label: 'Semente' },
    ],
    body: `
      float h = p_axis < 0.5 ? P.y : p_axis < 1.5 ? P.x : P.z; float raw = clamp(h*0.5 + 0.5 + p_offset, 0.0, 1.0) + fbm(P*p_scale + SEED, 4)*p_break*0.3;
      if(p_invert > 0.5) raw = 1.0 - raw;
      float m = levels(raw, 1.0 - p_amount, p_contrast);
      return vec4(m, raw, 0.0, 1.0);`,
  },
  m_streak: {
    name: 'Escorrido (gravidade)', icon: 'droplets', mask: true,
    params: [
      { k: 'amount', t: 'range', v: 0.5, min: 0, max: 1, step: 0.01, label: 'Quantidade' },
      { k: 'contrast', t: 'range', v: 4, min: 0.5, max: 30, step: 0.1, label: 'Dureza' },
      { k: 'invert', t: 'select', v: 0, options: ['Normal', 'Invertida'], label: 'Inverter' },
      { k: 'az', t: 'range', v: 0, min: -180, max: 180, step: 1, label: 'Direção da gravidade', unit: '°' },
      { k: 'el', t: 'range', v: 90, min: -90, max: 90, step: 1, label: 'Inclinação (90 = cai reto)', unit: '°' },
      { k: 'scale', t: 'range', v: 3, min: 0.5, max: 30, step: 0.1, label: 'Escala' },
      { k: 'src', t: 'range', v: 1, min: 0, max: 3, step: 0.01, label: 'Nasce em cavidades' },
      { k: 'seed', t: 'seed', v: 1, label: 'Semente' },
    ],
    body: `
      vec3 G = -dirFromAngles(p_az, p_el); vec3 sd = normalize(cross(G, N) + 1e-4); float along = dot(P, G); float across = dot(P, sd);
      float vert = 1.0 - abs(dot(N, G));
      float st = fbm01(vec3(across*p_scale*6.0, along*p_scale*0.35, SEED.x), 4);
      float src = clamp(E.g*0.6 + (1.0-AO)*0.6 + E.r*0.3, 0.0, 1.0);
      float raw = st*vert*(0.6 + src*p_src);
      if(p_invert > 0.5) raw = 1.0 - raw;
      float m = levels(raw, 1.0 - p_amount, p_contrast);
      return vec4(m, raw, 0.0, 1.0);`,
  },
  m_noise: {
    name: 'Ruído', icon: 'cloud-fog', mask: true,
    params: [
      { k: 'amount', t: 'range', v: 0.5, min: 0, max: 1, step: 0.01, label: 'Quantidade' },
      { k: 'contrast', t: 'range', v: 4, min: 0.5, max: 30, step: 0.1, label: 'Dureza' },
      { k: 'invert', t: 'select', v: 0, options: ['Normal', 'Invertida'], label: 'Inverter' },
      { k: 'type', t: 'select', v: 0, options: ['Nuvem', 'Manchas', 'Riscos'], label: 'Tipo' },
      { k: 'scale', t: 'range', v: 5, min: 0.5, max: 60, step: 0.1, label: 'Escala' },
      { k: 'seed', t: 'seed', v: 1, label: 'Semente' },
    ],
    body: `
      float raw = p_type < 0.5 ? fbm01(P*p_scale + SEED, 5) : p_type < 1.5 ? 1.0 - voronoi(P*p_scale + SEED).x : scratchTri(P*p_scale + SEED, N, 0.4, 0.04, 0.6);
      if(p_invert > 0.5) raw = 1.0 - raw;
      float m = levels(raw, 1.0 - p_amount, p_contrast);
      return vec4(m, raw, 0.0, 1.0);`,
  },
  m_hp: {
    name: 'Relevo do high-poly', icon: 'mountain', mask: true,
    params: [
      { k: 'amount', t: 'range', v: 0.5, min: 0, max: 1, step: 0.01, label: 'Quantidade' },
      { k: 'contrast', t: 'range', v: 4, min: 0.5, max: 30, step: 0.1, label: 'Dureza' },
      { k: 'invert', t: 'select', v: 0, options: ['Normal', 'Invertida'], label: 'Inverter' },
      { k: 'what', t: 'select', v: 0, options: ['Cavidades', 'Quinas', 'Altura'], label: 'Usar' },
      { k: 'seed', t: 'seed', v: 1, label: 'Semente' },
    ],
    body: `
      vec4 hp = texture2D(uHP, vUv); vec3 Nd = normalize(hp.rgb*2.0-1.0); float cav = clamp((0.5 - hp.a)*4.0, 0.0, 1.0); float ed = clamp(length(fwidth(Nd))*6.0, 0.0, 1.0)*step(0.5, hp.a);
      float raw = p_what < 0.5 ? cav : p_what < 1.5 ? ed : clamp(hp.a, 0.0, 1.0);
      if(p_invert > 0.5) raw = 1.0 - raw;
      float m = levels(raw, 1.0 - p_amount, p_contrast);
      return vec4(m, raw, 0.0, 1.0);`,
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
    reliefDef: { rl: 1.2, rlSrc: 3, rlSize: 0.0025, rlCav: 0.6 },
    params: [
      { k: 'color', t: 'color', v: '#d6d1c6', label: 'Cor' },
      { k: 'density', t: 'range', v: 0.5, min: 0, max: 1, step: 0.01, label: 'Densidade' },
      { k: 'len', t: 'range', v: 0.45, min: 0.05, max: 1.5, step: 0.01, label: 'Comprimento' },
      { k: 'width', t: 'range', v: 0.03, min: 0.005, max: 0.15, step: 0.001, label: 'Espessura' },
      { k: 'scale', t: 'range', v: 6, min: 1, max: 60, step: 0.1, label: 'Escala' },
      { k: 'seed', t: 'seed', v: 5, label: 'Semente' },
    ],
    body: `
      float m = scratchTri(P*p_scale + SEED, N, p_len, p_width, p_density);
      m = max(m, scratchTri(P*p_scale*2.3 + SEED + 40.0, N, p_len, p_width*0.7, p_density*0.7)*0.8);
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
      { k: 'width', t: 'range', v: 0.12, min: 0, max: 2.5, step: 0.001, curve: 2.2, label: 'Largura quina' },
      { k: 'cwidth', t: 'range', v: 0.2, min: 0, max: 2.5, step: 0.001, curve: 2.2, label: 'Largura cavidade' },
      { k: 'soft', t: 'range', v: 0.5, min: 0, max: 1, step: 0.01, label: 'Suavidade' },
      { k: 'hiA', t: 'range', v: 0.8, min: 0, max: 1, step: 0.01, label: 'Força quina' },
      { k: 'loA', t: 'range', v: 0.8, min: 0, max: 1, step: 0.01, label: 'Força cavidade' },
    ],
    body: `
      float hi = smoothstep(1.0-p_width, 1.0-p_width*(1.0-p_soft)*0.999, EW.r) * step(0.0005,p_width) * p_hiA;
      float lo = smoothstep(1.0-p_cwidth, 1.0-p_cwidth*(1.0-p_soft)*0.999, EW.g) * step(0.0005,p_cwidth) * p_loA;
      float a = max(hi, lo);
      return vec4(mix(p_light, p_dark, lo/(hi+lo+1e-4)), a);`,
  },
};

// Edge style shared by every generator (used through levels()): procedural or painted-looking edges.
export const EDGE_PARAMS = [
  { k: 'xes', t: 'select', v: 0, options: ['Procedural', 'Pinceladas', 'Lascas', 'Cerdas'], label: 'Estilo da borda' },
  { k: 'xea', t: 'range', v: 0.6, min: 0, max: 2, step: 0.01, label: 'Força' },
  { k: 'xesc', t: 'range', v: 6, min: 0.5, max: 40, step: 0.1, label: 'Escala' },
  { k: 'xeang', t: 'range', v: 30, min: -90, max: 90, step: 1, label: 'Ângulo da pincelada', unit: '°' },
];
// Relief shared by every generator: its own pattern (same params, same seed) becomes a height map, and the
// resulting normal-map shading is baked into the colour (wood grain, rope strands, scratches… get real relief).
export const RELIEF_PARAMS = [
  { k: 'rl', t: 'range', v: 0, min: 0, max: 3, step: 0.01, label: 'Força do relevo' },
  { k: 'rlSrc', t: 'select', v: 0, options: ['Claro = alto', 'Escuro = alto', 'Opacidade = alto (relevo saltado)', 'Opacidade = fundo (sulco, arranhão)'], label: 'Altura vem de' },
  { k: 'rlSize', t: 'range', v: 0.006, min: 0.0015, max: 0.05, step: 0.0005, curve: 2, label: 'Escala do detalhe' },
  { k: 'rlHard', t: 'range', v: 0.4, min: 0, max: 1, step: 0.01, label: 'Dureza (cel)' },
  { k: 'rlCav', t: 'range', v: 0.3, min: 0, max: 1, step: 0.01, label: 'Escurecer sulcos' },
  { k: 'rlHi', t: 'color', v: '#fff2d8', label: 'Cor do relevo iluminado' },
  { k: 'rlLo', t: 'color', v: '#1c1712', label: 'Cor do relevo na sombra' },
  { k: 'rlFollow', t: 'select', v: 0, options: ['Seguir a Luz estilizada', 'Direção própria'], label: 'Luz do relevo' },
  { k: 'rlAz', t: 'range', v: -45, min: -180, max: 180, step: 1, label: 'Direção', unit: '°' },
  { k: 'rlEl', t: 'range', v: 45, min: -90, max: 90, step: 1, label: 'Altura', unit: '°' },
];
export const NO_RELIEF = new Set(['light', 'gradient', 'fill', 'ao']);

export const EDGE_GENS = new Set(['dirt', 'rust', 'dust', 'moss', 'grunge', 'edgewear', 'peel', 'snow', 'burn']);

export const MASK_ORDER = ['m_edges', 'm_cavity', 'm_ao', 'm_dir', 'm_height', 'm_streak', 'm_noise', 'm_hp', 'dirt', 'rust', 'dust', 'edgewear', 'grunge', 'scratches', 'moss', 'snow', 'peel', 'burn'];
export const GEN_ORDER = ['hpdetail', 'light', 'texproj', 'pbrmat', 'hdr', 'metal', 'diag', 'brushed', 'burn', 'peel', 'camo', 'wood', 'rope', 'fabric', 'moss', 'snow', 'edgewear', 'edges', 'dirt', 'rust', 'dust', 'scratches', 'grunge', 'handpaint', 'ao', 'gradient', 'fill'];

export function defaultParams(type) {
  const g = GENERATORS[type]; const o = {};
  for (const p of [...g.params, ...(g.extra || []), ...EDGE_PARAMS, ...RELIEF_PARAMS]) o[p.k] = Array.isArray(p.v) ? structuredClone(p.v) : p.v;
  Object.assign(o, g.reliefDef || {});
  return o;
}

export function hexToVec3(hex) {
  const n = parseInt(hex.slice(1), 16);
  return new THREE.Vector3(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

const cache = {};
export function generatorMaterial(type, asMask = false) {
  const ck = type + (asMask ? ':m' : '');
  if (cache[ck]) return cache[ck];
  const g = GENERATORS[type];
  const all = [...g.params, ...(g.extra || []), ...EDGE_PARAMS, ...RELIEF_PARAMS];
  const relief = !asMask && !NO_RELIEF.has(type) && !g.mask;
  const decl = all.map((p) => p.t === 'points' ? `uniform vec4 p_${p.k}[16]; uniform float p_${p.k}N;` : `uniform ${p.t === 'color' ? 'vec3' : (p.t === 'env' || p.t === 'image') ? 'sampler2D' : 'float'} p_${p.k};`).join('\n');
  const uniforms = { uAO: { value: null }, uEdge: { value: null }, uTile: { value: false }, uHP: { value: null }, uSM: { value: null }, uLVP: { value: new THREE.Matrix4() }, uSMOn: { value: false }, uSMTexel: { value: 1 / 2048 }, uSMBias: { value: 0.002 }, uSMEps: { value: 0.0004 }, uRlL: { value: new THREE.Vector3(-0.5, 0.7, 0.5).normalize() } };
  for (const p of all) { if (p.t === 'points') { uniforms['p_' + p.k] = { value: Array.from({ length: 16 }, () => new THREE.Vector4()) }; uniforms['p_' + p.k + 'N'] = { value: 0 }; } else uniforms['p_' + p.k] = { value: p.t === 'color' ? new THREE.Vector3() : (p.t === 'env' || p.t === 'image') ? null : 0 }; }
  const mat = new THREE.ShaderMaterial({
    vertexShader: UV_VERT,
    fragmentShader: `
      uniform sampler2D uAO; uniform sampler2D uEdge; uniform bool uTile; uniform sampler2D uHP;
      uniform sampler2D uSM; uniform mat4 uLVP; uniform bool uSMOn; uniform float uSMTexel; uniform float uSMBias; uniform float uSMEps; uniform vec3 uRlL;
      ${decl}
      varying vec3 vPos; varying vec3 vNrm; varying vec2 vUv;
      ${NOISE}
      vec3 P; vec3 N; vec2 UV; float AO; vec4 E; vec4 EW; vec3 SEED;
      float edgeBreak(){
        if(p_xes < 0.5) return 0.0;
        vec3 q = P*p_xesc + SEED*0.3;
        float a = radians(p_xeang);
        if(p_xes < 1.5){
          vec3 d = normalize(vec3(cos(a), sin(a), 0.35)); vec3 u = normalize(cross(d, vec3(0.0,0.0,1.0)) + 1e-4); vec3 w = cross(d, u);
          return fbm(vec3(dot(q,d)*0.12, dot(q,u)*2.2, dot(q,w)*2.2), 4) * p_xea;
        } else if(p_xes < 2.5){
          vec2 v = voronoi(q*1.4); return ((v.y - 0.5)*1.1 + (v.x - 0.35)*0.4) * p_xea;
        }
        vec3 d = normalize(vec3(cos(a), sin(a), 0.15)); vec3 u = normalize(cross(d, vec3(0.0,0.0,1.0)) + 1e-4);
        return (snoise(vec3(dot(q,d)*0.25, dot(q,u)*22.0, q.z*22.0))*0.6 + fbm(q*0.5, 2)*0.4) * p_xea;
      }
      float levels(float x, float t, float c){ x += edgeBreak()*0.45; return clamp((x-t)*c+0.5, 0.0, 1.0); }
      vec3 dirFromAngles(float az, float el){ az=radians(az); el=radians(el); return normalize(vec3(cos(el)*sin(az), sin(el), cos(el)*cos(az))); }
      // cast-shadow visibility (1 = lit, 0 = in shadow): PCF with an adjustable radius, jittered by 'wob' for painted edges
      float castVis(vec3 p, vec3 n, vec3 l, float radius, vec2 wob){
        if(!uSMOn) return 1.0;
        float slope = 1.0 - clamp(dot(n, l), 0.0, 1.0);
        vec4 c = uLVP * vec4(p + n * uSMBias * (1.0 + 3.0 * slope), 1.0);
        vec3 q = c.xyz / c.w * 0.5 + 0.5;
        if(q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0 || q.z > 1.0) return 1.0;
        q.xy += wob * uSMTexel;
        float rr = max(radius, 0.5); float vis = 0.0; float cnt = 0.0;
        for(int j=-2;j<=2;j++) for(int i=-2;i<=2;i++){
          vec2 o = (vec2(float(i), float(j)) + 0.5 * vec2(fract(float(j)*0.5), fract(float(i)*0.5))) / 2.0 * rr * uSMTexel;
          float d = texture2D(uSM, q.xy + o).r;
          vis += (q.z - uSMEps * (1.0 + 2.0 * slope + length(wob) * 0.5) <= d) ? 1.0 : 0.0; cnt += 1.0;
        }
        return vis / cnt;
      }
      float post(float x, float s){ return s > 1.5 ? floor(clamp(x,0.0,1.0)*(s-0.0001))/(s-1.0) : x; }
      const float EDGE_K = 2.5; // edge map is baked 2.5x wider than the classic range; E keeps the classic scale, EW goes wider
      vec4 gen(){ ${g.body} }
      void main(){
        P = vPos; N = normalize(vNrm); UV = vUv;
        AO = texture2D(uAO, vUv).r; EW = texture2D(uEdge, vUv); EW.rg = 1.0 - (1.0 - EW.rg) * EDGE_K; E = vec4(clamp(EW.rg, 0.0, 1.0), EW.ba);
        ${all.some((p) => p.t === 'seed') ? `SEED = vec3(p_seed*1.37, p_seed*2.11, p_seed*0.73) * 3.17;` : 'SEED = vec3(0.0);'}
        vec4 c;
        if(uTile){
          vec3 P0 = vPos; float u = vUv.x, v = vUv.y;
          P = P0; vec4 a = gen(); P = P0 - vec3(2.0,0.0,0.0); vec4 b = gen(); P = P0 - vec3(0.0,2.0,0.0); vec4 cc = gen(); P = P0 - vec3(2.0,2.0,0.0); vec4 d = gen();
          c = a*(1.0-u)*(1.0-v) + b*u*(1.0-v) + cc*(1.0-u)*v + d*u*v;
        } else c = gen();
        ${relief ? `
        if (p_rl > 0.001 && !uTile) {
          vec3 P0 = vPos; vec2 U0 = vUv; float e = p_rlSize;
          #define RLH(v) (p_rlSrc < 0.5 ? dot((v).rgb, vec3(0.299,0.587,0.114)) * (v).a : (p_rlSrc < 1.5 ? (1.0 - dot((v).rgb, vec3(0.299,0.587,0.114))) * (v).a : (p_rlSrc < 2.5 ? (v).a : 1.0 - (v).a)))
          // step along the surface tangents (from the UV layout), moving P and UV together, so both 3D and UV-based patterns get relief
          vec2 tsz = 1.0 / max(abs(vec2(dFdx(vUv).x, dFdy(vUv).y)), vec2(1e-7));
          vec3 dPdu = dFdx(vPos) * tsz.x, dPdv = dFdy(vPos) * tsz.y;
          float lu = max(length(dPdu), 1e-6), lv = max(length(dPdv), 1e-6);
          float su = e / lu, sv = e / lv;
          vec3 Tu = dPdu / lu, Bv = dPdv / lv;
          float h0 = RLH(c);
          P = P0 + dPdu * su; UV = U0 + vec2(su, 0.0); vec4 t1 = gen(); float hu = RLH(t1);
          P = P0 + dPdv * sv; UV = U0 + vec2(0.0, sv); vec4 t2 = gen(); float hv = RLH(t2);
          float lap = 0.0;
          if (p_rlCav > 0.001) {
            P = P0 - dPdu * su; UV = U0 - vec2(su, 0.0); vec4 t4 = gen(); P = P0 - dPdv * sv; UV = U0 - vec2(0.0, sv); vec4 t5 = gen();
            lap = (hu + hv + RLH(t4) + RLH(t5)) * 0.25 - h0;
          }
          P = P0; UV = U0;
          vec3 gT = (Tu * (hu - h0) + Bv * (hv - h0)) / e;
          gT -= N * dot(gT, N);
          vec3 Nb = normalize(N - gT * p_rl * 0.02);
          vec3 Lr = p_rlFollow < 0.5 ? uRlL : dirFromAngles(p_rlAz, p_rlEl);
          float df = dot(Nb, Lr) - dot(N, Lr);
          float d2 = mix(df * 1.6, sign(df) * smoothstep(0.0, 0.12, abs(df)), p_rlHard);
          // relief shading is composited over the layer: it also shows around transparent details (lips of a scratch)
          vec3 tint = d2 > 0.0 ? p_rlHi : p_rlLo;
          float ra = clamp(abs(d2), 0.0, 1.0) * 0.85;
          float ca = clamp(lap * p_rlCav * 30.0, 0.0, 0.85);
          vec4 o = vec4(tint, ra);
          o = vec4(mix(o.rgb, p_rlLo, ca / max(ca + o.a*(1.0-ca), 1e-4)), ca + o.a*(1.0-ca));
          float na = o.a + c.a*(1.0 - o.a);
          c = vec4((o.rgb*o.a + c.rgb*c.a*(1.0 - o.a)) / max(na, 1e-4), na);
        }` : ''}
        ${asMask && !g.mask ? 'c = vec4(c.a, c.a, 0.0, 1.0);' : ''}
        gl_FragColor = vec4(clamp(c.rgb, 0.0, 1.0), clamp(c.a, 0.0, 1.0));
      }`,
    uniforms, side: THREE.DoubleSide, depthTest: false, depthWrite: false,
  });
  cache[ck] = mat;
  return mat;
}

export function applyParams(mat, type, params, layer) {
  const g = GENERATORS[type];
  for (const p of [...g.params, ...(g.extra || []), ...EDGE_PARAMS, ...RELIEF_PARAMS]) {
    const v = params[p.k] ?? p.v;
    if (p.t === 'points') { const arr = (v || []).slice(0, 16); arr.forEach((q, i) => mat.uniforms['p_' + p.k].value[i].set(q[0], q[1], q[2], q[3] ?? 1)); mat.uniforms['p_' + p.k + 'N'].value = arr.length; }
    else if (p.t === 'env') mat.uniforms['p_' + p.k].value = (v === 'custom' && layer?.envTex) ? layer.envTex : envTexture(v === 'custom' ? 'studio' : v);
    else if (p.t === 'image') mat.uniforms['p_' + p.k].value = imageTexture(v);
    else if (p.t === 'color') mat.uniforms['p_' + p.k].value.copy(hexToVec3(v));
    else mat.uniforms['p_' + p.k].value = +v;
  }
}
