import * as THREE from 'three';
import { h, icon, ib, slider, toast } from './dom.js';

// Place an image (rope, label, panel, decal…) directly on the 2D UV layout: move, scale, rotate, repeat, then apply
// it as a new paint layer. The image lives in UV space, so it follows the view when you pan/zoom the 2D panel.
const FRAG = /* glsl */ `
uniform sampler2D uImg; uniform vec2 uC; uniform vec2 uS; uniform float uA; uniform float uN; uniform bool uFlip; uniform float uOp;
varying vec2 vUv;
void main(){
  vec2 d = vUv - uC; float c = cos(uA), s = sin(uA);
  vec2 l = vec2(c*d.x + s*d.y, -s*d.x + c*d.y) / uS + 0.5;
  if (l.x < 0.0 || l.x > 1.0 || l.y < 0.0 || l.y > 1.0) { gl_FragColor = vec4(0.0); return; }
  float ix = fract(l.x * uN); if (l.x >= 1.0) ix = 1.0; if (uFlip) ix = 1.0 - ix;
  vec4 col = texture2D(uImg, vec2(ix, l.y));
  gl_FragColor = vec4(col.rgb, col.a * uOp);
}`;

export class UVPlacer {
  constructor(app) { this.app = app; this.st = null; }

  async start(file) {
    const A = this.app; if (!A.model) return toast('Abra um modelo primeiro.');
    if (this.st) this.cancel();
    const url = URL.createObjectURL(file); const img = new Image(); img.src = url; await img.decode();
    if (A.viewport.layout === '3d') A.setLayout('split');
    const v = A.viewport.view2D; const w = 0.3; const asp = img.naturalHeight / img.naturalWidth;
    this.st = { img, url, name: file.name.replace(/\.[^.]+$/, ''), c: [v.cx, v.cy], w, h: w * asp, a: 0, n: 1, flip: false, op: 1 };
    this.build(); this.sync(); A.uvPlace = this;
    toast('Arraste para mover · cantos = tamanho · bolinha = girar · roda = tamanho · Enter aplica · Esc cancela', 'info', 7000);
  }

