import * as THREE from 'three';
import { QUAD_VERT } from './glsl.js';

// Small GPU helper: render targets, fullscreen passes and UV-space passes.
export class GPU {
  constructor(renderer) {
    this.r = renderer;
    this.quadScene = new THREE.Scene();
    this.quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), null);
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);
    this.uvScene = new THREE.Scene();
    this.uvMesh = null;
    const gl = renderer.getContext();
    this.floatOK = !!gl.getExtension('EXT_color_buffer_float');
    this.halfType = this.floatOK ? THREE.HalfFloatType : THREE.UnsignedByteType;
    this.copyMat = this.pass(`uniform sampler2D uSrc; varying vec2 vUv; void main(){ gl_FragColor = texture2D(uSrc, vUv); }`, { uSrc: { value: null } });
    this.fillMat = this.pass(`uniform vec4 uColor; void main(){ gl_FragColor = uColor; }`, { uColor: { value: new THREE.Vector4() } });
  }

  rt(w, h = w, opts = {}) {
    const t = new THREE.WebGLRenderTarget(w, h, {
      type: opts.type ?? THREE.UnsignedByteType,
      format: THREE.RGBAFormat,
      minFilter: opts.min ?? THREE.LinearFilter,
      magFilter: opts.mag ?? THREE.LinearFilter,
      depthBuffer: !!opts.depth,
      stencilBuffer: false,
      generateMipmaps: !!opts.mips,
      colorSpace: THREE.NoColorSpace,
    });
    if (opts.mips) t.texture.minFilter = THREE.LinearMipmapLinearFilter;
    t.texture.wrapS = t.texture.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  }

  pass(frag, uniforms = {}, extra = {}) {
    return new THREE.ShaderMaterial({
      vertexShader: QUAD_VERT, fragmentShader: frag, uniforms,
      depthTest: false, depthWrite: false, ...extra,
    });
  }

  setUVMesh(geometry) {
    if (this.uvMesh) this.uvScene.remove(this.uvMesh);
    this.uvMesh = new THREE.Mesh(geometry, null);
    this.uvMesh.frustumCulled = false;
    this.uvScene.add(this.uvMesh);
  }

  run(mat, target, clear = false, clearColor = null) {
    this.quad.material = mat;
    this._draw(this.quadScene, target, clear, clearColor);
  }

  runUV(mat, target, clear = false, clearColor = null, geometry = null) {
    const mesh = this.uvMesh;
    const prevGeo = mesh.geometry;
    if (geometry) mesh.geometry = geometry;
    mesh.material = mat;
    this._draw(this.uvScene, target, clear, clearColor);
    mesh.geometry = prevGeo;
  }

  // Same as runUV but in tiles (scissor), flushing between them: heavy generators at 4K stay below the GPU's
  // per-command time limit (otherwise the driver resets the context and the layer comes out black).
  runUVTiled(mat, target, clearColor = null, tile = 1024) {
    const w = target.width, hgt = target.height;
    if (w <= tile && hgt <= tile) return this.runUV(mat, target, true, clearColor);
    const gl = this.r.getContext();
    target.scissorTest = true;
    for (let y = 0; y < hgt; y += tile) for (let x = 0; x < w; x += tile) {
      target.scissor.set(x, y, Math.min(tile, w - x), Math.min(tile, hgt - y));
      this.runUV(mat, target, true, clearColor); gl.flush();
    }
    target.scissorTest = false; target.scissor.set(0, 0, w, hgt);
  }

  _draw(scene, target, clear, clearColor) {
    const r = this.r;
    const prevTarget = r.getRenderTarget();
    const prevAuto = r.autoClear;
    r.autoClear = false;
    r.setRenderTarget(target);
    if (clear) {
      const c = clearColor || [0, 0, 0, 0];
      const pc = new THREE.Color(); r.getClearColor(pc); const pa = r.getClearAlpha();
      r.setClearColor(new THREE.Color(c[0], c[1], c[2]), c[3]);
      r.clear(true, true, false);
      r.setClearColor(pc, pa);
    }
    r.render(scene, this.quadCam);
    r.setRenderTarget(prevTarget);
    r.autoClear = prevAuto;
  }

  copy(src, dst) {
    this.copyMat.uniforms.uSrc.value = src.texture ?? src;
    this.run(this.copyMat, dst, true);
  }

  fill(dst, rgba) {
    this.fillMat.uniforms.uColor.value.set(...rgba);
    this.run(this.fillMat, dst, true);
  }

  read(target, x = 0, y = 0, w = target.width, h = target.height) {
    const buf = new Uint8Array(w * h * 4);
    this.r.readRenderTargetPixels(target, x, y, w, h, buf);
    return buf;
  }
}

// Turn bottom-up RGBA pixels into a canvas (top-down).
export function pixelsToCanvas(buf, w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  const row = w * 4;
  for (let y = 0; y < h; y++) img.data.set(buf.subarray((h - 1 - y) * row, (h - y) * row), y * row);
  ctx.putImageData(img, 0, 0);
  return c;
}
