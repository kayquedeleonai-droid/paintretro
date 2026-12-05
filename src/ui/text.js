import { h, icon, slider, select, toggle, popover } from './dom.js';
import { miniPicker } from './color.js';

export const FONTS = [
  ['Black Ops One (militar)', 'Black Ops One'], ['Stardos Stencil', 'Stardos Stencil'], ['Allerta Stencil', 'Allerta Stencil'],
  ['Russo One', 'Russo One'], ['Bebas Neue', 'Bebas Neue'], ['Oswald', 'Oswald'], ['Rubik Mono One', 'Rubik Mono One'],
  ['Special Elite (máquina)', 'Special Elite'], ['Press Start 2P (pixel)', 'Press Start 2P'], ['VT323 (terminal)', 'VT323'],
  ['Impact', 'Impact'], ['Arial Black', 'Arial Black'],
];

export const TEXT_DEFAULTS = {
  text: 'AMMO 7.62', font: 'Black Ops One', color: '#1f1d18', color2: '#3a3528', spacing: 0.05, lineH: 1.1, align: 'center',
  colorVar: 0.25, rotVar: 0.15, baseVar: 0.15, sizeVar: 0.08, outline: 0, outlineColor: '#1a1612', shadow: 0, shadowColor: '#000000',
  wear: 0.18, wearScale: 1, rough: 0.35, bridges: 0, drips: 0, spray: 0.15, seed: 3,
};

function rng(seed) { let s = (seed * 2654435761) >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
function noise2(seed) {
  const r = rng(seed + 11); const N = 64; const g = Array.from({ length: N * N }, r);
  const v = (x, y) => { const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy; const at = (a, b) => g[((b % N + N) % N) * N + ((a % N + N) % N)]; const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy); const a = at(ix, iy), b = at(ix + 1, iy), c = at(ix, iy + 1), d = at(ix + 1, iy + 1); return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy; };
  return (x, y) => (v(x, y) * 0.55 + v(x * 2.1, y * 2.1) * 0.3 + v(x * 4.3, y * 4.3) * 0.15);
}
const hexRGB = (hex) => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };

