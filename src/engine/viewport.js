import * as THREE from 'three';
import { computeBoundsTree, acceleratedRaycast } from 'three-mesh-bvh';
import { PARTS_FN } from './glsl.js';

THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
THREE.Mesh.prototype.raycast = acceleratedRaycast;

// Renderer + 3D view + 2D UV view (split screen in one canvas).
export class Viewport {
  constructor(container) {
    this.el = container;
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.setClearColor(0x0d0e11, 1);
    container.prepend(r.domElement);
    r.domElement.className = 'gl';

    this.layout = '3d'; // 3d | split | 2d
    this.camera = new THREE.PerspectiveCamera(32, 1, 0.01, 100);
    this.orbit = { target: new THREE.Vector3(), dist: 5, theta: 0.6, phi: 1.15 };
    this.light = { theta: 0.9, phi: 0.9 };
    this.scene = new THREE.Scene();
    this.view2D = { cx: 0.5, cy: 0.5, zoom: 400 };
    this.mode = { lit: false, wire: false, nearest: false, mapView: 0 };
    this.needsRender = true;
    this.depthDirty = true;

    // background gradient
    this.bgScene = new THREE.Scene();
    const bg = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.999,1.0); }`,
      fragmentShader: `varying vec2 vUv; void main(){ vec2 d=vUv-vec2(0.5,0.55); float v=1.0-dot(d,d)*1.6; vec3 c=mix(vec3(0.035,0.038,0.047), vec3(0.11,0.115,0.13), clamp(v,0.0,1.0)); gl_FragColor=vec4(c,1.0); }`,
      depthWrite: false, depthTest: false,
    }));
    bg.frustumCulled = false; this.bgScene.add(bg);

    this.displayMat = new THREE.ShaderMaterial({
      vertexShader: `
        attribute float partId; attribute vec3 bary; attribute float islandId; attribute float meshId; uniform float uHoverMode;
        varying vec2 vUv; varying vec3 vN; varying vec3 vW; varying float vPart; varying vec3 vBary; varying float vHov;
        void main(){ vUv=uv; vN=normal; vW=position; vPart=partId; vBary=bary;
          vHov = uHoverMode > 3.5 ? meshId : uHoverMode > 2.5 ? float(gl_VertexID / 3) : uHoverMode > 1.5 ? islandId : partId;
          gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: `
        ${PARTS_FN}
        uniform sampler2D uMap; uniform sampler2D uAO; uniform sampler2D uEdge; uniform int uView; uniform int uLit; uniform bool uWire;
        uniform vec3 uLight; uniform vec3 uCam; uniform float uHover; uniform bool uShowSel; uniform sampler2D uCompare; uniform float uSplit; uniform bool uGray; uniform sampler2D uSel; uniform bool uSelOn;
        varying vec2 vUv; varying vec3 vN; varying vec3 vW; varying float vPart; varying vec3 vBary; varying float vHov;
        void main(){
          vec4 st = partState(vPart);
          if(st.r < 0.5) discard;
          vec3 c;
          if(uView==1) c = vec3(texture2D(uAO, vUv).r);
          else if(uView==2){ vec4 e = texture2D(uEdge, vUv); c = vec3(0.5) + vec3(e.r*0.5, e.r*0.4 - e.g*0.3, -e.g*0.5); }
          else c = (uSplit >= 0.0 && gl_FragCoord.x < uSplit) ? texture2D(uCompare, vUv).rgb : texture2D(uMap, vUv).rgb;
          vec3 n = normalize(vN); if(!gl_FrontFacing) n = -n;
          if(uLit == 2){ float d = max(dot(n, uLight), 0.0); c *= 0.62 + 0.45*d; }
          else if(uLit == 1){
            vec3 lc = pow(c, vec3(2.2));
            float d = max(dot(n, uLight), 0.0);
            vec3 V = normalize(uCam - vW); vec3 H = normalize(uLight + V);
            float hemi = 0.5 + 0.5*n.y;
            vec3 col = lc * (0.9*d + mix(vec3(0.14,0.13,0.12), vec3(0.32,0.34,0.38), hemi));
            col += pow(max(dot(n,H),0.0), 40.0)*0.06*d;
            c = pow(col, vec3(1.0/2.2));
          }
          if(uSelOn){ float sv = texture2D(uSel, vUv).r; c = mix(c*0.45 + vec3(0.02,0.05,0.06), c, sv); }
          if(uGray){ float l = dot(c, vec3(0.299,0.587,0.114)); c = vec3(l); }
          if(uShowSel && st.b > 0.5){ c = mix(c, vec3(0.37,0.9,0.85), 0.25); }
          if(abs(vHov-uHover) < 0.5){ c = mix(c, vec3(0.5,0.95,0.9), 0.3); }
          if(uWire){ vec3 w = fwidth(vBary); vec3 a = smoothstep(vec3(0.0), w*1.2, vBary); float e = 1.0 - min(min(a.x,a.y),a.z); c = mix(c, vec3(0.0), e*0.55); }
          gl_FragColor = vec4(c, 1.0);
        }`,
      uniforms: {
        uParts: { value: null }, uMap: { value: null }, uAO: { value: null }, uEdge: { value: null }, uView: { value: 0 },
        uLit: { value: 0 }, uWire: { value: false }, uLight: { value: new THREE.Vector3(0.5, 0.8, 0.4).normalize() },
        uCam: { value: new THREE.Vector3() }, uHover: { value: -1 }, uHoverMode: { value: 0 }, uShowSel: { value: true }, uCompare: { value: null }, uSplit: { value: -1 }, uGray: { value: false }, uSel: { value: null }, uSelOn: { value: false },
      },
      side: THREE.DoubleSide,
    });
    this.depthMat = new THREE.ShaderMaterial({
      vertexShader: `attribute float partId; varying float vPart; void main(){ vPart=partId; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: `${PARTS_FN} varying float vPart; void main(){ if(partState(vPart).r<0.5) discard; gl_FragColor=vec4(1.0); }`,
      uniforms: { uParts: { value: null } }, side: THREE.DoubleSide,
    });

    // 2D view
    this.cam2D = new THREE.OrthographicCamera(0, 1, 1, 0, -1, 1);
    this.scene2D = new THREE.Scene();
    const checker = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
      vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: `uniform sampler2D uMap; uniform bool uGray; uniform sampler2D uSel; uniform bool uSelOn; varying vec2 vUv; void main(){ vec3 c = texture2D(uMap, vUv).rgb;
        if(uSelOn){ float sv = texture2D(uSel, vUv).r; c = mix(c*0.45 + vec3(0.02,0.05,0.06), c, sv); }
        if(uGray){ float l = dot(c, vec3(0.299,0.587,0.114)); c = vec3(l); } gl_FragColor = vec4(c, 1.0); }`,
      uniforms: { uMap: { value: null }, uGray: { value: false }, uSel: { value: null }, uSelOn: { value: false } },
    }));
    checker.position.set(0.5, 0.5, 0); this.plane2D = checker; this.scene2D.add(checker);
    const frame = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(1, 1)), new THREE.LineBasicMaterial({ color: 0x3a3f4a }));
    frame.position.set(0.5, 0.5, 0.001); this.scene2D.add(frame);
    this.uvLines = null;
    this.tileCopies = [];
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { if (!i && !j) continue; const c = new THREE.Mesh(checker.geometry, checker.material); c.position.set(0.5 + i, 0.5 + j, -0.001); c.visible = false; this.scene2D.add(c); this.tileCopies.push(c); }

    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(container);
    this.resize();
  }

  setModel(model, partsTex) {
    if (this.mesh) { this.scene.remove(this.mesh); }
    this.model = model;
    const geo = model.geometry;
    geo.computeBoundsTree();
    this.mesh = new THREE.Mesh(geo, this.displayMat);
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
    this.displayMat.uniforms.uParts.value = partsTex; this.depthMat.uniforms.uParts.value = partsTex;
    this.depthMesh = new THREE.Mesh(geo, this.depthMat); this.depthMesh.frustumCulled = false;
    this.depthScene = new THREE.Scene(); this.depthScene.add(this.depthMesh);
    // UV wire lines
    if (this.uvLines) this.scene2D.remove(this.uvLines);
    const uv = geo.attributes.uv; const n = uv.count; const pts = new Float32Array(n * 2 * 3);
    for (let t = 0; t < n / 3; t++) for (let e = 0; e < 3; e++) {
      const a = t * 3 + e, b = t * 3 + (e + 1) % 3, o = (t * 3 + e) * 6;
      pts[o] = uv.getX(a); pts[o + 1] = uv.getY(a); pts[o + 2] = 0.002; pts[o + 3] = uv.getX(b); pts[o + 4] = uv.getY(b); pts[o + 5] = 0.002;
    }
    const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.BufferAttribute(pts, 3));
    this.uvLines = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0x5ee6d9, transparent: true, opacity: 0.22 }));
    this.uvLines.visible = false;
    this.scene2D.add(this.uvLines);
    // 2D highlight of the hovered / selected parts (same state as the 3D view)
    if (this.uvHi) this.scene2D.remove(this.uvHi);
    const hp = new Float32Array(n * 3); for (let i = 0; i < n; i++) { hp[i * 3] = uv.getX(i); hp[i * 3 + 1] = uv.getY(i); hp[i * 3 + 2] = 0.0015; }
    const hg = new THREE.BufferGeometry(); hg.setAttribute('position', new THREE.BufferAttribute(hp, 3)); hg.setAttribute('partId', geo.attributes.partId.clone());
    if (geo.attributes.islandId) hg.setAttribute('islandId', geo.attributes.islandId.clone()); else hg.setAttribute('islandId', geo.attributes.partId.clone());
    if (geo.attributes.meshId) hg.setAttribute('meshId', geo.attributes.meshId.clone()); else hg.setAttribute('meshId', geo.attributes.partId.clone());
    const du = this.displayMat.uniforms;
    this.uvHi = new THREE.Mesh(hg, new THREE.ShaderMaterial({
      vertexShader: `attribute float partId; attribute float islandId; attribute float meshId; uniform float uHoverMode; varying float vPart; varying float vHov;
        void main(){ vPart = partId; vHov = uHoverMode > 3.5 ? meshId : uHoverMode > 2.5 ? float(gl_VertexID / 3) : uHoverMode > 1.5 ? islandId : partId; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `${PARTS_FN} uniform float uHover; uniform bool uShowSel; varying float vPart; varying float vHov;
        void main(){ vec4 st = partState(vPart); float a = 0.0;
          if (uShowSel && st.b > 0.5) a = 0.28; if (abs(vHov - uHover) < 0.5) a = max(a, 0.3);
          if (a <= 0.0 || st.r < 0.5) discard; gl_FragColor = vec4(0.37, 0.9, 0.85, a); }`,
      uniforms: { uParts: du.uParts, uHover: du.uHover, uHoverMode: du.uHoverMode, uShowSel: du.uShowSel }, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
    }));
    this.uvHi.frustumCulled = false; this.scene2D.add(this.uvHi);
    this.frame(); this.fit2D();
  }

  setSelection(tex, on) {
    for (const u of [this.displayMat.uniforms, this.plane2D.material.uniforms]) { u.uSel.value = tex; u.uSelOn.value = !!on; }
    this.needsRender = true;
  }

  setMaps(display, ao, edge) {
    const u = this.displayMat.uniforms; u.uMap.value = display; u.uAO.value = ao; u.uEdge.value = edge;
    this.plane2D.material.uniforms.uMap.value = display;
    this.needsRender = true;
  }

  // ----- layout / regions -----
  resize() {
    const w = this.el.clientWidth, h = this.el.clientHeight;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = w + 'px'; this.renderer.domElement.style.height = h + 'px';
    this.w = w; this.h = h;
    this.updateRegions();
    if (this.depthRT) this.depthRT.dispose();
    const pr = this.renderer.getPixelRatio();
    const r3 = this.r3d;
    this.depthRT = new THREE.WebGLRenderTarget(Math.max(1, Math.round(r3.w * pr)), Math.max(1, Math.round(r3.h * pr)), { depthBuffer: true });
    this.depthRT.depthTexture = new THREE.DepthTexture(this.depthRT.width, this.depthRT.height, THREE.UnsignedIntType);
    this.depthDirty = true; this.needsRender = true;
  }

  setLayout(l) { this.layout = l; this.resize(); }

  updateRegions() {
    const w = this.w, h = this.h;
    if (this.layout === '3d') { this.r3d = { x: 0, y: 0, w, h }; this.r2d = null; }
    else if (this.layout === '2d') { this.r3d = { x: 0, y: 0, w: 1, h: 1, hidden: true }; this.r2d = { x: 0, y: 0, w, h }; }
    else { const hw = Math.floor(w / 2); this.r3d = { x: 0, y: 0, w: hw, h }; this.r2d = { x: hw + 1, y: 0, w: w - hw - 1, h }; }
    this.camera.aspect = this.r3d.w / this.r3d.h; this.camera.updateProjectionMatrix();
  }

  regionAt(cx, cy) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const x = cx - rect.left, y = cy - rect.top;
    if (this.r2d && x >= this.r2d.x && x < this.r2d.x + this.r2d.w) return { kind: '2d', r: this.r2d, x: x - this.r2d.x, y: y, gy: this.r2d.h - y };
    if (!this.r3d.hidden && x >= this.r3d.x && x < this.r3d.x + this.r3d.w) return { kind: '3d', r: this.r3d, x: x - this.r3d.x, y: y, gy: this.r3d.h - y };
    return null;
  }

  // ----- camera -----
  updateCamera() {
    const o = this.orbit; const c = this.camera;
    o.phi = Math.max(0.02, Math.min(Math.PI - 0.02, o.phi));
    c.position.set(o.target.x + o.dist * Math.sin(o.phi) * Math.sin(o.theta), o.target.y + o.dist * Math.cos(o.phi), o.target.z + o.dist * Math.sin(o.phi) * Math.cos(o.theta));
    c.lookAt(o.target);
    c.near = Math.max(0.005, o.dist * 0.01); c.far = o.dist * 20 + 10;
    c.updateProjectionMatrix(); c.updateMatrixWorld();
    const lt = this.light; const L = new THREE.Vector3(Math.sin(lt.phi) * Math.sin(this.orbit.theta + lt.theta), Math.cos(lt.phi), Math.sin(lt.phi) * Math.cos(this.orbit.theta + lt.theta));
    this.displayMat.uniforms.uLight.value.copy(L.normalize());
    this.displayMat.uniforms.uCam.value.copy(c.position);
    this.depthDirty = true; this.needsRender = true;
  }

  frame(box) {
    const geo = this.model?.geometry; if (!geo) return;
    const bs = box ? box.getBoundingSphere(new THREE.Sphere()) : geo.boundingSphere;
    this.orbit.target.copy(bs.center);
    this.orbit.dist = bs.radius / Math.sin(THREE.MathUtils.degToRad(this.camera.fov / 2)) * 1.08;
    this.updateCamera();
  }

  orbitBy(dx, dy) { this.orbit.theta -= dx * 0.008; this.orbit.phi -= dy * 0.008; this.updateCamera(); }
  zoomBy(f) { this.orbit.dist = Math.max(0.05, Math.min(60, this.orbit.dist * f)); this.updateCamera(); }
  panBy(dx, dy) {
    const c = this.camera; const s = this.orbit.dist * Math.tan(THREE.MathUtils.degToRad(c.fov / 2)) * 2 / this.r3d.h;
    const right = new THREE.Vector3().setFromMatrixColumn(c.matrixWorld, 0); const up = new THREE.Vector3().setFromMatrixColumn(c.matrixWorld, 1);
    this.orbit.target.addScaledVector(right, -dx * s).addScaledVector(up, dy * s); this.updateCamera();
  }
  rotateLight(dx, dy) { this.light.theta += dx * 0.01; this.light.phi = Math.max(0.05, Math.min(Math.PI - 0.05, this.light.phi + dy * 0.01)); this.updateCamera(); }

  // 2D view
  fit2D() { if (!this.r2d) { this.view2D = { cx: 0.5, cy: 0.5, zoom: 400 }; return; } const z = Math.min(this.r2d.w, this.r2d.h) * 0.92; this.view2D = { cx: 0.5, cy: 0.5, zoom: z }; this.needsRender = true; }
  view2DTransform() { const r = this.r2d; const v = this.view2D; return { ox: r.w / 2 - v.cx * v.zoom, oy: r.h / 2 - v.cy * v.zoom, scale: v.zoom }; }
  screenToUV(x, gy) { const t = this.view2DTransform(); return new THREE.Vector2((x - t.ox) / t.scale, (gy - t.oy) / t.scale); }
  pan2D(dx, dy) { this.view2D.cx -= dx / this.view2D.zoom; this.view2D.cy += dy / this.view2D.zoom; this.needsRender = true; }
  zoom2D(f, x, gy) {
    const before = this.screenToUV(x, gy);
    this.view2D.zoom = Math.max(50, Math.min(40000, this.view2D.zoom * f));
    const after = this.screenToUV(x, gy);
    this.view2D.cx += before.x - after.x; this.view2D.cy += before.y - after.y; this.needsRender = true;
  }

  // ----- picking -----
  // ---- light gizmo (handle + line to the centre, spot cone, rectangle outline) ----
  lightPos(pr) {
    const az = THREE.MathUtils.degToRad(pr.az), el = THREE.MathUtils.degToRad(pr.el);
    const d = new THREE.Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)).normalize();
    const t = Math.round(pr.ltype || 0);
    return { dir: d, pos: d.clone().multiplyScalar(t > 0 ? (pr.dist ?? 1.6) : 1.9), type: t };
  }
  updateLightGizmo(L, hot) {
    if (!L) { if (this.lg) this.lg.visible = false; return; }
    if (!this.lg) {
      const g = new THREE.Group(); g.renderOrder = 999;
      const mat = (c, o = 1) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, depthTest: false, depthWrite: false });
      const lmat = new THREE.LineBasicMaterial({ color: 0xffd36b, transparent: true, opacity: 0.8, depthTest: false });
      this.lgBall = new THREE.Mesh(new THREE.SphereGeometry(0.06, 20, 14), mat(0xffd36b));
      this.lgRing = new THREE.Mesh(new THREE.RingGeometry(0.085, 0.1, 32), mat(0xffffff, 0.9));
      this.lgLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(1, 0, 0)]), lmat);
      this.lgCone = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.ConeGeometry(1, 1, 24, 1, true)), lmat);
      this.lgRect = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-0.5, -0.5, 0), new THREE.Vector3(0.5, -0.5, 0), new THREE.Vector3(0.5, 0.5, 0), new THREE.Vector3(-0.5, 0.5, 0)]), lmat);
      for (const o of [this.lgBall, this.lgRing, this.lgLine, this.lgCone, this.lgRect]) { o.renderOrder = 999; o.frustumCulled = false; g.add(o); }
      this.lg = g; this.scene.add(g);
    }
    const pr = L.params; const { dir, pos, type } = this.lightPos(pr);
    this.lg.visible = true;
    const k = this.camera.position.distanceTo(pos) * 0.22;
    this.lgBall.position.copy(pos); this.lgBall.scale.setScalar(k * (hot ? 1.3 : 1));
    this.lgBall.material.color.set(new THREE.Color(pr.light || '#ffd36b'));
    this.lgRing.position.copy(pos); this.lgRing.scale.setScalar(k * (hot ? 1.3 : 1)); this.lgRing.quaternion.copy(this.camera.quaternion);
    this.lgLine.geometry.setFromPoints([pos, type > 0 ? new THREE.Vector3() : pos.clone().multiplyScalar(0.55)]);
    this.lgCone.visible = type === 2; this.lgRect.visible = type === 3;
    if (type === 2) {
      const h = pos.length(); const r = Math.tan(THREE.MathUtils.degToRad(pr.cone ?? 30)) * h;
      this.lgCone.scale.set(r, h, r);
      this.lgCone.position.copy(pos).multiplyScalar(0.5);
      this.lgCone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    }
    if (type === 3) {
      this.lgRect.position.copy(pos); this.lgRect.lookAt(0, 0, 0);
      this.lgRect.rotateZ(THREE.MathUtils.degToRad(pr.rrot || 0)); this.lgRect.scale.set(pr.rw ?? 0.8, pr.rh ?? 0.5, 1);
    }
    this.needsRender = true;
  }
  // screen-space distance (px) from a region point to the gizmo handle
  gizmoDist(x, y) {
    if (!this.lg?.visible) return Infinity;
    const p = this.lgBall.position.clone().project(this.camera);
    const sx = (p.x * 0.5 + 0.5) * this.r3d.w, sy = (-p.y * 0.5 + 0.5) * this.r3d.h;
    return Math.hypot(sx - x, sy - y);
  }
  // direction from the centre under the mouse, on a sphere of the given radius (for dragging the light)
  dirOnSphere(x, y, radius) {
    const ndc = new THREE.Vector2(x / this.r3d.w * 2 - 1, -(y / this.r3d.h) * 2 + 1);
    const rc = new THREE.Raycaster(); rc.setFromCamera(ndc, this.camera);
    const sph = new THREE.Sphere(new THREE.Vector3(), radius); const hit = new THREE.Vector3();
    if (rc.ray.intersectSphere(sph, hit)) return hit.normalize();
    // outside the sphere: closest point of the ray to the centre
    rc.ray.closestPointToPoint(new THREE.Vector3(), hit); return hit.normalize();
  }

  pick(x, y) {
    if (!this.mesh) return null;
    const ndc = new THREE.Vector2(x / this.r3d.w * 2 - 1, -(y / this.r3d.h) * 2 + 1);
    const rc = new THREE.Raycaster(); rc.setFromCamera(ndc, this.camera);
    const hits = rc.intersectObject(this.mesh, false);
    const parts = this.model.parts;
    for (const h of hits) {
      const pid = this.model.geometry.attributes.partId.getX(h.face.a);
      if (parts[pid].visible) return { point: h.point, uv: h.uv, part: pid, face: h.faceIndex, faceRef: h.face };
    }
    return null;
  }

  // Pick in the 2D UV view: which triangle covers this UV? (uniform grid built once per model)
  pickUV(u, v) {
    const m = this.model; if (!m) return null;
    if (m.tile) { u -= Math.floor(u); v -= Math.floor(v); }
    if (u < 0 || u > 1 || v < 0 || v > 1) return null;
    const g = m.geometry; const uvA = g.attributes.uv; const idx = g.index; const N = 96;
    if (!m._uvGrid) {
      const cells = Array.from({ length: N * N }, () => []); const tris = idx ? idx.count / 3 : uvA.count / 3;
      for (let t = 0; t < tris; t++) {
        let x0 = 1, y0 = 1, x1 = 0, y1 = 0;
        for (let k = 0; k < 3; k++) { const vi = idx ? idx.getX(t * 3 + k) : t * 3 + k; const x = uvA.getX(vi), y = uvA.getY(vi); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
        const cx0 = Math.max(0, Math.floor(x0 * N)), cx1 = Math.min(N - 1, Math.floor(x1 * N)), cy0 = Math.max(0, Math.floor(y0 * N)), cy1 = Math.min(N - 1, Math.floor(y1 * N));
        for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) cells[cy * N + cx].push(t);
      }
      m._uvGrid = cells;
    }
    const list = m._uvGrid[Math.min(N - 1, Math.floor(v * N)) * N + Math.min(N - 1, Math.floor(u * N))];
    const parts = m.parts;
    for (const t of list) {
      const vs = [0, 1, 2].map((k) => (idx ? idx.getX(t * 3 + k) : t * 3 + k));
      const [ax, ay, bx, by, cx, cy] = vs.flatMap((vi) => [uvA.getX(vi), uvA.getY(vi)]);
      const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy); if (Math.abs(d) < 1e-12) continue;
      const l1 = ((by - cy) * (u - cx) + (cx - bx) * (v - cy)) / d, l2 = ((cy - ay) * (u - cx) + (ax - cx) * (v - cy)) / d, l3 = 1 - l1 - l2;
      if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue;
      const pid = g.attributes.partId.getX(vs[0]);
      if (!parts[pid]?.visible) continue;
      return { part: pid, face: t, faceRef: { a: vs[0], b: vs[1], c: vs[2] }, uv: new THREE.Vector2(u, v) };
    }
    return null;
  }
  // pick in whichever view the region is (3D ray or 2D UV)
  pickAt(reg) {
    if (reg.kind === '3d') return this.pick(reg.x, reg.y);
    const uv = this.screenToUV(reg.x, reg.gy); return this.pickUV(uv.x, uv.y);
  }

  // Hit with interpolated normal and world-units-per-pixel (for surface brushes). y is top-down.
  surfaceHit(x, y) {
    const hit = this.pick(x, y); if (!hit) return null;
    const g = this.model.geometry; const nA = g.attributes.normal; const pA = g.attributes.position;
    const f = hit.faceRef; const a = new THREE.Vector3().fromBufferAttribute(pA, f.a), b = new THREE.Vector3().fromBufferAttribute(pA, f.b), c = new THREE.Vector3().fromBufferAttribute(pA, f.c);
    const bc = new THREE.Vector3(); THREE.Triangle.getBarycoord(hit.point, a, b, c, bc);
    const n = new THREE.Vector3().fromBufferAttribute(nA, f.a).multiplyScalar(bc.x)
      .add(new THREE.Vector3().fromBufferAttribute(nA, f.b).multiplyScalar(bc.y))
      .add(new THREE.Vector3().fromBufferAttribute(nA, f.c).multiplyScalar(bc.z)).normalize();
    const cam = this.camera; const fwd = new THREE.Vector3(); cam.getWorldDirection(fwd);
    if (n.dot(fwd) > 0) n.negate();
    const depth = hit.point.clone().sub(cam.position).dot(fwd);
    const wpp = 2 * depth * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) / this.r3d.h;
    return { point: hit.point, normal: n, wpp, part: hit.part, uv: hit.uv };
  }

  // ----- render -----
  renderDepth() {
    if (!this.mesh || this.r3d.hidden) return;
    const r = this.renderer;
    r.setRenderTarget(this.depthRT); r.clear(true, true, false); r.render(this.depthScene, this.camera); r.setRenderTarget(null);
    this.depthDirty = false;
  }

  render() {
    const r = this.renderer; const pr = r.getPixelRatio(); const H = this.h;
    r.setRenderTarget(null); r.autoClear = false;
    r.setScissorTest(false); r.setViewport(0, 0, this.w, this.h); r.clear();
    const u = this.displayMat.uniforms;
    u.uLit.value = this.mode.lit === true ? 1 : (this.mode.lit || 0); u.uGray.value = !!this.mode.gray; this.plane2D.material.uniforms.uGray.value = !!this.mode.gray; u.uWire.value = this.mode.wire; u.uView.value = this.mode.mapView;
    if (!this.r3d.hidden) {
      const a = this.r3d;
      r.setScissorTest(true); r.setScissor(a.x, H - a.y - a.h, a.w, a.h); r.setViewport(a.x, H - a.y - a.h, a.w, a.h);
      r.render(this.bgScene, this.camera);
      r.clearDepth();
      if (this.mesh) r.render(this.scene, this.camera);
    }
    if (this.r2d) {
      const a = this.r2d; const v = this.view2D;
      r.setScissorTest(true); r.setScissor(a.x, H - a.y - a.h, a.w, a.h); r.setViewport(a.x, H - a.y - a.h, a.w, a.h);
      r.setClearColor(0x0a0b0d, 1); r.clear(); r.setClearColor(0x0d0e11, 1);
      const hw = a.w / 2 / v.zoom, hh = a.h / 2 / v.zoom;
      this.cam2D.left = v.cx - hw; this.cam2D.right = v.cx + hw; this.cam2D.top = v.cy + hh; this.cam2D.bottom = v.cy - hh; this.cam2D.updateProjectionMatrix();
      if (this.uvLines) this.uvLines.visible = this.showUVLines !== false && !this.model?.tile;
      for (const c of this.tileCopies) c.visible = !!this.model?.tile;
      r.render(this.scene2D, this.cam2D);
    }
    r.setScissorTest(false); r.autoClear = true;
    this.needsRender = false;
  }
}
