import { h, hex2rgb, rgb2hex } from './dom.js';

export const PALETTES = {
  'Militar / retrô': ['#2b2a24', '#3e3d30', '#55543f', '#6b6a4e', '#828160', '#9a9874', '#b5b08c', '#cfc8a4', '#4a3b2a', '#6b5238', '#8c6c48', '#b08b5e', '#d1ab78', '#3a3f45', '#4f565e', '#6a727b', '#8c939b', '#b4bac0', '#7a2e1d', '#a3431f', '#c66a2c', '#2f3a2a', '#47573c', '#6a7d53', '#1d2733', '#2f4054', '#4c6680', '#e2d7b8', '#f3ecd6', '#121212'],
  'Handpaint quente': ['#2a1e2f', '#4a2f45', '#73405a', '#a35a62', '#d0806b', '#f0ad7c', '#ffd8a0', '#fff1cf', '#1f2a3a', '#2f4a5c', '#3f6e78', '#5c9a8f', '#8cc4a0', '#c9e8b8', '#3b2618', '#64402a', '#8f6038', '#bb8a4d', '#e0b86c', '#f7e3a1'],
};

export class ColorPicker {
  constructor({ value = '#c8a27a', onChange }) {
    this.onChange = onChange;
    this.hsv = rgbToHsv(...hex2rgb(value));
    this.svC = h('canvas', { width: 240, height: 150 });
    this.dot = h('div.cp-dot');
    this.sv = h('div.cp-sv', {}, this.svC, this.dot);
    this.knob = h('div.k'); this.hue = h('div.cp-hue', {}, this.knob);
    this.hex = h('input.cp-hex', { maxlength: 7, spellcheck: 'false' });
    this.prevA = h('span'); this.prevB = h('span');
    this.recent = [];
    this.recentEl = h('div.pal');
    const palEls = Object.entries(PALETTES).map(([name, cols]) => [h('div.pal-title', {}, name), h('div.pal', {}, cols.map((c) => h('div', { style: { background: c }, tip: c, onclick: () => this.set(c, true) })))]);
    this.el = h('div', {}, this.sv, this.hue, h('div.cp-row', {}, h('div.cp-prev', { tip: 'Cor nova / anterior' }, this.prevA, this.prevB), this.hex), h('div.pal-title', {}, 'Recentes'), this.recentEl, palEls);
    this.bindDrag(this.sv, (x, y) => { this.hsv[1] = x; this.hsv[2] = 1 - y; this.update(true); });
    this.bindDrag(this.hue, (x) => { this.hsv[0] = x; this.update(true); });
    this.hex.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') this.hex.blur(); });
    this.hex.addEventListener('change', () => { let v = this.hex.value.trim(); if (!v.startsWith('#')) v = '#' + v; if (/^#[0-9a-f]{6}$/i.test(v)) this.set(v, true); });
    this.update(false);
  }

  bindDrag(el, fn) {
    let d = false;
    const go = (e) => { const r = el.getBoundingClientRect(); fn(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), Math.max(0, Math.min(1, (e.clientY - r.top) / r.height))); };
    el.addEventListener('pointerdown', (e) => { d = true; el.setPointerCapture(e.pointerId); this.before = this.value; go(e); });
    el.addEventListener('pointermove', (e) => d && go(e));
    el.addEventListener('pointerup', () => { d = false; this.pushRecent(this.value); });
  }

  get value() { return rgb2hex(...hsvToRgb(...this.hsv)); }

  set(hex, emit = false) {
    if (!/^#[0-9a-f]{6}$/i.test(hex)) return;
    const hsv = rgbToHsv(...hex2rgb(hex));
    if (hsv[1] < 0.001 || hsv[2] < 0.001) hsv[0] = this.hsv[0];
    this.hsv = hsv; this.update(emit);
    if (emit) this.pushRecent(hex);
  }

  pushRecent(hex) {
    this.recent = [hex, ...this.recent.filter((c) => c !== hex)].slice(0, 20);
    this.recentEl.innerHTML = '';
    this.recent.forEach((c) => this.recentEl.append(h('div', { style: { background: c }, tip: c, onclick: () => this.set(c, true) })));
  }

  update(emit) {
    const [hh, s, v] = this.hsv;
    const ctx = this.svC.getContext('2d'); const W = this.svC.width, H = this.svC.height;
    ctx.fillStyle = rgb2hex(...hsvToRgb(hh, 1, 1)); ctx.fillRect(0, 0, W, H);
    let g = ctx.createLinearGradient(0, 0, W, 0); g.addColorStop(0, '#fff'); g.addColorStop(1, 'rgba(255,255,255,0)'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, '#000'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    this.dot.style.left = s * 100 + '%'; this.dot.style.top = (1 - v) * 100 + '%';
    this.dot.style.background = this.value;
    this.knob.style.left = hh * 100 + '%';
    if (document.activeElement !== this.hex) this.hex.value = this.value.toUpperCase();
    this.prevA.style.background = this.value;
    if (!this.prevB.style.background) this.prevB.style.background = this.value;
    if (emit) this.onChange?.(this.value);
  }
  setPrev(hex) { this.prevB.style.background = hex; }
}

export function rgbToHsv(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; let hh = 0;
  if (d) { if (mx === r) hh = ((g - b) / d) % 6; else if (mx === g) hh = (b - r) / d + 2; else hh = (r - g) / d + 4; hh /= 6; if (hh < 0) hh += 1; }
  return [hh, mx ? d / mx : 0, mx];
}
export function hsvToRgb(hh, s, v) {
  const f = (n) => { const k = (n + hh * 6) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return [f(5), f(3), f(1)];
}

// Small standalone picker in a popover for generator colors
export function miniPicker(value, onChange) {
  const cp = new ColorPicker({ value, onChange });
  cp.setPrev(value);
  return cp.el;
}
