import * as THREE from 'three';
import { h, icon, ib, slider, select, seg, popover, menu, toast, modal, download } from '../ui/dom.js';
import { miniPicker } from '../ui/color.js';
import { NODES, CATS, compileGraph, applyGraphUniforms, newNode, presetGraph, PRESETS } from './nodes.js';
import { pixelsToCanvas } from '../engine/gpu.js';
import { kvGet, kvSet } from '../engine/storage.js';

// Forge: node editor for procedural shapes -> color/height/normal -> stamp brush.
export class Forge {
  constructor(app) {
    this.app = app; this.gpu = app.gpu; this.mats = new Map();
    this.graph = app.S.forgeGraph || presetGraph('panel');
    this.sel = null; this.previewMode = 3; this.viewSel = false; this.outSize = 1024;
    this.pan = { x: 40, y: 40, z: 0.85 };
    this.thumbs = true; this.thumbSize = 128; this.dirtyThumbs = new Set();
  }

  // ---------- rendering ----------
  material(targetId) {
    const c = compileGraph(this.graph, targetId);
    let m = this.mats.get(c.key);
    if (!m) { m = this.gpu.pass(c.frag, { uMode: { value: 0 }, uPx: { value: 1 / 256 }, ...c.uniforms }); this.mats.set(c.key, m); if (this.mats.size > 40) { const k = this.mats.keys().next().value; this.mats.get(k).dispose(); this.mats.delete(k); } }
    applyGraphUniforms(m, this.graph);
    return m;
  }
  outputId() { return this.graph.nodes.find((n) => n.type === 'output')?.id; }
  render(size, mode, targetId = this.outputId()) {
    if (!targetId) return null;
    const m = this.material(targetId); m.uniforms.uMode.value = mode; m.uniforms.uPx.value = 2 / size;
    this._rts = this._rts || new Map();
    let rt = this._rts.get(size); if (!rt) { rt = this.gpu.rt(size, size); this._rts.set(size, rt); }
    this.gpu.run(m, rt, true, [0, 0, 0, 0]);
    return pixelsToCanvas(this.gpu.read(rt), size, size);
  }
  // Stamp canvases: RGBA (color + mask) and RG (mask, height) for relief lighting in the painter.
  stampCanvases(size = this.outSize) {
    const rgba = this.render(size, 0); const mh = this.render(size, 1);
    const c = document.createElement('canvas'); c.width = c.height = size; const x = c.getContext('2d'); x.drawImage(mh, 0, 0);
    const d = x.getImageData(0, 0, size, size); for (let i = 0; i < d.data.length; i += 4) d.data[i + 2] = 0; x.putImageData(d, 0, 0);
    return { rgba, mh: c };
  }

