import * as THREE from 'three';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'three/examples/jsm/libs/fflate.module.js';
import { loadModelBuffer, makeDemoModel } from './model.js';

// .paintretro = zip { project.json, model.<ext>, layers/<id>.rgba (raw GL-order RGBA) }
export function saveProject(app) {
  const t = app.tex; const files = {};
  const meta = {
    app: 'PaintRetro', version: 1, name: app.S.name, size: t.size,
    model: app.source ? { name: app.source.name, ext: app.source.ext, file: 'model.' + app.source.ext } : { demo: true },
    activeId: t.activeId, retro: { ...t.retro }, brush: app.S.brush, color: app.S.color, color2: app.S.color2,
    parts: app.model.parts.map((p) => [p.visible ? 1 : 0, p.selected ? 1 : 0]),
    camera: { ...app.viewport.orbit, target: app.viewport.orbit.target.toArray() },
    layers: [],
  };
  if (app.source) files[meta.model.file] = [new Uint8Array(app.source.buf), { level: 6 }];
  for (const L of t.layers) {
    const e = { id: L.id, name: L.name, type: L.type, genType: L.genType, params: L.params, visible: L.visible, opacity: L.opacity, blend: L.blend };
    if (L.type === 'paint') { e.content = `layers/${L.id}.rgba`; files[e.content] = [app.gpu.read(L.content), { level: 4 }]; }
    if (L.mask) { e.mask = `layers/${L.id}_mask.rgba`; files[e.mask] = [app.gpu.read(L.mask), { level: 4 }]; }
    meta.layers.push(e);
  }
  files['project.json'] = strToU8(JSON.stringify(meta, null, 1));
  const zipped = zipSync(files);
  return new Blob([zipped], { type: 'application/zip' });
}

export async function loadProject(app, file) {
  const z = unzipSync(new Uint8Array(await file.arrayBuffer()));
  if (!z['project.json']) throw new Error('arquivo não é um projeto PaintRetro');
  const meta = JSON.parse(strFromU8(z['project.json']));
  let model;
  if (meta.model.demo) { model = makeDemoModel(); app.source = null; }
  else { const buf = z[meta.model.file].buffer.slice(z[meta.model.file].byteOffset, z[meta.model.file].byteOffset + z[meta.model.file].byteLength); model = await loadModelBuffer(buf, meta.model.ext, meta.model.name); app.source = { buf, ext: meta.model.ext, name: meta.model.name }; }
  meta.parts?.forEach((p, i) => { if (model.parts[i]) { model.parts[i].visible = !!p[0]; model.parts[i].selected = !!p[1]; } });
  app.S.name = meta.name || 'Projeto';
  Object.assign(app.tex.retro, meta.retro || {});
  await app.setupProject(model, meta.size, false);
  const t = app.tex; const size = meta.size;
  const upload = (bytes, rt) => {
    const tex = new THREE.DataTexture(bytes, size, size, THREE.RGBAFormat); tex.needsUpdate = true; tex.flipY = false;
    tex.minFilter = tex.magFilter = THREE.NearestFilter; app.gpu.copy(tex, rt); tex.dispose();
  };
  let activeId = null;
  for (const e of meta.layers) {
    const L = t.createLayer(e.type, e.genType, { name: e.name, params: e.params, opacity: e.opacity, blend: e.blend });
    L.visible = e.visible;
    if (e.content && z[e.content]) upload(z[e.content], L.content);
    if (e.mask && z[e.mask]) { t.addMask(L, 1); upload(z[e.mask], L.mask); }
    t.layers.push(L); if (e.id === meta.activeId) activeId = L.id;
  }
  t.activeId = activeId ?? t.layers[t.layers.length - 1]?.id ?? null;
  if (meta.brush) { app.S.brush = { ...app.S.brush, ...meta.brush }; app.brushChanged(); }
  if (meta.color) app.S.color = meta.color; if (meta.color2) app.S.color2 = meta.color2;
  if (meta.camera) { const o = app.viewport.orbit; o.dist = meta.camera.dist; o.theta = meta.camera.theta; o.phi = meta.camera.phi; o.target.fromArray(meta.camera.target); app.viewport.updateCamera(); }
  if (t.retro.palette && !t.retro.pal.length) t.computePalette(t.retro.palN);
  t.changed(); app.updateParts(); app.unsaved = false; app.ui.refreshAll(); app.ui.thumbsDirty = true;
}
