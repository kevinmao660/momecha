// Drawing primitives on the one WebGL renderer: textured sprites and batched rectangles / ellipses.
// Everything is in pixel units with y pointing down (see pixelCamera), colours pass through untouched (no colour
// management), and textures are sampled nearest so pixels stay crisp.
import * as THREE from 'three';
import {MH, T} from '../config';

/**
 * Depth for the world scene: things sort by their base y (further down the screen is nearer), so sprites drawn
 * as one instanced batch (the enemy crowd) still sort per pixel against props drawn one by one. Within the
 * pixel camera's z range (-5..15).
 */
export const depthZ = (baseY: number) => baseY / (MH * T) * 10;

/** an orthographic camera in pixel units, y down: (left, top) is the top-left pixel corner */
export function pixelCamera(w: number, h: number) {
  const cam = new THREE.OrthographicCamera(0, w, 0, h, -10, 10);
  cam.position.z = 5;
  return {
    cam,
    moveTo(x: number, y: number) {
      cam.left = x; cam.right = x + w; cam.top = y; cam.bottom = y + h;
      cam.updateProjectionMatrix();
    },
  };
}

/** a texture from a canvas or image, uploaded top row first (v = 0 is the top) */
export function pixelTexture(src: HTMLCanvasElement | HTMLImageElement): THREE.Texture {
  const t = new THREE.Texture(src);
  t.flipY = false; t.generateMipmaps = false;
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.colorSpace = THREE.NoColorSpace;
  t.needsUpdate = true;
  return t;
}

export function pixelTarget(w: number, h: number, depth = false) {
  const rt = new THREE.WebGLRenderTarget(w, h, {minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: depth, generateMipmaps: false});
  rt.texture.colorSpace = THREE.NoColorSpace;
  return rt;
}

export type Blend = 'normal' | 'add' | 'multiply';
function setBlend(m: THREE.Material, b: Blend) {
  m.transparent = true; m.depthTest = false; m.depthWrite = false;
  if (b === 'normal') m.blending = THREE.NormalBlending;
  else if (b === 'add') m.blending = THREE.AdditiveBlending;                  // canvas 'lighter': dst + src * a
  else { m.blending = THREE.CustomBlending; m.blendEquation = THREE.AddEquation; m.blendSrc = THREE.DstColorFactor; m.blendDst = THREE.ZeroFactor; }   // dst * src
}

// a unit quad, corners (0,0)..(1,1); meshes place it with position (top-left) and scale (size)
const QUAD = (() => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0]), 3));
  g.setIndex([0, 2, 1, 1, 2, 3]);
  return g;
})();

