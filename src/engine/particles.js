import * as THREE from 'three';
import { WORLD_UNIT } from './painter.js';

// Particle brushes simulated on the mesh surface (BVH): drips flow down with gravity, rain falls onto the model,
// spray flies from the camera and sticks. Every particle step becomes a surface-aligned dab.
export const PARTICLE_PRESETS = [
  ['Escorrido', 'drip', 'droplets'], ['Chuva', 'rain', 'cloud-rain'], ['Respingo', 'spray', 'spray-can'], ['Poeira', 'dust', 'wind'],
];

const G = new THREE.Vector3(0, -1, 0);
const MAX_FED = 6000; // safety cap for a held drip (steps)

export class ParticleSim {
  constructor(app) { this.app = app; this.list = []; this.active = false; this.rc = new THREE.Raycaster(); this.rc.firstHitOnly = true; }

  get mesh() { return this.app.viewport.mesh; }

  // The BVH builds an index buffer, so face -> vertex must go through it.
  vtx(faceIndex, k) { const ix = this.mesh.geometry.index; return ix ? ix.getX(faceIndex * 3 + k) : faceIndex * 3 + k; }

  normalAt(faceIndex, point) {
    const g = this.mesh.geometry; const pA = g.attributes.position, nA = g.attributes.normal;
    const i0 = this.vtx(faceIndex, 0), i1 = this.vtx(faceIndex, 1), i2 = this.vtx(faceIndex, 2);
    const a = new THREE.Vector3().fromBufferAttribute(pA, i0), b = new THREE.Vector3().fromBufferAttribute(pA, i1), c = new THREE.Vector3().fromBufferAttribute(pA, i2);
    const bc = new THREE.Vector3(); THREE.Triangle.getBarycoord(point, a, b, c, bc);
    return new THREE.Vector3().fromBufferAttribute(nA, i0).multiplyScalar(bc.x).add(new THREE.Vector3().fromBufferAttribute(nA, i1).multiplyScalar(bc.y)).add(new THREE.Vector3().fromBufferAttribute(nA, i2).multiplyScalar(bc.z)).normalize();
  }

  visiblePart(faceIndex) { const pid = this.mesh.geometry.attributes.partId.getX(this.vtx(faceIndex, 0)); return this.app.model.parts[pid]?.visible; }

  castDown(from) {
    this.rc.set(from, G); this.rc.near = 0.002; this.rc.far = 10;
    const hits = this.rc.intersectObject(this.mesh, false);
    for (const h of hits) if (this.visiblePart(h.faceIndex)) return h;
    return null;
  }

  spawn(kind, reg, opts) {
    const app = this.app; const vp = app.viewport; const s = opts;
    const n = Math.max(1, Math.round(s.amount));
    if (kind === 'drip') {
      for (let i = 0; i < n; i++) {
        const jx = (Math.random() - 0.5) * app.S.brush.size, jy = (Math.random() - 0.5) * app.S.brush.size;
        const hit = vp.surfaceHit(reg.x + jx, reg.y + jy); if (!hit) continue;
        this.add(hit.point, hit.normal, s, hit.wpp, true);
      }
    } else if (kind === 'rain' || kind === 'dust') {
      const bb = app.model.geometry.boundingBox; const center = vp.surfaceHit(reg.x, reg.y);
      const wpp = center ? center.wpp : 0.004; const R = wpp * app.S.brush.size * 0.5;
      for (let i = 0; i < n * 3; i++) {
        const cx = center ? center.point.x : (bb.min.x + bb.max.x) / 2, cz = center ? center.point.z : (bb.min.z + bb.max.z) / 2;
        const a = Math.random() * 6.283, d = Math.sqrt(Math.random()) * R * 2;
        const h = this.castDown(new THREE.Vector3(cx + Math.cos(a) * d, bb.max.y + 0.5, cz + Math.sin(a) * d)); if (!h) continue;
        const nrm = this.normalAt(h.faceIndex, h.point);
        if (kind === 'dust') { if (nrm.y > 0.35) this.add(h.point, nrm, { ...s, life: 1, stick: true, size: s.size * (0.3 + Math.random() * 0.7) }, wpp); }
        else this.add(h.point, nrm, s, wpp);
      }
    } else if (kind === 'spray') {
      const ndc = new THREE.Vector2(reg.x / reg.r.w * 2 - 1, -(reg.y / reg.r.h) * 2 + 1);
      const c0 = vp.surfaceHit(reg.x, reg.y); const wpp = c0 ? c0.wpp : 0.004;
      for (let i = 0; i < n; i++) {
        const sp = s.spread * 0.25; const nd = ndc.clone().add(new THREE.Vector2((Math.random() - 0.5) * sp, (Math.random() - 0.5) * sp));
        this.rc.setFromCamera(nd, vp.camera); this.rc.near = 0; this.rc.far = 100;
        const hits = this.rc.intersectObject(this.mesh, false); const h = hits.find((x) => this.visiblePart(x.faceIndex)); if (!h) continue;
        const nrm = this.normalAt(h.faceIndex, h.point);
        const dr = Math.random() < s.drip;
        this.add(h.point, nrm, { ...s, life: dr ? s.life * 0.5 : 1, size: s.size * (0.3 + Math.random()), stick: !dr }, wpp);
      }
    }
    this.active = this.list.length > 0;
  }

