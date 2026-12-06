// Procedural brush alphas (white = paint). Drawn in a 256 logical space, rendered at 1024px.
const S = 1024; const W = 256; const K = S / W;

function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
function canvas() { const c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, S, S); x.setTransform(K, 0, 0, K, 0, 0); return [c, x]; }
function blurCanvas(c, px) { const [o, x] = canvas(); x.setTransform(1, 0, 0, 1, 0, 0); x.filter = `blur(${px * K}px)`; x.drawImage(c, 0, 0); return o; }
function radialFade(c, inner = 0.6) {
  const x = c.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.globalCompositeOperation = 'destination-in';
  const g = x.createRadialGradient(S / 2, S / 2, S * 0.5 * inner, S / 2, S / 2, S / 2);
  g.addColorStop(0, '#fff'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, S, S);
  x.globalCompositeOperation = 'source-over'; return c;
}
function valueNoise(r, scale) {
  const n = Math.ceil(S / scale) + 2; const g = Array.from({ length: n * n }, r);
  return (x, y) => {
    const fx = x / scale, fy = y / scale, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
    const a = g[iy * n + ix], b = g[iy * n + ix + 1], c = g[(iy + 1) * n + ix], d = g[(iy + 1) * n + ix + 1];
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  };
}
function noiseMask(c, seed, scale, contrast, octaves = 3) {
  const r = rng(seed); const fns = []; for (let o = 0; o < octaves + 1; o++) fns.push(valueNoise(r, scale * K / (2 ** o)));
  const x = c.getContext('2d'); const img = x.getImageData(0, 0, S, S); const d = img.data;
  for (let y = 0; y < S; y++) for (let xx = 0; xx < S; xx++) {
    let v = 0, a = 1, t = 0; for (const f of fns) { v += f(xx, y) * a; t += a; a *= 0.5; } v /= t;
    v = Math.max(0, Math.min(1, (v - 0.5) * contrast + 0.5)); const i = (y * S + xx) * 4; d[i] = d[i + 1] = d[i + 2] = d[i] * v;
  }
  x.putImageData(img, 0, 0); return c;
}