  build() {
    const s = this.st; const A = this.app;
    const box = h('div.uvplace');
    const img = h('div.uvp-img'); img.style.backgroundImage = `url(${s.url})`;
    box.append(img);
    const corners = ['nw', 'ne', 'sw', 'se'].map((k) => { const c = h('div.uvp-h.' + k); box.append(c); return c; });
    const rot = h('div.uvp-rot', { tip: 'Girar (Shift = passos de 15°)' }); box.append(rot);
    const edgeL = h('div.uvp-e.l'); const edgeR = h('div.uvp-e.r'); box.append(edgeL, edgeR);
    const bar = h('div.uvp-bar', {},
      h('span.tl', {}, icon('image'), s.name),
      slider({ label: 'Repetir', min: 1, max: 24, step: 1, value: s.n, onInput: (v) => { s.n = v; this.sync(); } }),
      slider({ label: 'Opacidade', min: 0, max: 1, step: 0.01, value: s.op, fmt: (v) => Math.round(v * 100) + '%', onInput: (v) => { s.op = v; this.sync(); } }),
      ib('flip-horizontal-2', 'Espelhar', () => { s.flip = !s.flip; this.sync(); }),
      ib('rotate-cw', 'Girar 90°', () => { s.a -= Math.PI / 2; this.sync(); }),
      ib('ratio', 'Proporção original', () => { s.h = (s.w / s.n) * s.img.naturalHeight / s.img.naturalWidth * 1; this.sync(); }),
      h('button.btn.primary', { onclick: () => this.apply() }, icon('check'), 'Aplicar'),
      h('button.btn.ghost', { onclick: () => this.cancel() }, icon('x'), 'Cancelar'));
    A.ui.viewEl.append(box, bar);
    this.el = { box, img, bar };

    const uvPerPx = () => 1 / A.viewport.view2DTransform().scale;
    const drag = (el, fn) => el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return; e.preventDefault(); e.stopPropagation(); el.setPointerCapture(e.pointerId);
      const s0 = { ...s, c: [...s.c] }; const x0 = e.clientX, y0 = e.clientY;
      const mv = (ev) => { fn(ev, (ev.clientX - x0) * uvPerPx(), -(ev.clientY - y0) * uvPerPx(), s0); this.sync(); };
      const up = () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); };
      el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up);
    });
    // move
    drag(img, (ev, du, dv, s0) => { s.c = [s0.c[0] + du, s0.c[1] + dv]; });
    // corners: scale around the center (Shift keeps the proportion)
    for (const c of corners) drag(c, (ev, du, dv, s0) => {
      const ca = Math.cos(s0.a), sa = Math.sin(s0.a);
      const lx = ca * du + sa * dv, ly = -sa * du + ca * dv;
      const sx = c.classList.contains('nw') || c.classList.contains('sw') ? -1 : 1; const sy = c.classList.contains('nw') || c.classList.contains('ne') ? 1 : -1;
      let w = Math.max(0.005, s0.w + 2 * lx * sx), hh = Math.max(0.005, s0.h + 2 * ly * sy);
      if (!ev.shiftKey) { const k = Math.max(w / s0.w, hh / s0.h); w = s0.w * k; hh = s0.h * k; }
      s.w = w; s.h = hh;
    });
    // side edges: stretch length only (good for ropes / strips)
    for (const e of [edgeL, edgeR]) drag(e, (ev, du, dv, s0) => {
      const lx = Math.cos(s0.a) * du + Math.sin(s0.a) * dv; s.w = Math.max(0.005, s0.w + 2 * lx * (e === edgeR ? 1 : -1));
    });
    // rotation around the center
    rot.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation(); rot.setPointerCapture(e.pointerId);
      const mv = (ev) => {
        const r = img.getBoundingClientRect(); const cx = r.left + r.width / 2, cy = r.top + r.height / 2; void cx;
        const bc = box.getBoundingClientRect(); const ox = bc.left + bc.width / 2, oy = bc.top + bc.height / 2; void cy;
        let a = Math.atan2(-(ev.clientY - oy), ev.clientX - ox) - Math.PI / 2;
        if (ev.shiftKey) a = Math.round(a / (Math.PI / 12)) * (Math.PI / 12);
        s.a = a; this.sync();
      };
      const up = () => { rot.removeEventListener('pointermove', mv); rot.removeEventListener('pointerup', up); };
      rot.addEventListener('pointermove', mv); rot.addEventListener('pointerup', up);
    });
    box.addEventListener('wheel', (e) => {
      e.preventDefault(); e.stopPropagation();
      if (e.altKey) { s.a += (e.deltaY > 0 ? -1 : 1) * Math.PI / 36; } else { const k = Math.exp(-e.deltaY * 0.0015); s.w *= k; s.h *= k; }
      this.sync();
    }, { passive: false });
  }

  // keep the overlay glued to the UV view
  sync() {
    const s = this.st; if (!s || !this.el) return;
    const vp = this.app.viewport; const r = vp.r2d;
    if (!r) { this.el.box.style.display = 'none'; return; }
    const t = vp.view2DTransform();
    const cv = vp.renderer.domElement.getBoundingClientRect(); const ve = this.app.ui.viewEl.getBoundingClientRect();
    const sx = cv.left - ve.left + r.x + t.ox + s.c[0] * t.scale, sy = cv.top - ve.top + r.h - (t.oy + s.c[1] * t.scale);
    const W = s.w * t.scale, H = s.h * t.scale;
    const B = this.el.box.style; B.display = 'block';
    B.left = sx - W / 2 + 'px'; B.top = sy - H / 2 + 'px'; B.width = W + 'px'; B.height = H + 'px';
    B.transform = `rotate(${-s.a}rad)`;
    const I = this.el.img.style; I.opacity = 0.35 + 0.65 * s.op;
    I.backgroundSize = `${100 / s.n}% 100%`; I.transform = s.flip ? 'scaleX(-1)' : '';
    const bw = this.el.bar.offsetWidth; const want = cv.left - ve.left + r.x + r.w / 2;
    this.el.bar.style.left = Math.max(bw / 2 + 8, Math.min(ve.width - bw / 2 - 8, want)) + 'px';
  }

  apply() {
    const A = this.app; const s = this.st; if (!s) return;
    const T = A.tex; const g = A.gpu;
    const tex = new THREE.Texture(s.img); tex.flipY = true; tex.colorSpace = THREE.NoColorSpace; tex.needsUpdate = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter; tex.generateMipmaps = true; tex.wrapS = THREE.RepeatWrapping; tex.anisotropy = 8;
    if (!this.mat) this.mat = g.pass(FRAG, { uImg: { value: null }, uC: { value: new THREE.Vector2() }, uS: { value: new THREE.Vector2() }, uA: { value: 0 }, uN: { value: 1 }, uFlip: { value: false }, uOp: { value: 1 } });
    const u = this.mat.uniforms;
    u.uImg.value = tex; u.uC.value.set(s.c[0], s.c[1]); u.uS.value.set(s.w, s.h); u.uA.value = s.a; u.uN.value = s.n; u.uFlip.value = s.flip; u.uOp.value = s.op;
    const L = A.addLayer('paint', null, { name: s.name });
    g.run(this.mat, L.content, true, [0, 0, 0, 0]); L.content._ver = (L.content._ver || 0) + 1;
    tex.dispose(); L.rev++; T.changed(); A.ui.thumbsDirty = true; A.dirtyDoc();
    toast(`"${s.name}" aplicada como camada nova (dá para mascarar, mudar opacidade ou apagar).`, 'ok', 4500);
    this.close();
  }
  cancel() { this.close(); }
  close() {
    if (this.el) { this.el.box.remove(); this.el.bar.remove(); }
    if (this.st) URL.revokeObjectURL(this.st.url);
    this.el = null; this.st = null; this.app.uvPlace = null;
  }
}