export async function renderText(o) {
  o = { ...TEXT_DEFAULTS, ...o };
  const FS = 180;
  try { await document.fonts.load(`${FS}px "${o.font}"`); } catch { /* system font */ }
  const lines = (o.text || ' ').split('\n');
  const mc = document.createElement('canvas').getContext('2d'); mc.font = `${FS}px "${o.font}", Impact, sans-serif`;
  const sp = o.spacing * FS;
  const widths = lines.map((l) => [...l].reduce((w, ch) => w + mc.measureText(ch).width + sp, 0) - sp);
  const pad = Math.round(FS * (0.35 + o.drips * 1.2 + o.spray * 0.3 + o.outline * 0.15));
  const W = Math.ceil(Math.max(...widths, 10) + pad * 2), lh = FS * o.lineH, H = Math.ceil(lines.length * lh + pad * 2);
  const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
  x.font = mc.font; x.textBaseline = 'alphabetic';
  const r = rng(o.seed);
  const [r1, g1, b1] = hexRGB(o.color), [r2, g2, b2] = hexRGB(o.color2);
  const glyphs = [];
  lines.forEach((l, li) => {
    let px = o.align === 'left' ? pad : o.align === 'right' ? W - pad - widths[li] : (W - widths[li]) / 2;
    const py = pad + li * lh + FS * 0.8;
    for (const ch of l) {
      const w = mc.measureText(ch).width;
      const t = r(); const v = (r() - 0.5) * o.colorVar * 70;
      const col = `rgb(${Math.round(r1 + (r2 - r1) * t * o.colorVar * 2 + v)},${Math.round(g1 + (g2 - g1) * t * o.colorVar * 2 + v)},${Math.round(b1 + (b2 - b1) * t * o.colorVar * 2 + v)})`;
      glyphs.push({ ch, x: px + w / 2, y: py + (r() - 0.5) * o.baseVar * FS * 0.25, rot: (r() - 0.5) * o.rotVar * 0.6, sc: 1 + (r() - 0.5) * o.sizeVar * 2, w, col });
      px += w + sp;
    }
  });
  const draw = (g, fn) => { x.save(); x.translate(g.x, g.y); x.rotate(g.rot); x.scale(g.sc, g.sc); fn(); x.restore(); };
  if (o.shadow > 0) { x.fillStyle = o.shadowColor; for (const g of glyphs) draw(g, () => x.fillText(g.ch, -g.w / 2 + FS * o.shadow * 0.06, FS * o.shadow * 0.06)); }
  if (o.outline > 0) { x.strokeStyle = o.outlineColor; x.lineJoin = 'round'; x.lineWidth = FS * o.outline * 0.12; for (const g of glyphs) draw(g, () => x.strokeText(g.ch, -g.w / 2, 0)); }
  for (const g of glyphs) { x.fillStyle = g.col; draw(g, () => x.fillText(g.ch, -g.w / 2, 0)); }
  // stencil bridges
  if (o.bridges > 0) {
    x.save(); x.globalCompositeOperation = 'destination-out';
    for (const g of glyphs) { if (g.ch === ' ') continue; const bw = FS * 0.05 * (0.5 + o.bridges); x.fillRect(g.x - bw / 2 + (r() - 0.5) * g.w * 0.1, g.y - FS, bw, FS * 1.2); if (o.bridges > 0.6 && g.w > FS * 0.5) x.fillRect(g.x - g.w * 0.5, g.y - FS * 0.42, g.w, bw * 0.8); }
    x.restore();
  }
  // drips
  if (o.drips > 0) {
    const img = x.getImageData(0, 0, W, H).data;
    for (const g of glyphs) {
      if (g.ch === ' ') continue;
      const n = Math.round(r() * 3 * o.drips + (r() < o.drips ? 1 : 0));
      for (let k = 0; k < n; k++) {
        const dx = Math.round(g.x + (r() - 0.5) * g.w * 0.8); let dy = Math.round(g.y);
        for (let yy = Math.round(g.y + FS * 0.2); yy > g.y - FS; yy--) { const i = (yy * W + dx) * 4; if (img[i + 3] > 128) { dy = yy; break; } }
        const len = FS * (0.15 + r() * 0.9) * o.drips; const wd = FS * (0.025 + r() * 0.035);
        const grd = x.createLinearGradient(0, dy, 0, dy + len); grd.addColorStop(0, g.col); grd.addColorStop(1, g.col);
        x.fillStyle = grd; x.beginPath(); x.moveTo(dx - wd, dy - 2); x.lineTo(dx + wd, dy - 2); x.lineTo(dx + wd * 0.7, dy + len); x.arc(dx, dy + len, wd * 0.9, 0, Math.PI); x.closePath(); x.fill();
      }
    }
  }
  // spray, wear and rough edges (pixel pass)
  const id = x.getImageData(0, 0, W, H); const d = id.data;
  if (o.rough > 0 || o.spray > 0) {
    const bc = document.createElement('canvas'); bc.width = W; bc.height = H; const bx = bc.getContext('2d');
    bx.filter = `blur(${2 + o.spray * 10}px)`; bx.drawImage(c, 0, 0); const bd = bx.getImageData(0, 0, W, H).data;
    const N = noise2(o.seed + 5);
    for (let y = 0; y < H; y++) for (let xx = 0; xx < W; xx++) {
      const i = (y * W + xx) * 4; const a = d[i + 3] / 255; const ab = bd[i + 3] / 255;
      if (o.rough > 0 && a > 0 && a < 1) { const nn = N(xx / 9, y / 9) - 0.5; d[i + 3] = Math.max(0, Math.min(255, ((a - 0.5 + nn * o.rough * 1.4) * 4 + 0.5) * 255)); }
      if (o.rough > 0 && a >= 1) { const nn = N(xx / 7, y / 7); if (nn < 0.12 * o.rough) d[i + 3] = 0; }
      if (o.spray > 0 && a < 0.05 && ab > 0.02 && r() < ab * o.spray * 0.5) { const j = i; const near = bd; d[j] = near[j] || r1; d[j + 1] = near[j + 1] || g1; d[j + 2] = near[j + 2] || b1; d[j + 3] = 200; }
    }
  }
  if (o.wear > 0) {
    const N = noise2(o.seed); const sc = 26 / o.wearScale;
    for (let y = 0; y < H; y++) for (let xx = 0; xx < W; xx++) {
      const i = (y * W + xx) * 4; if (!d[i + 3]) continue;
      const n = N(xx / sc, y / sc) * 0.75 + N(xx / (sc / 6), y / (sc / 6)) * 0.25;
      const cut = Math.max(0, Math.min(1, (n - (1 - o.wear * 0.85) + 0.35) * 4));
      d[i + 3] = d[i + 3] * (1 - cut);
    }
  }
  x.putImageData(id, 0, 0);
  return c;
}