const makers = {
  square() { const [c, x] = canvas(); x.fillStyle = '#fff'; x.fillRect(2, 2, W - 4, W - 4); return c; },
  flat() { // flat handpaint brush: elongated soft-edged rectangle with bristle texture
    const [c, x] = canvas(); const r = rng(11);
    for (let i = 0; i < 140; i++) { const yy = W * 0.3 + r() * W * 0.4; x.strokeStyle = `rgba(255,255,255,${0.35 + r() * 0.65})`; x.lineWidth = 1 + r() * 3; x.beginPath(); x.moveTo(W * 0.08 + r() * 12, yy); x.lineTo(W * 0.92 - r() * 12, yy + (r() - 0.5) * 4); x.stroke(); }
    return radialFade(blurCanvas(c, 1.2), 0.75);
  },
  bristle() {
    const [c, x] = canvas(); const r = rng(5);
    for (let i = 0; i < 90; i++) { const a = r() * Math.PI * 2, d = Math.sqrt(r()) * W * 0.42; x.fillStyle = `rgba(255,255,255,${0.4 + r() * 0.6})`; x.beginPath(); x.arc(W / 2 + Math.cos(a) * d, W / 2 + Math.sin(a) * d, 3 + r() * 10, 0, 7); x.fill(); }
    return blurCanvas(c, 1.5);
  },
  chalk() {
    const [c, x] = canvas(); x.fillStyle = '#fff'; x.beginPath(); x.arc(W / 2, W / 2, W * 0.45, 0, 7); x.fill();
    const r = rng(9); const img = x.getImageData(0, 0, S, S); const d = img.data;
    for (let i = 0; i < d.length; i += 4) { const v = r(); d[i] = d[i + 1] = d[i + 2] = d[i] * (v > 0.45 ? 1 : v * 1.4); }
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.putImageData(img, 0, 0); return radialFade(blurCanvas(c, 0.35), 0.7);
  },
  dry() {
    const [c, x] = canvas(); const r = rng(21);
    for (let i = 0; i < 60; i++) { const yy = W * 0.15 + r() * W * 0.7; x.strokeStyle = `rgba(255,255,255,${0.3 + r() * 0.7})`; x.lineWidth = 1 + r() * 5; x.setLineDash([4 + r() * 30, 2 + r() * 14]); x.beginPath(); x.moveTo(W * 0.05, yy); x.lineTo(W * 0.95, yy + (r() - 0.5) * 6); x.stroke(); }
    return radialFade(blurCanvas(c, 0.8), 0.55);
  },
  spatter() {
    const [c, x] = canvas(); const r = rng(3);
    for (let i = 0; i < 70; i++) { const a = r() * 7, d = Math.pow(r(), 0.7) * W * 0.45; const rad = 1 + Math.pow(r(), 3) * 16; x.fillStyle = '#fff'; x.beginPath(); x.arc(W / 2 + Math.cos(a) * d, W / 2 + Math.sin(a) * d, rad, 0, 7); x.fill(); }
    return c;
  },
  grunge() { const [c, x] = canvas(); x.fillStyle = '#fff'; x.fillRect(0, 0, W, W); noiseMask(c, 17, 64, 3.2, 4); return radialFade(c, 0.4); },
  chips() {
    const [c, x] = canvas(); const r = rng(77);
    for (let k = 0; k < 9; k++) {
      const cx = W * (0.25 + r() * 0.5), cy = W * (0.25 + r() * 0.5), rad = W * (0.06 + r() * 0.16); const n = 5 + Math.floor(r() * 5);
      x.fillStyle = '#fff'; x.beginPath();
      for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2 + r() * 0.5; const rr = rad * (0.5 + r() * 0.6); const px = cx + Math.cos(a) * rr, py = cy + Math.sin(a) * rr; i ? x.lineTo(px, py) : x.moveTo(px, py); }
      x.closePath(); x.fill();
    }
    return c;
  },
  scratch() {
    const [c, x] = canvas(); const r = rng(31); x.lineCap = 'round';
    for (let i = 0; i < 5; i++) { x.strokeStyle = `rgba(255,255,255,${0.6 + r() * 0.4})`; x.lineWidth = 1.5 + r() * 3; const yy = W * 0.4 + r() * W * 0.2; x.beginPath(); x.moveTo(W * 0.05 + r() * 30, yy); x.quadraticCurveTo(W / 2, yy + (r() - 0.5) * 30, W * 0.95 - r() * 30, yy + (r() - 0.5) * 20); x.stroke(); }
    return c;
  },
  cloud() { const [c, x] = canvas(); x.fillStyle = '#fff'; x.fillRect(0, 0, W, W); noiseMask(c, 23, 90, 1.6, 4); return radialFade(c, 0.05); },
  dots() {
    const [c, x] = canvas(); x.fillStyle = '#fff';
    for (let yy = 0; yy < W; yy += 16) for (let xx = (yy / 16) % 2 * 8; xx < W; xx += 16) { x.beginPath(); x.arc(xx + 4, yy + 4, 3.5, 0, 7); x.fill(); }
    const g = x; g.globalCompositeOperation = 'destination-in'; g.beginPath(); g.arc(W / 2, W / 2, W * 0.48, 0, 7); g.fill(); g.globalCompositeOperation = 'source-over';
    return c;
  },
  rust() { const [c, x] = canvas(); x.fillStyle = '#fff'; x.fillRect(0, 0, W, W); noiseMask(c, 41, 40, 5, 4); return radialFade(c, 0.3); },
  leaf() {
    const [c, x] = canvas(); x.fillStyle = '#fff'; x.beginPath(); x.ellipse(W / 2, W / 2, W * 0.46, W * 0.16, 0, 0, 7); x.fill();
    return blurCanvas(c, 2.5);
  },
};

