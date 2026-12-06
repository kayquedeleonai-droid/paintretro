import * as THREE from 'three';
import { kvGet, kvSet, kvDel } from './storage.js';

// Texture library: seamless (tileable) textures and alpha decals, all generated procedurally in the browser
// (no downloads), plus the user's own imported textures (kept in IndexedDB).
const S = 512;

// ---------- periodic noise (wraps every `per` cells, so the result tiles) ----------
function hash2(x, y, s) { let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967295; }
function vnoise(x, y, per, s) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const w = (a) => ((a % per) + per) % per;
  const a = hash2(w(xi), w(yi), s), b = hash2(w(xi + 1), w(yi), s), c = hash2(w(xi), w(yi + 1), s), d = hash2(w(xi + 1), w(yi + 1), s);
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
// fbm over the 0..1 tile; base = cells across the tile
function fbm(u, v, base, oct, s) { let t = 0, amp = 0.5, f = base, n = 0; for (let i = 0; i < oct; i++) { t += vnoise(u * f, v * f, f, s + i * 17) * amp; n += amp; amp *= 0.5; f *= 2; } return t / n; }
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
const hex = (c) => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
const mixc = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const sstep = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

function canvas() { const c = document.createElement('canvas'); c.width = c.height = S; return [c, c.getContext('2d')]; }
// per-pixel painter: fn(u, v) -> [r,g,b] or [r,g,b,a] (0..255)
function pixels(fn) {
  const [c, x] = canvas(); const d = x.createImageData(S, S);
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const p = fn(i / S, j / S); const k = (j * S + i) * 4;
    d.data[k] = p[0]; d.data[k + 1] = p[1]; d.data[k + 2] = p[2]; d.data[k + 3] = p.length > 3 ? p[3] : 255;
  }
  x.putImageData(d, 0, 0); return [c, x];
}
// draw something that wraps around the tile borders
function wrapDraw(x, fn) { for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) { x.save(); x.translate(ox, oy); fn(); x.restore(); } }

