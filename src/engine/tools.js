import * as THREE from 'three';
import { UV_VERT, PARTS_FN } from './glsl.js';
import { hexToVec3 } from './generators.js';

// Linear / radial gradient projected from the screen onto everything paintable.
export class GradientTool {
  constructor(gpu) {
    this.gpu = gpu;
    this.mat = new THREE.ShaderMaterial({
      vertexShader: UV_VERT,
      fragmentShader: `${PARTS_FN}
        uniform int uMode; uniform mat4 uVP; uniform vec2 uVPSize; uniform vec4 uView2D; uniform vec2 uA; uniform vec2 uB;
        uniform bool uRadial; uniform vec3 uC1; uniform vec3 uC2; uniform bool uRestrict; uniform bool uColorPass;
        varying vec3 vPos; varying vec2 vUv; varying float vPart;
        void main(){
          vec4 st = partState(vPart); if(st.r < 0.5) discard; if(uRestrict && st.g < 0.5) discard;
          vec2 sp;
          if(uMode == 0){ vec4 c = uVP * vec4(vPos, 1.0); sp = (c.xy/c.w*0.5+0.5)*uVPSize; } else sp = uView2D.xy + vUv*uView2D.z;
          vec2 ab = uB - uA; float t = uRadial ? length(sp - uA)/max(length(ab),1.0) : dot(sp - uA, ab)/max(dot(ab,ab),1.0);
          t = clamp(t, 0.0, 1.0);
          vec3 col = mix(uC1, uC2, t);
          gl_FragColor = uColorPass ? vec4(col, 1.0) : vec4(1.0);
        }`,
      uniforms: {
        uParts: { value: null }, uMode: { value: 0 }, uVP: { value: new THREE.Matrix4() }, uVPSize: { value: new THREE.Vector2() }, uView2D: { value: new THREE.Vector4() },
        uA: { value: new THREE.Vector2() }, uB: { value: new THREE.Vector2() }, uRadial: { value: false }, uC1: { value: new THREE.Vector3() }, uC2: { value: new THREE.Vector3() },
        uRestrict: { value: false }, uColorPass: { value: false },
      },
      side: THREE.DoubleSide, depthTest: false, depthWrite: false,
    });
  }

  run(app, d) {
    const u = this.mat.uniforms; const ctx = app.strokeCtx(d.reg);
    u.uParts.value = app.partsTex; u.uMode.value = ctx.mode === '3d' ? 0 : 1; u.uVPSize.value.set(ctx.w, ctx.h);
    if (ctx.mode === '3d') u.uVP.value.multiplyMatrices(ctx.camera.projectionMatrix, ctx.camera.matrixWorldInverse);
    else u.uView2D.value.set(ctx.view2D.ox, ctx.view2D.oy, ctx.view2D.scale, 0);
    u.uA.value.set(d.x0, d.y0); u.uB.value.set(d.x1, d.y1); u.uRadial.value = !!app.S.gradRadial;
    u.uC1.value.copy(hexToVec3(app.S.color)); u.uC2.value.copy(hexToVec3(app.S.color2)); u.uRestrict.value = !!ctx.restrict;
    u.uColorPass.value = false; this.gpu.runUV(this.mat, app.tex.strokeRT, true, [0, 0, 0, 0]);
    u.uColorPass.value = true; this.gpu.runUV(this.mat, app.tex.strokeColRT, true, [0, 0, 0, 0]);
  }
}
