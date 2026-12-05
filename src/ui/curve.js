import { h } from './dom.js';

// Cubic-bezier pressure curve (0,0)-(x1,y1)-(x2,y2)-(1,1) with two draggable handles.
export function buildLUT(c) {
  const [x1, y1, x2, y2] = c; const N = 256; const pts = [];
  for (let i = 0; i <= 512; i++) {
    const t = i / 512, u = 1 - t;
    pts.push([3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t, 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t]);
  }
  const lut = new Float32Array(N + 1); let j = 0;
  for (let i = 0; i <= N; i++) {
    const x = i / N; while (j < pts.length - 2 && pts[j + 1][0] < x) j++;
    const [ax, ay] = pts[j], [bx, by] = pts[j + 1]; const f = bx > ax ? (x - ax) / (bx - ax) : 0;
    lut[i] = Math.max(0, Math.min(1, ay + (by - ay) * Math.max(0, Math.min(1, f))));
  }
  return lut;
}
export function applyLUT(lut, p) { const f = Math.max(0, Math.min(1, p)) * 256; const i = Math.floor(f); return i >= 256 ? lut[256] : lut[i] + (lut[i + 1] - lut[i]) * (f - i); }

export const CURVE_PRESETS = [
  ['Linear', [0.25, 0.25, 0.75, 0.75]], ['Leve', [0.1, 0.45, 0.4, 0.95]], ['Firme', [0.6, 0.05, 0.9, 0.55]], ['S', [0.45, 0.05, 0.55, 0.95]],
];

export function curveEditor(curve, onChange) {
  const W = 240, H = 120; const cv = h('canvas', { width: W * 2, height: H * 2, style: { width: '100%', height: H + 'px', display: 'block', borderRadius: '8px', background: 'var(--bg1)', border: '1px solid var(--line)', touchAction: 'none', cursor: 'pointer' } });
  let live = null;
  const c = curve.slice();
  const draw = () => {
    const x = cv.getContext('2d'); x.setTransform(2, 0, 0, 2, 0, 0); x.clearRect(0, 0, W, H);
    const P = (a, b) => [8 + a * (W - 16), H - 8 - b * (H - 16)];
    x.strokeStyle = '#22262e'; x.lineWidth = 1;
    for (let i = 1; i < 4; i++) { x.beginPath(); x.moveTo(...P(i / 4, 0)); x.lineTo(...P(i / 4, 1)); x.stroke(); x.beginPath(); x.moveTo(...P(0, i / 4)); x.lineTo(...P(1, i / 4)); x.stroke(); }
    x.strokeStyle = '#3a404b'; x.beginPath(); x.moveTo(...P(0, 0)); x.lineTo(...P(c[0], c[1])); x.moveTo(...P(1, 1)); x.lineTo(...P(c[2], c[3])); x.stroke();
    x.strokeStyle = '#5ee6d9'; x.lineWidth = 2; x.beginPath(); x.moveTo(...P(0, 0)); x.bezierCurveTo(...P(c[0], c[1]), ...P(c[2], c[3]), ...P(1, 1)); x.stroke();
    for (const k of [0, 2]) { x.fillStyle = '#0f1014'; x.strokeStyle = '#5ee6d9'; x.beginPath(); x.arc(...P(c[k], c[k + 1]), 5, 0, 7); x.fill(); x.stroke(); }
    if (live != null) { x.fillStyle = 'rgba(94,230,217,.8)'; x.beginPath(); x.arc(...P(live, applyLUT(buildLUT(c), live)), 3.5, 0, 7); x.fill(); }
    x.fillStyle = '#565b67'; x.font = '10px Inter'; x.fillText('pressão →', W - 62, H - 12); x.save(); x.translate(14, 54); x.rotate(-Math.PI / 2); x.fillText('efeito', 0, 0); x.restore();
  };
  let drag = -1;
  const pos = (e) => { const r = cv.getBoundingClientRect(); return [Math.max(0, Math.min(1, (e.clientX - r.left - 8) / (r.width - 16))), Math.max(0, Math.min(1, 1 - (e.clientY - r.top - 8) / (r.height - 16)))]; };
  cv.addEventListener('pointerdown', (e) => { cv.setPointerCapture(e.pointerId); const [a, b] = pos(e); const d0 = Math.hypot(a - c[0], b - c[1]), d1 = Math.hypot(a - c[2], b - c[3]); drag = d0 < d1 ? 0 : 2; c[drag] = a; c[drag + 1] = b; draw(); onChange(c.slice()); });
  cv.addEventListener('pointermove', (e) => { if (e.pointerType === 'pen' && drag < 0) { live = e.pressure; draw(); } if (drag < 0) return; const [a, b] = pos(e); c[drag] = a; c[drag + 1] = b; draw(); onChange(c.slice()); });
  cv.addEventListener('pointerup', () => { drag = -1; });
  cv.addEventListener('pointerleave', () => { live = null; draw(); });
  cv.set = (v) => { c.splice(0, 4, ...v); draw(); };
  cv.showPressure = (p) => { live = p; draw(); };
  draw();
  return cv;
}
