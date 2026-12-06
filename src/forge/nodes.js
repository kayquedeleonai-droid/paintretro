import * as THREE from 'three';
import { NOISE } from '../engine/glsl.js';
import { hexToVec3 } from '../engine/generators.js';

// Forge: procedural, resolution-independent shapes (SDF) + height/color nodes.
// Every node compiles to a GLSL function  T n_<id>(vec2 p)  with p in [-1,1]^2.
// Param values are uniforms (u_<id>_<key>) so slider changes never recompile.
const R = (k, label, v, min, max, step = 0.01) => ({ k, t: 'range', label, v, min, max, step });
const C = (k, label, v) => ({ k, t: 'color', label, v });
const S = (k, label, v, options) => ({ k, t: 'select', label, v, options });

export const NODES = {
  // ---------- shapes (sdf) ----------
  circle: { cat: 'Formas', name: 'Círculo', icon: 'circle', out: 'sdf', params: [R('r', 'Raio', 0.5, 0, 1.5)], glsl: (P) => `return length(p) - ${P.r};` },
  box: { cat: 'Formas', name: 'Retângulo', icon: 'square', out: 'sdf', params: [R('w', 'Largura', 0.8, 0, 2), R('h', 'Altura', 0.5, 0, 2), R('rad', 'Canto', 0.05, 0, 1)],
    glsl: (P) => `vec2 b = vec2(${P.w}, ${P.h})*0.5; float r = min(${P.rad}, min(b.x,b.y)); vec2 q = abs(p) - b + r; return length(max(q,0.0)) + min(max(q.x,q.y),0.0) - r;` },
  polygon: { cat: 'Formas', name: 'Polígono', icon: 'hexagon', out: 'sdf', params: [R('n', 'Lados', 6, 3, 12, 1), R('r', 'Raio', 0.5, 0, 1.5), R('rot', 'Rotação', 0, -180, 180, 1), R('rad', 'Canto', 0, 0, 0.5)],
    glsl: (P) => `float a = radians(${P.rot}); p = mat2(cos(a),-sin(a),sin(a),cos(a))*p; float n = ${P.n}; float an = 3.14159265/n; float r = ${P.r} - ${P.rad};
      float bn = mod(atan(p.x,p.y), 2.0*an) - an; vec2 q = length(p)*vec2(cos(bn), abs(sin(bn))); q -= r*vec2(cos(an), sin(an)); q.y += clamp(-q.y, 0.0, r*sin(an)); return length(q)*sign(q.x) - ${P.rad};` },
  star: { cat: 'Formas', name: 'Estrela', icon: 'star', out: 'sdf', params: [R('n', 'Pontas', 5, 3, 16, 1), R('r', 'Raio', 0.6, 0, 1.5), R('inner', 'Interno', 0.45, 0.05, 1), R('rot', 'Rotação', 0, -180, 180, 1)],
    glsl: (P) => `float a = radians(${P.rot}); p = mat2(cos(a),-sin(a),sin(a),cos(a))*p; float n = ${P.n}; float an = 3.14159265/n; float bn = mod(atan(p.x,p.y), 2.0*an) - an;
      vec2 q = length(p)*vec2(cos(bn), abs(sin(bn))); vec2 A = vec2(${P.r}, 0.0); vec2 B = ${P.r}*${P.inner}*vec2(cos(an), sin(an));
      vec2 e = B - A; vec2 w = q - A; float t = clamp(dot(w,e)/dot(e,e), 0.0, 1.0); float d = length(w - e*t); float s = e.x*w.y - e.y*w.x; return s > 0.0 ? -d : d;` },
  capsule: { cat: 'Formas', name: 'Linha / cápsula', icon: 'minus', out: 'sdf', params: [R('len', 'Comprimento', 1.2, 0, 2.5), R('th', 'Espessura', 0.12, 0.005, 1), R('rot', 'Rotação', 0, -180, 180, 1)],
    glsl: (P) => `float a = radians(${P.rot}); p = mat2(cos(a),-sin(a),sin(a),cos(a))*p; p.x -= clamp(p.x, -${P.len}*0.5, ${P.len}*0.5); return length(p) - ${P.th}*0.5;` },
  ring: { cat: 'Formas', name: 'Anel', icon: 'circle-dashed', out: 'sdf', params: [R('r', 'Raio', 0.55, 0, 1.5), R('th', 'Espessura', 0.12, 0.005, 1)], glsl: (P) => `return abs(length(p) - ${P.r}) - ${P.th}*0.5;` },
  cross: { cat: 'Formas', name: 'Cruz / fenda', icon: 'plus', out: 'sdf', params: [R('len', 'Tamanho', 0.9, 0, 2), R('th', 'Espessura', 0.16, 0.01, 1), S('mode', 'Tipo', 0, ['Cruz', 'Fenda'])],
    glsl: (P) => `vec2 q = abs(p); float b1 = max(q.x - ${P.len}*0.5, q.y - ${P.th}*0.5); float b2 = max(q.y - ${P.len}*0.5, q.x - ${P.th}*0.5); return ${P.mode} > 0.5 ? b1 : min(b1, b2);` },
  // ---------- sdf ops ----------
  union: { cat: 'Operações', name: 'Unir', icon: 'squares-unite', out: 'sdf', inputs: [['A', 'sdf'], ['B', 'sdf']], params: [R('k', 'Suavizar junção', 0, 0, 0.5)],
    glsl: (P, I) => `float a = ${I(0)}, b = ${I(1)}; float k = max(${P.k}, 1e-5); float h = clamp(0.5 + 0.5*(b-a)/k, 0.0, 1.0); return mix(b, a, h) - k*h*(1.0-h);` },
  subtract: { cat: 'Operações', name: 'Subtrair', icon: 'squares-subtract', out: 'sdf', inputs: [['A', 'sdf'], ['B (corta)', 'sdf']], params: [R('k', 'Suavizar', 0, 0, 0.5)],
    glsl: (P, I) => `float a = ${I(0)}, b = -${I(1)}; float k = max(${P.k}, 1e-5); float h = clamp(0.5 - 0.5*(b-a)/k, 0.0, 1.0); return mix(b, a, h) + k*h*(1.0-h);` },
  intersect: { cat: 'Operações', name: 'Interseção', icon: 'squares-intersect', out: 'sdf', inputs: [['A', 'sdf'], ['B', 'sdf']], params: [], glsl: (P, I) => `return max(${I(0)}, ${I(1)});` },
  offset: { cat: 'Operações', name: 'Engrossar / afinar', icon: 'circle-plus', out: 'sdf', inputs: [['Forma', 'sdf']], params: [R('d', 'Quantidade', 0.05, -0.5, 0.5)], glsl: (P, I) => `return ${I(0)} - ${P.d};` },
  shell: { cat: 'Operações', name: 'Contorno', icon: 'circle-dashed', out: 'sdf', inputs: [['Forma', 'sdf']], params: [R('t', 'Espessura', 0.05, 0.002, 0.5)], glsl: (P, I) => `return abs(${I(0)}) - ${P.t}*0.5;` },
  // ---------- transforms (any type) ----------
  transform: { cat: 'Transformar', name: 'Mover / girar / escala', icon: 'move', out: 'same', inputs: [['Entrada', 'any']], params: [R('x', 'X', 0, -1.5, 1.5), R('y', 'Y', 0, -1.5, 1.5), R('rot', 'Rotação', 0, -180, 180, 1), R('s', 'Escala', 1, 0.05, 4)],
    glsl: (P, I, T) => `float a = radians(-${P.rot}); vec2 q = mat2(cos(a),-sin(a),sin(a),cos(a))*(p - vec2(${P.x}, ${P.y})) / ${P.s}; return ${T === 'sdf' ? `${I(0, 'q')} * ${P.s}` : I(0, 'q')};` },
  repeat: { cat: 'Transformar', name: 'Repetir em grade', icon: 'grid-3x3', out: 'same', inputs: [['Entrada', 'any']], params: [R('nx', 'Colunas', 3, 1, 16, 1), R('ny', 'Linhas', 3, 1, 16, 1), R('stag', 'Desencontrar', 0, 0, 1)],
    glsl: (P, I, T) => `vec2 n = vec2(${P.nx}, ${P.ny}); vec2 c = (p*0.5 + 0.5)*n; float row = floor(c.y); c.x += ${P.stag}*0.5*mod(row, 2.0); vec2 q = (fract(c) - 0.5)*2.0; float s = 1.0/max(n.x, n.y); q *= n/max(n.x,n.y); return ${T === 'sdf' ? `${I(0, 'q')} * s` : I(0, 'q')};` },
  polar: { cat: 'Transformar', name: 'Repetir em círculo', icon: 'rotate-cw', out: 'same', inputs: [['Entrada', 'any']], params: [R('n', 'Cópias', 6, 1, 32, 1), R('r', 'Raio', 0.6, 0, 1.5)],
    glsl: (P, I) => `float an = 6.2831853/${P.n}; float a = atan(p.y, p.x) + an*0.5; a = mod(a, an) - an*0.5; vec2 q = length(p)*vec2(cos(a), sin(a)) - vec2(${P.r}, 0.0); return ${I(0, 'q')};` },
  mirror: { cat: 'Transformar', name: 'Espelhar', icon: 'flip-horizontal-2', out: 'same', inputs: [['Entrada', 'any']], params: [S('axis', 'Eixo', 0, ['X', 'Y', 'Ambos'])],
    glsl: (P, I) => `vec2 q = p; if(${P.axis} < 0.5 || ${P.axis} > 1.5) q.x = abs(q.x); if(${P.axis} > 0.5) q.y = abs(q.y); return ${I(0, 'q')};` },
  // ---------- height ----------
  profile: { cat: 'Relevo', name: 'Forma → relevo', icon: 'mountain', out: 'float', inputs: [['Forma', 'sdf']], params: [S('mode', 'Perfil', 1, ['Plano', 'Chanfro', 'Domo', 'Arredondado']), R('w', 'Largura da borda', 0.15, 0.005, 1), R('hgt', 'Altura', 1, 0, 1)],
    glsl: (P, I) => `float d = -${I(0)}; float t = clamp(d / ${P.w}, 0.0, 1.0); float aa = 0.004; float h;
      if(${P.mode} < 0.5) h = smoothstep(-aa, aa, d); else if(${P.mode} < 1.5) h = t*smoothstep(-aa, aa, d); else if(${P.mode} < 2.5) h = sqrt(max(0.0, 1.0 - (1.0-t)*(1.0-t)))*smoothstep(-aa, aa, d); else h = smoothstep(0.0, 1.0, t)*smoothstep(-aa, aa, d);
      return h * ${P.hgt};` },
  noise: { cat: 'Relevo', name: 'Ruído', icon: 'cloud-fog', out: 'float', params: [R('scale', 'Escala', 4, 0.5, 40), S('type', 'Tipo', 0, ['Nuvem', 'Células', 'Riscos', 'Granulado']), R('seed', 'Semente', 1, 0, 99, 1), R('contrast', 'Contraste', 1, 0.2, 5)],
    glsl: (P) => `vec3 q = vec3(p*${P.scale}, ${P.seed}*7.31); float v;
      if(${P.type} < 0.5) v = fbm01(q, 5); else if(${P.type} < 1.5) v = 1.0 - voronoi(q).x; else if(${P.type} < 2.5) v = fbm01(vec3(q.x*0.1, q.y*3.0, q.z), 4); else v = hash13(floor(q*8.0));
      return clamp((v-0.5)*${P.contrast}+0.5, 0.0, 1.0);` },
  math: { cat: 'Relevo', name: 'Combinar relevo', icon: 'calculator', out: 'float', inputs: [['A', 'float'], ['B', 'float']], params: [S('op', 'Operação', 0, ['Somar', 'Subtrair', 'Multiplicar', 'Máximo', 'Mínimo', 'Misturar']), R('t', 'Força de B', 1, 0, 2)],
    glsl: (P, I) => `float a = ${I(0)}, b = ${I(1)}*${P.t}; float o = ${P.op};
      if(o < 0.5) return a + b; if(o < 1.5) return a - b; if(o < 2.5) return a * b; if(o < 3.5) return max(a, b); if(o < 4.5) return min(a, b); return mix(a, ${I(1)}, clamp(${P.t},0.0,1.0));` },
  levels: { cat: 'Relevo', name: 'Níveis', icon: 'chart-no-axes-column', out: 'float', inputs: [['Entrada', 'float']], params: [R('lo', 'Preto', 0, 0, 1), R('hi', 'Branco', 1, 0, 1), R('g', 'Gama', 1, 0.2, 4), S('inv', 'Inverter', 0, ['Não', 'Sim'])],
    glsl: (P, I) => `float v = clamp((${I(0)} - ${P.lo})/max(${P.hi}-${P.lo},1e-3), 0.0, 1.0); v = pow(v, 1.0/${P.g}); return ${P.inv} > 0.5 ? 1.0 - v : v;` },
  // ---------- color ----------
  color: { cat: 'Cor', name: 'Cor', icon: 'palette', out: 'color', params: [C('c', 'Cor', '#8a8f96')], glsl: (P) => `return ${P.c};` },
  gradmap: { cat: 'Cor', name: 'Gradiente por relevo', icon: 'blend', out: 'color', inputs: [['Relevo', 'float']], params: [C('c1', 'Baixo', '#3a3d42'), C('c2', 'Meio', '#7d838b'), C('c3', 'Alto', '#d7dbe0')],
    glsl: (P, I) => `float h = clamp(${I(0)}, 0.0, 1.0); return h < 0.5 ? mix(${P.c1}, ${P.c2}, h*2.0) : mix(${P.c2}, ${P.c3}, h*2.0-1.0);` },
  mixcolor: { cat: 'Cor', name: 'Misturar cores', icon: 'droplets', out: 'color', inputs: [['A', 'color'], ['B', 'color'], ['Máscara', 'float']], params: [],
    glsl: (P, I) => `return mix(${I(0)}, ${I(1)}, clamp(${I(2)}, 0.0, 1.0));` },
  // ---------- output ----------
  output: { cat: 'Saída', name: 'Saída', icon: 'flag', out: 'output', inputs: [['Relevo', 'float'], ['Cor', 'color'], ['Máscara', 'float']], params: [R('relief', 'Força do relevo', 1, 0, 3), R('light', 'Luz (ângulo)', 135, 0, 360, 1)], glsl: () => '' },
};
export const CATS = ['Formas', 'Operações', 'Transformar', 'Relevo', 'Cor', 'Saída'];