export function textPanel(A, onUse) {
  const o = A.S.text = A.S.text || { ...TEXT_DEFAULTS };
  const prev = h('canvas', { style: { width: '100%', borderRadius: '8px', background: 'repeating-conic-gradient(#1a1c21 0 25%, #14161a 0 50%) 0 0/16px 16px', border: '1px solid var(--line)', display: 'block' } });
  let tm = 0;
  const upd = () => { clearTimeout(tm); tm = setTimeout(async () => { const c = await renderText(o); prev.width = c.width; prev.height = c.height; prev.getContext('2d').drawImage(c, 0, 0); if (A.S.brush.alpha === 'text') onUse(c, true); }, 120); };
  const ta = h('textarea', { rows: 2, style: { width: '100%', resize: 'vertical', background: 'var(--bg1)', border: '1px solid var(--line)', borderRadius: '8px', padding: '8px', color: 'var(--tx0)', font: '14px var(--font)', outline: 'none', marginBottom: '8px' } });
  ta.value = o.text; ta.addEventListener('input', () => { o.text = ta.value; upd(); }); ta.addEventListener('keydown', (e) => e.stopPropagation());
  const col = (k, label) => {
    const sw = h('div.s', { style: { background: o[k] } }); const v = h('span.v', {}, o[k]);
    const b = h('div.colorbtn', {}, h('span.l', {}, label), v, sw);
    b.addEventListener('click', () => popover(b, h('div', {}, miniPicker(o[k], (c) => { o[k] = c; sw.style.background = c; v.textContent = c; upd(); }))));
    return b;
  };
  const sl = (k, label, min, max, step, fmt) => slider({ label, min, max, step, value: o[k], fmt: fmt || ((v) => Math.round(v * 100) + '%'), onInput: (v) => { o[k] = v; upd(); } });
  upd();
  return h('div', {},
    h('div.sec', {}, h('div.sec-h', {}, icon('type'), 'Texto'), ta,
      h('div.row', {}, h('span.lbl', {}, 'Fonte'), select(FONTS.map(([n, f]) => [n, f]), o.font, (v) => { o.font = v; upd(); })),
      col('color', 'Cor'), col('color2', 'Cor 2 (variação)'),
      h('div.field', { style: { marginTop: '8px' } }, h('label', {}, 'Pré-visualização'), prev),
      h('button.btn.primary.full', { onclick: async () => onUse(await renderText(o), false) }, icon('stamp'), 'Usar: arraste no modelo para aplicar'),
      h('div.hint', { style: { marginTop: '8px' } }, 'Clique e arraste: a distância define o tamanho, a direção define a rotação. Com "Superfície", o texto segue a face.')),
    h('div.sec', {}, h('div.sec-h', {}, icon('shuffle'), 'Forma e variação'),
      sl('spacing', 'Espaçamento', -0.1, 0.5, 0.01), sl('lineH', 'Altura da linha', 0.7, 2, 0.01, (v) => v.toFixed(2)),
      sl('colorVar', 'Variação de cor', 0, 1, 0.01), sl('rotVar', 'Variação de rotação', 0, 1, 0.01), sl('baseVar', 'Variação de base', 0, 1, 0.01), sl('sizeVar', 'Variação de tamanho', 0, 1, 0.01),
      sl('outline', 'Contorno', 0, 1, 0.01), col('outlineColor', 'Cor do contorno'), sl('shadow', 'Sombra', 0, 1, 0.01), col('shadowColor', 'Cor da sombra')),
    h('div.sec', {}, h('div.sec-h', {}, icon('sparkles'), 'Defeitos'),
      sl('wear', 'Desgaste', 0, 1, 0.01), sl('wearScale', 'Escala do desgaste', 0.3, 3, 0.01, (v) => v.toFixed(2)), sl('rough', 'Borda irregular', 0, 1, 0.01),
      sl('bridges', 'Falhas de stencil', 0, 1, 0.01), sl('drips', 'Tinta escorrida', 0, 1, 0.01), sl('spray', 'Spray (overspray)', 0, 1, 0.01),
      slider({ label: 'Semente', icon: 'dice-5', min: 0, max: 999, step: 1, value: o.seed, onInput: (v) => { o.seed = v; upd(); } })));
}