  // ---------- UI ----------
  open() {
    if (this.el) { this.el.style.display = 'grid'; this.redraw(); return; }
    const pal = h('div.fg-pal', {}, CATS.map((cat) => [h('div.pal-title', {}, cat), ...Object.entries(NODES).filter(([, d]) => d.cat === cat && d.out !== 'output').map(([k, d]) => h('button.fg-add', { onclick: () => this.addNode(k) }, icon(d.icon), d.name))]));
    this.board = h('div.fg-board'); this.wires = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); this.wires.setAttribute('class', 'fg-wires');
    this.inner = h('div.fg-inner', {}, this.wires); this.board.append(this.inner);
    this.prev = h('canvas.fg-prev', { width: 256, height: 256 });
    this.params = h('div.fg-params');
    const modeSeg = seg([['Final', 3, 'sun'], ['Cor', 0, 'palette'], ['Relevo', 1, 'mountain'], ['Normal', 2, 'compass']], this.previewMode, (v) => { this.previewMode = v; this.refreshPreview(); });
    const viewSeg = seg([['Saída', 0], ['Nó selecionado', 1]], 0, (v) => { this.viewSel = !!v; this.refreshPreview(); });
    const side = h('div.fg-side', {},
      h('div.fg-prevwrap', {}, this.prev), modeSeg, h('div', { style: { height: '6px' } }), viewSeg,
      h('div.field', { style: { marginTop: '10px' } }, h('label', {}, 'Resolução do carimbo'), seg([['512', 512], ['1K', 1024], ['2K', 2048]], this.outSize, (v) => { this.outSize = v; })),
      h('button.btn.primary.full', { onclick: () => this.useAsStamp(false) }, icon('sticker'), 'Usar como carimbo (arrastar)'),
      h('div', { style: { height: '6px' } }),
      h('button.btn.full', { onclick: () => this.useAsStamp(true) }, icon('paintbrush'), 'Usar como pincel (traço)'),
      h('div.chips', { style: { marginTop: '8px' } },
        h('button.chip', { onclick: () => this.exportMap(2, 'normal') }, icon('download'), 'Normal map'),
        h('button.chip', { onclick: () => this.exportMap(1, 'relevo') }, icon('download'), 'Relevo'),
        h('button.chip', { onclick: () => this.exportMap(0, 'cor') }, icon('download'), 'Cor')),
      h('div.sec-h', { style: { marginTop: '14px' } }, icon('sliders-horizontal'), 'Parâmetros do nó'), this.params);
    const top = h('div.fg-top', {}, h('b', {}, icon('hammer'), 'Forja de shapes'),
      h('span.hint', {}, 'Formas vetoriais procedurais (nunca perdem qualidade) → relevo, cor e normal → carimbo/pincel'), h('div.spacer'),
      h('button.btn.ghost', { onclick: (e) => menu(e.currentTarget, PRESETS.map(([n, k]) => ({ icon: 'shapes', label: n, run: () => this.load(presetGraph(k)) }))) }, icon('shapes'), 'Modelos'),
      h('button.btn.ghost', { onclick: (e) => this.libraryMenu(e.currentTarget) }, icon('library'), 'Biblioteca'),
      h('button.btn.ghost', { onclick: () => this.saveToLibrary() }, icon('save'), 'Salvar shape'),
      h('button.btn.ghost', { onclick: (e) => { this.thumbs = !this.thumbs; e.currentTarget.classList.toggle('on', this.thumbs); this.redraw(); }, tip: 'Mostrar a forma dentro de cada nó' }, icon('image'), 'Miniaturas'),
      ib('x', 'Fechar Forja (Esc)', () => this.close()));
    this.el = h('div.forge', {}, top, pal, this.board, side);
    document.body.append(this.el);
    this.bindBoard();
    this.redraw();
    this.keyH = (e) => { if (this.el.style.display === 'none') return; if (e.key === 'Escape') this.close(); if ((e.key === 'Delete' || e.key === 'Backspace') && this.sel && e.target.tagName !== 'INPUT') this.removeNode(this.sel); };
    addEventListener('keydown', this.keyH);
  }
  close() { if (this.el) this.el.style.display = 'none'; this.app.S.forgeGraph = this.graph; }

  load(g) { this.graph = g; this.sel = null; this.redraw(); this.app.S.forgeGraph = g; }
  addNode(type) {
    const n = newNode(type, (-this.pan.x + 300) / this.pan.z, (-this.pan.y + 160) / this.pan.z);
    this.graph.nodes.push(n); this.sel = n.id; this.redraw();
  }
  removeNode(id) {
    const n = this.graph.nodes.find((x) => x.id === id); if (!n || n.type === 'output') return;
    this.graph.nodes = this.graph.nodes.filter((x) => x.id !== id); this.graph.links = this.graph.links.filter((l) => l.from !== id && l.to !== id);
    this.sel = null; this.redraw();
  }

  redraw() {
    this.inner.querySelectorAll('.fg-node').forEach((e) => e.remove());
    this.nodeEls = new Map();
    for (const n of this.graph.nodes) {
      const d = NODES[n.type];
      const out = d.out === 'output' ? null : h('div.fg-port.out', { 'data-node': n.id, title: 'Arraste para ligar' });
      const ins = (d.inputs || []).map(([label], i) => h('div.fg-in', {}, h('div.fg-port.in', { 'data-node': n.id, 'data-input': i }), h('span', {}, label)));
      const thumb = h('canvas.fg-thumb', { width: this.thumbSize, height: this.thumbSize });
      const el = h('div.fg-node' + (this.sel === n.id ? '.sel' : '') + (d.out === 'output' ? '.outnode' : ''), { style: { left: n.x + 'px', top: n.y + 'px' } },
        h('div.fg-head', {}, icon(d.icon), h('span', {}, d.name), out), ins.length ? h('div.fg-ins', {}, ins) : null,
        this.thumbs ? h('div.fg-thumbwrap', {}, thumb) : null);
      el._thumb = thumb;
      el.addEventListener('pointerdown', (e) => { if (e.target.classList.contains('fg-port')) return; e.stopPropagation(); this.sel = n.id; this.inner.querySelectorAll('.fg-node').forEach((x) => x.classList.remove('sel')); el.classList.add('sel'); this.refreshParams(); this.refreshPreview();
        const sx = e.clientX, sy = e.clientY, ox = n.x, oy = n.y; el.setPointerCapture(e.pointerId);
        const mv = (ev) => { n.x = ox + (ev.clientX - sx) / this.pan.z; n.y = oy + (ev.clientY - sy) / this.pan.z; el.style.left = n.x + 'px'; el.style.top = n.y + 'px'; this.drawWires(); };
        const up = () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); };
        el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up);
      });
      el.addEventListener('dblclick', () => { if (NODES[n.type].out !== 'output') this.removeNode(n.id); });
      this.inner.append(el); this.nodeEls.set(n.id, el);
    }
    this.applyPan(); requestAnimationFrame(() => this.drawWires());
    this.refreshParams(); this.refreshPreview(); this.refreshThumbs();
  }

  // Nodes affected by a change in `id` (itself + everything downstream).
  downstream(id) {
    const out = new Set([id]); const q = [id];
    while (q.length) { const c = q.shift(); for (const l of this.graph.links) if (l.from === c && !out.has(l.to)) { out.add(l.to); q.push(l.to); } }
    return out;
  }
  // Real-time thumbnails inside every node (rendered on the GPU, only for changed nodes).
  refreshThumbs(ids = null) {
    if (!this.thumbs || !this.nodeEls) return;
    for (const id of ids || this.graph.nodes.map((n) => n.id)) this.dirtyThumbs.add(id);
    if (this._tq) return;
    this._tq = requestAnimationFrame(() => {
      this._tq = null; const t0 = performance.now();
      for (const id of [...this.dirtyThumbs]) {
        const el = this.nodeEls.get(id); this.dirtyThumbs.delete(id); if (!el?._thumb) continue;
        try {
          const c = this.render(this.thumbSize, 3, id);
          if (c) { const x = el._thumb.getContext('2d'); x.clearRect(0, 0, this.thumbSize, this.thumbSize); x.drawImage(c, 0, 0); el._thumb.classList.remove('err'); }
        } catch (e) { el._thumb.classList.add('err'); }
        if (performance.now() - t0 > 30 && this.dirtyThumbs.size) { this.refreshThumbs([]); break; }
      }
    });
  }

  portPos(el) {
    const r = el.getBoundingClientRect(); const b = this.inner.getBoundingClientRect();
    return [(r.left + r.width / 2 - b.left) / this.pan.z, (r.top + r.height / 2 - b.top) / this.pan.z];
  }
  drawWires(temp) {
    const paths = [];
    for (const l of this.graph.links) {
      const a = this.inner.querySelector(`.fg-port.out[data-node="${l.from}"]`), b = this.inner.querySelector(`.fg-port.in[data-node="${l.to}"][data-input="${l.input}"]`);
      if (!a || !b) continue;
      const [x1, y1] = this.portPos(a), [x2, y2] = this.portPos(b); const dx = Math.max(40, Math.abs(x2 - x1) * 0.5);
      paths.push(`<path d="M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}" class="w"/>`);
    }
    if (temp) { const [x1, y1, x2, y2] = temp; const dx = Math.max(40, Math.abs(x2 - x1) * 0.5); paths.push(`<path d="M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}" class="w t"/>`); }
    this.wires.innerHTML = paths.join('');
  }
  applyPan() { this.inner.style.transform = `translate(${this.pan.x}px,${this.pan.y}px) scale(${this.pan.z})`; }

  bindBoard() {
    const B = this.board;
    B.addEventListener('pointerdown', (e) => {
      const port = e.target.closest?.('.fg-port');
      if (port) {
        e.stopPropagation(); B.setPointerCapture(e.pointerId);
        let fromId = port.dataset.node;
        if (port.classList.contains('in')) { // pick up existing link
          const inp = +port.dataset.input; const l = this.graph.links.find((x) => x.to === fromId && x.input === inp);
          if (!l) return; this.graph.links = this.graph.links.filter((x) => x !== l); fromId = l.from; this.drawWires();
        }
        const src = this.inner.querySelector(`.fg-port.out[data-node="${fromId}"]`); const [x1, y1] = this.portPos(src);
        const b = this.inner.getBoundingClientRect();
        const mv = (ev) => this.drawWires([x1, y1, (ev.clientX - b.left) / this.pan.z, (ev.clientY - b.top) / this.pan.z]);
        const up = (ev) => {
          B.removeEventListener('pointermove', mv); B.removeEventListener('pointerup', up);
          const t = document.elementFromPoint(ev.clientX, ev.clientY)?.closest?.('.fg-port.in');
          if (t && t.dataset.node !== fromId) {
            const to = t.dataset.node, input = +t.dataset.input;
            this.graph.links = this.graph.links.filter((x) => !(x.to === to && x.input === input));
            this.graph.links.push({ from: fromId, to, input });
            try { compileGraph(this.graph, this.outputId()); } catch (err) { this.graph.links.pop(); toast('Essa ligação criaria um ciclo.', 'err'); }
          }
          this.drawWires(); this.refreshPreview(); this.refreshThumbs();
        };
        B.addEventListener('pointermove', mv); B.addEventListener('pointerup', up);
        return;
      }
      if (e.target !== B && e.target !== this.inner && e.target !== this.wires) return;
      this.sel = null; this.inner.querySelectorAll('.fg-node').forEach((x) => x.classList.remove('sel')); this.refreshParams(); this.refreshPreview();
      B.setPointerCapture(e.pointerId); const sx = e.clientX, sy = e.clientY, ox = this.pan.x, oy = this.pan.y;
      const mv = (ev) => { this.pan.x = ox + ev.clientX - sx; this.pan.y = oy + ev.clientY - sy; this.applyPan(); };
      const up = () => { B.removeEventListener('pointermove', mv); B.removeEventListener('pointerup', up); };
      B.addEventListener('pointermove', mv); B.addEventListener('pointerup', up);
    });
    B.addEventListener('wheel', (e) => {
      e.preventDefault(); const r = B.getBoundingClientRect(); const mx = e.clientX - r.left, my = e.clientY - r.top;
      const z0 = this.pan.z; const z = Math.max(0.3, Math.min(2, z0 * Math.exp(-e.deltaY * 0.0012)));
      this.pan.x = mx - (mx - this.pan.x) * z / z0; this.pan.y = my - (my - this.pan.y) * z / z0; this.pan.z = z; this.applyPan(); this.drawWires();
    }, { passive: false });
  }

  refreshParams() {
    this.params.innerHTML = '';
    const n = this.graph.nodes.find((x) => x.id === this.sel);
    if (!n) { this.params.append(h('div.hint', {}, 'Clique num nó para editar. Arraste da bolinha da direita de um nó até a entrada de outro para ligar. Duplo clique apaga o nó.')); return; }
    const d = NODES[n.type];
    this.params.append(h('div.title', { style: { display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '8px' } }, icon(d.icon), h('b', {}, d.name)));
    for (const p of d.params) {
      if (p.t === 'color') {
        const sw = h('div.s', { style: { background: n.params[p.k] } }); const v = h('span.v', {}, n.params[p.k]);
        const b = h('div.colorbtn', {}, h('span.l', {}, p.label), v, sw);
        b.addEventListener('click', () => popover(b, h('div', {}, miniPicker(n.params[p.k], (c) => { n.params[p.k] = c; sw.style.background = c; v.textContent = c; this.refreshPreview(); this.refreshThumbs(this.downstream(n.id)); }))));
        this.params.append(b);
      } else if (p.t === 'select') {
        this.params.append(h('div.row', {}, h('span.lbl', {}, p.label), select(p.options.map((o, i) => [o, i]), n.params[p.k], (v) => { n.params[p.k] = v; this.refreshPreview(); this.refreshThumbs(this.downstream(n.id)); })));
      } else {
        this.params.append(slider({ label: p.label, min: p.min, max: p.max, step: p.step, value: n.params[p.k], onInput: (v) => { n.params[p.k] = v; this.refreshPreview(); this.refreshThumbs(this.downstream(n.id)); } }));
      }
    }
    if (d.out !== 'output') this.params.append(h('button.chip', { style: { marginTop: '8px' }, onclick: () => this.removeNode(n.id) }, icon('trash-2'), 'Apagar nó'));
  }

  refreshPreview() {
    cancelAnimationFrame(this._pf);
    this._pf = requestAnimationFrame(() => {
      try {
        const tgt = this.viewSel && this.sel ? this.sel : this.outputId();
        const c = this.render(256, this.viewSel && this.sel && NODES[this.graph.nodes.find((n) => n.id === this.sel)?.type]?.out !== 'output' ? (this.previewMode === 3 ? 3 : this.previewMode) : this.previewMode, tgt);
        if (c) { const x = this.prev.getContext('2d'); x.clearRect(0, 0, 256, 256); x.drawImage(c, 0, 0); }
        this.app.S.forgeGraph = this.graph;
      } catch (e) { console.warn(e); }
    });
  }

  useAsStamp(asBrush) {
    const { rgba, mh } = this.stampCanvases();
    const out = this.graph.nodes.find((n) => n.type === 'output');
    this.app.useForgeStamp(rgba, mh, { relief: out?.params.relief ?? 1, light: out?.params.light ?? 135, asBrush });
    this.close();
  }
  exportMap(mode, name) {
    const c = this.render(this.outSize, mode);
    c.toBlob((b) => download(b, `forja-${name}-${this.outSize}.png`), 'image/png');
  }
  async libraryMenu(anchor) {
    const lib = (await kvGet('forge')) || [];
    if (!lib.length) return toast('Biblioteca vazia. Use "Salvar shape".');
    menu(anchor, lib.map((it, i) => ({ icon: 'shapes', label: it.name, run: () => this.load(structuredClone(it.graph)) })).concat(['-', { icon: 'trash-2', label: 'Limpar biblioteca', run: async () => { await kvSet('forge', []); toast('Biblioteca limpa'); } }]));
  }
  saveToLibrary() {
    const inp = h('input.cp-hex', { value: 'Meu shape', style: { textTransform: 'none', fontFamily: 'var(--font)' } }); inp.addEventListener('keydown', (e) => e.stopPropagation());
    modal({ title: 'Salvar shape', icon: 'save', body: h('div.field', {}, h('label', {}, 'Nome'), inp),
      actions: [{ label: 'Cancelar' }, { label: 'Salvar', icon: 'check', primary: true, run: async () => { const lib = (await kvGet('forge')) || []; lib.push({ name: inp.value.trim() || 'Shape', graph: structuredClone(this.graph) }); await kvSet('forge', lib); toast('Shape salvo na biblioteca', 'ok'); } }] });
    setTimeout(() => inp.select(), 50);
  }
}