const GLSL_T = { sdf: 'float', float: 'float', color: 'vec3' };
const DEF = { sdf: '1e3', float: '0.0', color: 'vec3(0.55)' };

function coerce(expr, from, to) {
  if (from === to || to === 'any') return expr;
  if (from === 'sdf' && to === 'float') return `(1.0 - smoothstep(-0.004, 0.004, ${expr}))`;
  if (from === 'float' && to === 'sdf') return `(0.5 - (${expr}))`;
  if (from === 'color' && to === 'float') return `dot(${expr}, vec3(0.299,0.587,0.114))`;
  if (to === 'color') return `vec3(${coerce(expr, from, 'float')})`;
  return expr;
}

// graph: { nodes: [{id, type, x, y, params:{}}], links: [{from, to, input}] }
export function compileGraph(graph, targetId) {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const inLinks = (id) => graph.links.filter((l) => l.to === id);
  const types = new Map(); const order = []; const seen = new Set();
  const visit = (id, stack = new Set()) => {
    if (seen.has(id)) return; if (stack.has(id)) throw new Error('ciclo no grafo'); stack.add(id);
    const n = byId.get(id); if (!n) return;
    for (const l of inLinks(id)) visit(l.from, stack);
    const def = NODES[n.type];
    let t = def.out;
    if (t === 'same') { const l = inLinks(id).find((x) => x.input === 0); t = l ? types.get(l.from) : 'sdf'; }
    types.set(id, t); seen.add(id); order.push(n);
  };
  visit(targetId);
  const uniforms = {}; const decls = []; const fns = [];
  for (const n of order) {
    const def = NODES[n.type];
    const P = {};
    for (const p of def.params) {
      const u = `u_${n.id}_${p.k}`; P[p.k] = u;
      decls.push(`uniform ${p.t === 'color' ? 'vec3' : 'float'} ${u};`);
      uniforms[u] = { value: p.t === 'color' ? new THREE.Vector3() : 0 };
    }
    const I = (i, pe = 'p') => {
      const l = inLinks(n.id).find((x) => x.input === i);
      const want = def.inputs?.[i]?.[1] || 'float';
      if (!l) return DEF[want === 'any' ? 'sdf' : want];
      const from = types.get(l.from);
      return coerce(`n_${l.from}(${pe})`, from, want === 'any' ? from : want);
    };
    const T = types.get(n.id);
    if (T === 'output') continue;
    fns.push(`${GLSL_T[T]} n_${n.id}(vec2 p){ ${def.glsl(P, I, T)} }`);
  }
  const target = byId.get(targetId); const tt = types.get(targetId);
  let H, Col, M, relief = '1.0', light = '135.0';
  if (tt === 'output') {
    const l = (i) => graph.links.find((x) => x.to === targetId && x.input === i);
    const fe = (i, want) => { const k = l(i); return k ? coerce(`n_${k.from}(p)`, types.get(k.from), want) : null; };
    const h = fe(0, 'float'), c = fe(1, 'color'), m = fe(2, 'float');
    H = h || (m ? m : '0.0'); M = m || (h ? `step(0.002, ${h})` : '1.0'); Col = c || 'vec3(0.6)';
    relief = `u_${targetId}_relief`; light = `u_${targetId}_light`;
  } else if (tt === 'sdf') { H = `(1.0 - smoothstep(-0.004, 0.004, n_${targetId}(p)))`; M = H; Col = 'vec3(0.75)'; }
  else if (tt === 'float') { H = `n_${targetId}(p)`; M = '1.0'; Col = `vec3(n_${targetId}(p))`; }
  else { H = '0.0'; M = '1.0'; Col = `n_${targetId}(p)`; }
  const frag = `
    ${NOISE}
    uniform int uMode; uniform float uPx;
    ${decls.join('\n')}
    varying vec2 vUv;
    ${fns.join('\n')}
    float FH(vec2 p){ return ${H}; }
    float FM(vec2 p){ return ${M}; }
    vec3 FC(vec2 p){ return ${Col}; }
    void main(){
      vec2 p = vUv*2.0 - 1.0;
      float h = FH(p); float m = clamp(FM(p), 0.0, 1.0); vec3 c = FC(p);
      float e = uPx*1.5;
      float dx = FH(p + vec2(e,0.0)) - FH(p - vec2(e,0.0)); float dy = FH(p + vec2(0.0,e)) - FH(p - vec2(0.0,e));
      vec3 n = normalize(vec3(-dx*${relief}*0.35/e, -dy*${relief}*0.35/e, 1.0));
      if(uMode == 0){ gl_FragColor = vec4(c, m); }
      else if(uMode == 1){ gl_FragColor = vec4(m, clamp(h,0.0,1.0), 0.0, 1.0); }
      else if(uMode == 2){ gl_FragColor = vec4(n*0.5+0.5, 1.0); }
      else {
        float a = radians(${light}); vec3 L = normalize(vec3(cos(a), sin(a), 0.9));
        float d = dot(n, L); vec3 lit = c*(0.45 + 0.75*max(d,0.0)) + pow(max(dot(reflect(-L,n), vec3(0,0,1)),0.0), 20.0)*0.35*${relief};
        vec2 g = floor(vUv*16.0); vec3 bg = vec3(mod(g.x+g.y,2.0)*0.05 + 0.11);
        gl_FragColor = vec4(mix(bg, lit, m), 1.0);
      }
    }`;
  return { frag, uniforms, key: frag };
}

