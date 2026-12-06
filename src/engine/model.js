import * as THREE from 'three';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MD2Loader } from 'three/examples/jsm/loaders/MD2Loader.js';

// Loads OBJ / FBX / GLB / GLTF into one merged, normalized, non-indexed geometry
// with: position, normal, uv (OpenGL convention: v=0 at bottom of the image), partId, bary.
export async function loadModelFile(file) {
  const ext = file.name.split('.').pop().toLowerCase();
  const buf = await file.arrayBuffer();
  return loadModelBuffer(buf, ext, file.name);
}

export const MODEL_EXTS = ['obj', 'fbx', 'glb', 'gltf', 'md2', 'md3'];

export async function loadModelBuffer(buf, ext, name = 'modelo', opts = {}) {
  const { root, flipV } = await loadRoot(buf, ext, opts);
  return buildModel(root, { flipV, name });
}

export async function loadRoot(buf, ext, opts = {}) {
  let root; let flipV = false;
  if (ext === 'obj') {
    root = new OBJLoader().parse(new TextDecoder().decode(buf));
  } else if (ext === 'fbx') {
    root = new FBXLoader().parse(buf, '');
  } else if (ext === 'glb' || ext === 'gltf') {
    const gltf = await new Promise((res, rej) => new GLTFLoader().parse(buf, '', res, rej));
    root = gltf.scene; flipV = true; // glTF UV origin is top-left
  } else if (ext === 'md2') {
    const geo = new MD2Loader().parse(buf);
    const g2 = new THREE.BufferGeometry(); g2.setAttribute('position', geo.attributes.position); g2.setAttribute('normal', geo.attributes.normal); g2.setAttribute('uv', geo.attributes.uv);
    root = new THREE.Group(); const m = new THREE.Mesh(g2); m.name = 'md2'; root.add(m);
  } else if (ext === 'md3') {
    root = parseMD3(buf);
  } else {
    throw new Error('Formato não suportado: .' + ext);
  }
  if (opts.zUp) { const w = new THREE.Group(); w.rotation.x = -Math.PI / 2; w.add(root); root = w; }
  return { root, flipV };
}