// ---------- makers ----------
const T = {
  ropeTwist: () => pixels((u, v) => {
    const ph = (u + v) * 8; const s = ph - Math.floor(ph);
    const bul = Math.sin(Math.PI * clamp01((s - 0.08) / 0.84));
    const fib = fbm(u * 1 + v * 1, (u - v) * 3, 32, 2, 3) - 0.5;
    let c = mixc(hex('#6e5534'), hex('#dcc08a'), Math.pow(bul, 0.7));
    c = c.map((q) => q * (1 + fib * 0.35));
    if (s < 0.07 || s > 0.93) c = mixc(c, hex('#2e2115'), 0.8);
    return c;
  })[0],
  ropeBraid: () => pixels((u, v) => {
    const cx = Math.floor(u * 8), cy = Math.floor(v * 8); const odd = (cx + cy) & 1;
    const ph = (odd ? (u * 8 + v * 8) : (u * 8 - v * 8)) * 1.5; const s = ph - Math.floor(ph);
    const bul = Math.sin(Math.PI * s); const cell = Math.min(u * 8 - cx, 1 - (u * 8 - cx), v * 8 - cy, 1 - (v * 8 - cy));
    let c = mixc(hex('#5d4a33'), hex('#d1b98d'), Math.pow(bul, 0.8) * sstep(0, 0.15, cell));
    c = c.map((q) => q * (0.9 + fbm(u, v, 64, 1, 5) * 0.2));
    return c;
  })[0],
  grass: (light, dark, dry = 0) => () => {
    const [c, x] = pixels((u, v) => { const n = fbm(u, v, 6, 4, 11); return mixc(hex(dark), hex(light), n * 0.6).map((q) => q * 0.75); });
    const r = rng(42 + dry * 7);
    for (let i = 0; i < 5200; i++) {
      const px = r() * S, py = r() * S, len = 8 + r() * 22, ang = -Math.PI / 2 + (r() - 0.5) * 0.9, w = 1 + r() * 2;
      const t = r(); const col = mixc(hex(dark), hex(light), 0.3 + t * 0.7);
      wrapDraw(x, () => { x.strokeStyle = `rgb(${col.map(Math.round)})`; x.lineWidth = w; x.lineCap = 'round'; x.beginPath(); x.moveTo(px, py); x.quadraticCurveTo(px + Math.cos(ang) * len * 0.5 + (r() - 0.5) * 6, py + Math.sin(ang) * len * 0.5, px + Math.cos(ang) * len, py + Math.sin(ang) * len); x.stroke(); });
    }
    return c;
  },
  dirtGrass: () => {
    const [c, x] = pixels((u, v) => { const n = fbm(u, v, 8, 5, 21); return mixc(hex('#3b2c1e'), hex('#7a6247'), n); });
    const r = rng(9); const m = (u, v) => fbm(u, v, 4, 3, 33);
    for (let i = 0; i < 4200; i++) {
      const px = r() * S, py = r() * S; if (m(px / S, py / S) < 0.5) continue;
      const len = 6 + r() * 16, ang = -Math.PI / 2 + (r() - 0.5) * 1.1; const col = mixc(hex('#2f4a1c'), hex('#7d9a3c'), r());
      wrapDraw(x, () => { x.strokeStyle = `rgb(${col.map(Math.round)})`; x.lineWidth = 1.5; x.beginPath(); x.moveTo(px, py); x.lineTo(px + Math.cos(ang) * len, py + Math.sin(ang) * len); x.stroke(); });
    }
    return c;
  },
  diamondPlate: () => {
    const [c, x] = pixels((u, v) => { const n = fbm(u, v, 8, 4, 2); return mixc(hex('#4f555b'), hex('#8c949b'), n); });
    const P = 64;
    for (let j = 0; j < S / P; j++) for (let i = 0; i < S / P; i++) {
      const cx = i * P + P / 2, cy = j * P + P / 2; const rot = (i + j) % 2 ? Math.PI / 4 : -Math.PI / 4;
      x.save(); x.translate(cx, cy); x.rotate(rot);
      x.fillStyle = 'rgba(20,22,25,.5)'; x.beginPath(); x.ellipse(2, 2, 22, 6, 0, 0, 7); x.fill();
      const g = x.createLinearGradient(0, -6, 0, 6); g.addColorStop(0, '#d9dfe4'); g.addColorStop(0.5, '#9aa2a9'); g.addColorStop(1, '#3d4247');
      x.fillStyle = g; x.beginPath(); x.ellipse(0, 0, 22, 5.5, 0, 0, 7); x.fill(); x.restore();
    }
    return c;
  },
  rivetPanel: () => {
    const [c, x] = pixels((u, v) => { const n = fbm(u, v, 5, 5, 4); const st = fbm(u, v * 0.3, 12, 3, 8); return mixc(hex('#5a6168'), hex('#8e979f'), n * 0.8 + st * 0.2); });
    x.strokeStyle = 'rgba(15,17,20,.85)'; x.lineWidth = 3;
    for (const p of [0, 256]) { x.beginPath(); x.moveTo(p + 1, 0); x.lineTo(p + 1, S); x.moveTo(0, p + 1); x.lineTo(S, p + 1); x.stroke(); }
    x.strokeStyle = 'rgba(220,226,232,.35)'; x.lineWidth = 1;
    for (const p of [0, 256]) { x.beginPath(); x.moveTo(p + 4, 0); x.lineTo(p + 4, S); x.moveTo(0, p + 4); x.lineTo(S, p + 4); x.stroke(); }
    const rivet = (px, py) => { const g = x.createRadialGradient(px - 2, py - 2, 0, px, py, 6); g.addColorStop(0, '#e8edf1'); g.addColorStop(0.6, '#8a939b'); g.addColorStop(1, '#2a2e32'); x.fillStyle = 'rgba(0,0,0,.45)'; x.beginPath(); x.arc(px + 1.5, py + 1.5, 6.5, 0, 7); x.fill(); x.fillStyle = g; x.beginPath(); x.arc(px, py, 6, 0, 7); x.fill(); };
    for (const p of [0, 256]) for (let t = 16; t < S; t += 32) { rivet(p + 16, t); rivet(t, p + 16); }
    return c;
  },
  scratchedMetal: () => {
    const [c, x] = pixels((u, v) => { const b = fbm(u * 0.2, v * 8, 24, 3, 6); const n = fbm(u, v, 4, 4, 7); return mixc(hex('#6b737a'), hex('#a8b0b7'), n * 0.6 + b * 0.4); });
    const r = rng(77);
    for (let i = 0; i < 260; i++) {
      const px = r() * S, py = r() * S, len = 10 + r() * 70, a = r() * Math.PI; const light = r() > 0.4;
      wrapDraw(x, () => { x.strokeStyle = light ? 'rgba(235,240,245,.55)' : 'rgba(25,28,32,.45)'; x.lineWidth = 0.6 + r() * 1.2; x.beginPath(); x.moveTo(px, py); x.lineTo(px + Math.cos(a) * len, py + Math.sin(a) * len); x.stroke(); });
    }
    return c;
  },
  rustMetal: () => pixels((u, v) => {
    const base = fbm(u, v, 6, 4, 12); const r = fbm(u, v, 4, 6, 13); const pit = fbm(u, v, 48, 2, 14);
    let c = mixc(hex('#555b60'), hex('#8a9095'), base);
    const m = sstep(0.42, 0.62, r); const rc = mixc(hex('#4a2312'), hex('#b5582a'), fbm(u, v, 16, 3, 15));
    c = mixc(c, rc, m); if (pit > 0.72) c = mixc(c, hex('#2a140a'), 0.6 * m);
    return c;
  })[0],
  grate: () => {
    const [c, x] = canvas(); x.clearRect(0, 0, S, S); const P = 64, W = 12;
    for (let k = 0; k < S; k += P) {
      const g1 = x.createLinearGradient(k, 0, k + W, 0); g1.addColorStop(0, '#2c3136'); g1.addColorStop(0.4, '#a9b1b8'); g1.addColorStop(1, '#3a3f44');
      x.fillStyle = g1; x.fillRect(k, 0, W, S);
      const g2 = x.createLinearGradient(0, k, 0, k + W); g2.addColorStop(0, '#2c3136'); g2.addColorStop(0.4, '#bcc4ca'); g2.addColorStop(1, '#3a3f44');
      x.fillStyle = g2; x.fillRect(0, k, S, W);
    }
    return c;
  },
  bricks: (mortar = '#8d8377', b1 = '#7a3a24', b2 = '#a4573a', bw = 128, bh = 64) => () => pixels((u, v) => {
    const X = u * S, Y = v * S; const row = Math.floor(Y / bh); const off = (row % 2) * bw / 2;
    const col = Math.floor((X + off) / bw); const lx = ((X + off) % bw), ly = Y % bh;
    const edge = Math.min(lx, bw - lx, ly, bh - ly);
    const id = hash2(((col % (S / bw)) + S / bw) % (S / bw), row, 5);
    const n = fbm(u, v, 16, 3, 3); const chip = fbm(u, v, 32, 2, 9);
    let c = mixc(hex(b1), hex(b2), id * 0.7 + n * 0.3);
    c = c.map((q) => q * (0.9 + 0.2 * fbm(u, v, 64, 2, 1)));
    const mw = 5 + chip * 4;
    if (edge < mw) c = mixc(hex(mortar), hex(mortar).map((q) => q * 0.7), fbm(u, v, 40, 2, 4));
    else if (edge < mw + 3) c = c.map((q) => q * 0.75);
    return c;
  })[0],
  plaster: () => pixels((u, v) => {
    const n = fbm(u, v, 6, 5, 40); const peel = fbm(u, v, 3, 5, 41);
    let c = mixc(hex('#b9b1a3'), hex('#ddd6c8'), n);
    const X = u * S, Y = v * S; const row = Math.floor(Y / 48); const off = (row % 2) * 48;
    const lx = (X + off) % 96, ly = Y % 48; const e = Math.min(lx, 96 - lx, ly, 48 - ly);
    const brick = e < 4 ? hex('#7d7468') : mixc(hex('#7a3a24'), hex('#a4573a'), hash2(Math.floor((X + off) / 96) % (S / 96), row, 2));
    const m = sstep(0.6, 0.64, peel);
    c = mixc(c, brick, m); if (peel > 0.585 && peel < 0.6) c = c.map((q) => q * 0.6);
    return c;
  })[0],
  concrete: (cracks = false) => () => {
    const [c, x] = pixels((u, v) => {
      const n = fbm(u, v, 5, 5, 50); const st = fbm(u, v, 3, 3, 51); const pore = fbm(u, v, 96, 1, 52);
      let col = mixc(hex('#7b7d7c'), hex('#b2b2ad'), n * 0.8 + 0.2 * fbm(u, v, 40, 2, 53));
      col = col.map((q) => q * (0.85 + st * 0.25)); if (pore > 0.82) col = col.map((q) => q * 0.55);
      return col;
    });
    if (cracks) {
      const r = rng(5);
      for (let k = 0; k < 7; k++) {
        let px = r() * S, py = r() * S, a = r() * 6.28; const n = 40 + r() * 60;
        x.strokeStyle = 'rgba(30,30,30,.85)';
        for (let i = 0; i < n; i++) { const nx = px + Math.cos(a) * 6, ny = py + Math.sin(a) * 6; const lw = 2.2 * (1 - i / n) + 0.4; wrapDraw(x, () => { x.lineWidth = lw; x.beginPath(); x.moveTo(px, py); x.lineTo(nx, ny); x.stroke(); }); px = nx; py = ny; a += (r() - 0.5) * 0.9; }
      }
    }
    return c;
  },
  asphalt: () => pixels((u, v) => {
    const n = fbm(u, v, 8, 4, 60); const g = hash2(Math.floor(u * S), Math.floor(v * S), 61);
    let c = mixc(hex('#262729'), hex('#3d3e40'), n); if (g > 0.93) c = mixc(c, hex('#8a8a86'), 0.7); else if (g < 0.05) c = c.map((q) => q * 0.6);
    return c;
  })[0],
  planks: () => pixels((u, v) => {
    const pw = 1 / 5; const pl = Math.floor(u / pw); const lu = (u % pw) / pw;
    const off = hash2(pl, 1, 70); const lv = (v + off) % 1; const seg = Math.floor(((v + off) % 1) * 2);
    const ring = fbm(u * 0.5, v * 0.1, 8, 3, 71 + pl);
    const g = Math.sin((lu * 3 + ring * 4 + hash2(pl, seg, 72) * 10) * 6.28) * 0.5 + 0.5;
    let c = mixc(hex('#4d301a'), hex('#9a6a3e'), g * 0.6 + hash2(pl, seg, 73) * 0.4);
    c = c.map((q) => q * (0.85 + 0.3 * fbm(u * 6, v * 0.5, 16, 2, 74)));
    const gap = Math.min(lu, 1 - lu) * pw * S; const joint = Math.abs(((lv * 2) % 1) - 0) * S / 2;
    if (gap < 3 || joint < 2) c = c.map((q) => q * 0.35);
    return c;
  })[0],
};

