import * as THREE from 'three';
import { UV_VERT } from './glsl.js';
import { loadRoot, buildHighPoly } from './model.js';

// Bakes high-poly detail onto the low-poly texture: for every texel, cast a ray from a cage
// (low surface pushed out along the normal) back inward and record the high-poly normal and offset.
// Result RGBA8: rgb = world normal of the high-poly (0..1), a = height (0.5 = on the low surface).
export async function bakeHighPoly(app, file, { size = 1024, dist = 0.06 }, onProgress) {
  const ext = file.name.split('.').pop().toLowerCase();
  const { root } = await loadRoot(await file.arrayBuffer(), ext, { zUp: !!app.source?.zUp });
  const hi = buildHighPoly(root, app.model.norm);
  const g = app.gpu; const opts = { type: THREE.FloatType, min: THREE.NearestFilter, mag: THREE.NearestFilter };
  const mk = (frag) => new THREE.ShaderMaterial({ vertexShader: UV_VERT, fragmentShader: frag, side: THREE.DoubleSide, depthTest: false, depthWrite: false });
  const posRT = g.rt(size, size, opts), nrmRT = g.rt(size, size, opts);
  const pm = mk(`varying vec3 vPos; void main(){ gl_FragColor = vec4(vPos, 1.0); }`);
  const nmM = mk(`varying vec3 vNrm; void main(){ gl_FragColor = vec4(normalize(vNrm), 1.0); }`);
  g.runUV(pm, posRT, true, [0, 0, 0, 0]); g.runUV(nmM, nrmRT, true, [0, 0, 0, 0]);
  const pos = new Float32Array(size * size * 4), nrm = new Float32Array(size * size * 4);
  g.r.readRenderTargetPixels(posRT, 0, 0, size, size, pos); g.r.readRenderTargetPixels(nrmRT, 0, 0, size, size, nrm);
  posRT.dispose(); nrmRT.dispose(); pm.dispose(); nmM.dispose();
  const out = new Uint8Array(size * size * 4);
  const bt = hi.boundsTree; const ray = new THREE.Ray(); const n = new THREE.Vector3(); const p = new THREE.Vector3();
  const hp = hi.attributes.position, hn = hi.attributes.normal; const idx = hi.index;
  const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), bc = new THREE.Vector3(), hn3 = new THREE.Vector3();
  let hits = 0, total = 0; const T0 = performance.now();
  for (let i = 0; i < size * size; i++) {
    const o = i * 4;
    if (pos[o + 3] < 0.5) { out[o] = 128; out[o + 1] = 128; out[o + 2] = 255; out[o + 3] = 128; continue; }
    total++;
    p.set(pos[o], pos[o + 1], pos[o + 2]); n.set(nrm[o], nrm[o + 1], nrm[o + 2]).normalize();
    ray.origin.copy(p).addScaledVector(n, dist); ray.direction.copy(n).negate();
    let hit = bt.raycastFirst(ray, THREE.DoubleSide, 0, dist * 2);
    let N = n, h = 0.5;
    if (hit) {
      const f = hit.face; const a = idx ? idx.getX(hit.faceIndex * 3) : hit.faceIndex * 3; void f;
      const ia = idx ? idx.getX(hit.faceIndex * 3) : hit.faceIndex * 3, ib = idx ? idx.getX(hit.faceIndex * 3 + 1) : hit.faceIndex * 3 + 1, ic = idx ? idx.getX(hit.faceIndex * 3 + 2) : hit.faceIndex * 3 + 2; void a;
      A.fromBufferAttribute(hp, ia); B.fromBufferAttribute(hp, ib); C.fromBufferAttribute(hp, ic);
      THREE.Triangle.getBarycoord(hit.point, A, B, C, bc);
      hn3.fromBufferAttribute(hn, ia).multiplyScalar(bc.x).add(A.fromBufferAttribute(hn, ib).multiplyScalar(bc.y)).add(B.fromBufferAttribute(hn, ic).multiplyScalar(bc.z)).normalize();
      if (hn3.dot(n) < 0) hn3.negate();
      N = hn3; h = 0.5 + (dist - hit.distance) / (dist * 2); hits++;
    }
    out[o] = Math.round((N.x * 0.5 + 0.5) * 255); out[o + 1] = Math.round((N.y * 0.5 + 0.5) * 255); out[o + 2] = Math.round((N.z * 0.5 + 0.5) * 255); out[o + 3] = Math.round(Math.max(0, Math.min(1, h)) * 255);
    if ((i & 4095) === 0 && performance.now() - T0 > 0) { onProgress?.(i / (size * size)); await new Promise((r) => setTimeout(r, 0)); }
  }
  hi.disposeBoundsTree?.(); hi.dispose();
  const tex = new THREE.DataTexture(out, size, size, THREE.RGBAFormat); tex.needsUpdate = true; tex.flipY = false; tex.minFilter = tex.magFilter = THREE.NearestFilter;
  const raw = g.rt(size, size, { min: THREE.NearestFilter, mag: THREE.NearestFilter }); g.copy(tex, raw); tex.dispose();
  return { raw, hits, total };
}
