import * as THREE from 'three';
import { UV_VERT } from './glsl.js';

// Mesh-map baking in UV space: coverage, nearest-texel padding map (jump flood),
// ambient occlusion (shadow-map accumulation) and sharp-edge distance map.
export class Baker {
  constructor(gpu) {
    this.gpu = gpu;
    this.coverMat = new THREE.ShaderMaterial({
      vertexShader: UV_VERT,
      fragmentShader: `void main(){ gl_FragColor = vec4(gl_FragCoord.xy, 1.0, 1.0); }`,
      side: THREE.DoubleSide, depthTest: false, depthWrite: false,
    });
    this.jfaMat = gpu.pass(`
      uniform sampler2D uSrc; uniform int uStep; uniform ivec2 uSize;
      void main(){
        ivec2 p = ivec2(gl_FragCoord.xy);
        vec4 best = texelFetch(uSrc, p, 0); float bd = best.z>0.5 ? distance(best.xy, gl_FragCoord.xy) : 1e9;
        for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){
          ivec2 q = p + ivec2(i,j)*uStep;
          if(q.x<0||q.y<0||q.x>=uSize.x||q.y>=uSize.y) continue;
          vec4 s = texelFetch(uSrc, q, 0);
          if(s.z>0.5){ float d = distance(s.xy, gl_FragCoord.xy); if(d<bd){ bd=d; best=s; } }
        }
        gl_FragColor = best;
      }`, { uSrc: { value: null }, uStep: { value: 1 }, uSize: { value: new THREE.Vector2() } });
    this.jfaMat.uniforms.uSize = { value: [0, 0] };
    this.encodeMat = gpu.pass(`
      uniform sampler2D uSrc; uniform float uMaxR;
      void main(){
        vec4 s = texelFetch(uSrc, ivec2(gl_FragCoord.xy), 0);
        if(s.z<0.5){ gl_FragColor = vec4(0.5,0.5,0.0,0.0); return; }
        vec2 off = floor(s.xy) - floor(gl_FragCoord.xy);
        if(length(off) > uMaxR){ gl_FragColor = vec4(0.5,0.5,0.0,0.0); return; }
        bool self = off.x==0.0 && off.y==0.0;
        gl_FragColor = vec4((off+128.0)/255.0, 1.0, self?1.0:0.0);
      }`, { uSrc: { value: null }, uMaxR: { value: 64 } });
  }

  // Returns RGBA8 nearest map: rg = offset to nearest covered texel (+128), b = has, a = is covered.
  nearestMap(size) {
    const g = this.gpu;
    const opts = { type: g.floatOK ? THREE.FloatType : THREE.HalfFloatType, min: THREE.NearestFilter, mag: THREE.NearestFilter };
    let a = g.rt(size, size, opts), b = g.rt(size, size, opts);
    g.runUV(this.coverMat, a, true, [0, 0, 0, 0]);
    const maxR = Math.max(4, Math.min(127, Math.round(size / 32)));
    let step = 1; while (step * 2 <= maxR) step *= 2;
    const steps = []; for (let s = step; s >= 1; s >>= 1) steps.push(s); steps.push(1);
    this.jfaMat.uniforms.uSize.value = [size, size];
    for (const s of steps) {
      this.jfaMat.uniforms.uSrc.value = a.texture; this.jfaMat.uniforms.uStep.value = s;
      g.run(this.jfaMat, b, true); [a, b] = [b, a];
    }
    const out = g.rt(size, size, { min: THREE.NearestFilter, mag: THREE.NearestFilter });
    this.encodeMat.uniforms.uSrc.value = a.texture; this.encodeMat.uniforms.uMaxR.value = maxR;
    g.run(this.encodeMat, out, true);
    a.dispose(); b.dispose();
    return out;
  }