// ---------- decals with alpha ----------
function erode(x, amt = 0.35, scale = 10, seed = 1) {
  const d = x.getImageData(0, 0, S, S);
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const k = (j * S + i) * 4; const n = fbm(i / S, j / S, scale, 4, seed); d.data[k + 3] *= sstep(amt - 0.1, amt + 0.1, n); }
  x.putImageData(d, 0, 0);
}
const D = {
  hazard: () => {
    const [c, x] = canvas(); x.save(); x.beginPath(); x.rect(40, 176, 432, 160); x.clip();
    for (let k = -200; k < 700; k += 64) { x.fillStyle = (k / 64) % 2 ? '#e8b923' : '#1d1b19'; x.beginPath(); x.moveTo(k, 176); x.lineTo(k + 32, 176); x.lineTo(k - 128, 336); x.lineTo(k - 160, 336); x.fill(); }
    x.restore(); erode(x, 0.33, 9, 2); return c;
  },
  arrow: () => {
    const [c, x] = canvas(); x.fillStyle = '#e9e4d6';
    x.beginPath(); x.moveTo(80, 216); x.lineTo(300, 216); x.lineTo(300, 140); x.lineTo(440, 256); x.lineTo(300, 372); x.lineTo(300, 296); x.lineTo(80, 296); x.closePath(); x.fill();
    x.globalCompositeOperation = 'destination-out'; x.fillRect(170, 200, 14, 120); x.globalCompositeOperation = 'source-over';
    erode(x, 0.3, 14, 3); return c;
  },
  number: (txt) => () => {
    const [c, x] = canvas(); x.fillStyle = '#ece7da'; x.font = 'bold 300px Inter, Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(txt, 256, 270);
    x.globalCompositeOperation = 'destination-out'; x.fillRect(0, 250, S, 12); x.fillRect(186, 0, 10, S); x.fillRect(318, 0, 10, S); x.globalCompositeOperation = 'source-over';
    erode(x, 0.3, 12, 4); return c;
  },
  oil: () => pixels((u, v) => { const d = Math.hypot(u - 0.5, v - 0.5); const n = fbm(u, v, 6, 4, 80); const m = sstep(0.42, 0.36, d + (n - 0.5) * 0.25); const ring = Math.sin(d * 60 + n * 8) * 0.5 + 0.5; return [...mixc(hex('#0d0b0a'), hex('#2a2620'), ring * 0.4), m * 220]; })[0],
  rustDrip: () => pixels((u, v) => {
    const cx = Math.abs(u - 0.5); const streak = fbm(u * 1, 0, 24, 3, 90); const len = 0.25 + streak * 0.7;
    const w = 0.08 + fbm(u, v, 8, 2, 91) * 0.08; const m = sstep(w, w * 0.4, cx) * sstep(len + 0.08, len - 0.1, v) * sstep(0.02, 0.1, v);
    return [...mixc(hex('#5a2a12'), hex('#b25a2a'), fbm(u, v, 20, 3, 92)), clamp01(m * (0.6 + streak * 0.6)) * 255];
  })[0],
  splat: () => {
    const [c, x] = canvas(); const r = rng(12); x.fillStyle = '#c23a2a';
    x.beginPath(); x.arc(256, 256, 90, 0, 7); x.fill();
    for (let i = 0; i < 40; i++) { const a = r() * 6.28, d = 80 + r() * 150, rr = 4 + r() * 20; x.beginPath(); x.arc(256 + Math.cos(a) * d, 256 + Math.sin(a) * d, rr, 0, 7); x.fill(); x.lineWidth = rr * 0.6; x.strokeStyle = '#c23a2a'; x.beginPath(); x.moveTo(256, 256); x.lineTo(256 + Math.cos(a) * d * 0.9, 256 + Math.sin(a) * d * 0.9); x.stroke(); }
    return c;
  },
  floorDirt: () => pixels((u, v) => { const d = Math.hypot(u - 0.5, v - 0.5); const n = fbm(u, v, 5, 5, 95); return [...mixc(hex('#2b2116'), hex('#5a4630'), n), clamp01(sstep(0.48, 0.2, d) * (n * 1.4 - 0.2)) * 230]; })[0],
  bulletMetal: () => {
    const [c, x] = canvas(); const r = rng(3); x.translate(256, 256); x.scale(1.9, 1.9); x.translate(-256, -256);
    let g = x.createRadialGradient(256, 256, 20, 256, 256, 110); g.addColorStop(0, 'rgba(30,26,22,.9)'); g.addColorStop(1, 'rgba(30,26,22,0)'); x.fillStyle = g; x.fillRect(0, 0, S, S);
    for (let i = 0; i < 14; i++) { const a = i / 14 * 6.28 + r() * 0.3; x.fillStyle = i % 2 ? '#d7dde2' : '#555c63'; x.beginPath(); x.moveTo(256, 256); x.arc(256, 256, 44 + r() * 14, a, a + 0.42); x.fill(); }
    g = x.createRadialGradient(250, 250, 2, 256, 256, 30); g.addColorStop(0, '#000'); g.addColorStop(0.8, '#141210'); g.addColorStop(1, '#3a3632'); x.fillStyle = g; x.beginPath(); x.arc(256, 256, 30, 0, 7); x.fill();
    x.strokeStyle = 'rgba(230,235,240,.6)'; for (let i = 0; i < 20; i++) { const a = r() * 6.28, d0 = 60 + r() * 10, d1 = d0 + 20 + r() * 50; x.lineWidth = 1 + r(); x.beginPath(); x.moveTo(256 + Math.cos(a) * d0, 256 + Math.sin(a) * d0); x.lineTo(256 + Math.cos(a) * d1, 256 + Math.sin(a) * d1); x.stroke(); }
    return c;
  },
  bulletWall: () => {
    const [c, x] = canvas(); const r = rng(8); x.translate(256, 256); x.scale(1.7, 1.7); x.translate(-256, -256);
    for (let i = 0; i < 60; i++) { const a = r() * 6.28, d = r() * 120; x.fillStyle = `rgba(${r() > 0.5 ? '200,195,185' : '70,64,58'},${0.25 + r() * 0.4})`; x.beginPath(); x.arc(256 + Math.cos(a) * d, 256 + Math.sin(a) * d, 2 + r() * 8, 0, 7); x.fill(); }
    x.fillStyle = '#5c544b'; x.beginPath(); for (let i = 0; i <= 18; i++) { const a = i / 18 * 6.28, d = 52 + r() * 26; i ? x.lineTo(256 + Math.cos(a) * d, 256 + Math.sin(a) * d) : x.moveTo(256 + Math.cos(a) * d, 256 + Math.sin(a) * d); } x.fill();
    const g = x.createRadialGradient(250, 250, 4, 256, 256, 40); g.addColorStop(0, '#050403'); g.addColorStop(1, '#2d2722'); x.fillStyle = g; x.beginPath(); x.arc(256, 256, 34, 0, 7); x.fill();
    return c;
  },
  bulletBurst: () => {
    const [c, x] = canvas(); const one = D.bulletWall(); const r = rng(4);
    for (let i = 0; i < 7; i++) { const s = 60 + r() * 50; x.drawImage(one, 60 + r() * 280 - s / 2 + 60, 60 + r() * 280 - s / 2 + 60, s, s); }
    return c;
  },
  scorch: () => pixels((u, v) => { const d = Math.hypot(u - 0.5, v - 0.5); const n = fbm(u, v, 6, 5, 99); const a = sstep(0.5, 0.05, d + (n - 0.5) * 0.3); return [...mixc(hex('#090706'), hex('#3a2a1c'), sstep(0.1, 0.45, d)), a * 245]; })[0],
  crack: () => {
    const [c, x] = canvas(); const r = rng(21); x.strokeStyle = '#141210';
    for (let k = 0; k < 9; k++) { let px = 256, py = 256, a = k / 9 * 6.28 + r() * 0.5; for (let i = 0; i < 30; i++) { const nx = px + Math.cos(a) * 8, ny = py + Math.sin(a) * 8; x.lineWidth = 4 * (1 - i / 30) + 0.5; x.beginPath(); x.moveTo(px, py); x.lineTo(nx, ny); x.stroke(); px = nx; py = ny; a += (r() - 0.5) * 0.7; if (r() < 0.08) { let bx = px, by = py, ba = a + (r() - 0.5) * 1.6; for (let j = 0; j < 8; j++) { const qx = bx + Math.cos(ba) * 6, qy = by + Math.sin(ba) * 6; x.lineWidth = 1; x.beginPath(); x.moveTo(bx, by); x.lineTo(qx, qy); x.stroke(); bx = qx; by = qy; ba += (r() - 0.5) * 0.8; } } } }
    return c;
  },
};

