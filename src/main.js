import '@fontsource-variable/inter';
import '@fontsource/jetbrains-mono/400.css';
import './style.css';
import * as THREE from 'three';
import { GPU } from './engine/gpu.js';
import { Baker } from './engine/bake.js';
import { TextureSet } from './engine/texset.js';
import { Painter } from './engine/painter.js';
import { History, pixelEntry } from './engine/history.js';
import { Viewport } from './engine/viewport.js';
import { loadModelBuffer, makeDemoModel, makeTilePlane, MODEL_EXTS } from './engine/model.js';
import { BRUSH_PRESETS, registerStamp, registerForgeStamp } from './engine/brushes.js';
import { Forge } from './forge/editor.js';
import { GENERATORS } from './engine/generators.js';
import { h, icon, initTooltips, toast, modal, seg, toggle, slider, pickFile, download, hex2rgb, menu } from './ui/dom.js';
import { buildUI } from './ui/panels.js';
import { buildLUT, applyLUT } from './ui/curve.js';
import { envFromFile } from './engine/env.js';
import { GradientTool } from './engine/tools.js';
import { ParticleSim } from './engine/particles.js';
import { Selection } from './engine/selection.js';
import { bakeHighPoly } from './engine/bakehp.js';
import { SMART_MATERIALS, FOLDER_DEFAULTS, userMaterials, saveUserMaterial, deleteUserMaterial } from './engine/smartmat.js';
import { WORLD_UNIT } from './engine/painter.js';
import { initPWA } from './pwa.js';
import { UVPlacer } from './ui/uvplace.js';
import { TEXLIB, TEX_CATS, libCanvas, refCanvas, userTextures, addUserTexture, deleteUserTexture, setTexLoaded } from './engine/texlib.js';
import { saveProjectZip, loadProjectBlob, autosave, findAutosave, recoverAutosave, newUid, saveVersion, loadVersion } from './engine/project.js';
import { listVersions, deleteVersion, persistStorage, kvGet, kvSet } from './engine/storage.js';

const DEFAULT_BRUSH = {
  presetId: 'round-hard', alpha: 'round', size: 40, flow: 1, opacity: 1, hardness: 0.85, spacing: 0.08,
  angle: 0, angleMode: 0, angleJitter: 0, sizeJitter: 0, scatter: 0, flowJitter: 0, roundness: 1,
  pressureSize: true, pressureFlow: false, pressureOpacity: false, minSize: 0.15, pcurve: [0.25, 0.25, 0.75, 0.75],
  smoothing: 0.25, grain: 0, grainScale: 24, pixel: false, angleFade: 0.15,
  projection: 'screen', worldSize: false, smart: 0, smartTh: 0.5, smartSoft: 0.12, smartInv: false,
  hueJ: 0, satJ: 0, valJ: 0, tiltAngle: false, twistAngle: false, tiltRound: false,
};
const KEEP_KEYS = ['size', 'opacity', 'pcurve', 'smoothing', 'minSize', 'projection', 'worldSize', 'tiltAngle', 'twistAngle', 'tiltRound', 'smart', 'smartTh', 'smartSoft', 'smartInv', 'hueJ', 'satJ', 'valJ'];

