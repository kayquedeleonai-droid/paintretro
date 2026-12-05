import * as THREE from 'three';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';

// Environment maps (equirectangular) for the "Reflexo HDR" generator.
// Built-ins are painted procedurally; users can load .hdr or panorama JPG/PNG.
const W = 1024, H = 512;
const cache = {};

function mk(draw) {
  const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
  draw(x); return c;
}
const vgrad = (x, stops, y0 = 0, y1 = H) => { const g = x.createLinearGradient(0, y0, 0, y1); stops.forEach(([o, c]) => g.addColorStop(o, c)); return g; };
function softRect(x, cx, cy, w, h, col, blur) { x.save(); x.filter = `blur(${blur}px)`; x.fillStyle = col; x.fillRect(cx - w / 2, cy - h / 2, w, h); x.restore(); }
function softDot(x, cx, cy, r, col) { const g = x.createRadialGradient(cx, cy, 0, cx, cy, r); g.addColorStop(0, col); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(cx - r, cy - r, r * 2, r * 2); }

export const ENV_PRESETS = {
  studio: { name: 'Estúdio', draw: (x) => {
    x.fillStyle = vgrad(x, [[0, '#3a3d44'], [0.48, '#1e2026'], [0.52, '#141518'], [1, '#2a2b2e']]); x.fillRect(0, 0, W, H);
    softRect(x, W * 0.5, H * 0.18, 300, 70, '#ffffff', 6); softRect(x, W * 0.15, H * 0.32, 90, 160, '#e8f0ff', 8); softRect(x, W * 0.82, H * 0.3, 110, 150, '#fff4e6', 8);
    softRect(x, W * 0.5, H * 0.78, W, 30, '#55585f', 20);
  } },
  sky: { name: 'Céu aberto', draw: (x) => {
    x.fillStyle = vgrad(x, [[0, '#2f6fb8'], [0.38, '#7fb2e6'], [0.5, '#e8eef2'], [0.51, '#8b7a5e'], [0.7, '#5d5240'], [1, '#3b3328']]); x.fillRect(0, 0, W, H);
    softDot(x, W * 0.3, H * 0.22, 70, 'rgba(255,250,230,1)'); softDot(x, W * 0.3, H * 0.22, 18, '#ffffff');
    for (let i = 0; i < 14; i++) softRect(x, Math.random() * W, H * (0.25 + Math.random() * 0.2), 80 + Math.random() * 140, 14 + Math.random() * 16, 'rgba(255,255,255,.55)', 10);
  } },
  desert: { name: 'Deserto', draw: (x) => {
    x.fillStyle = vgrad(x, [[0, '#4d7fb0'], [0.4, '#c9d6d8'], [0.5, '#f4e3c0'], [0.51, '#d7b47c'], [0.75, '#b88a52'], [1, '#7c5a35']]); x.fillRect(0, 0, W, H);
    softDot(x, W * 0.62, H * 0.15, 90, 'rgba(255,245,210,1)'); softDot(x, W * 0.62, H * 0.15, 20, '#ffffff');
  } },
  industrial: { name: 'Galpão industrial', draw: (x) => {
    x.fillStyle = vgrad(x, [[0, '#15171a'], [0.5, '#24262a'], [1, '#121213']]); x.fillRect(0, 0, W, H);
    for (let i = 0; i < 8; i++) softRect(x, (i + 0.5) * W / 8, H * 0.2, 70, 26, '#dfe8ef', 3);
    for (let i = 0; i < 4; i++) softRect(x, (i + 0.25) * W / 4, H * 0.42, 120, 60, '#9fb4c4', 6);
    for (let i = 0; i < 6; i++) softDot(x, (i + 0.5) * W / 6, H * 0.32, 26, 'rgba(255,170,80,.9)');
    softRect(x, W / 2, H * 0.8, W, 40, '#3a3631', 25);
  } },
  night: { name: 'Noite', draw: (x) => {
    x.fillStyle = vgrad(x, [[0, '#05070f'], [0.45, '#18233d'], [0.5, '#3a3f55'], [0.52, '#0d0e12'], [1, '#050506']]); x.fillRect(0, 0, W, H);
    softDot(x, W * 0.7, H * 0.2, 40, 'rgba(220,230,255,1)');
    for (let i = 0; i < 60; i++) softDot(x, Math.random() * W, H * (0.47 + Math.random() * 0.05), 3 + Math.random() * 5, Math.random() > 0.5 ? 'rgba(255,200,120,1)' : 'rgba(180,220,255,1)');
  } },
};

function prep(t) {
  t.mapping = THREE.EquirectangularReflectionMapping; t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.colorSpace = THREE.NoColorSpace;
  t.needsUpdate = true; return t;
}

export function envTexture(id) {
  if (!cache[id]) { const p = ENV_PRESETS[id] || ENV_PRESETS.studio; cache[id] = prep(new THREE.CanvasTexture(mk(p.draw))); }
  return cache[id];
}

// bytes: Uint8Array of a .hdr / .jpg / .png file
export async function envFromFile(name, bytes) {
  const ext = name.split('.').pop().toLowerCase();
  if (ext === 'hdr') {
    const loader = new RGBELoader(); loader.setDataType(THREE.HalfFloatType);
    const tex = loader.parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    const t = new THREE.DataTexture(tex.data, tex.width, tex.height, THREE.RGBAFormat, tex.type);
    t.flipY = true; return prep(t);
  }
  const img = await createImageBitmap(new Blob([bytes]), { imageOrientation: 'flipY' });
  const t = new THREE.Texture(img); t.flipY = false; return prep(t);
}