  // fed = drip spawned while the button is held: keeps flowing until it runs off the model / reaches a flat spot
  add(p, n, s, wpp = 0.004, fed = false) {
    this.list.push({ fed: fed && !!this.app.partHold, p: p.clone().addScaledVector(n, 0.0005), n: n.clone(), life: Math.round(s.life * (0.5 + Math.random())), age: 0, size: s.size * wpp * (0.6 + Math.random() * 0.6), wig: Math.random() * 100, stick: !!s.stick, falling: false, vel: new THREE.Vector3() });
  }

  // button released: held drips stop feeding and taper off over a short tail
  release(opts) { for (const q of this.list) if (q.fed) this.releaseOne(q, opts); }
  releaseOne(q, opts) { q.fed = false; q.tap = Math.max(12, Math.round(opts.life * 0.25)); q.life = q.age + q.tap; }

  // Advance all particles, returning world dabs.
  step(opts, maxSteps = 3) {
    const dabs = []; const bt = this.mesh.geometry.boundsTree; const tgt = {};
    const stepLen = opts.speed * 0.006; void WORLD_UNIT;
    for (let k = 0; k < maxSteps; k++) {
      for (const q of this.list) {
        if (q.age >= q.life) continue;
        if (q.fed) { if (this.app.partHold && q.age < MAX_FED) q.life = Math.max(q.life, q.age + 8); else this.releaseOne(q, opts); }
        q.age++;
        const t = q.fed ? 1 : q.tap ? Math.min(1, (q.life - q.age) / q.tap) : 1 - q.age / q.life;
        const rw = q.size * 0.5 * (q.stick ? 1 : (0.35 + 0.65 * Math.pow(t, 0.6)));
        if (!q.stick) {
          let dir = G.clone().addScaledVector(q.n, -G.dot(q.n));
          const L = dir.length();
          if (L < 0.15) { q.fed = false; q.life = Math.min(q.life, q.age + 1); q.stick = true; }
          else {
            dir.divideScalar(L);
            const side = new THREE.Vector3().crossVectors(dir, q.n);
            dir.addScaledVector(side, Math.sin(q.wig + q.age * 0.35) * opts.wiggle * 0.6).normalize();
            const np = q.p.clone().addScaledVector(dir, stepLen * (0.6 + L * 0.6));
            bt.closestPointToPoint(np, tgt);
            if (tgt.point && tgt.distance < stepLen * 3 && this.visiblePart(tgt.faceIndex)) {
              const nn = this.normalAt(tgt.faceIndex, tgt.point);
              if (nn.y < -0.6) {
                const h = this.castDown(tgt.point.clone().add(new THREE.Vector3(0, -0.003, 0)));
                if (h) { q.p.copy(h.point); q.n.copy(this.normalAt(h.faceIndex, h.point)); q.size *= 0.85; continue; }
                q.fed = false; q.life = q.age; continue;
              }
              q.p.copy(tgt.point).addScaledVector(nn, 0.0005); q.n.copy(nn); q.dir = dir;
            } else {
              const h = this.castDown(np);
              if (h) { q.p.copy(h.point); q.n.copy(this.normalAt(h.faceIndex, h.point)); } else { q.fed = false; q.life = q.age; }
            }
          }
        }
        if (!q.stick && q.last && q.last.distanceTo(q.p) < rw * 0.2) continue;
        q.last = q.p.clone();
        const n = q.n; const T = (q.dir || new THREE.Vector3(1, 0, 0)).clone().addScaledVector(n, -(q.dir || new THREE.Vector3(1, 0, 0)).dot(n)).normalize();
        if (!isFinite(T.x)) continue;
        dabs.push({ x: 0, y: 0, rad: 20, ang: q.stick ? Math.random() * 6.28 : Math.PI / 2, flow: opts.flow * (q.stick ? 1 : 0.6 + 0.4 * t), cap: 1, round: q.stick ? 1 : 0.6, world: [q.p.x, q.p.y, q.p.z, rw], n: [n.x, n.y, n.z], t: [T.x, T.y, T.z] });
        if (q.stick) q.age = q.life;
      }
    }
    this.list = this.list.filter((q) => q.age < q.life);
    this.active = this.list.length > 0;
    return dabs;
  }
}
