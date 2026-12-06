import * as THREE from 'three';
import { zip, unzip, deflate, inflate, strToU8, strFromU8 } from 'three/examples/jsm/libs/fflate.module.js';
import { loadModelBuffer, makeDemoModel, makeTilePlane } from './model.js';
import { envFromFile } from './env.js';
import { userTexBytes, putUserTexBytes, userTextures } from './texlib.js';
import { kvGet, kvSet, kvDelPrefix, addVersion, getVersion } from './storage.js';

export const FORMAT_VERSION = 2;
const P = (fn) => (...a) => new Promise((res, rej) => fn(...a, (e, d) => (e ? rej(e) : res(d))));
const zipA = P(zip), unzipA = P(unzip), deflateA = P(deflate), inflateA = P(inflate);

export const newUid = () => (crypto.randomUUID ? crypto.randomUUID() : 'p' + Date.now() + Math.random().toString(36).slice(2));

// ---------- helpers ----------
function rtSig(rt) { return rt.texture.uuid + ':' + (rt._ver || 0); }
function readRT(app, rt) {
  const half = rt.texture.type === THREE.HalfFloatType;
  const buf = half ? new Uint16Array(rt.width * rt.height * 4) : new Uint8Array(rt.width * rt.height * 4);
  app.gpu.r.readRenderTargetPixels(rt, 0, 0, rt.width, rt.height, buf);
  return { bytes: new Uint8Array(buf.buffer), dtype: half ? 'f16' : 'u8' };
}
function uploadBytes(app, bytes, dtype, size, rt) {
  const arr = dtype === 'f16' ? new Uint16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 2) : bytes;
  const tex = new THREE.DataTexture(arr, size, size, THREE.RGBAFormat, dtype === 'f16' ? THREE.HalfFloatType : THREE.UnsignedByteType);
  tex.needsUpdate = true; tex.flipY = false; tex.minFilter = tex.magFilter = THREE.NearestFilter; tex.generateMipmaps = false;
  app.gpu.copy(tex, rt); tex.dispose();
}

export function collectMeta(app) {
  const t = app.tex;
  return {
    app: 'PaintRetro', version: FORMAT_VERSION, uid: app.S.uid, name: app.S.name, size: t.size, precision: t.precision,
    savedAt: Date.now(),
    model: app.model?.tile ? { demo: true, tile: true } : app.source ? { name: app.source.name, ext: app.source.ext, file: 'model.' + app.source.ext, zUp: !!app.source.zUp } : { demo: true },
    activeId: t.activeId, retro: { ...t.retro }, brush: { ...app.S.brush }, color: app.S.color, color2: app.S.color2,
    parts: app.model.parts.map((p) => [p.visible ? 1 : 0, p.selected ? 1 : 0]),
    camera: { dist: app.viewport.orbit.dist, theta: app.viewport.orbit.theta, phi: app.viewport.orbit.phi, target: app.viewport.orbit.target.toArray() },
    extra: app.extraState?.() || {},
    hp: t.hpInfo && t.hpMap ? { ...t.hpInfo, path: 'bake/hp.bin' } : null,
    textures: [...new Set(t.layers.map((L) => L.params?.img).filter((r) => typeof r === 'string' && r.startsWith('user:')))].map((r) => ({ id: r.slice(5), path: `textures/${r.slice(5)}.bin` })),
    layers: t.layers.map((L) => ({
      id: L.id, name: L.name, type: L.type, genType: L.genType, adjType: L.adjType, params: L.params, visible: L.visible, opacity: L.opacity, blend: L.blend,
      parent: L.parent ?? null, collapsed: !!L.collapsed, mgen: L.mgen || null, idMask: L.idMask || null,
      content: L.type === 'paint' ? `layers/${L.id}.bin` : null, mask: L.mask ? `layers/${L.id}_mask.bin` : null,
      src: L.src ? `layers/${L.id}_src.bin` : null, xf: L.xf || null, fx: L.fx?.length ? L.fx : null,
      env: L.envFile ? { name: L.envFile.name, path: `layers/${L.id}_env.bin` } : null,
    })),
  };
}