// ---------- color stamps (RGBA): their own colors, alpha = shape ----------
function rgbaCanvas() { const c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d'); x.setTransform(K, 0, 0, K, 0, 0); return [c, x]; }
function jagged(x, cx, cy, r, n, rough, rr) { x.beginPath(); for (let i = 0; i <= n; i++) { const a = i / n * Math.PI * 2; const d = r * (1 - rough / 2 + rr() * rough); const px = cx + Math.cos(a) * d, py = cy + Math.sin(a) * d; i ? x.lineTo(px, py) : x.moveTo(px, py); } x.closePath(); }
const stampMakers = {
  bullet() {
    const [c, x] = rgbaCanvas(); const r = rng(61); const C = W / 2;
    let g = x.createRadialGradient(C, C, 20, C, C, 120); g.addColorStop(0, 'rgba(20,16,12,.55)'); g.addColorStop(1, 'rgba(20,16,12,0)'); x.fillStyle = g; x.fillRect(0, 0, W, W);
    x.fillStyle = '#b9b6ae'; jagged(x, C, C, 46, 28, 0.5, r); x.fill();
    x.strokeStyle = 'rgba(40,34,28,.85)'; x.lineWidth = 2;
    for (let i = 0; i < 7; i++) { const a = r() * 6.28; let px = C + Math.cos(a) * 30, py = C + Math.sin(a) * 30; x.beginPath(); x.moveTo(px, py); for (let k = 0; k < 4; k++) { px += Math.cos(a + (r() - 0.5)) * 14; py += Math.sin(a + (r() - 0.5)) * 14; x.lineTo(px, py); } x.stroke(); }
    g = x.createRadialGradient(C - 4, C - 4, 2, C, C, 28); g.addColorStop(0, '#050404'); g.addColorStop(0.7, '#1c1712'); g.addColorStop(1, '#4b4339'); x.fillStyle = g; jagged(x, C, C, 26, 20, 0.35, r); x.fill();
    return c;
  },
  rivet() {
    const [c, x] = rgbaCanvas(); const C = W / 2;
    x.fillStyle = 'rgba(0,0,0,.45)'; x.beginPath(); x.arc(C + 8, C + 10, 92, 0, 7); x.fill();
    const g = x.createRadialGradient(C - 34, C - 34, 6, C, C, 96); g.addColorStop(0, '#f4f4f0'); g.addColorStop(0.35, '#a4a7a8'); g.addColorStop(0.85, '#4b4f53'); g.addColorStop(1, '#2a2c2f');
    x.fillStyle = g; x.beginPath(); x.arc(C, C, 90, 0, 7); x.fill(); x.strokeStyle = '#1b1c1e'; x.lineWidth = 4; x.stroke();
    return c;
  },
  bolt() {
    const [c, x] = rgbaCanvas(); const C = W / 2;
    const hex = (r) => { x.beginPath(); for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2 + Math.PI / 6; i ? x.lineTo(C + Math.cos(a) * r, C + Math.sin(a) * r) : x.moveTo(C + Math.cos(a) * r, C + Math.sin(a) * r); } x.closePath(); };
    x.fillStyle = 'rgba(0,0,0,.5)'; x.save(); x.translate(8, 10); hex(100); x.fill(); x.restore();
    let g = x.createLinearGradient(C - 90, C - 90, C + 90, C + 90); g.addColorStop(0, '#e6e8ea'); g.addColorStop(0.5, '#868b90'); g.addColorStop(1, '#33363a'); x.fillStyle = g; hex(98); x.fill();
    g = x.createLinearGradient(C + 60, C + 60, C - 60, C - 60); g.addColorStop(0, '#c9ccd0'); g.addColorStop(1, '#5d6166'); x.fillStyle = g; hex(70); x.fill();
    x.strokeStyle = '#1d1f22'; x.lineWidth = 4; hex(98); x.stroke();
    return c;
  },
  weld() {
    const [c, x] = rgbaCanvas(); const C = W / 2;
    for (let i = 0; i < 9; i++) {
      const px = 30 + i * 24; const g = x.createRadialGradient(px - 6, C - 10, 2, px, C, 30);
      g.addColorStop(0, '#e9e4da'); g.addColorStop(0.5, '#8f877b'); g.addColorStop(1, '#3a332c'); x.fillStyle = g; x.beginPath(); x.ellipse(px, C, 26, 34, 0, 0, 7); x.fill();
      x.strokeStyle = 'rgba(30,25,20,.7)'; x.lineWidth = 2; x.beginPath(); x.ellipse(px + 8, C, 18, 30, 0, -1.2, 1.2); x.stroke();
    }
    return c;
  },
  crack() {
    const [c, x] = rgbaCanvas(); const r = rng(13); x.strokeStyle = '#120f0c'; x.lineCap = 'round';
    const branch = (px, py, a, len, w) => { if (len < 6 || w < 0.6) return; x.lineWidth = w; x.beginPath(); x.moveTo(px, py); const nx = px + Math.cos(a) * len, ny = py + Math.sin(a) * len; x.lineTo(nx, ny); x.stroke(); branch(nx, ny, a + (r() - 0.5) * 0.9, len * 0.8, w * 0.8); if (r() > 0.5) branch(nx, ny, a + (r() - 0.5) * 2, len * 0.6, w * 0.6); };
    for (let i = 0; i < 5; i++) branch(W / 2, W / 2, r() * 6.28, 26, 5);
    return c;
  },
  blood() {
    const [c, x] = rgbaCanvas(); const r = rng(29); const C = W / 2;
    x.fillStyle = '#6e0c0c'; jagged(x, C, C, 54, 30, 0.6, r); x.fill();
    for (let i = 0; i < 40; i++) { const a = r() * 6.28, d = 50 + Math.pow(r(), 1.5) * 70; x.fillStyle = r() > 0.5 ? '#7c1010' : '#5a0909'; x.beginPath(); x.arc(C + Math.cos(a) * d, C + Math.sin(a) * d, 2 + r() * 8, 0, 7); x.fill(); }
    const g = x.createRadialGradient(C - 14, C - 14, 2, C, C, 50); g.addColorStop(0, 'rgba(170,40,40,.6)'); g.addColorStop(1, 'rgba(170,40,40,0)'); x.fillStyle = g; x.fillRect(0, 0, W, W);
    return c;
  },
  // rope segment: twisted strands with a pitch of W/4, so dabs spaced 0.25 line up into a continuous rope
  rope() {
    const [c, x] = rgbaCanvas(); const r = rng(71); const C = W / 2; const H = 46; const P = W / 4;
    x.save(); x.beginPath(); x.rect(0, C - H, W, H * 2); x.clip();
    x.fillStyle = '#4a3a24'; x.fillRect(0, C - H, W, H * 2);
    const ang = Math.atan2(-2 * H, P * 0.9);
    for (let i = -2; i <= 6; i++) {
      const cx = i * P + P / 2;
      x.save(); x.translate(cx, C); x.rotate(ang);
      const L = Math.hypot(2 * H, P * 0.9) * 0.62, T = P * 0.36;
      const g = x.createLinearGradient(0, -T, 0, T); g.addColorStop(0, '#e2c995'); g.addColorStop(0.35, '#c4a46c'); g.addColorStop(0.8, '#7d6340'); g.addColorStop(1, '#4b3a23');
      x.fillStyle = g; x.beginPath(); x.ellipse(0, 0, L, T, 0, 0, 7); x.fill();
      x.strokeStyle = 'rgba(40,28,14,.75)'; x.lineWidth = 3; x.stroke();
      x.lineWidth = 1.1;
      for (let k = 0; k < 14; k++) { const yy = (r() - 0.5) * T * 1.6, x0 = (r() - 0.5) * L * 1.2; x.strokeStyle = r() > 0.5 ? 'rgba(250,232,190,.45)' : 'rgba(70,50,25,.45)'; x.beginPath(); x.moveTo(x0, yy); x.lineTo(x0 + 10 + r() * 18, yy + (r() - 0.5) * 2); x.stroke(); }
      x.restore();
    }
    // round body shading (light from the top)
    const v = x.createLinearGradient(0, C - H, 0, C + H); v.addColorStop(0, 'rgba(255,240,210,.18)'); v.addColorStop(0.45, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(20,12,4,.55)');
    x.fillStyle = v; x.fillRect(0, C - H, W, H * 2);
    x.restore();
    x.strokeStyle = 'rgba(30,20,10,.6)'; x.lineWidth = 2; x.beginPath(); x.moveTo(0, C - H + 1); x.lineTo(W, C - H + 1); x.moveTo(0, C + H - 1); x.lineTo(W, C + H - 1); x.stroke();
    return c;
  },
  scorch() {
    const [c, x] = rgbaCanvas(); const r = rng(47); const C = W / 2;
    for (let i = 0; i < 26; i++) { const a = r() * 6.28, d = r() * 50; const g = x.createRadialGradient(C + Math.cos(a) * d, C + Math.sin(a) * d, 0, C + Math.cos(a) * d, C + Math.sin(a) * d, 40 + r() * 40); g.addColorStop(0, 'rgba(10,8,6,.5)'); g.addColorStop(1, 'rgba(10,8,6,0)'); x.fillStyle = g; x.fillRect(0, 0, W, W); }
    return c;
  },
};
const rgbaCache = {};
export function brushColorCanvas(id) {
  if (rgbaCache[id]) return rgbaCache[id];
  if (stampMakers[id]) rgbaCache[id] = stampMakers[id]();
  return rgbaCache[id] || null;
}
// Register an RGBA canvas (text, Forge output, imported image) as a color stamp.
export function registerStamp(id, rgba) {
  const c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d');
  const sc = Math.min(S / rgba.width, S / rgba.height); const w = rgba.width * sc, hh = rgba.height * sc;
  x.drawImage(rgba, (S - w) / 2, (S - hh) / 2, w, hh);
  rgbaCache[id] = c; delete cache[id]; return c;
}
// Forge stamp: color (RGBA) + mask/height canvas (r = mask, g = height) for relief lighting.
export function registerForgeStamp(id, rgba, mh) {
  registerStamp(id, rgba);
  const c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, S, S); x.drawImage(mh, 0, 0, S, S);
  cache[id] = c; return c;
}
function alphaFromRGBA(rgba) {
  const c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d'); x.drawImage(rgba, 0, 0);
  const d = x.getImageData(0, 0, S, S); for (let i = 0; i < d.data.length; i += 4) { const a = d.data[i + 3]; d.data[i] = d.data[i + 1] = d.data[i + 2] = a; d.data[i + 3] = 255; }
  x.putImageData(d, 0, 0); return c;
}