  // Shadow map for the stylized light's cast shadow. type: 0 sun / 3 rect (orthographic along -dir), 1 point / 2 spot (perspective from LP).
  shadowMap(geometry, dir, type, dist, cone) {
    const r = this.gpu.r; const res = 2048;
    if (!this._sm) {
      this._sm = new THREE.WebGLRenderTarget(res, res, { depthBuffer: true });
      this._sm.depthTexture = new THREE.DepthTexture(res, res, THREE.UnsignedIntType);
      this._smScene = new THREE.Scene();
      this._smMesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, colorWrite: false }));
      this._smMesh.frustumCulled = false; this._smScene.add(this._smMesh);
    }
    this._smMesh.geometry = geometry;
    const bs = geometry.boundingSphere; const R = bs.radius * 1.05;
    let cam;
    if (type === 1 || type === 2) {
      const pos = dir.clone().multiplyScalar(dist);
      const toC = bs.center.clone().sub(pos); const dC = toC.length();
      const fovFit = THREE.MathUtils.radToDeg(2 * Math.asin(Math.min(0.999, R / Math.max(dC, R * 1.001))));
      const fov = type === 2 ? Math.min(170, Math.max(cone * 2 + 4, 10)) : Math.min(170, fovFit);
      cam = new THREE.PerspectiveCamera(fov, 1, Math.max(0.01, dC - R * 1.2), dC + R * 1.2);
      cam.position.copy(pos);
      cam.up.set(Math.abs(dir.y) > 0.99 ? 1 : 0, Math.abs(dir.y) > 0.99 ? 0 : 1, 0);
      cam.lookAt(type === 2 ? new THREE.Vector3(0, 0, 0) : bs.center);
    } else {
      cam = new THREE.OrthographicCamera(-R, R, R, -R, 0.01, R * 4);
      cam.position.copy(bs.center).addScaledVector(dir, R * 2);
      cam.up.set(Math.abs(dir.y) > 0.99 ? 1 : 0, Math.abs(dir.y) > 0.99 ? 0 : 1, 0);
      cam.lookAt(bs.center);
    }
    cam.updateMatrixWorld(); cam.updateProjectionMatrix();
    const prev = r.getRenderTarget();
    r.setRenderTarget(this._sm); r.clear(true, true, false); r.render(this._smScene, cam); r.setRenderTarget(prev);
    return { tex: this._sm.depthTexture, vp: new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse), texel: 1 / res, persp: type === 1 || type === 2, bias: (type === 1 || type === 2) ? 0.008 : R * 2 / res * 2.5, eps: (type === 1 || type === 2) ? 0.00012 : 0.0006 };
  }

  // Ambient occlusion, accumulated over many directions. Async (yields to keep the UI alive).
  async ao(size, geometry, onProgress, dirs = 96) {
    const g = this.gpu; const r = g.r;
    const acc = g.rt(size, size, { type: g.halfType });
    g.fill(acc, [0, 0, 0, 0]);
    const smRes = 2048;
    const sm = new THREE.WebGLRenderTarget(smRes, smRes, { depthBuffer: true });
    sm.depthTexture = new THREE.DepthTexture(smRes, smRes, THREE.UnsignedIntType);
    const bs = geometry.boundingSphere; const R = bs.radius * 1.05;
    const cam = new THREE.OrthographicCamera(-R, R, R, -R, 0.01, R * 4);
    const scene = new THREE.Scene();
    const depthMesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, colorWrite: false }));
    depthMesh.frustumCulled = false; scene.add(depthMesh);
    const mat = new THREE.ShaderMaterial({
      vertexShader: UV_VERT,
      fragmentShader: `
        uniform sampler2D uDepth; uniform mat4 uLVP; uniform vec3 uDir; uniform float uBias; uniform float uTexel; uniform float uWScale;
        varying vec3 vPos; varying vec3 vNrm;
        void main(){
          vec3 n = normalize(vNrm);
          float w = max(dot(n, uDir), 0.0);
          if(w<=0.0){ gl_FragColor = vec4(0.0); return; }
          vec4 c = uLVP * vec4(vPos + n*uBias, 1.0);
          vec3 q = c.xyz/c.w*0.5+0.5;
          float vis = 0.0;
          for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){
            float d = texture2D(uDepth, q.xy + vec2(float(i),float(j))*uTexel).r;
            vis += (q.z <= d + 0.002) ? 1.0 : 0.0;
          }
          vis /= 9.0;
          gl_FragColor = vec4(vis*w*uWScale, w*uWScale, 0.0, 1.0);
        }`,
      uniforms: { uDepth: { value: sm.depthTexture }, uLVP: { value: new THREE.Matrix4() }, uDir: { value: new THREE.Vector3() }, uBias: { value: R * 2 / smRes * 2.5 }, uTexel: { value: 1 / smRes }, uWScale: { value: g.floatOK ? 1 : 4 / dirs } },
      side: THREE.DoubleSide, depthTest: false, depthWrite: false,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor,
    });
    const golden = Math.PI * (3 - Math.sqrt(5));
    const prevTarget = r.getRenderTarget();
    for (let i = 0; i < dirs; i++) {
      const y = 1 - (i + 0.5) / dirs * 2; const rad = Math.sqrt(1 - y * y); const th = golden * i;
      const dir = new THREE.Vector3(Math.cos(th) * rad, y, Math.sin(th) * rad);
      cam.position.copy(bs.center).addScaledVector(dir, R * 2);
      cam.up.set(Math.abs(dir.y) > 0.99 ? 1 : 0, Math.abs(dir.y) > 0.99 ? 0 : 1, 0);
      cam.lookAt(bs.center); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
      r.setRenderTarget(sm); r.clear(true, true, false); r.render(scene, cam);
      mat.uniforms.uLVP.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
      mat.uniforms.uDir.value.copy(dir);
      g.runUV(mat, acc, false);
      if (i % 8 === 7) { onProgress?.((i + 1) / dirs); await new Promise((res) => setTimeout(res, 0)); }
    }
    r.setRenderTarget(prevTarget);
    sm.dispose(); mat.dispose();
    const fin = g.pass(`uniform sampler2D uSrc; varying vec2 vUv; void main(){ vec4 a = texture2D(uSrc, vUv); float ao = a.g>0.0 ? a.r/a.g : 1.0; ao = clamp(ao*1.15,0.0,1.0); gl_FragColor = vec4(ao,ao,ao,1.0); }`, { uSrc: { value: acc.texture } });
    const out = g.rt(size, size);
    g.run(fin, out, true);
    acc.dispose(); fin.dispose();
    return out;
  }

  // Edge map: R = convex closeness, G = concave closeness (1 at the edge -> 0 at uMaxD)
  edges(size, edgeGeometry, maxD) {
    const g = this.gpu;
    const out = g.rt(size, size);
    g.fill(out, [0, 0, 0, 1]);
    if (!edgeGeometry.attributes.position.count) return out;
    const mat = new THREE.ShaderMaterial({
      vertexShader: `
        attribute vec3 edgeA; attribute vec3 edgeB; attribute vec2 edgeS;
        varying vec3 vPos; varying vec3 vA; varying vec3 vB; varying vec2 vS;
        void main(){ vPos=position; vA=edgeA; vB=edgeB; vS=edgeS; gl_Position = vec4(uv*2.0-1.0,0.0,1.0); }`,
      fragmentShader: `
        uniform float uMaxD; varying vec3 vPos; varying vec3 vA; varying vec3 vB; varying vec2 vS;
        void main(){
          vec3 ab = vB - vA; float t = clamp(dot(vPos - vA, ab)/max(dot(ab,ab),1e-12), 0.0, 1.0);
          float d = length(vPos - (vA + ab*t));
          float c = clamp(1.0 - d/uMaxD, 0.0, 1.0);
          gl_FragColor = vec4(c*vS.x, c*vS.y, 0.0, 1.0);
        }`,
      uniforms: { uMaxD: { value: maxD } },
      side: THREE.DoubleSide, depthTest: false, depthWrite: false,
      blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendEquationAlpha: THREE.MaxEquation,
    });
    g.runUV(mat, out, false, null, edgeGeometry);
    mat.dispose();
    return out;
  }
}