export function buildModel(root, { flipV = false, name = 'modelo' } = {}) {
  root.updateMatrixWorld(true);
  const pieces = [];
  const meshNames = [];
  root.traverse((o) => {
    if (!o.isMesh || !o.geometry) return;
    let g = o.geometry.clone();
    if (!g.attributes.position) return;
    if (!g.attributes.uv) { meshNames.push({ name: o.name, noUV: true }); return; }
    g.applyMatrix4(o.matrixWorld);
    if (g.index) g = g.toNonIndexed();
    if (!g.attributes.normal) g.computeVertexNormals();
    const pos = g.attributes.position, nrm = g.attributes.normal, uv = g.attributes.uv;
    // ensure tightly packed (interleaved attributes from glTF)
    const P = new Float32Array(pos.count * 3), N = new Float32Array(pos.count * 3), U = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      P[i * 3] = pos.getX(i); P[i * 3 + 1] = pos.getY(i); P[i * 3 + 2] = pos.getZ(i);
      N[i * 3] = nrm.getX(i); N[i * 3 + 1] = nrm.getY(i); N[i * 3 + 2] = nrm.getZ(i);
      U[i * 2] = uv.getX(i); U[i * 2 + 1] = flipV ? 1 - uv.getY(i) : uv.getY(i);
    }
    pieces.push({ P, N, U, name: o.name || `Malha ${pieces.length + 1}` });
    meshNames.push({ name: o.name });
  });
  if (!pieces.length) {
    if (meshNames.some((m) => m.noUV)) throw new Error('O modelo não tem UV. Faça o UV unwrap antes de importar.');
    throw new Error('Nenhuma malha encontrada no arquivo.');
  }
  let total = 0; for (const p of pieces) total += p.P.length / 3;
  const P = new Float32Array(total * 3), N = new Float32Array(total * 3), U = new Float32Array(total * 2), M = new Float32Array(total);
  let o = 0;
  pieces.forEach((p, mi) => { P.set(p.P, o * 3); N.set(p.N, o * 3); U.set(p.U, o * 2); M.fill(mi, o, o + p.P.length / 3); o += p.P.length / 3; });

  // normalize: center bbox, max dimension = 2
  const box = new THREE.Box3();
  for (let i = 0; i < total; i++) box.expandByPoint(new THREE.Vector3(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]));
  const c = box.getCenter(new THREE.Vector3()); const s = box.getSize(new THREE.Vector3());
  const k = 2 / Math.max(s.x, s.y, s.z, 1e-9);
  const norm = { c: [c.x, c.y, c.z], k };
  for (let i = 0; i < total; i++) { P[i * 3] = (P[i * 3] - c.x) * k; P[i * 3 + 1] = (P[i * 3 + 1] - c.y) * k; P[i * 3 + 2] = (P[i * 3 + 2] - c.z) * k; }
  for (let i = 0; i < total; i++) { const x = N[i * 3], y = N[i * 3 + 1], z = N[i * 3 + 2]; const l = Math.hypot(x, y, z) || 1; N[i * 3] = x / l; N[i * 3 + 1] = y / l; N[i * 3 + 2] = z / l; }

  let uvOut = 0;
  for (let i = 0; i < U.length; i++) if (U[i] < -0.001 || U[i] > 1.001) { uvOut++; }

  const topo = analyzeTopology(P, N);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(U, 2));
  geo.setAttribute('partId', new THREE.BufferAttribute(topo.partOfVertex, 1));
  geo.setAttribute('meshId', new THREE.BufferAttribute(M, 1));
  const isl = computeIslands(P, U); geo.setAttribute('islandId', new THREE.BufferAttribute(isl.ids, 1));
  const bary = new Float32Array(total * 3);
  for (let t = 0; t < total / 3; t++) { bary[t * 9] = 1; bary[t * 9 + 4] = 1; bary[t * 9 + 8] = 1; }
  geo.setAttribute('bary', new THREE.BufferAttribute(bary, 3));
  geo.computeBoundingBox(); geo.computeBoundingSphere();

  // parts info
  const parts = [];
  for (let i = 0; i < topo.partCount; i++) parts.push({ id: i, tris: 0, mesh: 0, visible: true, selected: false, name: '' });
  for (let t = 0; t < total / 3; t++) { const p = parts[topo.partOfVertex[t * 3]]; p.tris++; p.mesh = M[t * 3]; }
  const perMesh = {};
  for (const p of parts) { perMesh[p.mesh] = (perMesh[p.mesh] || 0) + 1; p.name = `${pieces[p.mesh].name} · ${perMesh[p.mesh]}`; }

  const edgeGeo = buildEdgeInfluence(P, U, topo);
  return {
    islands: isl.count, norm,
    name, geometry: geo, edgeGeometry: edgeGeo, parts, meshes: pieces.map((p) => p.name),
    tris: total / 3, uvOutOfRange: uvOut > 0, sharpEdges: topo.sharpCount,
  };
}

// UV islands: triangles connected through vertices that share both position and UV.
function computeIslands(P, U) {
  const n = P.length / 3; const map = new Map(); const w = new Int32Array(n); let c = 0; const q = 1e5;
  for (let i = 0; i < n; i++) {
    const k = `${Math.round(P[i * 3] * q)},${Math.round(P[i * 3 + 1] * q)},${Math.round(P[i * 3 + 2] * q)},${Math.round(U[i * 2] * q)},${Math.round(U[i * 2 + 1] * q)}`;
    let id = map.get(k); if (id === undefined) { id = c++; map.set(k, id); } w[i] = id;
  }
  const par = new Int32Array(c); for (let i = 0; i < c; i++) par[i] = i;
  const f = (x) => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
  for (let t = 0; t < n / 3; t++) { const a = f(w[t * 3]); par[f(w[t * 3 + 1])] = a; par[f(w[t * 3 + 2])] = a; }
  const rid = new Map(); const ids = new Float32Array(n);
  for (let i = 0; i < n; i++) { const r = f(w[i]); let id = rid.get(r); if (id === undefined) { id = rid.size; rid.set(r, id); } ids[i] = id; }
  return { ids, count: rid.size };
}