// Presets: alpha + default dynamics. `round` uses the analytic round tip with hardness.
export const BRUSH_PRESETS = [
  { id: 'round-hard', name: 'Redondo duro', alpha: 'round', hardness: 0.85, spacing: 0.08 },
  { id: 'round-soft', name: 'Redondo suave', alpha: 'round', hardness: 0.0, spacing: 0.08, flow: 0.5 },
  { id: 'flat', name: 'Chato handpaint', alpha: 'flat', spacing: 0.06, angleMode: 1, roundness: 1, pressureFlow: true },
  { id: 'leaf', name: 'Pincel folha', alpha: 'leaf', spacing: 0.06, angleMode: 1, pressureFlow: true },
  { id: 'bristle', name: 'Cerdas', alpha: 'bristle', spacing: 0.1, angleMode: 1, flow: 0.7 },
  { id: 'chalk', name: 'Giz', alpha: 'chalk', spacing: 0.12, angleJitter: 1, flow: 0.8 },
  { id: 'dry', name: 'Pincel seco', alpha: 'dry', spacing: 0.08, angleMode: 1, flow: 0.6 },
  { id: 'square', name: 'Pixel', alpha: 'square', spacing: 0.25, hardness: 1, pixel: true },
  { id: 'spatter', name: 'Respingo', alpha: 'spatter', spacing: 0.6, angleJitter: 1, sizeJitter: 0.5, scatter: 0.6 },
  { id: 'grunge', name: 'Grunge', alpha: 'grunge', spacing: 0.3, angleJitter: 1, sizeJitter: 0.3, flow: 0.6 },
  { id: 'chips', name: 'Lascas', alpha: 'chips', spacing: 0.4, angleJitter: 1, sizeJitter: 0.5, scatter: 0.3 },
  { id: 'scratch', name: 'Arranhão', alpha: 'scratch', spacing: 0.15, angleMode: 1 },
  { id: 'rust', name: 'Mancha', alpha: 'rust', spacing: 0.35, angleJitter: 1, sizeJitter: 0.4, flow: 0.7 },
  { id: 'cloud', name: 'Nuvem', alpha: 'cloud', spacing: 0.2, angleJitter: 1, flow: 0.35 },
  { id: 'dots', name: 'Pontilhado', alpha: 'dots', spacing: 0.5, angleJitter: 0 },
  { id: 'bullet', name: 'Tiro', alpha: 'bullet', spacing: 2, angleJitter: 1, sizeJitter: 0.25, image: true, projection: 'surface' },
  { id: 'rivet', name: 'Rebite', alpha: 'rivet', spacing: 2.2, image: true, projection: 'surface' },
  { id: 'bolt', name: 'Parafuso', alpha: 'bolt', spacing: 2.2, angleJitter: 0.2, image: true, projection: 'surface' },
  { id: 'weld', name: 'Solda', alpha: 'weld', spacing: 0.35, angleMode: 1, image: true, projection: 'surface' },
  { id: 'rope', name: 'Corda (trilha)', alpha: 'rope', spacing: 0.25, angleMode: 1, image: true, projection: 'surface', hardness: 1 },
  { id: 'crack', name: 'Rachadura', alpha: 'crack', spacing: 1.5, angleJitter: 1, sizeJitter: 0.4, image: true, projection: 'surface' },
  { id: 'blood', name: 'Sangue', alpha: 'blood', spacing: 1.2, angleJitter: 1, sizeJitter: 0.5, scatter: 0.4, image: true },
  { id: 'scorch', name: 'Queimado', alpha: 'scorch', spacing: 0.5, angleJitter: 1, sizeJitter: 0.4, flow: 0.5, image: true },
];