const SPRITE_VS = `varying vec2 vC;void main(){vC=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;
const SPRITE_FS = `uniform sampler2D map;uniform vec4 uv;uniform float opacity,flipV;varying vec2 vC;
  void main(){vec2 c=vec2(vC.x,flipV>.5?1.-vC.y:vC.y);vec4 p=texture2D(map,mix(uv.xy,uv.zw,c));if(p.a<=0.)discard;gl_FragColor=vec4(p.rgb,p.a*opacity);}`;

/** A textured quad. uv: the source rect in 0..1 texture coords (top-left, bottom-right); flipV for render targets. */
export class Sprite {
  readonly mesh: THREE.Mesh;
  readonly mat: THREE.ShaderMaterial;
  constructor(map: THREE.Texture | null, blend: Blend = 'normal', flipV = false) {
    this.mat = new THREE.ShaderMaterial({
      vertexShader: SPRITE_VS, fragmentShader: SPRITE_FS, side: THREE.DoubleSide,
      uniforms: {map: {value: map}, uv: {value: new THREE.Vector4(0, 0, 1, 1)}, opacity: {value: 1}, flipV: {value: flipV ? 1 : 0}},
    });
    setBlend(this.mat, blend);
    this.mesh = new THREE.Mesh(QUAD, this.mat);
    this.mesh.frustumCulled = false; this.mesh.matrixAutoUpdate = false;
  }
  place(x: number, y: number, w: number, h: number, z = 0) {
    this.mesh.position.set(x, y, z); this.mesh.scale.set(w, h, 1); this.mesh.updateMatrix();
  }
  /** take part in depth sorting (z from depthZ); write: also hide what's drawn behind it later */
  depth(write: boolean) { this.mat.depthTest = true; this.mat.depthWrite = write; return this; }
  set map(t: THREE.Texture | null) { this.mat.uniforms.map.value = t; }
  set opacity(a: number) { this.mat.uniforms.opacity.value = a; }
  set flipV(f: boolean) { this.mat.uniforms.flipV.value = f ? 1 : 0; }
  /** source rect in pixels of a texture of size (tw, th) */
  frame(sx: number, sy: number, sw: number, sh: number, tw: number, th: number) {
    this.mat.uniforms.uv.value.set(sx / tw, sy / th, (sx + sw) / tw, (sy + sh) / th);
  }
}

const RECT_VS = `attribute vec4 iRect;attribute vec4 iCol;attribute float iShape;varying vec4 vCol;varying vec2 vP;varying float vShape;
  void main(){vCol=iCol;vShape=iShape;vP=position.xy*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(iRect.xy+position.xy*iRect.zw,0.,1.);}`;
const RECT_FS = `varying vec4 vCol;varying vec2 vP;varying float vShape;void main(){if(vShape>.5&&dot(vP,vP)>1.)discard;gl_FragColor=vCol;}`;

/**
 * Immediate-mode rectangles and ellipses, all drawn in one instanced call, in the order they were added
 * (like a sequence of canvas fills). Colours are 0..255 rgb plus 0..1 alpha. Fill it each frame between
 * clear() and the render.
 */
export class RectBatch {
  readonly mesh: THREE.Mesh;
  private geo: THREE.InstancedBufferGeometry;
  private rect!: Float32Array; private col!: Float32Array; private shape!: Float32Array;
  private cap = 0;
  n = 0;
  constructor(blend: Blend = 'normal', cap = 1024) {
    this.geo = new THREE.InstancedBufferGeometry();
    this.geo.setAttribute('position', QUAD.getAttribute('position'));
    this.geo.setIndex(QUAD.getIndex());
    this.grow(cap);
    const mat = new THREE.ShaderMaterial({vertexShader: RECT_VS, fragmentShader: RECT_FS, side: THREE.DoubleSide});
    setBlend(mat, blend);
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
  }
  private grow(cap: number) {
    const r = new Float32Array(cap * 4), c = new Float32Array(cap * 4), s = new Float32Array(cap);
    if (this.cap) { r.set(this.rect); c.set(this.col); s.set(this.shape); }
    this.rect = r; this.col = c; this.shape = s; this.cap = cap;
    this.geo.setAttribute('iRect', new THREE.InstancedBufferAttribute(r, 4).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('iCol', new THREE.InstancedBufferAttribute(c, 4).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('iShape', new THREE.InstancedBufferAttribute(s, 1).setUsage(THREE.DynamicDrawUsage));
  }
  clear() { this.n = 0; }
  /** sort against depth-tested sprites at z (from depthZ), without hiding what's drawn after it */
  depth(z: number) { (this.mesh.material as THREE.Material).depthTest = true; this.mesh.position.z = z; }
  private push(x: number, y: number, w: number, h: number, r: number, g: number, b: number, a: number, shape: number) {
    if (this.n >= this.cap) this.grow(this.cap * 2);
    const i = this.n++;
    this.rect[i * 4] = x; this.rect[i * 4 + 1] = y; this.rect[i * 4 + 2] = w; this.rect[i * 4 + 3] = h;
    this.col[i * 4] = r / 255; this.col[i * 4 + 1] = g / 255; this.col[i * 4 + 2] = b / 255; this.col[i * 4 + 3] = a;
    this.shape[i] = shape;
  }
  /** like canvas fillRect */
  fill(x: number, y: number, w: number, h: number, c: Rgba) { this.push(x, y, w, h, c[0], c[1], c[2], c[3], 0); }
  /** like canvas ellipse(cx, cy, rx, ry) + fill, with a hard edge */
  ellipse(cx: number, cy: number, rx: number, ry: number, c: Rgba) { this.push(cx - rx, cy - ry, rx * 2, ry * 2, c[0], c[1], c[2], c[3], 1); }
  /** send this frame's shapes to the GPU */
  upload() {
    for (const k of ['iRect', 'iCol', 'iShape']) {
      const a = this.geo.getAttribute(k) as THREE.InstancedBufferAttribute;
      a.clearUpdateRanges(); a.addUpdateRange(0, this.n * a.itemSize); a.needsUpdate = true;
    }
    this.geo.instanceCount = this.n;
    this.mesh.visible = this.n > 0;
  }
}

const SBATCH_VS = `attribute vec4 iRect;attribute vec4 iUv;attribute float iZ;varying vec2 vUv;
  void main(){vUv=mix(iUv.xy,iUv.zw,position.xy);gl_Position=projectionMatrix*modelViewMatrix*vec4(iRect.xy+position.xy*iRect.zw,iZ,1.);}`;
const SBATCH_FS = `uniform sampler2D map;varying vec2 vUv;void main(){vec4 p=texture2D(map,vUv);if(p.a<=0.)discard;gl_FragColor=p;}`;

/** Growable per-instance float attributes for an instanced quad. */
class Instanced {
  readonly geo = new THREE.InstancedBufferGeometry();
  private arrs: Record<string, Float32Array> = {};
  cap = 0; n = 0;
  constructor(private attrs: Record<string, number>, cap: number) {
    this.geo.setAttribute('position', QUAD.getAttribute('position'));
    this.geo.setIndex(QUAD.getIndex());
    this.grow(cap);
  }
  grow(cap: number) {
    for (const [k, size] of Object.entries(this.attrs)) {
      const a = new Float32Array(cap * size); if (this.arrs[k]) a.set(this.arrs[k]); this.arrs[k] = a;
      this.geo.setAttribute(k, new THREE.InstancedBufferAttribute(a, size).setUsage(THREE.DynamicDrawUsage));
    }
    this.cap = cap;
  }
  /** the next instance's index (growing if needed) */
  next() { if (this.n >= this.cap) this.grow(this.cap * 2); return this.n++; }
  a(k: string) { return this.arrs[k]; }
  upload() {
    for (const k in this.attrs) {
      const a = this.geo.getAttribute(k) as THREE.InstancedBufferAttribute;
      a.clearUpdateRanges(); a.addUpdateRange(0, this.n * a.itemSize); a.needsUpdate = true;
    }
    this.geo.instanceCount = this.n;
  }
}

/**
 * Many sprites from one texture in one instanced draw, depth-sorted (each instance carries its own z), for the
 * enemy crowd. uv rects are given corner to corner (top-left first), so render-target atlases (stored bottom-up)
 * pass their v already flipped.
 */
export class SpriteBatch {
  readonly mesh: THREE.Mesh;
  private ib: Instanced;
  constructor(map: THREE.Texture, cap = 256) {
    this.ib = new Instanced({iRect: 4, iUv: 4, iZ: 1}, cap);
    const mat = new THREE.ShaderMaterial({vertexShader: SBATCH_VS, fragmentShader: SBATCH_FS, side: THREE.DoubleSide, uniforms: {map: {value: map}}});
    setBlend(mat, 'normal'); mat.depthTest = true; mat.depthWrite = true;
    this.mesh = new THREE.Mesh(this.ib.geo, mat);
    this.mesh.frustumCulled = false;
  }
  get n() { return this.ib.n; }
  clear() { this.ib.n = 0; }
  push(x: number, y: number, w: number, h: number, u0: number, v0: number, u1: number, v1: number, z: number) {
    const i = this.ib.next(), r = this.ib.a('iRect'), u = this.ib.a('iUv');
    r[i * 4] = x; r[i * 4 + 1] = y; r[i * 4 + 2] = w; r[i * 4 + 3] = h;
    u[i * 4] = u0; u[i * 4 + 1] = v0; u[i * 4 + 2] = u1; u[i * 4 + 3] = v1;
    this.ib.a('iZ')[i] = z;
  }
  upload() { this.ib.upload(); this.mesh.visible = this.ib.n > 0; }
  dispose() { this.ib.geo.dispose(); (this.mesh.material as THREE.Material).dispose(); }
}

const STREAK_VS = `attribute vec4 iSeg;attribute vec4 iCol;attribute float iW;varying vec4 vCol;
  void main(){vCol=iCol;vec2 a=iSeg.xy,b=iSeg.zw,d=b-a;float l=length(d);vec2 u=l>.001?d/l:vec2(1.,0.),n=vec2(-u.y,u.x);
    vec2 p=a-u*.5+(d+u)*position.x+n*(position.y-.5)*iW;gl_Position=projectionMatrix*modelViewMatrix*vec4(p,0.,1.);}`;
const STREAK_FS = `varying vec4 vCol;void main(){gl_FragColor=vCol;}`;

/** Line segments of a given width (projectile tracers), all in one instanced draw. Colours as in RectBatch. */
export class StreakBatch {
  readonly mesh: THREE.Mesh;
  private ib: Instanced;
  constructor(blend: Blend = 'add', cap = 4096) {
    this.ib = new Instanced({iSeg: 4, iCol: 4, iW: 1}, cap);
    const mat = new THREE.ShaderMaterial({vertexShader: STREAK_VS, fragmentShader: STREAK_FS, side: THREE.DoubleSide});
    setBlend(mat, blend);
    this.mesh = new THREE.Mesh(this.ib.geo, mat);
    this.mesh.frustumCulled = false;
  }
  get n() { return this.ib.n; }
  clear() { this.ib.n = 0; }
  line(x0: number, y0: number, x1: number, y1: number, w: number, c: Rgba) {
    const i = this.ib.next(), s = this.ib.a('iSeg'), col = this.ib.a('iCol');
    s[i * 4] = x0; s[i * 4 + 1] = y0; s[i * 4 + 2] = x1; s[i * 4 + 3] = y1;
    col[i * 4] = c[0] / 255; col[i * 4 + 1] = c[1] / 255; col[i * 4 + 2] = c[2] / 255; col[i * 4 + 3] = c[3];
    this.ib.a('iW')[i] = w;
  }
  upload() { this.ib.upload(); this.mesh.visible = this.ib.n > 0; }
}

export type Rgba = readonly [number, number, number, number];
/** '#rrggbb' (+ alpha) to an Rgba */
export const hex = (h: string, a = 1): Rgba => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), a];