// ---------- zip file ----------
export async function saveProjectZip(app, onProgress) {
  const meta = collectMeta(app); const files = {};
  if (app.source) files[meta.model.file] = [new Uint8Array(app.source.buf), { level: 6 }];
  const types = {};
  let i = 0;
  for (const L of app.tex.layers) {
    for (const key of ['content', 'mask', 'src']) {
      const e = meta.layers.find((x) => x.id === L.id); const path = e[key]; if (!path) continue;
      const { bytes, dtype } = readRT(app, L[key]); files[path] = [bytes, { level: 4 }]; types[path] = dtype;
    }
    if (L.envFile) files[`layers/${L.id}_env.bin`] = [L.envFile.bytes, { level: 0 }];
    onProgress?.(++i / app.tex.layers.length * 0.5);
  }
  if (meta.hp) files['bake/hp.bin'] = [readRT(app, app.tex.hpMap).bytes, { level: 4 }];
  const ulist = await userTextures();
  for (const tx of meta.textures || []) { const rec = await userTexBytes(tx.id); if (rec) { files[tx.path] = [rec.bytes, { level: 0 }]; tx.type = rec.type; tx.name = ulist.find((u) => u.id === tx.id)?.name || tx.id; } }
  meta.dtypes = types;
  files['project.json'] = strToU8(JSON.stringify(meta));
  const data = await zipA(files, {});
  return new Blob([data], { type: 'application/zip' });
}

export async function loadProjectBlob(app, blob) {
  const z = await unzipA(new Uint8Array(await blob.arrayBuffer()), {});
  if (!z['project.json']) throw new Error('arquivo não é um projeto PaintRetro');
  const meta = JSON.parse(strFromU8(z['project.json']));
  let modelBuf = null;
  if (!meta.model.demo) { const m = z[meta.model.file]; modelBuf = m.buffer.slice(m.byteOffset, m.byteOffset + m.byteLength); }
  await applyProject(app, meta, async (path) => z[path] ? { bytes: z[path], dtype: meta.dtypes?.[path] || 'u8' } : null, modelBuf, async (path) => z[path] || null);
}

// ---------- shared rebuild ----------
export async function applyProject(app, meta, getLayerBytes, modelBuf, getRaw) {
  if (meta.version > FORMAT_VERSION) throw new Error('projeto feito numa versão mais nova do PaintRetro');
  // user textures that came inside the project file go to this browser's library
  if (getRaw) for (const tx of meta.textures || []) { try { if (!(await userTexBytes(tx.id))) { const bytes = await getRaw(tx.path); if (bytes) await putUserTexBytes(tx.id, { bytes, type: tx.type || 'image/png' }, tx.name); } } catch (err) { console.warn(err); } }
  let model;
  if (meta.model.demo) { model = meta.model.tile ? makeTilePlane() : makeDemoModel(); app.source = null; }
  else { model = await loadModelBuffer(modelBuf, meta.model.ext, meta.model.name, { zUp: meta.model.zUp }); app.source = { buf: modelBuf, ext: meta.model.ext, name: meta.model.name, zUp: meta.model.zUp }; }
  meta.parts?.forEach((p, i) => { if (model.parts[i]) { model.parts[i].visible = !!p[0]; model.parts[i].selected = !!p[1]; } });
  app.S.name = meta.name || 'Projeto';
  app.S.uid = meta.uid || newUid();
  Object.assign(app.tex.retro, meta.retro || {});
  app.tex.precision = meta.precision || 8;
  await app.setupProject(model, meta.size, false);
  const t = app.tex; const size = meta.size;
  if (meta.hp) { const b = await getLayerBytes(meta.hp.path); if (b) { t.hpMap = app.gpu.rt(meta.hp.size, meta.hp.size); uploadBytes(app, b.bytes, 'u8', meta.hp.size, t.hpMap); t.hpInfo = { size: meta.hp.size, dist: meta.hp.dist, name: meta.hp.name }; } }
  const idMap = new Map();
  for (const e of meta.layers) {
    const L = t.createLayer(e.type, e.genType, { name: e.name, params: e.params, opacity: e.opacity, blend: e.blend, adjType: e.adjType, noRegen: true });
    L.visible = e.visible; L.collapsed = !!e.collapsed; L._oldParent = e.parent; L.mgen = e.mgen || null; L.idMask = e.idMask || null;
    idMap.set(e.id, L);
    if (e.content) { const b = await getLayerBytes(e.content); if (b) uploadBytes(app, b.bytes, b.dtype, size, L.content); }
    if (e.mask) { t.addMask(L, 1); const b = await getLayerBytes(e.mask); if (b) uploadBytes(app, b.bytes, b.dtype, size, L.mask); }
    if (e.src) { const b = await getLayerBytes(e.src); if (b) { L.src = t.newSrcRT(); uploadBytes(app, b.bytes, b.dtype, size, L.src); L.xf = e.xf || null; } }
    if (e.fx) L.fx = e.fx;
    if (e.env && getRaw) { try { const bytes = await getRaw(e.env.path); if (bytes) { L.envTex = await envFromFile(e.env.name, bytes); L.envName = e.env.name; L.envFile = { name: e.env.name, bytes }; } } catch (err) { console.warn(err); } }
    t.layers.push(L);
  }
  for (const L of t.layers) { if (L._oldParent != null) L.parent = idMap.get(L._oldParent)?.id ?? null; delete L._oldParent; }
  for (const L of t.layers) { if (L.type === 'gen') t.regenerate(L); if (L.mgen) t.regenMaskGen(L); }
  t.activeId = idMap.get(meta.activeId)?.id ?? t.layers[t.layers.length - 1]?.id ?? null;
  if (meta.brush) { app.S.brush = { ...app.S.brush, ...meta.brush }; app.brushChanged(); }
  if (meta.color) app.S.color = meta.color;
  if (meta.color2) app.S.color2 = meta.color2;
  if (meta.camera) { const o = app.viewport.orbit; o.dist = meta.camera.dist; o.theta = meta.camera.theta; o.phi = meta.camera.phi; o.target.fromArray(meta.camera.target); app.viewport.updateCamera(); }
  app.restoreExtraState?.(meta.extra || {});
  if (t.retro.palette && !t.retro.pal.length) t.computePalette(t.retro.palN);
  t.changed(); app.updateParts(); app.ui.refreshAll(); app.ui.thumbsDirty = true;
  app.markSavedFromLoad?.();
}