const cache = {};
export function brushCanvas(alpha) {
  if (alpha === 'round') return null;
  if (!cache[alpha]) { const rgba = brushColorCanvas(alpha); cache[alpha] = rgba ? alphaFromRGBA(rgba) : makers[alpha] ? makers[alpha]() : makers.square(); }
  return cache[alpha];
}
export function registerCustomAlpha(id, img) {
  const [c, x] = canvas(); x.drawImage(img, 0, 0, W, W);
  const d = x.getImageData(0, 0, S, S); // luminance; if image has alpha use alpha * luminance
  for (let i = 0; i < d.data.length; i += 4) { const l = (d.data[i] * 0.3 + d.data[i + 1] * 0.59 + d.data[i + 2] * 0.11) * d.data[i + 3] / 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = l; d.data[i + 3] = 255; }
  x.putImageData(d, 0, 0); cache[id] = c; return c;
}

// Small preview stroke for the library grid.
export function brushPreview(preset, w = 92, h = 40) {
  const c = document.createElement('canvas'); c.width = w * 2; c.height = h * 2; const x = c.getContext('2d');
  const rgba = brushColorCanvas(preset.alpha);
  if (rgba) { for (let i = 0; i < 3; i++) { const sz = h * 1.5; x.drawImage(rgba, 20 + i * (w * 2 - 40 - sz) / 2, h - sz / 2, sz, sz); } return c; }
  const a = brushCanvas(preset.alpha);
  const steps = 26; const r = rng(4);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps; const px = 14 + t * (w * 2 - 28); const py = h + Math.sin(t * Math.PI * 2) * h * 0.4;
    const press = Math.sin(t * Math.PI) * 0.8 + 0.2; const sz = h * 0.9 * press;
    x.save(); x.translate(px, py);
    const ang = preset.angleMode === 1 ? Math.atan2(Math.cos(t * Math.PI * 2) * h * 0.4 * Math.PI * 2, w * 2) : (preset.angleJitter ? r() * 6.28 : 0);
    x.rotate(ang); x.globalAlpha = 0.85 * (preset.flow ?? 1);
    if (!a) { const g = x.createRadialGradient(0, 0, sz * 0.5 * (preset.hardness ?? 0.5), 0, 0, sz * 0.5); g.addColorStop(0, '#fff'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.beginPath(); x.arc(0, 0, sz * 0.5, 0, 7); x.fill(); }
    else { x.globalCompositeOperation = 'lighter'; x.globalAlpha *= 0.5; x.drawImage(a, -sz / 2, -sz / 2, sz, sz); }
    x.restore();
  }
  return c;
}