export const TEXLIB = [
  { id: 'rope-twist', cat: 'Corda', name: 'Corda torcida', kind: 'tile', make: T.ropeTwist },
  { id: 'rope-braid', cat: 'Corda', name: 'Corda trançada', kind: 'tile', make: T.ropeBraid },
  { id: 'grass', cat: 'Grama', name: 'Grama', kind: 'tile', make: T.grass('#8bb04a', '#2f4d1c') },
  { id: 'grass-dry', cat: 'Grama', name: 'Grama seca', kind: 'tile', make: T.grass('#c8b468', '#6a5a2c', 1) },
  { id: 'dirt-grass', cat: 'Grama', name: 'Terra com grama', kind: 'tile', make: T.dirtGrass },
  { id: 'diamond', cat: 'Metal', name: 'Chapa xadrez', kind: 'tile', make: T.diamondPlate },
  { id: 'rivet-panel', cat: 'Metal', name: 'Painel com rebites', kind: 'tile', make: T.rivetPanel },
  { id: 'scratched', cat: 'Metal', name: 'Metal riscado', kind: 'tile', make: T.scratchedMetal },
  { id: 'rust-metal', cat: 'Metal', name: 'Metal enferrujado', kind: 'tile', make: T.rustMetal },
  { id: 'grate', cat: 'Metal', name: 'Grade (com alpha)', kind: 'tile', make: T.grate },
  { id: 'bricks', cat: 'Parede', name: 'Tijolo', kind: 'tile', make: T.bricks() },
  { id: 'blocks', cat: 'Parede', name: 'Blocos de concreto', kind: 'tile', make: T.bricks('#55524c', '#8a8780', '#a9a69e', 256, 128) },
  { id: 'plaster', cat: 'Parede', name: 'Reboco descascado', kind: 'tile', make: T.plaster },
  { id: 'concrete', cat: 'Concreto', name: 'Concreto', kind: 'tile', make: T.concrete(false) },
  { id: 'concrete-crack', cat: 'Concreto', name: 'Concreto rachado', kind: 'tile', make: T.concrete(true) },
  { id: 'asphalt', cat: 'Concreto', name: 'Asfalto', kind: 'tile', make: T.asphalt },
  { id: 'planks', cat: 'Madeira', name: 'Tábuas', kind: 'tile', make: T.planks },
  { id: 'hazard', cat: 'Decalques', name: 'Faixa de perigo', kind: 'decal', make: D.hazard },
  { id: 'arrow', cat: 'Decalques', name: 'Seta (stencil)', kind: 'decal', make: D.arrow },
  { id: 'num-01', cat: 'Decalques', name: 'Número 01', kind: 'decal', make: D.number('01') },
  { id: 'num-07', cat: 'Decalques', name: 'Número 07', kind: 'decal', make: D.number('07') },
  { id: 'oil', cat: 'Decalques', name: 'Mancha de óleo', kind: 'decal', make: D.oil },
  { id: 'rust-drip', cat: 'Decalques', name: 'Escorrido de ferrugem', kind: 'decal', make: D.rustDrip },
  { id: 'splat', cat: 'Decalques', name: 'Respingo de tinta', kind: 'decal', make: D.splat },
  { id: 'floor-dirt', cat: 'Decalques', name: 'Sujeira de chão', kind: 'decal', make: D.floorDirt },
  { id: 'bullet-metal', cat: 'Tiros', name: 'Furo de bala (metal)', kind: 'decal', make: D.bulletMetal },
  { id: 'bullet-wall', cat: 'Tiros', name: 'Furo de bala (parede)', kind: 'decal', make: D.bulletWall },
  { id: 'bullet-burst', cat: 'Tiros', name: 'Rajada de tiros', kind: 'decal', make: D.bulletBurst },
  { id: 'scorch', cat: 'Tiros', name: 'Queimado de explosão', kind: 'decal', make: D.scorch },
  { id: 'crack', cat: 'Tiros', name: 'Rachadura', kind: 'decal', make: D.crack },
];
export const TEX_CATS = ['Corda', 'Grama', 'Metal', 'Parede', 'Concreto', 'Madeira', 'Decalques', 'Tiros'];