export function applyGraphUniforms(mat, graph) {
  for (const n of graph.nodes) {
    const def = NODES[n.type];
    for (const p of def.params) {
      const u = mat.uniforms[`u_${n.id}_${p.k}`]; if (!u) continue;
      const v = n.params[p.k] ?? p.v;
      if (p.t === 'color') u.value.copy(hexToVec3(v)); else u.value = +v;
    }
  }
}

let NID = 1;
export function newNode(type, x = 0, y = 0) {
  const def = NODES[type]; const params = {}; for (const p of def.params) params[p.k] = p.v;
  return { id: 'n' + (NID++) + Math.random().toString(36).slice(2, 5), type, x, y, params };
}

// Ready-made graphs
export function presetGraph(kind) {
  const g = { nodes: [], links: [] };
  const add = (type, x, y, params = {}) => { const n = newNode(type, x, y); Object.assign(n.params, params); g.nodes.push(n); return n; };
  const link = (a, b, i) => g.links.push({ from: a.id, to: b.id, input: i });
  if (kind === 'rivet') {
    const c = add('circle', 40, 60, { r: 0.7 }); const pr = add('profile', 300, 60, { mode: 2, w: 0.7 });
    const gm = add('gradmap', 540, 140, { c1: '#3d4147', c2: '#8a9098', c3: '#dfe3e8' }); const o = add('output', 780, 80);
    link(c, pr, 0); link(pr, gm, 0); link(pr, o, 0); link(gm, o, 1);
  } else if (kind === 'screw') {
    const c = add('circle', 40, 40, { r: 0.75 }); const x = add('cross', 40, 220, { mode: 1, len: 1.1, th: 0.18 });
    const pc = add('profile', 280, 40, { mode: 2, w: 0.5 }); const px = add('profile', 280, 220, { mode: 1, w: 0.08, hgt: 0.7 });
    const m = add('math', 520, 120, { op: 1 }); const gm = add('gradmap', 740, 200); const o = add('output', 960, 100);
    link(c, pc, 0); link(x, px, 0); link(pc, m, 0); link(px, m, 1); link(m, gm, 0); link(m, o, 0); link(gm, o, 1); link(c, o, 2);
  } else if (kind === 'panel') {
    const b = add('box', 40, 40, { w: 1.8, h: 1.8, rad: 0.12 }); const pb = add('profile', 280, 40, { mode: 1, w: 0.12, hgt: 0.6 });
    const rv = add('circle', 40, 260, { r: 0.07 }); const mv = add('transform', 260, 260, { x: 0.78, y: 0.78 }); const mir = add('mirror', 480, 260, { axis: 2 });
    const pr = add('profile', 700, 260, { mode: 2, w: 0.07 });
    const sum = add('math', 900, 120, { op: 3 }); const gm = add('gradmap', 1100, 200, { c1: '#2f3328', c2: '#596048', c3: '#aab08f' }); const o = add('output', 1320, 120);
    link(b, pb, 0); link(rv, mv, 0); link(mv, mir, 0); link(mir, pr, 0); link(pb, sum, 0); link(pr, sum, 1); link(sum, gm, 0); link(sum, o, 0); link(gm, o, 1); link(b, o, 2);
  } else if (kind === 'vent') {
    const cap = add('capsule', 40, 40, { len: 1.3, th: 0.14 }); const rep = add('repeat', 260, 40, { nx: 1, ny: 6 }); const pr = add('profile', 480, 40, { mode: 3, w: 0.06 });
    const lv = add('levels', 700, 40, { inv: 1 }); const b = add('box', 40, 260, { w: 1.7, h: 1.7, rad: 0.15 }); const gm = add('gradmap', 900, 160, { c1: '#121314', c2: '#53575c', c3: '#a8adb3' }); const o = add('output', 1120, 80);
    link(cap, rep, 0); link(rep, pr, 0); link(pr, lv, 0); link(lv, gm, 0); link(lv, o, 0); link(gm, o, 1); link(b, o, 2);
  } else if (kind === 'diamond') {
    const cap = add('capsule', 40, 40, { len: 0.5, th: 0.12, rot: 35 }); const rep = add('repeat', 260, 40, { nx: 5, ny: 5, stag: 1 }); const pr = add('profile', 480, 40, { mode: 3, w: 0.04 });
    const gm = add('gradmap', 700, 140, { c1: '#4b4f55', c2: '#8f959c', c3: '#e4e7ea' }); const o = add('output', 920, 60);
    link(cap, rep, 0); link(rep, pr, 0); link(pr, gm, 0); link(pr, o, 0); link(gm, o, 1);
  } else {
    const c = add('star', 40, 60); const pr = add('profile', 300, 60); const o = add('output', 560, 60); link(c, pr, 0); link(pr, o, 0);
  }
  return g;
}
export const PRESETS = [['Rebite', 'rivet'], ['Parafuso de fenda', 'screw'], ['Painel com rebites', 'panel'], ['Grade de ventilação', 'vent'], ['Chapa xadrez (piso)', 'diamond'], ['Estrela', 'star']];