// ---------- autosave (IndexedDB, incremental) ----------
export async function autosave(app) {
  const uid = app.S.uid; const meta = collectMeta(app);
  const keep = new Set();
  if (app.source && app._modelSaved !== uid) {
    await kvSet(`M:${uid}`, { buf: app.source.buf, ext: app.source.ext, name: app.source.name, zUp: app.source.zUp });
    app._modelSaved = uid;
  }
  if (app.source) keep.add(`M:${uid}`);
  const dtypes = {};
  const snapshot = app.tex.layers.map((L) => ({ L, content: L.content, mask: L.mask, src: L.src }));
  for (const { L, ...rts } of snapshot) {
    for (const key of ['content', 'mask', 'src']) {
      const e = meta.layers.find((x) => x.id === L.id); if (!e || !e[key] || !rts[key]) continue;
      const k = `L:${uid}:${e[key]}`; keep.add(k);
      const rt = rts[key]; if (!rt.texture || rt._disposed) continue; const sig = rtSig(rt);
      L._saved = L._saved || {};
      if (L._saved[key] === sig) { dtypes[e[key]] = L._savedType?.[key] || 'u8'; continue; }
      const { bytes, dtype } = readRT(app, rt);
      const packed = await deflateA(bytes, { level: 1 });
      await kvSet(k, { data: packed, dtype, len: bytes.byteLength });
      L._saved[key] = sig; L._savedType = L._savedType || {}; L._savedType[key] = dtype; dtypes[e[key]] = dtype;
    }
  }
  if (meta.hp) { const k = `L:${uid}:${meta.hp.path}`; keep.add(k); if (app._hpSaved !== app.tex.hpMap) { const { bytes } = readRT(app, app.tex.hpMap); await kvSet(k, { data: await deflateA(bytes, { level: 1 }), dtype: 'u8', len: bytes.byteLength }); app._hpSaved = app.tex.hpMap; } }
  for (const L of app.tex.layers) if (L.envFile) { const k = `L:${uid}:layers/${L.id}_env.bin`; keep.add(k); if (L._envSaved !== L.envFile) { await kvSet(k, { raw: L.envFile.bytes }); L._envSaved = L.envFile; } }
  meta.dtypes = dtypes;
  await kvSet('current', meta);
  await kvDelPrefix('L:', keep); await kvDelPrefix('M:', keep);
}

export async function findAutosave() {
  try { const m = await kvGet('current'); return m && m.layers ? m : null; } catch { return null; }
}

export async function recoverAutosave(app, meta) {
  let buf = null;
  if (!meta.model.demo) { const m = await kvGet(`M:${meta.uid}`); if (!m) throw new Error('modelo não encontrado no salvamento automático'); buf = m.buf; app._modelSaved = meta.uid; }
  await applyProject(app, meta, async (path) => {
    const rec = await kvGet(`L:${meta.uid}:${path}`); if (!rec) return null;
    const bytes = await inflateA(rec.data, { size: rec.len });
    return { bytes, dtype: rec.dtype };
  }, buf, async (path) => (await kvGet(`L:${meta.uid}:${path}`))?.raw || null);
}

export async function clearAutosave() { await kvSet('current', null); }

export async function saveVersion(app, blob) {
  await addVersion({ uid: app.S.uid, name: app.S.name, date: Date.now(), size: blob.size, blob });
}
export async function loadVersion(app, id) {
  const v = await getVersion(id); if (!v) throw new Error('versão não encontrada');
  await loadProjectBlob(app, v.blob);
}