const canvases = new Map();
export function libCanvas(id) {
  if (canvases.has(id)) return canvases.get(id);
  const it = TEXLIB.find((t) => t.id === id); if (!it) return null;
  const c = it.make(); canvases.set(id, c); return c;
}

// ---------- the user's own textures ----------
export async function userTextures() { try { return (await kvGet('usertex:list')) || []; } catch { return []; } }
export async function addUserTexture(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const id = 'u' + Date.now(); const list = await userTextures();
  list.push({ id, name: file.name.replace(/\.[^.]+$/, ''), type: file.type || 'image/png' });
  await kvSet('usertex:' + id, { bytes, type: file.type || 'image/png' }); await kvSet('usertex:list', list);
  return id;
}
export async function deleteUserTexture(id) { const list = (await userTextures()).filter((t) => t.id !== id); await kvSet('usertex:list', list); await kvDel('usertex:' + id); canvases.delete('user:' + id); }
export async function userTexBytes(id) { return kvGet('usertex:' + id); }
export async function putUserTexBytes(id, rec, name) { await kvSet('usertex:' + id, rec); const list = await userTextures(); if (!list.some((t) => t.id === id)) { list.push({ id, name: name || id, type: rec.type }); await kvSet('usertex:list', list); } }
export async function userCanvas(id) {
  if (canvases.has('user:' + id)) return canvases.get('user:' + id);
  const rec = await userTexBytes(id); if (!rec) return null;
  const img = new Image(); img.src = URL.createObjectURL(new Blob([rec.bytes], { type: rec.type })); await img.decode();
  const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; c.getContext('2d').drawImage(img, 0, 0);
  canvases.set('user:' + id, c); return c;
}

// ---------- GPU textures for the projection generator ----------
const texCache = new Map(); let onLoaded = null;
export function setTexLoaded(fn) { onLoaded = fn; }
const blank = (() => { const t = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); t.needsUpdate = true; return t; })();
function mkTex(c) { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.NoColorSpace; t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.needsUpdate = true; return t; }
// ref: 'lib:<id>' or 'user:<id>'
export function imageTexture(ref) {
  if (!ref) return blank;
  if (texCache.has(ref)) return texCache.get(ref) || blank;
  if (ref.startsWith('lib:')) { const c = libCanvas(ref.slice(4)); const t = c ? mkTex(c) : null; texCache.set(ref, t); return t || blank; }
  if (ref.startsWith('user:')) {
    texCache.set(ref, null);
    userCanvas(ref.slice(5)).then((c) => { if (c) { texCache.set(ref, mkTex(c)); onLoaded?.(ref); } });
    return blank;
  }
  return blank;
}
export async function refCanvas(ref) { return ref?.startsWith('lib:') ? libCanvas(ref.slice(4)) : ref?.startsWith('user:') ? userCanvas(ref.slice(5)) : null; }