// Weld by position, find connected parts and sharp (convex/concave) edges.
function analyzeTopology(P, N) {
  const n = P.length / 3; const triCount = n / 3;
  const map = new Map(); const weld = new Int32Array(n); const wpos = [];
  const q = 1e5;
  for (let i = 0; i < n; i++) {
    const key = `${Math.round(P[i * 3] * q)},${Math.round(P[i * 3 + 1] * q)},${Math.round(P[i * 3 + 2] * q)}`;
    let id = map.get(key);
    if (id === undefined) { id = wpos.length / 3; map.set(key, id); wpos.push(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]); }
    weld[i] = id;
  }
  const W = wpos.length / 3;
  // union-find
  const par = new Int32Array(W); for (let i = 0; i < W; i++) par[i] = i;
  const find = (x) => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
  for (let t = 0; t < triCount; t++) {
    const a = find(weld[t * 3]), b = find(weld[t * 3 + 1]), c = find(weld[t * 3 + 2]);
    par[b] = a; par[find(c)] = find(a);
  }
  const rootId = new Map(); const partOfVertex = new Float32Array(n);
  for (let i = 0; i < n; i++) { const r = find(weld[i]); let id = rootId.get(r); if (id === undefined) { id = rootId.size; rootId.set(r, id); } partOfVertex[i] = id; }

  // face normals (oriented like the authored vertex normals)
  const fn = new Float32Array(triCount * 3); const fc = new Float32Array(triCount * 3);
  for (let t = 0; t < triCount; t++) {
    const i0 = t * 9;
    const ax = P[i0], ay = P[i0 + 1], az = P[i0 + 2], bx = P[i0 + 3], by = P[i0 + 4], bz = P[i0 + 5], cx = P[i0 + 6], cy = P[i0 + 7], cz = P[i0 + 8];
    const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const sx = N[i0] + N[i0 + 3] + N[i0 + 6], sy = N[i0 + 1] + N[i0 + 4] + N[i0 + 7], sz = N[i0 + 2] + N[i0 + 5] + N[i0 + 8];
    if (nx * sx + ny * sy + nz * sz < 0) { nx = -nx; ny = -ny; nz = -nz; }
    fn[t * 3] = nx; fn[t * 3 + 1] = ny; fn[t * 3 + 2] = nz;
    fc[t * 3] = (ax + bx + cx) / 3; fc[t * 3 + 1] = (ay + by + cy) / 3; fc[t * 3 + 2] = (az + bz + cz) / 3;
  }
  // edges
  const edges = new Map();
  for (let t = 0; t < triCount; t++) {
    for (let e = 0; e < 3; e++) {
      const a = weld[t * 3 + e], b = weld[t * 3 + (e + 1) % 3];
      if (a === b) continue;
      const key = a < b ? a * W + b : b * W + a;
      let rec = edges.get(key); if (!rec) { rec = { a: Math.min(a, b), b: Math.max(a, b), tris: [] }; edges.set(key, rec); }
      rec.tris.push(t);
    }
  }
  // vertex -> triangles
  const vt = Array.from({ length: W }, () => []);
  for (let t = 0; t < triCount; t++) for (let e = 0; e < 3; e++) { const v = weld[t * 3 + e]; const arr = vt[v]; if (arr[arr.length - 1] !== t) arr.push(t); }
  const sharp = [];
  const deg = Math.PI / 180;
  for (const rec of edges.values()) {
    let conv = 0, conc = 0;
    const mx = (wpos[rec.a * 3] + wpos[rec.b * 3]) / 2, my = (wpos[rec.a * 3 + 1] + wpos[rec.b * 3 + 1]) / 2, mz = (wpos[rec.a * 3 + 2] + wpos[rec.b * 3 + 2]) / 2;
    if (rec.tris.length === 1) { conv = 0.5; }
    else {
      const A = rec.tris[0], B = rec.tris[1];
      const d = fn[A * 3] * fn[B * 3] + fn[A * 3 + 1] * fn[B * 3 + 1] + fn[A * 3 + 2] * fn[B * 3 + 2];
      const ang = Math.acos(Math.max(-1, Math.min(1, d)));
      const st = smooth(14 * deg, 50 * deg, ang);
      if (st > 0.01) {
        const side = (fc[B * 3] - mx) * fn[A * 3] + (fc[B * 3 + 1] - my) * fn[A * 3 + 1] + (fc[B * 3 + 2] - mz) * fn[A * 3 + 2];
        if (side < 0) conv = st; else conc = st;
      }
    }
    if (conv > 0 || conc > 0) sharp.push({ a: rec.a, b: rec.b, conv, conc });
  }
  return { partOfVertex, partCount: rootId.size, weld, wpos, vt, sharp, sharpCount: sharp.length };
}