class App {
  constructor() {
    this.S = {
      tool: 'brush', color: '#c8a27a', color2: '#2b2a24', brush: { ...DEFAULT_BRUSH },
      sym: false, restrict: false, leftTab: 'brush', fillMode: 0, blurR: 4, gradRadial: false,
      part: { kind: 'drip', amount: 3, life: 140, size: 18, speed: 1, wiggle: 0.35, flow: 0.8, spread: 0.35, drip: 0.25 }, name: 'Sem título', size: 2048, uid: null,
    };
    this.model = null; this.unsaved = false;
    initTooltips();
    this.ui = buildUI(this);
    this.viewport = new Viewport(this.ui.viewEl);
    this.gpu = new GPU(this.viewport.renderer);
    this.baker = new Baker(this.gpu);
    this.tex = new TextureSet(this.gpu, this.baker);
    this.painter = new Painter(this.gpu);
    this.gradient = new GradientTool(this.gpu);
    this.particles = new ParticleSim(this);
    this.uvPlacer = new UVPlacer(this);
    setTexLoaded((ref) => { if (!this.tex?.ready) return; for (const L of this.tex.layers) if (L.type === 'gen' && L.params?.img === ref) this.tex.regenerate(L); this.tex.changed(); });
    this.selection = new Selection(this.gpu);
    this.history = new History(() => this.ui.refreshHistory());
    this.tex.onChange = () => { this.ui.refreshLayers(); };
    this.tex.onDisplayChanged = (t) => this.viewport.setMaps(t, this.tex.aoMap?.texture, this.tex.edgeMap?.texture);
    this.partsTex = null;
    this.applyPreset('round-hard');
    this.bindInput();
    this.bindKeys();
    this.bindDrop();
    this.loop = this.loop.bind(this); requestAnimationFrame(this.loop);
    this.ui.refreshAll();
    addEventListener('beforeunload', (e) => { if (this._asPending || this._asBusy) { e.preventDefault(); e.returnValue = ''; } });
    const cv = this.viewport.renderer.domElement;
    cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.contextLost = true; this.progress('A placa de vídeo reiniciou. Restaurando…', 0.5); });
    cv.addEventListener('webglcontextrestored', () => { sessionStorage.setItem('pr-autorecover', '1'); location.reload(); });
    setTimeout(() => this.checkRecovery(), 300);
    initPWA(this);
    setTimeout(() => this.detectGPU(), 600);
    if (!this.gpu.floatOK) toast('Seu navegador não suporta texturas float: alguns recursos ficam limitados.', 'err', 6000);
  }

  // ---------------- project / model ----------------
  async openModelDialog() {
    const f = await pickFile(MODEL_EXTS.map((e) => '.' + e).join(',')); if (f) this.askNewProject(f);
  }

  askNewProject(file) {
    let size = this.S.size; const ext = file.name.split('.').pop().toLowerCase(); let zUp = ext === 'md2' || ext === 'md3';
    const sizes = [[512, 512], [1024, 1024], [2048, 2048], [4096, 4096]].map(([v]) => [v >= 1024 ? `${v / 1024}K` : `${v}`, v]);
    modal({
      title: 'Novo projeto', icon: 'box',
      body: h('div', {},
        h('div.field', {}, h('label', {}, 'Modelo'), h('div', { style: { color: 'var(--tx0)', fontWeight: 600 } }, file.name)),
        h('div.field', {}, h('label', {}, 'Resolução da textura'), seg(sizes, size, (v) => { size = v; })),
        h('div.field', {}, toggle('Modelo com Z para cima (Quake / AssaultCube / Blender sem conversão)', zUp, (v) => { zUp = v; }, 'rotate-3d')),
        h('div.hint', {}, 'Você pode exportar em tamanho menor depois (ex.: pintar em 2K e exportar 512 pixelado). 4K usa bastante memória de vídeo.')),
      actions: [{ label: 'Cancelar' }, { label: 'Criar projeto', icon: 'check', primary: true, run: () => this.loadModel(file, size, zUp) }],
    });
  }

  async loadModel(file, size, zUp = false) {
    try {
      this.progress('Lendo modelo…', 0.02);
      const buf = await file.arrayBuffer();
      const ext = file.name.split('.').pop().toLowerCase();
      const model = await loadModelBuffer(buf, ext, file.name, { zUp });
      this.S.name = file.name.replace(/\.[^.]+$/, '');
      this.S.uid = newUid(); this.fileHandle = null;
      this.source = { buf, ext, name: file.name, zUp };
      await this.setupProject(model, size, true);
    } catch (e) { console.error(e); this.progress(null); toast(e.message || 'Erro ao abrir o modelo', 'err', 6000); }
  }

  async loadDemo() {
    this.S.name = 'Demo';
    this.S.uid = newUid(); this.fileHandle = null;
    this.source = null;
    await this.setupProject(makeDemoModel(), 2048, true);
  }

  async newTileable(size = 1024) {
    this.S.name = 'Textura tileável'; this.S.uid = newUid(); this.fileHandle = null; this.source = null;
    await this.setupProject(makeTilePlane(), size, true);
    this.setLayout('2d');
    toast('Textura tileável: pinte na vista 2D, o pincel dá a volta nas bordas. Geradores também ficam sem emenda.', 'ok', 6000);
  }

  // ---------------- extras ----------------
  quickLight(kind) {
    if (!this.model) return;
    const params = kind === 'light' ? { shadow: '#86817c' } : { light: '#86817c' };
    this.addLayer('gen', 'light', { name: kind === 'light' ? 'Pincel de luz' : 'Pincel de sombra', mask: 'black', params, opacity: 1 });
    this.tex.editMask = true; this.applyPreset('round-soft'); this.setTool('brush'); this.ui.refreshLayers();
    toast(kind === 'light' ? 'Pinte onde a luz estilizada deve aparecer.' : 'Pinte onde a sombra estilizada deve aparecer.');
  }
  toggleRecord() {
    if (this.rec) { this.rec.stop(); return; }
    const stream = this.viewport.renderer.domElement.captureStream(30);
    const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9') ? 'video/webm;codecs=vp9' : 'video/webm';
    const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8e6 }); const chunks = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = () => { download(new Blob(chunks, { type: 'video/webm' }), `${this.S.name}-processo.webm`); this.rec = null; this.ui.refreshView(); toast('Vídeo do processo salvo', 'ok'); };
    rec.start(1000); this.rec = rec; this.ui.refreshView(); toast('Gravando o viewport… clique de novo para parar.');
    const keep = () => { if (!this.rec) return; this.viewport.needsRender = true; setTimeout(keep, 200); }; keep();
  }
  markBefore() {
    if (!this.model) return;
    const d = this.tex.display; if (!this.compareRT || this.compareRT.width !== d.width) { this.compareRT?.dispose(); this.compareRT = this.gpu.rt(d.width, d.height); }
    this.gpu.copy(d, this.compareRT); this.viewport.displayMat.uniforms.uCompare.value = this.compareRT.texture;
    this.setCompare(0.5); toast('"Antes" marcado. Arraste a barra para comparar.');
  }
  setCompare(f) {
    const vp = this.viewport; const pr = vp.renderer.getPixelRatio();
    this.compareF = f; vp.displayMat.uniforms.uSplit.value = f == null ? -1 : (vp.r3d.x + vp.r3d.w * f) * pr; vp.needsRender = true; this.ui.refreshCompare?.();
  }
  async batchExport() {
    const files = await pickFile('.paintretro,.zip', true); if (!files || !files.length) return;
    const fmt = 'png';
    await this.loadExportPrefs();
    const dir = this.canPickFolder ? await this.exportDirReady() : null; let nRep = 0;
    await this.runAutosave();
    const out = {}; let i = 0;
    for (const f of files) {
      this.progress(`Exportando ${++i}/${files.length}: ${f.name}`, i / files.length);
      try {
        await loadProjectBlob(this, f);
        const r = this.tex.retro; const size = r.enabled ? Math.min(r.res, this.tex.size) : this.tex.size;
        const c = this.tex.renderOutput(size, r.enabled, r.enabled ? r.down : 1);
        const b = await new Promise((res) => c.toBlob(res, 'image/png'));
        if (dir) { if ((await this.writeToExportDir(dir, `${this.S.name}.${fmt}`, b)) === 'replaced') nRep++; out[this.S.name] = true; }
        else out[`${this.S.name}.${fmt}`] = new Uint8Array(await b.arrayBuffer());
      } catch (e) { console.error(e); toast(`Falhou: ${f.name}`, 'err'); }
    }
    const { zipSync } = await import('three/examples/jsm/libs/fflate.module.js');
    if (dir) toast(`${Object.keys(out).length} textura(s) em ${dir.name}${nRep ? ` (${nRep} substituída(s))` : ''}`, 'ok', 5000);
    else download(new Blob([zipSync(out, { level: 0 })], { type: 'application/zip' }), 'texturas.zip');
    this.progress('Voltando ao projeto…', 0.95);
    const meta = await findAutosave(); if (meta) await recoverAutosave(this, meta).catch(() => {});
    this.progress(null); toast(`${Object.keys(out).length} texturas exportadas em texturas.zip`, 'ok');
  }

  async setupProject(model, size, defaultLayers) {
    this.progress('Preparando…', 0.03);
    await new Promise((r) => setTimeout(r, 30));
    this.history.clear();
    this.model = model; this.S.size = size;
    const n = model.parts.length; const rows = Math.ceil((n * 2 + 512) / 256); // headroom for splitting parts
    this.partsTex?.dispose();
    this.partsTex = new THREE.DataTexture(new Uint8Array(256 * rows * 4), 256, rows, THREE.RGBAFormat);
    this.partsTex.magFilter = this.partsTex.minFilter = THREE.NearestFilter;
    this.gpu.setUVMesh(model.geometry);
    this.updateParts();
    this.viewport.setModel(model, this.partsTex);
    await this.tex.init(size, model, this.partsTex, (t, p) => this.progress(t, p));
    this.viewport.setMaps(this.tex.display.texture, this.tex.aoMap.texture, this.tex.edgeMap.texture);
    this.viewport.setSelection(null, false);
    if (defaultLayers) {
      const base = this.tex.createLayer('gen', 'fill', { name: 'Base', params: { color: '#8b8475' } }); this.tex.insertLayer(base);
      const light = this.tex.createLayer('gen', 'light'); this.tex.insertLayer(light);
      const ed = this.tex.createLayer('gen', 'edges', { opacity: 0.55 }); this.tex.insertLayer(ed);
      const paint = this.tex.createLayer('paint', null, { name: 'Pintura' }); this.tex.insertLayer(paint);
    }
    this.progress(null);
    if (model.uvOutOfRange) toast('Alguns UVs estão fora de 0–1. Essas partes podem não pintar corretamente.', 'err', 7000);
    toast(`${model.tris.toLocaleString('pt-BR')} triângulos · ${model.parts.length} peças`, 'ok');
    this.unsaved = false;
    this.ui.refreshAll();
    if (defaultLayers) { this.unsaved = true; this.scheduleAutosave(200); }
  }

  updateParts() {
    if (!this.model) return;
    const d = this.partsTex.image.data;
    this.model.parts.forEach((p, i) => { d[i * 4] = p.visible ? 255 : 0; d[i * 4 + 1] = p.selected ? 255 : 0; d[i * 4 + 2] = p.selected ? 255 : 0; d[i * 4 + 3] = 255; });
    this.partsTex.needsUpdate = true;
    this.viewport.depthDirty = true; this.viewport.needsRender = true;
    this.viewport.displayMat.uniforms.uShowSel.value = this.S.tool === 'select' || (this.S.restrict && this.anySelected());
  }
  anySelected() { return this.model?.parts.some((p) => p.selected); }

  // Split parts into their UV islands (a part glued to another by shared vertices, e.g. a small piece welded to a lid).
  // The first island keeps the original id, the others become new parts, so existing ID masks stay valid.
  splitParts(ids, silent = false) {
    const m = this.model; if (!m || !ids.length) return 0;
    const g = m.geometry; const pa = g.attributes.partId; const ia = g.attributes.islandId; const n = pa.count;
    if (!m._origPart) m._origPart = Float32Array.from(pa.array);
    const want = new Set(ids); const firstIsl = new Map(); const pairId = new Map(); let added = 0;
    for (let i = 0; i < n; i++) {
      const p = pa.getX(i); if (!want.has(p)) continue;
      const isl = ia.getX(i);
      if (!firstIsl.has(p)) firstIsl.set(p, isl);
      if (firstIsl.get(p) === isl) continue;
      const key = p + ':' + isl; let id = pairId.get(key);
      if (id === undefined) {
        id = m.parts.length; pairId.set(key, id);
        const src = m.parts[p]; m.parts.push({ id, tris: 0, mesh: src.mesh, visible: src.visible, selected: false, name: `${src.name} · ilha ${[...pairId.keys()].filter((k) => k.startsWith(p + ':')).length + 1}` });
        added++;
      }
      pa.setX(i, id);
    }
    if (!added) { if (!silent) toast('Essas peças já têm uma ilha UV só: não há o que separar.'); return 0; }
    for (const p of m.parts) p.tris = 0;
    for (let t = 0; t < n / 3; t++) m.parts[pa.getX(t * 3)].tris++;
    pa.needsUpdate = true;
    const hi = this.viewport.uvHi?.geometry.attributes.partId; if (hi) { hi.array.set(pa.array); hi.needsUpdate = true; }
    this.ensurePartsTex();
    m.splitIds = [...new Set([...(m.splitIds || []), ...ids])];
    this.updateParts(); this.ui.refreshParts(); this.tex.changed(); this.dirtyDoc();
    if (!silent) toast(`Separado em ${added} peça(s) nova(s). Agora dá para selecionar cada pedaço sozinho.`, 'ok', 5000);
    return added;
  }
  restoreParts() {
    const m = this.model; if (!m?._origPart) return toast('As peças já estão no original.');
    const pa = m.geometry.attributes.partId; pa.array.set(m._origPart); pa.needsUpdate = true;
    const maxId = m._origPart.reduce((a, b) => Math.max(a, b), 0); m.parts.length = maxId + 1;
    for (const p of m.parts) p.tris = 0; for (let t = 0; t < pa.count / 3; t++) m.parts[pa.getX(t * 3)].tris++;
    const hi = this.viewport.uvHi?.geometry.attributes.partId; if (hi) { hi.array.set(pa.array); hi.needsUpdate = true; }
    m.splitIds = []; m._origPart = null;
    this.updateParts(); this.ui.refreshParts(); this.tex.changed(); this.dirtyDoc(); toast('Peças restauradas.');
  }
  ensurePartsTex() {
    const n = this.model.parts.length; if (n <= this.partsTex.image.width * this.partsTex.image.height) return;
    const rows = Math.ceil((n * 2) / 256); this.partsTex.dispose();
    this.partsTex = new THREE.DataTexture(new Uint8Array(256 * rows * 4), 256, rows, THREE.RGBAFormat);
    this.partsTex.magFilter = this.partsTex.minFilter = THREE.NearestFilter;
    this.viewport.displayMat.uniforms.uParts.value = this.partsTex; this.viewport.depthMat.uniforms.uParts.value = this.partsTex; this.tex.partsTex = this.partsTex;
  }

  // ---------------- parts ----------------
  selectPart(id, additive) {
    const ps = this.model.parts;
    if (id === null) { ps.forEach((p) => { p.selected = false; }); }
    else if (additive) ps[id].selected = !ps[id].selected;
    else { const was = ps[id].selected && ps.filter((p) => p.selected).length === 1; ps.forEach((p) => { p.selected = false; }); ps[id].selected = !was; }
    this.updateParts(); this.ui.refreshParts();
  }
  isolateSelected() {
    const ps = this.model.parts; if (!ps.some((p) => p.selected)) { toast('Selecione uma ou mais peças primeiro (ferramenta Selecionar peça, Q).'); return; }
    ps.forEach((p) => { p.visible = p.selected; }); this.updateParts(); this.ui.refreshParts();
  }
  hideSelected() { this.model.parts.forEach((p) => { if (p.selected) { p.visible = false; p.selected = false; } }); this.updateParts(); this.ui.refreshParts(); }
  showAll() { this.model.parts.forEach((p) => { p.visible = true; }); this.updateParts(); this.ui.refreshParts(); }
  invertSelection() { this.model.parts.forEach((p) => { if (p.visible) p.selected = !p.selected; }); this.updateParts(); this.ui.refreshParts(); }
  frameSelection() {
    if (!this.model) return;
    const sel = this.model.parts.filter((p) => p.selected).map((p) => p.id);
    if (!sel.length) { this.viewport.frame(); return; }
    const set = new Set(sel); const pos = this.model.geometry.attributes.position; const pid = this.model.geometry.attributes.partId;
    const box = new THREE.Box3(); const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) if (set.has(pid.getX(i))) box.expandByPoint(v.fromBufferAttribute(pos, i));
    this.viewport.frame(box);
  }

  // ---------------- tools / brush ----------------
  setTool(t) {
    if (this.placeMode) { this.placeMode = null; this.ui?.refreshProps(); }
    this.S.tool = t; if (this.viewport) { this.viewport.displayMat.uniforms.uHover.value = -1; this.viewport.needsRender = true; } this.updateParts(); this.ui.refreshTools(); this.updateCursorStyle();
  }
  applyPreset(id) {
    const p = BRUSH_PRESETS.find((b) => b.id === id); if (!p) return;
    const keep = {}; for (const k of KEEP_KEYS) keep[k] = this.S.brush[k];
    this.S.brush = { ...DEFAULT_BRUSH, ...keep, ...p, presetId: id };
    delete this.S.brush.id; delete this.S.brush.name;
    this.painter.setBrush(this.S.brush);
    this.ui?.refreshBrush();
  }
  brushChanged() { this.painter.setBrush(this.S.brush); this.pLUT = buildLUT(this.S.brush.pcurve || DEFAULT_BRUSH.pcurve); }
  setColor(hex, which = 1) { if (which === 1) this.S.color = hex; else this.S.color2 = hex; this.ui.refreshSwatches(); }
  swapColors() { [this.S.color, this.S.color2] = [this.S.color2, this.S.color]; this.ui.refreshSwatches(); this.ui.colorPicker?.set(this.S.color); }

  // ---------------- layers ----------------
  addLayer(type, genType, opts = {}) {
    if (!this.model) return toast('Abra um modelo primeiro.');
    // a second stylized light adds to the first one (keeps the colour's hue) instead of multiplying over it
    let extraLight = false;
    if (genType === 'light' && opts.blend === undefined && this.tex.layers.some((l) => l.type === 'gen' && l.genType === 'light' && l.visible)) {
      extraLight = true; opts = { ...opts, blend: 15, name: opts.name || 'Luz adicional', params: { fill: 0, floorV: 0, ...(opts.params || {}) } };
    }
    const L = this.tex.createLayer(type, genType, opts);
    const idx = this.tex.insertLayer(L, extraLight ? this.tex.layers.length : null);
    if (extraLight) toast('Luz adicional: soma com a luz principal e devolve a cor original onde ela ilumina (mesclagem "Luz adicional").', 'info', 5000);
    this.pushStruct('Nova camada', () => { this.tex.removeLayer(L); }, () => { this.tex.insertLayer(L, idx); }, () => { if (!this.tex.layers.includes(L)) { L.content.dispose(); L.mask?.dispose(); } });
    this.dirtyDoc();
    return L;
  }
  deleteLayer(L = this.tex.active) {
    if (!L) return;
    if (L.type === 'group') {
      const all = [...this.tex.descendants(L), L]; const snap = [...this.tex.layers];
      this.tex.layers = this.tex.layers.filter((l) => !all.includes(l)); this.tex.activeId = this.tex.layers[this.tex.layers.length - 1]?.id ?? null; this.tex.changed();
      const after = [...this.tex.layers];
      this.pushStruct('Apagar grupo', () => { this.tex.layers = [...snap]; this.tex.activeId = L.id; this.tex.changed(); }, () => { this.tex.layers = [...after]; this.tex.changed(); });
      this.dirtyDoc(); return;
    }
    const idx = this.tex.removeLayer(L);
    this.pushStruct('Apagar camada', () => { this.tex.insertLayer(L, idx); }, () => { this.tex.removeLayer(L); }, () => { if (!this.tex.layers.includes(L)) { L.content.dispose(); L.mask?.dispose(); } });
    this.dirtyDoc();
  }
  // Copy of a single layer (content, mask, smart mask, params). Not inserted.
  cloneLayer(L, name = L.name) {
    const T = this.tex;
    const C = T.createLayer(L.type, L.genType, { name, params: L.params ? structuredClone(L.params) : undefined, opacity: L.opacity, blend: L.blend, adjType: L.adjType, parent: L.parent, noRegen: true });
    C.visible = L.visible; C.collapsed = L.collapsed;
    if (L.envTex) { C.envTex = L.envTex; C.envName = L.envName; C.envFile = L.envFile; }
    if (L.type === 'paint') this.gpu.copy(L.content, C.content);
    if (L.type === 'gen') T.regenerate(C);
    if (L.mask) { T.addMask(C, 1); this.gpu.copy(L.mask, C.mask); }
    if (L.mgen) { C.mgen = structuredClone(L.mgen); T.regenMaskGen(C); }
    if (L.src) { C.src = T.newSrcRT(); this.gpu.copy(L.src, C.src); C.xf = structuredClone(L.xf); }
    if (L.fx) C.fx = structuredClone(L.fx);
    return C;
  }
  disposeLayer(L) { L.content?.dispose(); L.mask?.dispose(); L.mgRT?.dispose(); L.src?.dispose(); }

  // ---------------- texture layer (scale / repeat) and per-layer modifiers ----------------
  toTextureLayer(L = this.tex.active) {
    if (!L || L.type !== 'paint' || L.src) return;
    const T = this.tex; const old = T.toTextureLayer(L); const st = { content: L.content, src: L.src, xf: L.xf };
    const set = (o) => { L.content = o.content; L.src = o.src; L.xf = o.xf; L.rev++; T.changed(); this.ui.refreshProps(); this.ui.thumbsDirty = true; };
    this.pushStruct('Escala e repetição', () => set({ content: old, src: null, xf: null }), () => set(st), () => { if (L.content !== old) old.dispose(); if (L.src !== st.src) { st.src.dispose(); st.content.dispose(); } });
    this.ui.refreshProps(); this.ui.thumbsDirty = true; this.dirtyDoc();
    toast('Textura com escala e repetição: o que você pintar nesta camada fica por cima dela.', 'ok', 4000);
  }
  flattenTexture(L = this.tex.active) {
    if (!L?.src) return;
    const T = this.tex; const old = T.flattenTexture(L); const st = { content: L.content, src: null, xf: null };
    const set = (o) => { L.content = o.content; L.src = o.src; L.xf = o.xf; L.rev++; T.changed(); this.ui.refreshProps(); this.ui.thumbsDirty = true; };
    this.pushStruct('Fixar textura', () => set(old), () => set(st), () => { if (L.content !== st.content && L.src === old.src) st.content.dispose(); else if (L.src !== old.src) { old.src.dispose(); old.content.dispose(); } });
    this.ui.refreshProps(); this.ui.thumbsDirty = true; this.dirtyDoc();
  }
  // xf change; before given = commit (undo step)
  setXf(L, patch, before) {
    L.xf = { ...(L.xf || {}), ...patch }; L.rev++; this.tex.dirty = true; this.ui.thumbsDirty = true;
    if (before) {
      const after = structuredClone(L.xf);
      if (JSON.stringify(before) !== JSON.stringify(after)) this.pushStruct('Escala da textura', () => { L.xf = structuredClone(before); L.rev++; this.tex.changed(); this.ui.refreshProps(); }, () => { L.xf = structuredClone(after); L.rev++; this.tex.changed(); this.ui.refreshProps(); });
      this.tex.changed(); this.dirtyDoc();
    }
  }
  // fx list change; before given = commit (undo step)
  setFx(L, fx, before, label = 'Ajuste da camada') {
    L.fx = fx; L.rev++; this.tex.dirty = true; this.ui.thumbsDirty = true;
    if (before !== undefined) {
      const after = structuredClone(L.fx);
      if (JSON.stringify(before) !== JSON.stringify(after)) this.pushStruct(label, () => { L.fx = structuredClone(before); L.rev++; this.tex.changed(); this.ui.refreshProps(); }, () => { L.fx = structuredClone(after); L.rev++; this.tex.changed(); this.ui.refreshProps(); });
      this.tex.changed(); this.dirtyDoc();
    }
  }
  // mask painting: X switches between pure white and pure black
  toggleMaskColor() {
    this.tex.maskBlack = !this.tex.maskBlack; this.ui.refreshSwatches?.(); this.ui.refreshProps?.();
    toast(this.tex.maskBlack ? 'Máscara: pintando PRETO (esconde)' : 'Máscara: pintando BRANCO (mostra)', 'info', 1500);
  }
  inMaskMode() { const i = this.tex.strokeTargetInfo(); return !!i && (i.target === 'mask' || i.target === 'needmask'); }

  duplicateLayer(L = this.tex.active) {
    if (!L) return;
    const T = this.tex;
    if (L.type === 'group') {
      const members = [...T.descendants(L), L]; const ordered = T.layers.filter((l) => members.includes(l));
      const idMap = new Map(); const pairs = ordered.map((src) => { const c = this.cloneLayer(src, src === L ? L.name + ' cópia' : src.name); idMap.set(src.id, c.id); return [src, c]; });
      for (const [src, c] of pairs) c.parent = src === L ? L.parent : idMap.get(src.parent) ?? null;
      const copies = pairs.map((p) => p[1]);
      const snap = [...T.layers]; const act = T.activeId;
      T.layers.splice(T.layers.indexOf(L) + 1, 0, ...copies); T.activeId = idMap.get(L.id); T.editMask = false; T.changed();
      const after = [...T.layers];
      this.pushStruct('Duplicar grupo', () => { T.layers = [...snap]; T.activeId = act; T.changed(); }, () => { T.layers = [...after]; T.activeId = idMap.get(L.id); T.changed(); }, () => { for (const c of copies) if (!T.layers.includes(c)) this.disposeLayer(c); });
      this.dirtyDoc(); toast(`Grupo duplicado (${copies.length} camadas)`, 'ok');
      return;
    }
    const C = this.cloneLayer(L, L.name + ' cópia');
    const idx = T.layers.indexOf(L) + 1; T.insertLayer(C, idx);
    this.pushStruct('Duplicar camada', () => T.removeLayer(C), () => T.insertLayer(C, idx), () => { if (!T.layers.includes(C)) this.disposeLayer(C); });
    this.dirtyDoc();
  }
  moveLayer(L, newIndex) {
    const from = this.tex.layers.indexOf(L); if (from < 0 || from === newIndex) return;
    const apply = (a, b) => { this.tex.layers.splice(a, 1); this.tex.layers.splice(b, 0, L); this.tex.changed(); };
    apply(from, newIndex);
    this.pushStruct('Mover camada', () => apply(newIndex, from), () => apply(from, newIndex));
    this.dirtyDoc();
  }
  addMask(value, L = this.tex.active) {
    if (!L) return; if (L.mask) return toast('A camada já tem máscara.');
    this.tex.addMask(L, value); this.tex.editMask = true; L.mask._ver = 1;
    const m = L.mask;
    this.pushStruct('Adicionar máscara', () => { L.mask = null; this.tex.editMask = false; L.rev++; this.tex.changed(); }, () => { L.mask = m; L.rev++; this.tex.changed(); }, () => { if (L.mask !== m) m.dispose(); });
    this.tex.changed(); this.dirtyDoc();
  }
  // ---------------- ID masks: click objects to put them in this layer's / folder's mask ----------------
  idOf(hit, mode) {
    const g = this.model.geometry; const vi = hit.faceRef.a;
    return mode === 0 ? hit.part : mode === 2 ? g.attributes.islandId.getX(vi) : g.attributes.meshId.getX(vi);
  }
  setIdMask(L, ids, mode, label = 'Máscara por ID') {
    const prev = L.idMask ? { ...L.idMask, ids: [...L.idMask.ids] } : null;
    const next = { mode, ids: [...ids] };
    const old = L.mask; L.mask = this.tex.buildIdMask(next.ids, mode); L.idMask = next; L.rev++; this.tex.changed();
    const after = () => { this.tex.dirty = true; this.ui.thumbsDirty = true; this.ui.refreshProps(); };
    if (old) {
      const e = pixelEntry(label, L, 'mask', old, after);
      const sw = e.swap; e.swap = () => { sw(); const t = L.idMask; L.idMask = e._id; e._id = t; }; e._id = prev;
      this.history.push(e);
    } else {
      const m = L.mask;
      this.pushStruct(label, () => { L.mask = null; L.idMask = prev; L.rev++; this.tex.changed(); after(); }, () => { L.mask = m; L.idMask = next; L.rev++; this.tex.changed(); after(); }, () => { if (L.mask !== m) m.dispose(); });
    }
    this.ui.thumbsDirty = true; this.dirtyDoc(); this.ui.refreshProps(); this.ui.refreshLayers();
  }
  toggleIdPick(L = this.tex.active) {
    if (!L) return;
    if (this.idPick === L.id) { this.idPick = null; toast('Escolha por ID encerrada'); }
    else {
      this.idPick = L.id; if (!L.idMask) L.idMask = { mode: 0, ids: [] };
      toast('Clique nos objetos para colocar/tirar desta máscara · Esc ou o botão para terminar', 'info', 5000);
    }
    this.ui.refreshProps(); this.viewport.needsRender = true;
  }
  idPickClick(reg) {
    const L = this.tex.layers.find((l) => l.id === this.idPick); if (!L) { this.idPick = null; return; }
    const hit = this.viewport.pickAt(reg); if (!hit) return;
    const mode = L.idMask?.mode ?? 0; const id = this.idOf(hit, mode);
    const ids = new Set(L.idMask?.ids || []);
    const added = !ids.has(id); if (added) ids.add(id); else ids.delete(id);
    this.setIdMask(L, [...ids], mode, added ? 'Adicionar ao ID' : 'Tirar do ID');
    const nm = mode === 0 ? (this.model.parts[id]?.name || 'peça ' + id) : (mode === 2 ? 'ilha ' + id : 'material ' + id);
    toast((added ? '+ ' : '− ') + nm + ' · ' + L.name, 'ok', 1500);
  }
  // one folder per material (Madeira, Metal, Plástico…) with an empty ID mask, ready to pick objects
  newMaterialFolder(name) {
    const G = this.addGroup(false); if (!G) return; G.name = name || 'Material';
    // material folders go under the lighting layers, so the stylized light still shades them
    const T = this.tex; const lightIdx = T.layers.findIndex((l) => l.parent == null && l.type === 'gen' && l.genType === 'light');
    if (G.parent == null && lightIdx >= 0 && T.layers.indexOf(G) > lightIdx) this.moveLayer(G, lightIdx);
    this.tex.activeId = G.id; this.setIdMask(G, [], G.idMask?.mode ?? 0, 'Pasta de material');
    const base = SMART_MATERIALS.find((m) => m.id === FOLDER_DEFAULTS[G.name]); if (base) this.applySmartMaterial(base, G);
    this.idPick = G.id; this.ui.refreshLayers(); this.ui.refreshProps();
    toast(`Pasta "${G.name}" criada. Clique nos objetos que são ${G.name.toLowerCase()}.`, 'ok', 5000);
  }

  // X (with the mouse over the layers panel) or Delete: removes the selected mask if it is in mask-edit mode, otherwise the layer/group
  deleteSelected() {
    const L = this.tex.active; if (!L) return;
    const many = this.selectedLayers(); if (many.length > 1) { for (const l of [...many].reverse()) if (this.tex.layers.includes(l)) this.deleteLayer(l); this.layerSel = null; toast(`${many.length} camadas apagadas (Ctrl+Z desfaz)`); this.ui.refreshLayers(); return; }
    if (L.mask && this.tex.editMask) { this.removeMask(L); toast('Máscara apagada (Ctrl+Z desfaz)'); }
    else { this.deleteLayer(L); toast((L.type === 'group' ? 'Grupo' : 'Camada') + ' apagada (Ctrl+Z desfaz)'); }
    this.ui.refreshLayers();
  }
  removeMask(L = this.tex.active) {
    if (!L?.mask) return; const m = L.mask; L.mask = null; this.tex.editMask = false; L.rev++; this.tex.changed();
    this.pushStruct('Remover máscara', () => { L.mask = m; L.rev++; this.tex.changed(); }, () => { L.mask = null; L.rev++; this.tex.changed(); }, () => { if (L.mask !== m) m.dispose(); });
    this.dirtyDoc();
  }
  // ---------------- smart materials ----------------
  // ---------------- GPU in use ----------------
  // The page always asks the browser for the high-performance GPU (powerPreference). Which GPU the browser really
  // uses on a laptop with two GPUs is decided by Windows per program, so we show it and explain how to switch.
  detectGPU() {
    const gl = this.gpu.r.getContext(); let name = 'GPU';
    try { const ext = gl.getExtension('WEBGL_debug_renderer_info'); name = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER); } catch { /* ignore */ }
    const clean = String(name).replace(/^ANGLE \(/, '').replace(/\)$/, '').replace(/Direct3D.*$/i, '').replace(/,\s*$/, '').replace(/^(NVIDIA|AMD|Intel)[^,]*,\s*/i, '').replace(/\(0x[0-9a-f]+\)/ig, '').trim();
    const soft = /swiftshader|llvmpipe|basic render|software|microsoft basic/i.test(name);
    const integrated = !soft && /intel|uhd|iris|hd graphics|radeon\(tm\) graphics|radeon graphics|vega \d+ graphics|apple m\d/i.test(name) && !/arc a\d/i.test(name);
    this.gpuName = clean || name; this.gpuKind = soft ? 'soft' : integrated ? 'integrated' : 'ok';
    this.ui.setGPU?.(this.gpuName.slice(0, 40), this.gpuKind);
    if (this.gpuKind !== 'ok') toast(soft ? 'O navegador está desenhando SEM placa de vídeo (modo software): tudo fica muito lento. Clique no aviso da barra de baixo.' : `Usando a placa integrada (${this.gpuName}). Se o PC tiver placa de vídeo dedicada, clique no aviso da barra de baixo para usar ela.`, 'warn', 9000);
  }
  gpuHelp() {
    const soft = this.gpuKind === 'soft';
    modal({ title: 'Usar a placa de vídeo', icon: 'cpu', body: h('div', { style: { maxWidth: '520px', lineHeight: 1.55, fontSize: '13px' } },
      h('p', {}, h('b', {}, 'Em uso agora: '), this.gpuName || '—'),
      h('p', {}, 'O PaintRetro já pede ao navegador a placa de alto desempenho. Mas quem escolhe qual placa o navegador usa é o Windows, por programa. Para garantir:'),
      h('ol', { style: { paddingLeft: '18px' } },
        h('li', {}, 'Windows: Configurações → Sistema → Tela → Elementos gráficos.'),
        h('li', {}, 'Adicione o seu navegador (Chrome: chrome.exe · Edge: msedge.exe). O app instalado usa o mesmo programa.'),
        h('li', {}, 'Clique nele → Opções → "Alto desempenho" (a sua placa dedicada) → Salvar.'),
        h('li', {}, 'Feche TODAS as janelas do navegador e abra de novo.')),
      soft ? h('p', { style: { color: '#ffb454' } }, 'Modo software: verifique também se a aceleração está ligada — Chrome: chrome://settings/system · Edge: edge://settings/system → "Usar aceleração de gráficos quando disponível" ligado → Reiniciar. E atualize o driver da placa de vídeo.') : null,
      h('p', { style: { opacity: 0.7 } }, 'Placa NVIDIA: também dá pelo Painel de Controle NVIDIA → Gerenciar configurações 3D → Configurações do programa → navegador → "Processador NVIDIA de alto desempenho".')) });
  }

  // ---------------- texture library ----------------
  texRefCanvas(ref) { return refCanvas(ref); }
  texUserList() { return userTextures(); }
  texCats() { return TEX_CATS; }
  texLibItems() { return TEXLIB; }
  texInfo(ref) {
    if (ref?.startsWith('lib:')) return TEXLIB.find((t) => t.id === ref.slice(4));
    return { id: ref?.slice(5), name: this._userTexNames?.[ref?.slice(5)] || 'Minha textura', kind: 'tile' };
  }
  texApply(ref, name) {
    if (!this.model) return toast('Abra um modelo primeiro.');
    const A0 = this.tex.active; const G = A0?.type === 'group' ? A0 : null;
    const L = this.addLayer('gen', 'texproj', { name: name || 'Textura', params: { img: ref } });
    if (G && L) { L.parent = G.id; const T = this.tex; T.layers.splice(T.layers.indexOf(L), 1); T.layers.splice(T.layers.indexOf(G), 0, L); T.changed(); this.ui.refreshLayers(); }
    toast(`"${name}" aplicada em triplanar${G ? ` dentro de "${G.name}"` : ''}. Ajuste repetições e mistura nas propriedades.`, 'ok', 4500);
  }
  async texStamp(ref) {
    const c = await refCanvas(ref); if (!c) return;
    this.useStamp(c, 'tex-' + ref.replace(/[^a-z0-9]/gi, ''), true);
    this.setTool('stamp'); toast('Carimbo pronto: arraste no modelo (distância = tamanho, direção = giro). Também dá para pintar com o pincel.', 'info', 5000);
  }
  async texPlaceUV(ref, name) {
    const c = await refCanvas(ref); if (!c) return;
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    this.uvPlacer.start(new File([blob], (name || 'textura') + '.png', { type: 'image/png' }));
  }
  async texDownload(ref, name) { const c = await refCanvas(ref); if (!c) return; const blob = await new Promise((r) => c.toBlob(r, 'image/png')); download(blob, (name || 'textura') + '.png'); }
  async importUserTexture() {
    const f = await pickFile('image/*'); if (!f) return;
    await addUserTexture(f); toast(`"${f.name}" adicionada às suas texturas`, 'ok'); this.ui.refreshTexLib?.();
  }
  async removeUserTexture(id) { await deleteUserTexture(id); this.ui.refreshTexLib?.(); }
  texMenu(anchor, ref, it) {
    const isDecal = it?.kind === 'decal';
    menu(anchor, [
      ...(!isDecal ? [{ icon: 'box', label: 'Aplicar no modelo (triplanar)', run: () => this.texApply(ref, it?.name) }] : []),
      { icon: 'stamp', label: isDecal ? 'Carimbar no modelo' : 'Usar como carimbo / pincel', run: () => this.texStamp(ref) },
      { icon: 'image-plus', label: 'Posicionar na UV', run: () => this.texPlaceUV(ref, it?.name) },
      { icon: 'download', label: 'Baixar PNG', run: () => this.texDownload(ref, it?.name) },
      ...(ref.startsWith('user:') ? ['-', { icon: 'trash-2', label: 'Remover das minhas texturas', run: () => this.removeUserTexture(ref.slice(5)) }] : []),
    ]);
  }
  // choose a texture (for the "Textura" parameter of a projected-texture layer)
  async pickTexture(cb) {
    const user = await userTextures();
    const grid = h('div.texgrid', { style: { maxHeight: '60vh', overflow: 'auto' } });
    const add = (ref, name) => { const th = h('canvas.texthumb', { width: 96, height: 96 }); const b = h('button.texitem', { onclick: () => { md.close(); cb(ref, name); } }, th, h('span', {}, name)); grid.append(b); refCanvas(ref).then((c) => c && th.getContext('2d').drawImage(c, 0, 0, 96, 96)); };
    for (const t of user) add('user:' + t.id, t.name);
    for (const t of TEXLIB.filter((t) => t.kind === 'tile')) add('lib:' + t.id, t.name);
    const md = modal({ title: 'Escolher textura', icon: 'image', body: grid });
  }

  // "baked shader" adjustment on top of a folder's content (metal / roughness / paint relief)
  addShaderLayer(G, params, name) {
    const T = this.tex; const L = T.createLayer('adjust', null, { adjType: 'pbr', params, name: name || 'Shader gravado' });
    if (G) { L.parent = G.id; L._parentSet = true; const idx = T.layers.indexOf(G); T.layers.splice(idx, 0, L); }
    else T.insertLayer(L);
    T.activeId = L.id; T.changed();
    this.pushStruct('Shader gravado', () => T.removeLayer(L), () => { if (G) { T.layers.splice(T.layers.indexOf(G), 0, L); T.changed(); } else T.insertLayer(L); });
    this.dirtyDoc(); this.ui.refreshLayers(); this.ui.refreshProps();
  }
  smartById(id) { return SMART_MATERIALS.find((m) => m.id === id); }
  // into: a folder to put the material inside (defaults to the active folder, if one is selected)
  async smartMenu(anchor, into) {
    const user = await userMaterials();
    const G = into !== undefined ? into : (this.tex.active?.type === 'group' ? this.tex.active : null);
    const SH = [['Metal polido', { metal: 1, rough: 0.2 }], ['Metal áspero', { metal: 1, rough: 0.6, bump: 0.8 }], ['Madeira', { metal: 0, rough: 0.8, bump: 1.2 }], ['Plástico', { metal: 0, rough: 0.4, bump: 0.3 }], ['Borracha', { metal: 0, rough: 0.95, bump: 0.6, spec: 0.3 }]];
    menu(anchor, [
      ...(user.length ? [...user.map((m) => ({ icon: 'star', label: m.name, run: () => this.applySmartMaterial(m, G) })), '-'] : []),
      ...SH.map(([n, p]) => ({ icon: 'gem', label: 'Shader gravado: ' + n, run: () => this.addShaderLayer(G, p, 'Shader · ' + n) })),
      '-',
      ...SMART_MATERIALS.filter((m) => m.cat === 'Metais').map((m) => ({ icon: m.icon, label: m.name, run: () => this.applySmartMaterial(m, G) })),
      '-',
      ...SMART_MATERIALS.filter((m) => m.cat !== 'Metais').map((m) => ({ icon: m.icon, label: m.name, run: () => this.applySmartMaterial(m, G) })),
      '-',
      ...(G ? [{ icon: 'package-plus', label: `Salvar "${G.name}" como smart material`, run: () => this.saveSmartMaterial(G) }] : []),
      { icon: 'package-plus', label: 'Salvar tudo como smart material', run: () => this.saveSmartMaterial(null) },
      { icon: 'library', label: 'Meus materiais…', run: () => this.manageSmartMaterials() },
      { icon: 'upload', label: 'Importar material (.json)', run: () => this.importSmartMaterial() },
    ]);
  }
  // into = an existing folder (e.g. a material folder with an ID mask): the base layers go inside it
  applySmartMaterial(m, into = null) {
    if (!this.model) return toast('Abra um modelo primeiro.');
    const T = this.tex; const snap = [...T.layers]; const act = T.activeId;
    if (into && into.type === 'group') {
      const kids = T.descendants(into); const first = kids.length ? Math.min(...kids.map((l) => T.layers.indexOf(l))) : T.layers.indexOf(into);
      const built = this.buildItems(m.items, into.id); T.layers.splice(first, 0, ...built);
      for (const L of built) if (L.mgen) T.regenMaskGen(L);
      T.activeId = into.id; T.changed();
      const after = [...T.layers];
      this.pushStruct('Material base', () => { T.layers = [...snap]; T.activeId = act; T.changed(); }, () => { T.layers = [...after]; T.activeId = into.id; T.changed(); });
      this.dirtyDoc(); this.ui.refreshLayers();
      toast(`Base "${m.name}" dentro de "${into.name}"`, 'ok');
      return;
    }
    const G = T.createLayer('group', null, { name: m.name }); G._parentSet = true; G.parent = null;
    const ai = T.layers.findIndex((l) => l.id === T.activeId);
    let idx = ai >= 0 ? ai + 1 : T.layers.length;
    const built = this.buildItems(m.items, G.id); T.layers.splice(idx, 0, ...built); idx += built.length;
    for (const L of built) if (L.mgen) T.regenMaskGen(L);
    T.layers.splice(idx, 0, G); T.activeId = G.id; T.editMask = false;
    if (this.anySelected()) { T.addMask(G, 0); T.beginLiveStroke(new THREE.Vector3(1, 1, 1), false); T.fillParts(0, 1); const r = T.commitStroke(); r?.rt.dispose(); }
    T.changed();
    const after = [...T.layers];
    this.pushStruct('Smart material', () => { T.layers = [...snap]; T.activeId = act; T.changed(); }, () => { T.layers = [...after]; T.activeId = G.id; T.changed(); });
    this.dirtyDoc();
    toast(`"${m.name}" aplicado${this.anySelected() ? ' nas peças selecionadas' : ''}`, 'ok');
  }
  // Full material construction: nested folders, generators, adjustments (incl. baked shader), smart masks, blend,
  // opacity and visibility. Paint strokes and ID masks are tied to one model's UV/parts, so they are left out.
  serializeLayers(list) {
    const T = this.tex; const out = [];
    for (const l of list) {
      const base = { name: l.name, opacity: l.opacity, blend: l.blend, visible: l.visible !== false, mgen: l.mgen ? structuredClone(l.mgen) : null };
      if (l.type === 'group') out.push({ ...base, type: 'group', children: this.serializeLayers(T.layers.filter((c) => c.parent === l.id)) });
      else if (l.type === 'gen') out.push({ ...base, type: 'gen', gen: l.genType, params: structuredClone(l.params) });
      else if (l.type === 'adjust') out.push({ ...base, type: 'adjust', adj: l.adjType, params: structuredClone(l.params) });
    }
    return out;
  }
  countItems(items) { return items.reduce((n, it) => n + (it.type === 'group' ? 1 + this.countItems(it.children || []) : 1), 0); }
  serializeGroup(G) {
    const T = this.tex;
    const items = G ? this.serializeLayers(T.layers.filter((l) => l.parent === G.id)) : this.serializeLayers(T.layers.filter((l) => l.parent == null && !(l.type === 'gen' && l.genType === 'fill' && l.name === 'Base')));
    const skipped = (G ? T.descendants(G) : T.layers).filter((l) => l.type === 'paint').length;
    return { id: 'u' + Date.now(), name: G ? G.name : (this.projectName || 'Material completo'), icon: 'package', v: 2, items, skipped };
  }
  async saveSmartMaterial(G) {
    const m = this.serializeGroup(G);
    if (!m.items.length) return toast('Não há geradores, ajustes ou pastas para salvar (camadas de pintura não entram).', 'err');
    const name = prompt('Nome do smart material:', m.name); if (name === null) return; m.name = name.trim() || m.name;
    const skipped = m.skipped; delete m.skipped;
    await saveUserMaterial(m);
    download(new Blob([JSON.stringify({ app: 'PaintRetro', kind: 'smartmaterial', material: m }, null, 2)], { type: 'application/json' }), `${m.name}.material.json`);
    toast(`Smart material "${m.name}" salvo: ${this.countItems(m.items)} camada(s).` + (skipped ? ` ${skipped} camada(s) de pintura à mão ficaram de fora (dependem da UV deste modelo).` : '') + ' Também baixado como .json.', 'ok', 7000);
  }
  // create layers for a (possibly nested) item list, returned bottom→top, children before their folder
  buildItems(items, parentId) {
    const T = this.tex; const out = [];
    for (const it of items) {
      let L;
      if (it.type === 'group') L = T.createLayer('group', null, { name: it.name, opacity: it.opacity ?? 1, blend: it.blend ?? 0 });
      else if (it.type === 'adjust') L = T.createLayer('adjust', null, { adjType: it.adj, params: structuredClone(it.params || {}), opacity: it.opacity, name: it.name });
      else if (GENERATORS[it.gen]) L = T.createLayer('gen', it.gen, { params: structuredClone(it.params || {}), opacity: it.opacity, blend: it.blend, name: it.name });
      else continue;
      L.parent = parentId; L._parentSet = true; L.visible = it.visible !== false;
      if (it.type === 'group') out.push(...this.buildItems(it.children || [], L.id));
      out.push(L);
      if (it.mgen) { L.mgen = structuredClone(it.mgen); }
    }
    return out;
  }
  async importSmartMaterial() {
    const f = await pickFile('.json'); if (!f) return;
    try { const j = JSON.parse(await f.text()); const m = j.material || j; if (!m.items) throw new Error(); m.id = 'u' + Date.now(); await saveUserMaterial(m); toast(`Material "${m.name}" importado`, 'ok'); }
    catch { toast('Arquivo de material inválido', 'err'); }
  }
  async manageSmartMaterials() {
    const list = await userMaterials();
    const md = modal({ title: 'Materiais salvos', icon: 'package', body: h('div', {},
      h('div.hint', { style: { marginBottom: '10px' } }, 'Ficam guardados neste navegador e aparecem no menu de materiais de qualquer projeto. Use "Baixar" para levar a outro computador e "Importar" para trazer.'),
      h('div.plist', {}, list.length ? list.map((m) => h('div.pitem', {}, h('span.nm', {}, m.name), h('span.hint', {}, `${this.countItems(m.items)} camadas`),
        h('button.ib.sm', { tip: 'Aplicar neste projeto', onclick: () => { md.close(); this.applySmartMaterial(m, this.tex.active?.type === 'group' ? this.tex.active : null); } }, icon('play')),
        h('button.ib.sm', { tip: 'Baixar (.json)', onclick: () => download(new Blob([JSON.stringify({ app: 'PaintRetro', kind: 'smartmaterial', material: m }, null, 2)], { type: 'application/json' }), `${m.name}.material.json`) }, icon('download')),
        h('button.ib.sm', { tip: 'Apagar', onclick: async () => { await deleteUserMaterial(m.id); md.close(); this.manageSmartMaterials(); } }, icon('trash-2')))) : h('div.hint', {}, 'Nenhum ainda. Clique com o botão direito numa pasta → "Salvar grupo como smart material", ou use "Salvar tudo como smart material".')),
      h('div.chips', { style: { marginTop: '12px' } },
        h('button.chip', { onclick: () => { md.close(); this.saveSmartMaterial(null); } }, icon('package-plus'), 'Salvar tudo como smart material'),
        h('button.chip', { onclick: () => { md.close(); this.importSmartMaterial(); } }, icon('upload'), 'Importar .json'))) });
  }

  // the light whose gizmo is shown: the active layer when it is a stylized light (and the gizmo is on)
  gizmoLight() { const L = this.tex?.active; return this.S.lightGizmo !== false && L && L.type === 'gen' && L.genType === 'light' && L.visible ? L : null; }

  // ---- multi-selection of layers (Ctrl+click toggles, Shift+click range) ----
  selectedLayers() {
    const T = this.tex; const ids = this.layerSel && this.layerSel.size ? this.layerSel : new Set([T.activeId]);
    return T.layers.filter((l) => ids.has(l.id));
  }
  // Ctrl+G: put the selected layers (or the active one) in a new folder, keeping their order
  groupSelected() {
    const T = this.tex; if (!this.model) return;
    let sel = this.selectedLayers(); if (!sel.length) return;
    const ancestorSelected = (l) => { let p = l.parent; while (p != null) { if (sel.some((x) => x.id === p)) return true; p = T.layers.find((x) => x.id === p)?.parent ?? null; } return false; };
    sel = sel.filter((l) => !ancestorSelected(l));
    const snap = T.layers.map((l) => [l, l.parent]);
    const top = sel[sel.length - 1]; const parent = top.parent ?? null;
    const blocks = sel.map((l) => (l.type === 'group' ? [...T.descendants(l), l] : [l]));
    const moving = new Set(blocks.flat());
    const anchorIdx = T.layers.indexOf(top) - [...moving].filter((l) => T.layers.indexOf(l) < T.layers.indexOf(top)).length;
    const rest = T.layers.filter((l) => !moving.has(l));
    const G = T.createLayer('group', null, { name: 'Grupo' }); G.parent = parent; G._parentSet = true;
    for (const l of sel) l.parent = G.id;
    const ordered = blocks.flat().sort((a, b) => T.layers.indexOf(a) - T.layers.indexOf(b));
    rest.splice(anchorIdx, 0, ...ordered, G);
    T.layers = rest; T.activeId = G.id; this.layerSel = new Set([G.id]); T.changed();
    const after = T.layers.map((l) => [l, l.parent]);
    const restore = (st) => { T.layers = st.map(([l]) => l); st.forEach(([l, p]) => { l.parent = p; }); T.changed(); this.ui.refreshLayers(); };
    this.pushStruct('Agrupar (Ctrl+G)', () => restore(snap), () => restore(after));
    this.dirtyDoc(); this.ui.refreshLayers(); this.ui.refreshProps();
    toast(`${sel.length} camada(s) agrupada(s) · duplo clique no nome para renomear · Ctrl+Shift+G desfaz o grupo`, 'ok', 3500);
    setTimeout(() => this.ui.renameLayer(G), 50);
  }
  ungroupFolder(G) {
    const T = this.tex; const snap = T.layers.map((l) => [l, l.parent]);
    for (const c of T.childrenOf(G.id)) c.parent = G.parent ?? null;
    T.layers = T.layers.filter((l) => l !== G); T.activeId = T.layers[T.layers.length - 1]?.id; T.changed();
    const after = T.layers.map((l) => [l, l.parent]);
    const restore = (st) => { T.layers = st.map(([l]) => l); st.forEach(([l, p]) => { l.parent = p; }); T.changed(); this.ui.refreshLayers(); };
    this.pushStruct('Desagrupar', () => restore(snap), () => restore(after));
    this.dirtyDoc(); this.ui.refreshLayers(); toast('Grupo desfeito');
  }

  addGroup(wrapActive) {
    if (!this.model) return;
    const A0 = this.tex.active;
    const G = this.tex.createLayer('group', null, { name: 'Grupo' });
    if (wrapActive && A0) {
      const prevParent = A0.parent; G.parent = prevParent; G._parentSet = true;
      const idx = this.tex.layers.indexOf(A0) + 1; this.tex.insertLayer(G, idx); A0.parent = G.id; this.tex.changed();
      this.pushStruct('Agrupar', () => { A0.parent = prevParent; this.tex.removeLayer(G); }, () => { this.tex.insertLayer(G, idx); A0.parent = G.id; this.tex.changed(); });
    } else {
      const idx = this.tex.insertLayer(G);
      this.pushStruct('Novo grupo', () => this.tex.removeLayer(G), () => this.tex.insertLayer(G, idx));
    }
    this.dirtyDoc(); return G;
  }
  ungroupLayer(L) {
    const G = this.tex.layers.find((l) => l.id === L.parent); if (!G) return;
    const before = L.parent; const from = this.tex.layers.indexOf(L);
    L.parent = G.parent; this.tex.layers.splice(from, 1); const gi = this.tex.layers.indexOf(G); this.tex.layers.splice(gi + 1, 0, L); this.tex.changed();
    this.pushStruct('Tirar do grupo', () => { const i = this.tex.layers.indexOf(L); this.tex.layers.splice(i, 1); this.tex.layers.splice(from, 0, L); L.parent = before; this.tex.changed(); }, () => { this.ungroupLayer(L); });
    this.dirtyDoc();
  }
  // Drag & drop in the layer list: onto a group = put inside it; onto a layer = place above it (same parent).
  dropLayer(src, target) {
    const T = this.tex; if (src.type === 'group' && (target === src || T.descendants(src).includes(target))) return;
    const snap = { order: [...T.layers], parent: src.parent };
    const moving = src.type === 'group' ? [...T.descendants(src), src] : [src];
    T.layers = T.layers.filter((l) => !moving.includes(l));
    const ti = T.layers.indexOf(target);
    if (target.type === 'group' && !target.collapsed) { src.parent = target.id; T.layers.splice(ti, 0, ...moving); }
    else { src.parent = target.parent; T.layers.splice(ti + 1, 0, ...moving); }
    T.changed();
    const after = { order: [...T.layers], parent: src.parent };
    this.pushStruct('Mover camada', () => { T.layers = [...snap.order]; src.parent = snap.parent; T.changed(); }, () => { T.layers = [...after.order]; src.parent = after.parent; T.changed(); });
    this.dirtyDoc();
  }

  setLayerProp(L, key, value, before) {
    L[key] = value; this.tex.changed();
    if (before !== undefined && before !== value) this.pushStruct('Propriedade', () => { L[key] = before; this.tex.changed(); }, () => { L[key] = value; this.tex.changed(); });
    this.dirtyDoc();
  }
  // Smart mask: mg = { type, params, mode } | null
  setMG(L, mg, before) {
    const apply = (v) => { L.mgen = v ? structuredClone(v) : null; this.tex.regenMaskGen(L); L.rev++; this.tex.changed(); this.ui.refreshProps(); };
    apply(mg);
    if (before !== undefined && JSON.stringify(before) !== JSON.stringify(mg)) this.pushStruct('Máscara inteligente', () => apply(before), () => apply(mg));
    this.dirtyDoc();
  }
  setMGParam(L, k, v, before) {
    L.mgen.params[k] = v; this.tex.regenMaskGen(L);
    if (before !== undefined && before !== v) { const after = v; this.pushStruct('Máscara inteligente', () => { L.mgen.params[k] = before; this.tex.regenMaskGen(L); this.ui.refreshProps(); }, () => { L.mgen.params[k] = after; this.tex.regenMaskGen(L); this.ui.refreshProps(); }); }
    this.dirtyDoc();
  }
  setMGMode(L, mode) {
    const before = structuredClone(L.mgen);
    if (mode === 3 && !L.mask) { this.addMask(0.5, L); toast('Máscara de intensidade criada (cinza = normal). Pincel aumenta, borracha diminui.'); }
    this.setMG(L, { ...L.mgen, mode }, before);
  }

  setParam(L, key, value, commitBefore) {
    // material generator in "highlight only" mode composites in Screen over the base colour below
    if (L.genType === 'pbrmat' && key === 'only' && commitBefore !== undefined) { L.blend = +value > 0.5 ? 2 : 0; this.ui.refreshLayers(); }
    L.params[key] = value;
    // live slider drag: coalesce to one quick preview per frame; release = full quality
    if (commitBefore === undefined) { (this._pendingRegen ||= new Set()).add(L); this.dirtyDoc(); return; }
    this._pendingRegen?.delete(L); this.tex.regenerate(L);
    if (commitBefore !== undefined && commitBefore !== value) {
      this.pushStruct('Parâmetro', () => { L.params[key] = commitBefore; this.tex.regenerate(L); this.ui.refreshProps(); }, () => { L.params[key] = value; this.tex.regenerate(L); this.ui.refreshProps(); });
    }
    this.dirtyDoc();
  }
  // Fill whole layer/mask (or the selected parts) with the current color through the stroke path (undoable)
  // raw: ignore the mask's black/white toggle (X), for the explicit "all white / all black" buttons
  fillLayer(onlySelection, erase = false, raw = false) {
    const info = this.ensureStrokeTarget(); if (!info) return;
    const mb = this.tex.maskBlack; if (raw) this.tex.maskBlack = false;
    this.tex.beginLiveStroke(new THREE.Vector3(...hex2rgb(this.S.color)), erase);
    this.tex.maskBlack = mb;
    if (onlySelection && this.anySelected()) this.tex.fillParts(0, 1);
    else this.gpu.fill(this.tex.strokeRT, [1, 1, 1, 1]);
    this.commitStroke(erase ? 'Limpar' : 'Preencher');
  }
  async placeImageOnUV() {
    if (!this.model) return toast('Abra um modelo primeiro.');
    const f = await pickFile('image/*'); if (f) this.uvPlacer.start(f);
  }
  async importImageLayer() {
    if (!this.model) return toast('Abra um modelo primeiro.');
    const f = await pickFile('image/*'); if (!f) return;
    const img = new Image(); img.src = URL.createObjectURL(f); await img.decode();
    const L = this.addLayer('paint', null, { name: f.name.replace(/\.[^.]+$/, '') });
    this.tex.uploadImage(img, L.content, true); L.rev++; this.tex.changed();
    URL.revokeObjectURL(img.src);
  }

  async genAction(L, id) {
    if (id === 'gizmo') { this.S.lightGizmo = this.S.lightGizmo === false; this.viewport.needsRender = true; return toast(this.S.lightGizmo === false ? 'Alça da luz escondida' : 'Alça da luz: arraste a bolinha no 3D · Shift+arrastar = distância'); }
    if (id === 'top') {
      if (L.parent != null) { const prev = L.parent; L.parent = null; this.pushStruct('Soltar da pasta', () => { L.parent = prev; this.tex.changed(); }, () => { L.parent = null; this.tex.changed(); }); }
      this.moveLayer(L, this.tex.layers.length - 1); this.ui.refreshLayers();
      return toast('Luz no topo: agora ilumina todas as camadas e pastas abaixo dela.', 'ok');
    }
    if (id === 'cam') {
      const d = this.viewport.camera.position.clone().sub(this.viewport.orbit.target).normalize();
      const before = { ...L.params };
      const kz = L.genType === 'light' ? ['az', 'el'] : ['vaz', 'vel'];
      L.params[kz[0]] = Math.round(Math.atan2(d.x, d.z) * 180 / Math.PI); L.params[kz[1]] = Math.round(Math.asin(d.y) * 180 / Math.PI);
      this.tex.regenerate(L); this.ui.refreshProps();
      const after = { ...L.params };
      this.pushStruct('Ângulo', () => { L.params = { ...before }; this.tex.regenerate(L); this.ui.refreshProps(); }, () => { L.params = { ...after }; this.tex.regenerate(L); this.ui.refreshProps(); });
      this.dirtyDoc();
    } else if (id === 'addpt') {
      this.placeMode = { L }; this.ui.refreshProps(); toast('Clique no modelo para adicionar focos de fogo. Esc termina.');
    } else if (id === 'clearpts') {
      const before = structuredClone(L.params.pts || []); L.params.pts = []; this.tex.regenerate(L); this.ui.refreshProps();
      this.pushStruct('Limpar focos', () => { L.params.pts = structuredClone(before); this.tex.regenerate(L); this.ui.refreshProps(); }, () => { L.params.pts = []; this.tex.regenerate(L); this.ui.refreshProps(); });
      this.dirtyDoc();
    } else if (id === 'load') {
      const f = await pickFile('.hdr,image/*'); if (!f) return;
      try {
        const bytes = new Uint8Array(await f.arrayBuffer());
        L.envTex?.dispose(); L.envTex = await envFromFile(f.name, bytes); L.envName = f.name; L.envFile = { name: f.name, bytes };
        L.params.env = 'custom'; this.tex.regenerate(L); this.ui.refreshProps(); this.dirtyDoc(); toast('Ambiente carregado', 'ok');
      } catch (e) { console.error(e); toast('Não consegui ler esse arquivo: ' + e.message, 'err'); }
    }
  }
  exportStyle() {
    const r = { ...this.tex.retro }; download(new Blob([JSON.stringify({ app: 'PaintRetro', kind: 'style', style: r }, null, 2)], { type: 'application/json' }), 'estilo-do-jogo.json');
  }
  async importStyle() {
    const f = await pickFile('.json'); if (!f) return;
    try { const j = JSON.parse(await f.text()); Object.assign(this.tex.retro, j.style || j); this.tex.makeDisplay(); this.tex.dirty = true; this.ui.refreshOutput(); this.ui.refreshView(); this.dirtyDoc(); toast('Estilo carregado', 'ok'); }
    catch (e) { toast('Arquivo de estilo inválido', 'err'); }
  }

  pushStruct(label, undo, redo, dispose) { this.history.push({ label, undo, redo, dispose, mem: 0 }); }
  undo() { if (this.stroking) return; this.history.undo(); this.tex.changed(); this.ui.refreshProps(); }
  redo() { if (this.stroking) return; this.history.redo(); this.tex.changed(); this.ui.refreshProps(); }
  dirtyDoc() { this.unsaved = true; this.ui.setSaveState('dirty'); this.scheduleAutosave(); }

  // ---------------- autosave ----------------
  scheduleAutosave(ms = 2000) {
    clearTimeout(this._asTimer); this._asPending = true;
    this._asTimer = setTimeout(() => this.runAutosave(), ms);
  }
  async runAutosave() {
    if (!this.model || !this.tex.ready || this.contextLost) return;
    if (this.stroking || this._asBusy) { this.scheduleAutosave(1500); return; }
    this._asBusy = true;
    try { await autosave(this); this._asPending = false; this.ui.setSaveState(this.unsaved ? 'auto' : 'saved'); this._asErr = false; }
    catch (e) { console.error(e); if (!this._asErr) toast('Falha no salvamento automático: ' + (e.message || e) + '. Use Ctrl+S.', 'err', 7000); this._asErr = true; }
    this._asBusy = false;
  }
  async checkRecovery() {
    persistStorage();
    const meta = await findAutosave(); if (!meta) return;
    const auto = sessionStorage.getItem('pr-autorecover'); sessionStorage.removeItem('pr-autorecover');
    const doIt = async () => { try { this.progress('Recuperando projeto…', 0.1); await recoverAutosave(this, meta); this.unsaved = true; this.ui.setSaveState('auto'); toast('Projeto recuperado do salvamento automático', 'ok'); } catch (e) { console.error(e); this.progress(null); toast('Não foi possível recuperar: ' + e.message, 'err', 7000); } };
    if (auto) return doIt();
    const when = new Date(meta.savedAt).toLocaleString('pt-BR');
    modal({ title: 'Recuperar trabalho?', icon: 'life-buoy', body: h('div', {}, h('div.hint', {}, 'Encontrei um salvamento automático:'), h('div', { style: { margin: '10px 0', fontWeight: 600, fontSize: '13px' } }, meta.name), h('div.hint', {}, `${meta.layers.length} camadas · ${meta.size}px · ${when}`)),
      actions: [{ label: 'Começar do zero' }, { label: 'Recuperar', icon: 'rotate-ccw', primary: true, run: doIt }] });
  }
  extraState() { return { layout: this.viewport.layout, sym: this.S.sym, splitParts: this.model?.splitIds || [] }; }
  restoreExtraState(x) { if (x.layout) this.setLayout(x.layout); if (x.sym != null) this.S.sym = x.sym; if (x.splitParts?.length) this.splitParts(x.splitParts, true); }
  markSavedFromLoad() { this.unsaved = false; this.ui.setSaveState('saved'); this.history.clear(); }

  ensureStrokeTarget() {
    const info = this.tex.strokeTargetInfo();
    if (!info) { toast('Crie uma camada para pintar.'); return null; }
    if (info.target === 'needmask') {
      this.addMask(0, info.L);
      toast('Máscara preta criada no gerador: pinte para revelar, borracha para esconder.');
    }
    return this.tex.strokeTargetInfo();
  }

  commitStroke(label) {
    const r = this.tex.commitStroke(); if (!r) return;
    this.history.push(pixelEntry(label, r.layer, r.key, r.rt, () => { this.tex.dirty = true; this.ui.thumbsDirty = true; }));
    this.ui.thumbsDirty = true; this.dirtyDoc();
  }

  // ---------------- input ----------------
  strokeCtx(region) {
    const vp = this.viewport;
    if (region.kind === '3d') {
      if (vp.depthDirty) vp.renderDepth();
      const right = new THREE.Vector3().setFromMatrixColumn(vp.camera.matrixWorld, 0);
      return { mode: '3d', camera: vp.camera, w: region.r.w, h: region.r.h, depthTex: vp.depthRT.depthTexture, sym: this.S.sym, restrict: this.S.restrict && this.anySelected(), right, hit: (x, gy) => vp.surfaceHit(x, region.r.h - gy) };
    }
    const v2 = vp.view2DTransform();
    return { mode: '2d', w: region.r.w, h: region.r.h, view2D: v2, texel: v2.scale / this.tex.size, tile: !!this.model?.tile, sym: this.S.sym, restrict: this.S.restrict && this.anySelected() };
  }

  pressure(e) {
    if (e.pointerType !== 'pen') return 1;
    const p = Math.max(0.001, e.pressure || 0);
    if (!this.pLUT) this.pLUT = buildLUT(this.S.brush.pcurve || DEFAULT_BRUSH.pcurve);
    return Math.max(0.001, applyLUT(this.pLUT, p));
  }
  penInfo(e, pt) {
    if (e.pointerType !== 'pen') return pt;
    let az = null, alt = null;
    if (e.azimuthAngle != null && e.altitudeAngle != null) { az = e.azimuthAngle; alt = e.altitudeAngle; }
    else if (e.tiltX || e.tiltY) { az = Math.atan2(e.tiltY, e.tiltX); alt = Math.PI / 2 - Math.max(Math.abs(e.tiltX), Math.abs(e.tiltY)) * Math.PI / 180; }
    if (az != null) pt.az = -az;
    if (alt != null) pt.alt = alt;
    if (e.twist) pt.tw = -e.twist * Math.PI / 180;
    return pt;
  }

  bindInput() {
    const el = this.ui.viewEl; const vp = this.viewport;
    let nav = null; let spaceDown = false;
    this._space = (v) => { spaceDown = v; };
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('pointerdown', (e) => {
      if (!this.model) return;
      // clicks on overlay controls (tool options bar, view buttons) must not start a stroke or capture the pointer
      if (e.target !== vp.renderer.domElement && e.target.closest?.('button, input, select, textarea, .toolopts, .vtools, .seg, .slider, .uvplace, .uvp-bar')) return;
      const reg = vp.regionAt(e.clientX, e.clientY); if (!reg) return;
      el.setPointerCapture(e.pointerId);
      const b = e.button;
      const navMode = (() => {
        if (b === 1) return reg.kind === '3d' ? 'pan' : 'pan2d';
        if ((e.ctrlKey || e.metaKey) && (b === 0 || b === 2) && this.isBrushTool()) return 'size';
        if (b === 2 && e.shiftKey && reg.kind === '3d') return 'light';
        if (b === 2 && e.altKey) return reg.kind === '3d' ? 'zoom' : 'zoom2d';
        if (b === 2) return reg.kind === '3d' ? 'orbit' : 'pan2d';
        if (b === 0 && (e.altKey || spaceDown)) return reg.kind === '3d' ? (e.shiftKey ? 'pan' : 'orbit') : 'pan2d';
        return null;
      })();
      // light gizmo: drag the sun/lamp handle in the 3D view
      const LG = this.gizmoLight();
      if (!navMode && b === 0 && LG && reg.kind === '3d' && vp.gizmoDist(reg.x, reg.y) < 18) {
        const pr = LG.params; this.gdrag = { L: LG, before: { az: pr.az, el: pr.el, dist: pr.dist }, sy: e.clientY, d0: pr.dist ?? 1.6, rad: vp.lightPos(pr).pos.length(), t: 0 };
        return;
      }
      if (navMode) { nav = { mode: navMode, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, reg, alt: e.altKey && b === 0, shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey, size0: this.S.brush.size, hard0: this.S.brush.hardness, flow0: this.S.brush.flow }; return; }
      if (b !== 0 && !(e.pointerType === 'pen' && b === 5)) return;
      if (this.placeMode && reg.kind === '3d') {
        const hit = vp.surfaceHit(reg.x, reg.y); if (!hit) return;
        const L = this.placeMode.L; const before = structuredClone(L.params.pts || []);
        L.params.pts = [...before, [hit.point.x, hit.point.y, hit.point.z, 1]].slice(-16); this.tex.regenerate(L); this.ui.refreshProps();
        const after = structuredClone(L.params.pts);
        this.pushStruct('Foco de fogo', () => { L.params.pts = structuredClone(before); this.tex.regenerate(L); this.ui.refreshProps(); }, () => { L.params.pts = structuredClone(after); this.tex.regenerate(L); this.ui.refreshProps(); });
        this.dirtyDoc(); return;
      }
      const tool = (e.pointerType === 'pen' && b === 5) ? 'eraser' : this.S.tool;
      this.toolDown(tool, reg, e);
    });
    el.addEventListener('pointermove', (e) => {
      this.ui.setPressure(e.pointerType === 'pen' ? e.pressure : null, e.pointerType === 'pen' ? this.pressure(e) : null);
      const reg = vp.regionAt(e.clientX, e.clientY);
      this.moveCursor(e, reg);
      if (!nav && !this.gdrag && reg?.kind === '3d') { const hot = !!this.gizmoLight() && vp.gizmoDist(reg.x, reg.y) < 18; if (hot !== !!this._gHot) { this._gHot = hot; vp.renderer.domElement.style.cursor = hot ? 'grab' : ''; this.ui.cursor.style.opacity = hot ? '0' : ''; } }
      if (nav) {
        const dx = e.clientX - nav.x, dy = e.clientY - nav.y; nav.x = e.clientX; nav.y = e.clientY;
        if (nav.mode === 'orbit') vp.orbitBy(dx, dy);
        else if (nav.mode === 'pan') vp.panBy(dx, dy);
        else if (nav.mode === 'zoom') vp.zoomBy(Math.exp(dy * 0.01));
        else if (nav.mode === 'light') vp.rotateLight(dx, dy);
        else if (nav.mode === 'pan2d') vp.pan2D(dx, dy);
        else if (nav.mode === 'zoom2d') vp.zoom2D(Math.exp(-dy * 0.01), nav.reg.x, nav.reg.gy);
        else if (nav.mode === 'size') {
          const tx = e.clientX - nav.sx, ty = e.clientY - nav.sy;
          this.S.brush.size = Math.max(1, Math.min(1200, nav.size0 * Math.exp(tx * 0.008)));
          if (this.S.brush.alpha === 'round') this.S.brush.hardness = Math.max(0, Math.min(1, nav.hard0 - ty * 0.004));
          this.ui.refreshBrushValues(); this.placeCursor(nav.sx, nav.sy, true);
        }
        return;
      }
      if (this.gdrag) {
        const G = this.gdrag; const pr = G.L.params;
        if (e.shiftKey && (pr.ltype || 0) > 0) pr.dist = Math.max(0.2, Math.min(5, G.d0 * Math.exp((G.sy - e.clientY) * 0.01)));
        else if (reg?.kind === '3d') { const d = vp.dirOnSphere(reg.x, reg.y, G.rad); pr.az = Math.round(Math.atan2(d.x, d.z) * 180 / Math.PI); pr.el = Math.round(Math.asin(Math.max(-1, Math.min(1, d.y))) * 180 / Math.PI); }
        (this._pendingRegen ||= new Set()).add(G.L);
        return;
      }
      if (this.drag) { this.dragMove(e); return; }
      if (this.faceBox) { const F = this.faceBox; const rect = vp.renderer.domElement.getBoundingClientRect();
        const x = e.clientX - rect.left - F.reg.r.x, y = e.clientY - rect.top; const [x0, y0] = F.pts[0];
        if (!F.moved && Math.hypot(e.clientX - F.sx, e.clientY - F.sy) < 4) return;
        F.moved = true; F.through = F.through || e.ctrlKey || e.metaKey; F.pts = [[x0, y0], [x, y0], [x, y], [x0, y]]; this.ui.showLasso(F); return; }
      if (this.lasso) { const rect = vp.renderer.domElement.getBoundingClientRect(); const L = this.lasso; const x = e.clientX - rect.left - L.reg.r.x, y = e.clientY - rect.top;
        if (L.rect) { const [x0, y0] = L.pts[0]; L.pts = [[x0, y0], [x, y0], [x, y], [x0, y]]; this.ui.showLasso(L); return; }
        const q = L.pts[L.pts.length - 1]; if (Math.hypot(x - q[0], y - q[1]) > 3) { L.pts.push([x, y]); this.ui.showLasso(L); } return; }
      if (this.partHold && reg?.kind === '3d') { const now = performance.now(); if (now - this.partHold.t > 40) { this.partHold.t = now; this.particles.spawn(this.S.part.kind, reg, this.S.part); } return; }
      if (this.stroking && this.stroke) {
        const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
        const r = this.stroke.reg.r; const rect = vp.renderer.domElement.getBoundingClientRect();
        for (const ce of (evs.length ? evs : [e])) {
          const x = ce.clientX - rect.left - r.x, y = ce.clientY - rect.top;
          this.painter.move(this.penInfo(ce, { x, y: r.h - y, p: this.pressure(ce) }));
        }
        this.stroke.moved = true;
      } else if ((this.S.tool === 'select' || this.S.tool === 'fill' || this.idPick != null) && reg) {
        if (!!e.altKey !== !!this._alt) this._alt = !!e.altKey;
        this.hoverPick(reg);
      }
    });
    const up = (e) => {
      if (nav) {
        if (nav.alt && Math.hypot(e.clientX - nav.sx, e.clientY - nav.sy) < 4) {
          // Alt+click = only the UV island (the cut of the UV) under the cursor, not the whole part
          if (this.idPick == null && this.S.tool === 'fill') this.fillAt(nav.reg, 2);
          else if (this.idPick == null && this.S.tool === 'select') this.selectIslandAt(nav.reg, nav.shift ? 1 : nav.ctrl ? 2 : 0);
          else if (this.S.tool === 'clone') { const uv = this.uvAt(nav.reg); if (uv) { this.cloneSrc = uv; this.cloneOff = null; toast('Origem do carimbo definida'); } }
          else if (this.S.tool === 'brush' || this.S.tool === 'eraser') this.pickColorAt(nav.reg);
        }
        nav = null; return;
      }
      if (this.gdrag) {
        const G = this.gdrag; this.gdrag = null; const L = G.L; const after = { az: L.params.az, el: L.params.el, dist: L.params.dist };
        this.tex.regenerate(L); this.tex.changed(); this.ui.refreshProps();
        const set = (v) => { Object.assign(L.params, v); this.tex.regenerate(L); this.tex.changed(); this.ui.refreshProps(); };
        this.pushStruct('Mover luz', () => set(G.before), () => set(after)); this.dirtyDoc(); return;
      }
      if (this.drag) { this.dragEnd(); return; }
      if (this.faceBox) { const F = this.faceBox; this.faceBox = null; this.ui.showLasso(null); if (F.moved) this.fillFacesInRect(F); else this.fillAt(F.reg, 3); return; }
      if (this.lasso) { const L = this.lasso; this.lasso = null; this.ui.showLasso(null); this.applyLasso(L); return; }
      if (this.partHold) { this.partHold = null; this.particles.release(this.S.part); return; }
      if (this.stroking && this.stroke) this.endStroke();
    };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    el.addEventListener('pointerleave', () => { this.ui.cursor.style.display = 'none'; this.ui.cursorIn.style.display = 'none'; });
    el.addEventListener('wheel', (e) => {
      e.preventDefault(); if (!this.model) return;
      const reg = vp.regionAt(e.clientX, e.clientY); if (!reg) return;
      if (reg.kind === '3d') vp.zoomBy(Math.exp(e.deltaY * 0.0012));
      else vp.zoom2D(Math.exp(-e.deltaY * 0.0015), reg.x, reg.gy);
    }, { passive: false });
    el.addEventListener('dblclick', (e) => {
      if (this.S.tool !== 'select' || !this.model) return;
      const reg = vp.regionAt(e.clientX, e.clientY); if (reg?.kind !== '3d') return;
      const hit = vp.pick(reg.x, reg.y); if (!hit) return;
      this.model.parts.forEach((p) => { p.selected = p.id === hit.part; }); this.isolateSelected();
    });
  }

  // bucket at a point: 0 part, 2 UV island, 3 face, 4 material
  fillAt(reg, mode) {
    const hit = this.viewport.pickAt(reg); if (!hit) return;
    const info = this.ensureStrokeTarget(); if (!info) return;
    this.tex.beginLiveStroke(this.jitterColor(this.S.color), false);
    const g = this.model.geometry; const vi = hit.faceRef.a;
    const id = mode === 0 ? hit.part : mode === 2 ? g.attributes.islandId.getX(vi) : mode === 3 ? Math.floor(vi / 3) : g.attributes.meshId.getX(vi);
    this.tex.fillParts(id, mode, this.S.restrict && this.anySelected());
    this.commitStroke(['Preencher peça', '', 'Preencher ilha UV', 'Preencher face', 'Preencher material'][mode] || 'Preencher');
  }
  // Rectangle of faces: 3D = faces whose centre is inside the box (only the visible ones unless F.through),
  // 2D = faces whose UV centre is inside the box. Filled in one undo step.
  fillFacesInRect(F) {
    const vp = this.viewport; const g = this.model.geometry; const r = F.reg.r;
    const xs = F.pts.map((p) => p[0]), ys = F.pts.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const P = g.attributes.position, UV = g.attributes.uv, PID = g.attributes.partId; const parts = this.model.parts;
    const nT = P.count / 3; const pick = [];
    const c = new THREE.Vector3(), q = new THREE.Vector3(), tmp = new THREE.Vector3();
    const restrict = this.S.restrict && this.anySelected();
    let a0, a1;
    if (F.reg.kind === '2d') { a0 = vp.screenToUV(x0, r.h - y1); a1 = vp.screenToUV(x1, r.h - y0); }
    const cam = vp.camera; vp.mesh?.updateMatrixWorld(); const M = vp.mesh?.matrixWorld;
    const eps = (g.boundingSphere?.radius || 1) * 2e-3;
    for (let t = 0; t < nT; t++) {
      const part = parts[PID.getX(t * 3)]; if (!part?.visible || (restrict && !part.selected)) continue;
      if (F.reg.kind === '2d') {
        const u = (UV.getX(t * 3) + UV.getX(t * 3 + 1) + UV.getX(t * 3 + 2)) / 3, v = (UV.getY(t * 3) + UV.getY(t * 3 + 1) + UV.getY(t * 3 + 2)) / 3;
        if (u >= a0.x && u <= a1.x && v >= a0.y && v <= a1.y) pick.push(t);
        continue;
      }
      c.set(0, 0, 0); for (let k = 0; k < 3; k++) c.add(tmp.fromBufferAttribute(P, t * 3 + k)); c.multiplyScalar(1 / 3); if (M) c.applyMatrix4(M);
      q.copy(c).project(cam); if (q.z > 1 || q.z < -1) continue;
      const sx = (q.x * 0.5 + 0.5) * r.w, sy = (1 - (q.y * 0.5 + 0.5)) * r.h;
      if (sx < x0 || sx > x1 || sy < y0 || sy > y1) continue;
      if (!F.through) { const hit = vp.pick(sx, sy); if (!hit || (hit.face !== t && hit.point.distanceTo(c) > eps)) continue; }
      pick.push(t);
    }
    if (!pick.length) return toast('Nenhuma face dentro do retângulo.' + (F.through ? '' : ' (Ctrl+arrastar inclui as faces de trás)'));
    const info = this.ensureStrokeTarget(); if (!info) return;
    const geo = new THREE.BufferGeometry();
    for (const name of ['uv', 'partId', 'islandId', 'meshId']) {
      const src = g.attributes[name]; if (!src) continue; const n = src.itemSize; const arr = new Float32Array(pick.length * 3 * n);
      pick.forEach((t, i) => { for (let k = 0; k < 3 * n; k++) arr[i * 3 * n + k] = src.array[t * 3 * n + k]; });
      geo.setAttribute(name, new THREE.BufferAttribute(arr, n));
    }
    geo.setAttribute('position', geo.attributes.uv ? new THREE.BufferAttribute(new Float32Array(pick.length * 9), 3) : undefined);
    this.tex.beginLiveStroke(this.jitterColor(this.S.color), false);
    this.tex.fillGeometry(geo, restrict);
    geo.dispose();
    this.commitStroke(`Preencher ${pick.length} faces`);
    toast(`${pick.length} face(s) preenchida(s)`, 'ok', 1500);
  }

  // UV island under the cursor → paint selection. op: 0 new, 1 add, 2 subtract
  selectIslandAt(reg, op) {
    const hit = this.viewport.pickAt(reg);
    if (!hit) { if (op === 0) this.deselect(); return; }
    const isl = this.model.geometry.attributes.islandId.getX(hit.faceRef.a);
    const before = this.snapshotSel(); this.selection.island(this.tex, isl, op); this.afterSel(before, 'Selecionar ilha UV');
    toast(op === 2 ? 'Ilha removida da seleção' : 'Ilha selecionada: só ela recebe tinta · Alt+Shift soma · Ctrl tira · Ctrl+D limpa', 'ok', 2500);
  }
  // what the hover highlight follows: 0 part, 2 island, 3 face, 4 material
  hoverMode() {
    if (this.idPick != null) return 0;
    const t = this.S.tool;
    if (t === 'fill') { if (this._alt) return 2; const m = this.S.fillMode; return m === 1 ? 0 : m; }
    if (t === 'select') return this._alt || this.S.selMode === 2 ? 2 : 0;
    return 0;
  }
  setAltHeld(on) {
    if (!!this._alt === on) return; this._alt = on;
    if (this.model && (this.S.tool === 'fill' || this.S.tool === 'select') && this._hoverReg) this.hoverPick(this._hoverReg, true);
  }

  uvAt(reg) {
    if (reg.kind === '3d') return this.viewport.pick(reg.x, reg.y)?.uv || null;
    return this.viewport.screenToUV(reg.x, reg.gy);
  }

  startStroke(reg, e, erase, opts = {}) {
    const info = this.ensureStrokeTarget(); if (!info) return false;
    this.painter.setBrush(this.S.brush);
    const colorBrush = this.painter.isColorBrush;
    this.tex.beginLiveStroke(this.jitterColor(this.S.color), erase, { useCol: colorBrush && !erase, tint: !!this.S.brush.tint, hard: !!this.S.brush.pixel, ...opts });
    const pt = this.penInfo(e, { x: reg.x, y: reg.gy, p: this.pressure(e) });
    this.stroke = { reg, erase, moved: false, label: opts.label || (erase ? 'Borracha' : 'Pincelada') };
    this.stroking = true;
    this.painter.begin(this.strokeCtx(reg), pt);
    if (e.shiftKey && this.lastStrokeEnd && this.lastStrokeEnd.kind === reg.kind) {
      const a = this.lastStrokeEnd; this.painter.last = { x: a.x, y: a.y, p: pt.p }; this.painter.smooth = { ...this.painter.last };
      const sm = this.S.brush.smoothing; this.S.brush.smoothing = 0; this.painter.move(pt); this.S.brush.smoothing = sm;
    }
    return true;
  }

  toolDown(tool, reg, e) {
    if (this.idPick != null) { this.idPickClick(reg); return; }
    const vp = this.viewport;
    if (tool === 'brush' || tool === 'eraser') {
      this.startStroke(reg, e, tool === 'eraser');
    } else if (tool === 'blur') {
      this.startStroke(reg, e, false, { mode: 'blur', blurR: this.S.blurR, label: 'Desfocar' });
    } else if (tool === 'clone') {
      if (!this.cloneSrc) return toast('Alt+clique no modelo para definir a origem do carimbo.');
      const uv = this.uvAt(reg); if (!uv) return;
      const n = this.tex.size;
      if (!this.cloneOff) this.cloneOff = [Math.round((this.cloneSrc.x - uv.x) * n), Math.round((this.cloneSrc.y - uv.y) * n)];
      this.startStroke(reg, e, false, { mode: 'clone', cloneOff: this.cloneOff, label: 'Clonar' });
    } else if (tool === 'lasso') {
      this.lasso = { reg, rect: this.S.lassoRect !== false, pts: [[reg.x, reg.y]], op: e.shiftKey ? 1 : (e.ctrlKey || e.metaKey || e.altKey) ? 2 : 0 };
      this.ui.showLasso(this.lasso);
    } else if (tool === 'stamp' || tool === 'gradient') {
      this.drag = { tool, reg, x0: reg.x, y0: reg.gy, sx: e.clientX, sy: e.clientY, x1: reg.x, y1: reg.gy };
      this.ui.showDragPreview(this.drag);
    } else if (tool === 'fill') {
      const mode = this.S.fillMode; // 0 part, 2 island, 3 face, 4 material, 1 selection
      if (mode === 1 || (e.shiftKey && this.anySelected())) { if (!this.anySelected()) return toast('Selecione peças primeiro (Q).'); this.fillLayer(true); return; }
      // Face mode: click = one face, drag = rectangle of faces (Ctrl = also the hidden ones behind)
      if (mode === 3) { this.faceBox = { reg, rect: true, pts: [[reg.x, reg.y]], sx: e.clientX, sy: e.clientY, through: e.ctrlKey || e.metaKey, moved: false }; return; }
      this.fillAt(reg, mode);
    } else if (tool === 'particles') {
      if (reg.kind !== '3d') return toast('Partículas funcionam no 3D.');
      if (!this.partStroke) {
        if (!this.ensureStrokeTarget()) return;
        this.painter.setBrush(this.S.brush);
        this.tex.beginLiveStroke(this.jitterColor(this.S.color), false, { useCol: this.painter.isColorBrush, tint: !!this.S.brush.tint });
        this.painter.lastCtx = { ...this.strokeCtx(reg), forceSurface: true };
        this.partStroke = true; this.stroking = true;
      }
      this.partHold = { reg, t: 0 };
      this.particles.spawn(this.S.part.kind, reg, this.S.part);
    } else if (tool === 'picker') {
      this.pickColorAt(reg);
    } else if (tool === 'select') {
      const hit = vp.pickAt(reg);
      if (this.S.selMode === 2) {
        // select UV islands (the pieces of the UV layout) as a paint selection: Shift adds, Ctrl removes
        this.selectIslandAt(reg, e.ctrlKey || e.metaKey ? 2 : e.shiftKey ? 1 : 0);
        return;
      }
      this.selectPart(hit ? hit.part : null, e.shiftKey || e.ctrlKey);
    }
  }

  dragMove(e) {
    const d = this.drag; const rect = this.viewport.renderer.domElement.getBoundingClientRect();
    d.x1 = e.clientX - rect.left - d.reg.r.x; d.y1 = d.reg.r.h - (e.clientY - rect.top);
    this.ui.showDragPreview(d);
  }

  dragEnd() {
    const d = this.drag; this.drag = null; this.ui.showDragPreview(null);
    const dx = d.x1 - d.x0, dy = d.y1 - d.y0; const len = Math.hypot(dx, dy);
    if (d.tool === 'stamp') {
      const rad = len < 4 ? this.S.brush.size / 2 : len; const ang = len < 4 ? (this.S.brush.angle || 0) * Math.PI / 180 : Math.atan2(dy, dx);
      if (!this.ensureStrokeTarget()) return;
      this.painter.setBrush(this.S.brush);
      this.tex.beginLiveStroke(this.jitterColor(this.S.color), false, { useCol: this.painter.isColorBrush, tint: !!this.S.brush.tint });
      const ok = this.painter.stamp(this.strokeCtx(d.reg), d.x0, d.y0, rad, ang);
      if (!ok) { this.tex.cancelStroke(); return toast('Arraste começando em cima do modelo.'); }
      this.painter.flush(this.tex.strokeRT, this.partsTex, this.maps, this.tex.strokeColRT);
      this.commitStroke('Carimbo');
    } else if (d.tool === 'gradient') {
      if (len < 3) return;
      if (!this.ensureStrokeTarget()) return;
      this.tex.beginLiveStroke(new THREE.Vector3(...hex2rgb(this.S.color)), false, { useCol: true });
      this.gradient.run(this, d);
      this.commitStroke('Gradiente');
    }
  }

  useStamp(canvas, id = 'text', silent = false) {
    registerStamp(id, canvas);
    const keep = this.S.brush.alpha === id;
    if (!keep) this.S.brush = { ...this.S.brush, alpha: id, presetId: id, image: true, angleJitter: 0, sizeJitter: 0, scatter: 0, spacing: 2, flow: 1, projection: this.S.brush.projection || 'surface' };
    this.painter.brushAlpha = null; this.brushChanged();
    if (!silent) { this.setTool('stamp'); toast('Arraste no modelo: distância = tamanho, direção = rotação.'); }
  }

  openForge() { if (!this.forge) this.forge = new Forge(this); this.forge.open(); }
  useForgeStamp(rgba, mh, o) {
    const id = 'forge-' + Date.now();
    registerForgeStamp(id, rgba, mh);
    this.S.brush = { ...this.S.brush, alpha: id, presetId: id, image: true, relief: o.relief, reliefLight: o.light, angleJitter: 0, sizeJitter: 0, scatter: 0, flow: 1, spacing: o.asBrush ? 0.25 : 2, projection: this.S.brush.projection || 'surface', angleMode: o.asBrush ? 1 : 0 };
    this.painter.brushAlpha = null; this.brushChanged();
    this.setTool(o.asBrush ? 'brush' : 'stamp');
    toast(o.asBrush ? 'Shape da Forja virou pincel: pinte em traço.' : 'Shape da Forja pronto: clique e arraste no modelo.', 'ok');
  }

  jitterColor(hex) {
    const b = this.S.brush; const c = new THREE.Color(...hex2rgb(hex));
    if (b.hueJ || b.satJ || b.valJ) {
      const hsl = {}; c.getHSL(hsl);
      hsl.h = (hsl.h + (Math.random() - 0.5) * b.hueJ * 0.5 + 1) % 1;
      hsl.s = Math.max(0, Math.min(1, hsl.s + (Math.random() - 0.5) * b.satJ));
      hsl.l = Math.max(0, Math.min(1, hsl.l + (Math.random() - 0.5) * b.valJ * 0.6));
      c.setHSL(hsl.h, hsl.s, hsl.l);
    }
    return new THREE.Vector3(c.r, c.g, c.b);
  }
  get maps() { return { ao: this.tex.aoMap?.texture, edge: this.tex.edgeMap?.texture }; }

  pickColorAt(reg) {
    let uv = null;
    if (reg.kind === '3d') { const hit = this.viewport.pick(reg.x, reg.y); uv = hit?.uv; }
    else uv = this.viewport.screenToUV(reg.x, reg.gy);
    if (!uv) return;
    const c = this.tex.pickColor(uv); if (!c) return;
    const hex = '#' + c.map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('');
    this.setColor(hex); this.ui.colorPicker?.set(hex, false); this.ui.colorPicker?.pushRecent(hex);
  }

  endStroke() {
    this.stroking = false; this.painter.end();
    // flush pending dabs before committing
    if (this.painter.pending) this.painter.flush(this.tex.strokeRT, this.partsTex, this.maps, this.tex.strokeColRT);
    const reg = this.stroke.reg;
    this.lastStrokeEnd = { kind: reg.kind, x: this.painter.last.x, y: this.painter.last.y };
    this.commitStroke(this.stroke.label);
    this.stroke = null;
  }

  hoverPick(reg, force) {
    if (this._hoverQueued) { this._hoverReg = reg; return; }
    this._hoverQueued = true; this._hoverReg = reg;
    requestAnimationFrame(() => {
      this._hoverQueued = false;
      const hit = this.viewport.pickAt(this._hoverReg);
      const mode = this.hoverMode(); const g = this.model.geometry;
      const vi = hit?.faceRef?.a;
      const id = !hit ? -1 : mode === 2 ? g.attributes.islandId.getX(vi) : mode === 3 ? Math.floor(vi / 3) : mode === 4 ? g.attributes.meshId.getX(vi) : hit.part;
      const du = this.viewport.displayMat.uniforms; const u = du.uHover;
      if (force || u.value !== id || du.uHoverMode.value !== mode) {
        u.value = id; du.uHoverMode.value = mode; this.viewport.needsRender = true;
        this.ui.setHoverPart(hit ? this.model.parts[hit.part] : null, mode === 2 && hit ? 'ilha UV ' + id : null);
      }
    });
  }

  isBrushTool(t = this.S.tool) { return t === 'brush' || t === 'eraser' || t === 'blur' || t === 'clone' || t === 'particles'; }
  moveCursor(e, reg) {
    const showBrush = reg && this.isBrushTool();
    if (!showBrush) { this.ui.cursor.style.display = 'none'; this.ui.cursorIn.style.display = 'none'; if (this.S.tool !== 'select' && this.S.tool !== 'fill') this.viewport.displayMat.uniforms.uHover.value = -1; return; }
    this.placeCursor(e.clientX, e.clientY);
  }
  placeCursor(cx, cy, force) {
    const rect = this.ui.viewEl.getBoundingClientRect();
    let d = this.S.brush.size; const c = this.ui.cursor;
    if (this.S.brush.worldSize && this.model) {
      const reg = this.viewport.regionAt(cx, cy);
      if (reg?.kind === '3d') { const now = performance.now(); if (!this._wsT || now - this._wsT > 50) { this._wsT = now; this._wsHit = this.viewport.surfaceHit(reg.x, reg.y); } if (this._wsHit) d = this.S.brush.size * WORLD_UNIT / this._wsHit.wpp; }
    }
    c.style.display = 'block'; c.style.width = c.style.height = d + 'px';
    c.style.left = (cx - rect.left) + 'px'; c.style.top = (cy - rect.top) + 'px';
    c.style.borderRadius = this.S.brush.alpha === 'square' ? '2px' : '50%';
    const ci = this.ui.cursorIn;
    if (this.S.brush.pressureSize && this.S.brush.minSize < 0.95) {
      const di = d * this.S.brush.minSize; ci.style.display = 'block'; ci.style.width = ci.style.height = di + 'px'; ci.style.left = c.style.left; ci.style.top = c.style.top;
      ci.style.borderRadius = c.style.borderRadius;
    } else ci.style.display = 'none';
  }
  updateCursorStyle() {
    const t = this.S.tool;
    this.ui.viewEl.style.cursor = t === 'picker' ? 'crosshair' : t === 'fill' ? 'cell' : t === 'select' ? 'pointer' : 'none';
    if (this.isBrushTool(t)) this.ui.viewEl.style.cursor = 'none';
    if (t === 'stamp' || t === 'gradient' || t === 'lasso') this.ui.viewEl.style.cursor = 'crosshair';
  }

  bindKeys() {
    addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA') return;
      const k = e.key.toLowerCase(); const mod = e.ctrlKey || e.metaKey;
      if (this.forge?.el && this.forge.el.style.display !== 'none') return;
      if (k === ' ') { this._space(true); e.preventDefault(); return; }
      if (e.key === 'F2') { e.preventDefault(); if (this.layersHover && this.tex?.active) this.ui.renameLayer(this.tex.active); else this.openForge(); return; }
      if (mod && k === 'z') { e.preventDefault(); e.shiftKey ? this.redo() : this.undo(); return; }
      if (mod && k === 'y') { e.preventDefault(); this.redo(); return; }
      if (mod && k === 'd') { e.preventDefault(); this.deselect(); return; }
      if (mod && k === 'g') { e.preventDefault(); e.shiftKey ? (this.tex.active?.type === 'group' && this.ungroupFolder(this.tex.active)) : this.groupSelected(); return; }
      if (mod && e.shiftKey && k === 'i') { e.preventDefault(); this.invertSel(); return; }
      if (mod && k === 's') { e.preventDefault(); this.saveProject(e.shiftKey); return; }
      if (mod && k === 'e') { e.preventDefault(); this.ui.openExport(); return; }
      if (mod && k === 'o') { e.preventDefault(); this.openModelDialog(); return; }
      if (mod && e.shiftKey && k === 'n') { e.preventDefault(); this.addLayer('paint'); return; }
      if (mod) return;
      if (this.uvPlace && (k === 'enter' || k === 'escape')) { e.preventDefault(); k === 'enter' ? this.uvPlace.apply() : this.uvPlace.cancel(); return; }
      if (k === 'escape' && this.idPick != null) { this.toggleIdPick(); return; }
      if (k === 'escape') { if (this.placeMode) { this.placeMode = null; this.ui.refreshProps(); toast('Modo de focos encerrado'); } return; }
      const b = this.S.brush;
      switch (k) {
        case 'b': this.setTool('brush'); break;
        case 'e': this.setTool('eraser'); break;
        case 'g': this.setTool('fill'); break;
        case 'i': this.setTool('picker'); break;
        case 'q': this.setTool('select'); break;
        case 's': this.setTool('clone'); break;
        case 'r': this.setTool('blur'); break;
        case 'd': this.setTool('gradient'); break;
        case 'k': this.setTool('stamp'); break;
        case 'o': this.S.lassoRect = false; this.setTool('lasso'); break;
        case 'u': this.S.lassoRect = true; this.setTool('lasso'); break;
        case 'j': this.setTool('particles'); break;
        case 't': this.setTool('stamp'); this.ui.setLeftTab('text'); break;
        case 'm': this.S.sym = !this.S.sym; this.ui.refreshTools(); toast(this.S.sym ? 'Simetria X ligada' : 'Simetria desligada'); break;
        case 'x': if (this.layersHover) this.deleteSelected(); else if (this.inMaskMode()) this.toggleMaskColor(); else this.swapColors(); break;
        case 'delete': case 'backspace': e.preventDefault(); this.deleteSelected(); break;
        case '[': if (e.shiftKey) b.hardness = Math.max(0, b.hardness - 0.1); else b.size = Math.max(1, b.size / 1.15); this.ui.refreshBrushValues(); break;
        case ']': if (e.shiftKey) b.hardness = Math.min(1, b.hardness + 0.1); else b.size = Math.min(1200, b.size * 1.15); this.ui.refreshBrushValues(); break;
        case '{': b.hardness = Math.max(0, b.hardness - 0.1); this.ui.refreshBrushValues(); break;
        case '}': b.hardness = Math.min(1, b.hardness + 0.1); this.ui.refreshBrushValues(); break;
        case 'f': this.frameSelection(); break;
        case '1': this.setLayout('3d'); break;
        case '2': this.setLayout('split'); break;
        case '3': this.setLayout('2d'); break;
        case 'l': this.cycleLit(); break;
        case 'v': this.toggleGray(); break;
        case 'w': this.viewport.mode.wire = !this.viewport.mode.wire; this.viewport.needsRender = true; this.ui.refreshView(); break;
        case 'p': this.tex.setNearestView(!this.tex.nearestView); this.ui.refreshView(); break;
        case 'h': if (!this.model) break; if (e.altKey) this.showAll(); else if (e.shiftKey) this.isolateSelected(); else this.hideSelected(); break;
        case 'tab': e.preventDefault(); this.ui.app.classList.toggle('zen'); this.viewport.resize(); break;
        default: return;
      }
    });
    addEventListener('keyup', (e) => {
      if (e.key === ' ') this._space(false);
      // Alt alone would focus the browser menu (Windows): keep it for the app
      if (e.key === 'Alt') { e.preventDefault(); this.setAltHeld(false); }
    });
    addEventListener('keydown', (e) => { if (e.key === 'Alt') { e.preventDefault(); this.setAltHeld(true); } });
    addEventListener('blur', () => this.setAltHeld(false));
  }

  // ---------------- selection ----------------
  applyLasso(L) {
    if (L.pts.length < 3) { if (L.op === 0) this.deselect(); return; }
    const before = this.snapshotSel();
    this.selection.apply(this.tex, this.strokeCtx(L.reg), L.pts, L.op, this.S.lassoThrough, this.partsTex);
    this.afterSel(before, 'Seleção');
  }
  snapshotSel() { const t = this.tex; if (!t.selRT) return { on: false, rt: null }; const rt = this.gpu.rt(t.size, t.size, t.nOpts); this.gpu.copy(t.selRT, rt); return { on: t.selOn, rt }; }
  afterSel(before, label) {
    const t = this.tex; const after = this.snapshotSel();
    const set = (st) => { if (st.rt) { if (!t.selRT) t.selRT = this.gpu.rt(t.size, t.size, t.nOpts); this.gpu.copy(st.rt, t.selRT); } t.selOn = st.on; t.dirty = true; this.viewport.setSelection(t.selRT?.texture, t.selOn); this.ui.refreshToolOpts?.(); };
    this.history.push({ label, undo: () => set(before), redo: () => set(after), dispose: () => { before.rt?.dispose(); after.rt?.dispose(); }, mem: t.size * t.size * 8 });
    this.viewport.setSelection(t.selRT?.texture, t.selOn); this.ui.refreshToolOpts?.();
  }
  deselect() { if (!this.tex.selOn) return; const b = this.snapshotSel(); this.tex.selOn = false; this.afterSel(b, 'Desmarcar'); }
  invertSel() { if (!this.model) return; const b = this.snapshotSel(); this.selection.apply(this.tex, this.strokeCtx({ kind: '3d', r: this.viewport.r3d }), [], 3, true, this.partsTex); this.afterSel(b, 'Inverter seleção'); }
  selToMask() {
    const L = this.tex.active; const t = this.tex; if (!L || !t.selOn) return toast('Faça uma seleção primeiro (laço, tecla O).');
    if (!L.mask) this.addMask(0, L);
    t.editMask = true; t.beginLiveStroke(new THREE.Vector3(1, 1, 1), false); this.gpu.fill(t.strokeRT, [1, 1, 1, 1]); this.commitStroke('Seleção → máscara');
    this.deselect();
  }

  // ---------------- high-poly bake ----------------
  bakeDialog() {
    if (!this.model) return toast('Abra o modelo low-poly primeiro.');
    if (this.model.tile) return toast('Bake de high-poly é para modelos 3D, não para textura tileável.');
    let file = null, size = Math.min(2048, this.tex.size), dist = 4;
    const fname = h('div.hint', {}, 'Nenhum arquivo escolhido');
    const pick = h('button.btn.full', { onclick: async () => { const f = await pickFile(MODEL_EXTS.map((e) => '.' + e).join(',')); if (f) { file = f; fname.textContent = f.name; } } }, icon('folder-open'), 'Escolher high-poly (OBJ, FBX, GLB…)');
    modal({ title: 'Bake do high-poly', icon: 'mountain', body: h('div', {},
      h('div.hint', { style: { marginBottom: '10px' } }, 'O high-poly precisa estar na mesma posição e escala do low-poly (exporte os dois juntos do Blender). Não precisa de UV.'),
      pick, h('div', { style: { margin: '6px 0 12px' } }, fname),
      h('div.field', {}, h('label', {}, 'Resolução do bake'), seg([['512', 512], ['1K', 1024], ['2K', 2048]], size, (v) => { size = v; })),
      slider({ label: 'Distância de busca (% do tamanho)', min: 0.5, max: 15, step: 0.1, value: dist, unit: '%', onInput: (v) => { dist = v; } }),
      h('div.hint', { style: { marginTop: '8px' } }, 'Se faltar detalhe, aumente a distância. Se aparecerem manchas de outras partes, diminua.')),
      actions: [{ label: 'Cancelar' }, { label: 'Fazer bake', icon: 'check', primary: true, run: () => { if (!file) { toast('Escolha o arquivo do high-poly.', 'err'); return true; } this.runBake(file, size, dist / 100 * 2); } }] });
  }
  async runBake(file, size, dist) {
    try {
      this.progress('Bake do high-poly…', 0.01);
      const r = await bakeHighPoly(this, file, { size, dist }, (p) => this.progress(`Bake do high-poly… ${Math.round(p * 100)}%`, p));
      const near = size === this.tex.size ? this.tex.near : this.baker.nearestMap(size);
      this.tex.hpMap?.dispose(); this.tex.hpMap = this.tex.padded(r.raw, near, size); r.raw.dispose(); if (near !== this.tex.near) near.dispose();
      this.tex.hpInfo = { size, dist, name: file.name };
      for (const L of this.tex.layers) { if (L.genType === 'hpdetail') this.tex.regenerate(L); if (L.mgen?.type === 'm_hp') this.tex.regenMaskGen(L); }
      if (!this.tex.layers.some((L) => L.genType === 'hpdetail')) this.addLayer('gen', 'hpdetail');
      this.progress(null); this.dirtyDoc(); this.ui.refreshLayers();
      toast(`Bake pronto: ${Math.round(r.hits / Math.max(1, r.total) * 100)}% dos texels acharam o high-poly.`, 'ok', 6000);
    } catch (e) { console.error(e); this.progress(null); toast('Erro no bake: ' + e.message, 'err', 7000); }
  }

  toggleGray() { const m = this.viewport.mode; m.gray = !m.gray; this.viewport.needsRender = true; this.ui.refreshView(); toast(m.gray ? 'Preto e branco: confira se as formas se leem só pelo valor.' : 'Cor normal'); }
  cycleLit() { const m = this.viewport.mode; m.lit = m.lit === 2 ? 0 : m.lit ? 2 : 1; this.viewport.needsRender = true; this.ui.refreshView(); toast(['Sem luz (como a textura sai)', 'Com luz', 'Modo AC: luz simples do jogo'][m.lit]); }
  setLayout(l) { this.viewport.setLayout(l); if (l !== '3d') this.viewport.fit2D(); this.ui.refreshView(); }

  bindDrop() {
    const el = document.body; let depth = 0;
    el.addEventListener('dragenter', (e) => { if (!e.dataTransfer.types.includes('Files')) return; depth++; this.ui.drop.classList.add('show'); });
    el.addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) this.ui.drop.classList.remove('show'); });
    el.addEventListener('dragover', (e) => e.preventDefault());
    el.addEventListener('drop', async (e) => {
      e.preventDefault(); depth = 0; this.ui.drop.classList.remove('show');
      const f = e.dataTransfer.files[0]; if (!f) return;
      const ext = f.name.split('.').pop().toLowerCase();
      if (MODEL_EXTS.includes(ext)) this.askNewProject(f);
      else if (ext === 'paintretro' || ext === 'zip') this.openProject(f);
      else if (f.type.startsWith('image/') && this.model && this.viewport.regionAt(e.clientX, e.clientY)?.kind === '2d') this.uvPlacer.start(f);
      else if (f.type.startsWith('image/')) { if (!this.model) return toast('Abra um modelo antes de importar imagens.'); const img = new Image(); img.src = URL.createObjectURL(f); await img.decode(); const L = this.addLayer('paint', null, { name: f.name.replace(/\.[^.]+$/, '') }); this.tex.uploadImage(img, L.content, true); L.rev++; this.tex.changed(); }
      else toast('Arquivo não suportado: ' + f.name, 'err');
    });
  }

  // ---------------- save / load / export ----------------
  async saveProject(saveAs = false) {
    if (!this.model) return toast('Nada para salvar ainda.');
    if (this.stroking) return;
    let handle = this.fileHandle;
    try {
      if (window.showSaveFilePicker && (!handle || saveAs)) {
        handle = await window.showSaveFilePicker({ suggestedName: `${this.S.name}.paintretro`, types: [{ description: 'Projeto PaintRetro', accept: { 'application/zip': ['.paintretro'] } }] });
      }
    } catch (e) { if (e.name === 'AbortError') return; console.warn(e); }
    this.progress('Salvando projeto…', 0.1);
    await new Promise((r) => setTimeout(r, 20));
    try {
      const blob = await saveProjectZip(this, (p) => this.progress('Salvando projeto…', 0.1 + p * 0.8));
      if (handle) {
        const w = await handle.createWritable(); await w.write(blob); await w.close();
        this.fileHandle = handle; this.S.name = handle.name.replace(/\.paintretro$|\.zip$/i, '') || this.S.name;
      } else download(blob, `${this.S.name}.paintretro`);
      this.progress('Guardando versão…', 0.95);
      try { await saveVersion(this, blob); } catch (e) { console.warn('version', e); }
      this.unsaved = false; this.ui.setSaveState('saved'); this.ui.refreshAll();
      toast(handle ? `Salvo em ${handle.name}` : 'Projeto baixado', 'ok');
      this.runAutosave();
    } catch (e) { console.error(e); toast('Erro ao salvar: ' + e.message, 'err', 7000); }
    this.progress(null);
  }
  async openProjectDialog() {
    if (window.showOpenFilePicker) {
      try {
        const [hd] = await window.showOpenFilePicker({ types: [{ description: 'Projeto PaintRetro', accept: { 'application/zip': ['.paintretro', '.zip'] } }] });
        const f = await hd.getFile(); await this.openProject(f, hd); return;
      } catch (e) { if (e.name === 'AbortError') return; }
    }
    const f = await pickFile('.paintretro,.zip'); if (f) this.openProject(f);
  }
  async openProject(f, handle = null) {
    try {
      this.progress('Abrindo projeto…', 0.05); await loadProjectBlob(this, f);
      this.fileHandle = handle; this.ui.refreshAll(); this.scheduleAutosave(500);
    } catch (e) { console.error(e); this.progress(null); toast('Erro ao abrir projeto: ' + e.message, 'err', 6000); }
  }
  async showVersions() {
    const all = await listVersions(); const cur = all.filter((v) => v.uid === this.S.uid); const others = all.filter((v) => v.uid !== this.S.uid);
    const row = (v) => h('div.pitem', {}, h('span.nm', {}, `${v.name} — ${new Date(v.date).toLocaleString('pt-BR')}`), h('span.ct', {}, (v.size / 1048576).toFixed(1) + ' MB'),
      h('button.ib.sm', { tip: 'Abrir esta versão', onclick: async () => { m.close(); this.progress('Abrindo versão…', 0.1); try { await loadVersion(this, v.id); this.fileHandle = null; this.scheduleAutosave(500); toast('Versão restaurada', 'ok'); } catch (e) { this.progress(null); toast(e.message, 'err'); } } }, icon('rotate-ccw')),
      h('button.ib.sm', { tip: 'Baixar', onclick: () => download(v.blob, `${v.name}.paintretro`) }, icon('download')),
      h('button.ib.sm', { tip: 'Apagar', onclick: async () => { await deleteVersion(v.id); m.close(); this.showVersions(); } }, icon('trash-2')));
    const m = modal({ title: 'Versões salvas', icon: 'history', body: h('div', {},
      h('div.hint', { style: { marginBottom: '10px' } }, 'Cada Ctrl+S guarda uma versão aqui no navegador (até 10 por projeto).'),
      cur.length ? h('div.plist', {}, cur.map(row)) : h('div.hint', {}, 'Nenhuma versão deste projeto ainda.'),
      others.length ? [h('div.pal-title', {}, 'Outros projetos'), h('div.plist', {}, others.map(row))] : null) });
  }
  // ---------------- export folder (remembered; same name = replaced) ----------------
  get canPickFolder() { return !!window.showDirectoryPicker; }
  async loadExportPrefs() {
    if (this._expLoaded) return; this._expLoaded = true;
    try { this.exportDir = (await kvGet('exportDir')) || null; } catch { this.exportDir = null; }
    try { this.exportLast = (await kvGet('exportLast')) || {}; } catch { this.exportLast = {}; }
  }
  // remembered settings for this project (falls back to the last export of any project)
  exportPrefsFor() { const L = this.exportLast || {}; return L.byUid?.[this.S.uid] || L.last || null; }
  async rememberExport(o) {
    const L = this.exportLast || (this.exportLast = {}); const rec = { size: o.size, format: o.format, quality: o.quality, retro: o.retro, down: o.down, name: o.name };
    L.last = { ...rec, name: undefined }; L.byUid = { ...(L.byUid || {}), [this.S.uid]: rec };
    try { await kvSet('exportLast', L); } catch (e) { console.warn(e); }
  }
  async chooseExportDir() {
    if (!this.canPickFolder) return null;
    try {
      const d = await window.showDirectoryPicker({ id: 'paintretro-export', mode: 'readwrite', startIn: this.exportDir || 'pictures' });
      this.exportDir = d; await kvSet('exportDir', d).catch(() => {});
      return d;
    } catch (e) { if (e.name !== 'AbortError') toast('Não foi possível usar essa pasta: ' + e.message, 'err'); return null; }
  }
  async exportDirReady() {
    let d = this.exportDir;
    if (!d) d = await this.chooseExportDir();
    if (!d) return null;
    if (!d.queryPermission) return d;
    let p = await d.queryPermission({ mode: 'readwrite' });
    if (p !== 'granted') p = await d.requestPermission({ mode: 'readwrite' });
    if (p !== 'granted') { toast('Sem permissão para gravar na pasta. Escolha a pasta de novo.', 'err'); return null; }
    return d;
  }
  // writes name into the export folder, replacing a file with the same name. Returns 'new' | 'replaced'.
  async writeToExportDir(d, name, blob) {
    let existed = true; try { await d.getFileHandle(name); } catch { existed = false; }
    const fh = await d.getFileHandle(name, { create: true }); const w = await fh.createWritable();
    await w.write(blob); await w.close();
    return existed ? 'replaced' : 'new';
  }

  async exportTexture(o) {
    const { size, format, quality, retro, down, name } = o;
    const fname = `${name}.${format}`;
    // ask for the folder first (needs the click that opened it)
    const d = this.canPickFolder && o.toFolder !== false ? await this.exportDirReady() : null;
    if (this.canPickFolder && o.toFolder !== false && !d) return;
    this.progress('Exportando…', 0.5);
    await new Promise((r) => setTimeout(r, 30));
    try {
      const canvas = this.tex.renderOutput(size, retro, down);
      const mime = format === 'jpg' ? 'image/jpeg' : 'image/png';
      const blob = await new Promise((res) => canvas.toBlob(res, mime, quality));
      await this.rememberExport(o);
      if (d) {
        const st = await this.writeToExportDir(d, fname, blob);
        toast(`${st === 'replaced' ? 'Substituído' : 'Salvo'}: ${d.name}/${fname} (${size}×${size})`, 'ok', 4000);
      } else {
        download(blob, fname);
        toast(`Exportado ${size}×${size} ${format.toUpperCase()}`, 'ok');
      }
    } catch (e) { console.error(e); toast('Erro ao exportar: ' + e.message, 'err'); }
    this.progress(null);
  }
  async resizeTexture(size) {
    if (!this.model || size === this.tex.size) return;
    this.history.clear();
    await this.tex.resize(size, (t, p) => this.progress(t, p));
    this.S.size = size; this.viewport.setMaps(this.tex.display.texture, this.tex.aoMap.texture, this.tex.edgeMap.texture);
    this.progress(null); this.ui.refreshAll(); toast(`Textura agora em ${size}×${size}`, 'ok');
  }

  progress(text, p = 0) { this.ui.progress(text, p); }

  // ---------------- frame loop ----------------
  loop() {
    requestAnimationFrame(this.loop);
    const t = this.tex;
    if (this._pendingRegen?.size && this.tex?.ready) { for (const L of this._pendingRegen) if (this.tex.layers.includes(L)) this.tex.regenerate(L, { preview: true }); this._pendingRegen.clear(); this.tex.dirty = true; this.ui.thumbsDirty = true; }
    if (this.uvPlace) this.uvPlace.sync();
    if (this.model && this.tex?.ready) this.viewport.updateLightGizmo(this.gizmoLight(), !!this.gdrag || this._gHot);
    if (this.model && t.ready && this.partStroke) {
      if (this.particles.active) { const dabs = this.particles.step(this.S.part); if (dabs.length) { this.painter.queue.push(...dabs); } }
      else if (!this.partHold) { this.painter.flush(t.strokeRT, this.partsTex, this.maps, t.strokeColRT); this.partStroke = false; this.stroking = false; this.commitStroke('Partículas'); }
    }
    if (this.model && t.ready) {
      if (this.painter.pending) { this.painter.flush(t.strokeRT, this.partsTex, this.maps, t.strokeColRT); t.dirty = true; }
      if (t.dirty) { t.composite(); this.viewport.needsRender = true; }
    }
    if (this.compareF != null && this.viewport.r3d) { const pr = this.viewport.renderer.getPixelRatio(); const v = (this.viewport.r3d.x + this.viewport.r3d.w * this.compareF) * pr; if (this.viewport.displayMat.uniforms.uSplit.value !== v) this.setCompare(this.compareF); }
    if (this.viewport.needsRender) this.viewport.render();
    if (this.contextLost) return;
    if (this.ui.thumbsDirty && !this.stroking) { const now = performance.now(); if (!this._lt || now - this._lt > 250) { this._lt = now; this.ui.thumbsDirty = false; this.ui.refreshThumbs(); } }
  }
}

window.app = new App();
