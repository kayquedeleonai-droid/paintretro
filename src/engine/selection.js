import * as THREE from 'three';
import { UV_VERT, PARTS_FN } from './glsl.js';

// Lasso selection: a screen-space polygon is projected onto the texture (UV space).
// The selection is a texture (r = 0..1) that limits every stroke while active.
export class Selection {
  constructor(gpu) {
    this.gpu = gpu;
    this.canvas = document.createElement('canvas');
    this.tex = new THREE.CanvasTexture(this.canvas); this.tex.colorSpace = THREE.NoColorSpace; this.tex.flipY = false;
    this.mat = new THREE.ShaderMaterial({
      vertexShader: UV_VERT,
      fragmentShader: `${PARTS_FN}
        uniform sampler2D uPoly; uniform sampler2D uOld; uniform int uOp; uniform int uMode; uniform bool uThrough;
        uniform mat4 uVP; uniform vec3 uCam; uniform vec2 uVPSize; uniform sampler2D uDepth; uniform float uNear; uniform float uFar; uniform vec4 uView2D;
        varying vec3 vPos; varying vec3 vNrm; varying vec2 vUv; varying float vPart;
        float lin(float d){ float z = d*2.0-1.0; return (2.0*uNear*uFar)/(uFar+uNear - z*(uFar-uNear)); }
        void main(){
          ivec2 px = ivec2(gl_FragCoord.xy);
          float old = texelFetch(uOld, px, 0).r;
          if(partState(vPart).r < 0.5){ gl_FragColor = vec4(old, old, old, 1.0); return; }
          float v = 0.0;
          if(uMode == 0){
            vec4 c = uVP * vec4(vPos, 1.0);
            if(c.w > 0.0){
              vec3 ndc = c.xyz/c.w; vec2 s = ndc.xy*0.5+0.5;
              if(s.x>=0.0 && s.y>=0.0 && s.x<=1.0 && s.y<=1.0){
                bool vis = true;
                if(!uThrough){
                  vec3 V = normalize(uCam - vPos); if(dot(normalize(vNrm), V) <= 0.0) vis = false;
                  float fl = lin(ndc.z*0.5+0.5), sl = lin(texture2D(uDepth, s).r);
                  if(fl > sl + max(0.004, 0.006*fl)) vis = false;
                }
                if(vis) v = texture2D(uPoly, vec2(s.x, 1.0 - s.y)).r;
              }
            }
          } else {
            vec2 sp = (uView2D.xy + vUv*uView2D.z) / uVPSize;
            if(sp.x>=0.0 && sp.y>=0.0 && sp.x<=1.0 && sp.y<=1.0) v = texture2D(uPoly, vec2(sp.x, 1.0 - sp.y)).r;
          }
          float r = uOp == 0 ? v : uOp == 1 ? max(old, v) : uOp == 2 ? old*(1.0-v) : 1.0 - old;
          gl_FragColor = vec4(r, r, r, 1.0);
        }`,
      uniforms: {
        uParts: { value: null }, uPoly: { value: this.tex }, uOld: { value: null }, uOp: { value: 0 }, uMode: { value: 0 }, uThrough: { value: false },
        uVP: { value: new THREE.Matrix4() }, uCam: { value: new THREE.Vector3() }, uVPSize: { value: new THREE.Vector2() }, uDepth: { value: null },
        uNear: { value: 0.1 }, uFar: { value: 100 }, uView2D: { value: new THREE.Vector4() },
      },
      side: THREE.DoubleSide, depthTest: false, depthWrite: false,
    });
  }

  // UV island → selection. op: 0 new, 1 add, 2 subtract
  island(tex, id, op) {
    const g = this.gpu; const size = tex.size;
    if (!tex.selRT) { tex.selRT = g.rt(size, size, tex.nOpts); g.fill(tex.selRT, [0, 0, 0, 1]); }
    if (!this.islMat) this.islMat = new THREE.ShaderMaterial({
      vertexShader: 'attribute float islandId; varying float vIsl; void main(){ vIsl = islandId; gl_Position = vec4(uv*2.0-1.0, 0.0, 1.0); }',
      fragmentShader: 'uniform float uId; uniform float uVal; varying float vIsl; void main(){ if (abs(vIsl - uId) > 0.5) discard; gl_FragColor = vec4(vec3(uVal), 1.0); }',
      uniforms: { uId: { value: 0 }, uVal: { value: 1 } }, side: THREE.DoubleSide, depthTest: false, depthWrite: false,
    });
    if (op === 0) g.fill(tex.selRT, [0, 0, 0, 1]);
    this.islMat.uniforms.uId.value = id; this.islMat.uniforms.uVal.value = op === 2 ? 0 : 1;
    g.runUV(this.islMat, tex.selRT, false);
    tex.selOn = true; tex.dirty = true;
  }

  // points: [[x,y]] region-local, y top-down. op: 0 new, 1 add, 2 subtract, 3 invert
  apply(tex, ctx, points, op, through, partsTex) {
    const g = this.gpu; const size = tex.size;
    if (!tex.selRT) { tex.selRT = g.rt(size, size, tex.nOpts); g.fill(tex.selRT, [0, 0, 0, 1]); }
    const W = Math.max(1, Math.round(ctx.w)), H = Math.max(1, Math.round(ctx.h));
    if (this.canvas.width !== W || this.canvas.height !== H) { this.canvas.width = W; this.canvas.height = H; this.tex.dispose(); this.tex = new THREE.CanvasTexture(this.canvas); this.tex.colorSpace = THREE.NoColorSpace; this.tex.flipY = false; }
    const x = this.canvas.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, W, H);
    if (points?.length > 2) { x.fillStyle = '#fff'; x.beginPath(); points.forEach(([px, py], i) => (i ? x.lineTo(px, py) : x.moveTo(px, py))); x.closePath(); x.fill(); }
    this.tex.needsUpdate = true;
    const old = g.rt(size, size, tex.nOpts); g.copy(tex.selRT, old);
    const u = this.mat.uniforms;
    u.uParts.value = partsTex; u.uPoly.value = this.tex; u.uOld.value = old.texture; u.uOp.value = op; u.uThrough.value = !!through; u.uVPSize.value.set(ctx.w, ctx.h);
    if (ctx.mode === '3d') {
      u.uMode.value = 0; const cam = ctx.camera;
      u.uVP.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); u.uCam.value.copy(cam.position); u.uNear.value = cam.near; u.uFar.value = cam.far; u.uDepth.value = ctx.depthTex;
    } else { u.uMode.value = 1; u.uView2D.value.set(ctx.view2D.ox, ctx.view2D.oy, ctx.view2D.scale, 0); }
    g.copy(old, tex.selRT);
    g.runUV(this.mat, tex.selRT, false);
    old.dispose();
    tex.selOn = true; tex.dirty = true;
  }
}