function smooth(e0, e1, x) { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); }

// For every sharp edge, emit the triangles in the 1-ring of its endpoints carrying the
// edge segment, so a UV-space pass can compute exact world distance to sharp edges.
function buildEdgeInfluence(P, U, topo) {
  const { sharp, vt, wpos } = topo;
  const out = { p: [], uv: [], ea: [], eb: [], s: [] };
  let budget = 3_000_000; // vertex budget
  for (const e of sharp) {
    const set = new Set([...vt[e.a], ...vt[e.b]]);
    for (const t of set) {
      if (budget <= 0) break;
      for (let k = 0; k < 3; k++) {
        const i = t * 3 + k;
        out.p.push(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]);
        out.uv.push(U[i * 2], U[i * 2 + 1]);
        out.ea.push(wpos[e.a * 3], wpos[e.a * 3 + 1], wpos[e.a * 3 + 2]);
        out.eb.push(wpos[e.b * 3], wpos[e.b * 3 + 1], wpos[e.b * 3 + 2]);
        out.s.push(e.conv, e.conc);
      }
      budget -= 3;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(out.p, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(out.uv, 2));
  g.setAttribute('edgeA', new THREE.Float32BufferAttribute(out.ea, 3));
  g.setAttribute('edgeB', new THREE.Float32BufferAttribute(out.eb, 3));
  g.setAttribute('edgeS', new THREE.Float32BufferAttribute(out.s, 2));
  return g;
}

// Demo model: an ammo crate + a barrel with non-overlapping UVs.
export function makeDemoModel() {
  const root = new THREE.Group();
  const remap = (geo, groupRects) => {
    const uv = geo.attributes.uv; const idx = geo.index;
    const done = new Set();
    geo.groups.forEach((g, gi) => {
      const r = groupRects[gi]; if (!r) return;
      for (let i = g.start; i < g.start + g.count; i++) {
        const v = idx ? idx.getX(i) : i; if (done.has(v)) continue; done.add(v);
        uv.setXY(v, r[0] + uv.getX(v) * r[2], r[1] + uv.getY(v) * r[3]);
      }
    });
    return geo;
  };
  // crate: 6 faces in a 3x2 grid on the bottom half
  const box = new THREE.BoxGeometry(1.6, 1.0, 1.0);
  const m = 0.01, w = 1 / 3 - 2 * m, h = 0.25 - 2 * m;
  remap(box, [0, 1, 2, 3, 4, 5].map((i) => [(i % 3) / 3 + m, Math.floor(i / 3) * 0.25 + m, w, h]));
  const crate = new THREE.Mesh(box); crate.name = 'Caixa'; crate.position.set(-0.2, 0.5, 0);
  const lid = new THREE.BoxGeometry(1.7, 0.12, 1.1);
  remap(lid, [[0.0 + m, 0.5 + m, 0.12, 0.08], [0.13 + m, 0.5 + m, 0.12, 0.08], [0.26 + m, 0.5 + m, 0.2, 0.12], [0.48 + m, 0.5 + m, 0.2, 0.12], [0.70 + m, 0.5 + m, 0.14, 0.06], [0.70 + m, 0.57 + m, 0.14, 0.06]]);
  const lidM = new THREE.Mesh(lid); lidM.name = 'Tampa'; lidM.position.set(-0.2, 1.06, 0);
  // barrel
  const cyl = new THREE.CylinderGeometry(0.45, 0.45, 1.3, 24, 1);
  remap(cyl, [[0.0 + m, 0.64 + m, 0.66 - 2 * m, 0.36 - 2 * m], [0.67 + m, 0.66 + m, 0.15, 0.15], [0.84 + m, 0.66 + m, 0.15, 0.15]]);
  const barrel = new THREE.Mesh(cyl); barrel.name = 'Barril'; barrel.position.set(1.15, 0.65, 0.1);
  const ring = new THREE.TorusGeometry(0.46, 0.035, 6, 24);
  const ring2 = ring.clone();
  const rs = ring.attributes.uv; for (let i = 0; i < rs.count; i++) rs.setXY(i, 0.85 + rs.getX(i) * 0.14, 0.84 + rs.getY(i) * 0.15);
  const rs2 = ring2.attributes.uv; for (let i = 0; i < rs2.count; i++) rs2.setXY(i, 0.67 + rs2.getX(i) * 0.16, 0.84 + rs2.getY(i) * 0.15);
  const r1 = new THREE.Mesh(ring); r1.name = 'Aro'; r1.rotation.x = Math.PI / 2; r1.position.set(1.15, 0.3, 0.1);
  const r2 = new THREE.Mesh(ring2); r2.name = 'Aro'; r2.rotation.x = Math.PI / 2; r2.position.set(1.15, 1.0, 0.1);
  root.add(crate, lidM, barrel, r1, r2);
  return buildModel(root, { name: 'Demo' });
}

// Quake 3 / AssaultCube MD3 (frame 0, all surfaces).
export function parseMD3(buf) {
  const dv = new DataView(buf); const td = new TextDecoder();
  const str = (o, n) => td.decode(new Uint8Array(buf, o, n)).replace(/\0.*$/s, '');
  if (str(0, 4) !== 'IDP3') throw new Error('Arquivo MD3 inválido');
  const numSurf = dv.getInt32(84, true); let ofs = dv.getInt32(100, true);
  const root = new THREE.Group();
  for (let s = 0; s < numSurf; s++) {
    const b = ofs; const name = str(b + 4, 64);
    const numVerts = dv.getInt32(b + 80, true), numTris = dv.getInt32(b + 84, true);
    const ofsTris = dv.getInt32(b + 88, true), ofsST = dv.getInt32(b + 96, true), ofsXYZ = dv.getInt32(b + 100, true), ofsEnd = dv.getInt32(b + 104, true);
    void numVerts;
    const pos = [], nrm = [], uv = [];
    const vp = (i) => { const o = b + ofsXYZ + i * 8; return [dv.getInt16(o, true) / 64, dv.getInt16(o + 2, true) / 64, dv.getInt16(o + 4, true) / 64, dv.getInt16(o + 6, true)]; };
    for (let t = 0; t < numTris; t++) {
      for (let k = 0; k < 3; k++) {
        const vi = dv.getInt32(b + ofsTris + t * 12 + k * 4, true);
        const [x, y, z, en] = vp(vi);
        const lat = ((en >> 8) & 255) * 2 * Math.PI / 255, lng = (en & 255) * 2 * Math.PI / 255;
        pos.push(x, y, z); nrm.push(Math.cos(lat) * Math.sin(lng), Math.sin(lat) * Math.sin(lng), Math.cos(lng));
        uv.push(dv.getFloat32(b + ofsST + vi * 8, true), 1 - dv.getFloat32(b + ofsST + vi * 8 + 4, true));
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    const m = new THREE.Mesh(g); m.name = name || `surface${s}`; root.add(m);
    ofs = b + ofsEnd;
  }
  return root;
}

// Flat square for seamless (tileable) textures: XY plane, UV 0..1.
export function makeTilePlane() {
  const root = new THREE.Group(); const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2, 1, 1)); m.name = 'Textura'; root.add(m);
  const model = buildModel(root, { name: 'Textura tileável' }); model.tile = true; return model;
}

// High-poly geometry placed in the low-poly's normalized space (no UV needed).
export function buildHighPoly(root, norm) {
  root.updateMatrixWorld(true);
  const P = [], N = [];
  const nm = new THREE.Matrix3();
  root.traverse((o) => {
    if (!o.isMesh || !o.geometry?.attributes.position) return;
    let g = o.geometry.clone(); g.applyMatrix4(o.matrixWorld); if (g.index) g = g.toNonIndexed(); if (!g.attributes.normal) g.computeVertexNormals();
    const pa = g.attributes.position, na = g.attributes.normal;
    for (let i = 0; i < pa.count; i++) {
      P.push((pa.getX(i) - norm.c[0]) * norm.k, (pa.getY(i) - norm.c[1]) * norm.k, (pa.getZ(i) - norm.c[2]) * norm.k);
      N.push(na.getX(i), na.getY(i), na.getZ(i));
    }
  });
  void nm;
  if (!P.length) throw new Error('Nenhuma malha no high-poly');
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  geo.computeBoundsTree();
  return geo;
}
