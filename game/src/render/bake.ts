// Enemy builds baked to sprites in the browser. The first time a build is seen, the live 3D renderer draws its
// frames (16 facings x the key poses) into a texture atlas on the GPU, a few frames per display frame; from then on
// every enemy with that build draws from the atlas as one instanced sprite batch. Nothing is copied back to the
// CPU. Builds not seen for a while are evicted when there are too many.
import * as THREE from 'three';
import {SF} from '../config';
import {BUILDS} from '../sim/builds';
import {Sprite, SpriteBatch, pixelCamera, pixelTarget} from './gl';
import type {LiveMech} from './game';
import {paletteFor} from './paint';

/** sprite-sheet columns that are baked: idle loop 0-3, speeding up (torso 2/3, legs 2/3), moving, brake, brake hard */
export const BAKE_COLS = [0, 1, 2, 3, 8, 13, 14, 15];
export const COLS = BAKE_COLS.length, ROWS = 16;
export const AW = COLS * SF, AH = ROWS * SF;   // atlas size: poses across, facings down
export const BAKE_IDX = (() => { const a = new Int8Array(16).fill(-1); BAKE_COLS.forEach((c, i) => { a[c] = i; }); return a; })();
// bake what a crowd shows most first: every facing of the moving pose, then idle, braking, speeding up, the rest
const ORDER: number[] = [];
for (const c of [13, 0, 14, 8, 15, 1, 2, 3]) for (let f = 0; f < ROWS; f++) ORDER.push(f * COLS + BAKE_IDX[c]);

export interface Bake {
  build: number;
  rt: THREE.WebGLRenderTarget;
  batch: SpriteBatch;          // this frame's enemies drawn from the atlas
  done: Uint8Array;            // per frame (facing * COLS + pose): baked yet?
  next: number;                // position in ORDER
  seen: number;                // last display frame it was needed
  ms: number;                  // CPU time spent baking it
}

export class BakeCache {
  readonly bakes = new Map<number, Bake>();
  private tmp = pixelTarget(SF, SF);
  private copyScene = new THREE.Scene();
  private copyCam = pixelCamera(AW, AH);
  private copyS = new Sprite(null, 'normal', true);
  framesBaked = 0;
  msFrame = 0;                 // CPU time spent baking this display frame

  constructor(private gl: THREE.WebGLRenderer, private scene: THREE.Scene, private max = 24) {
    this.copyS.mat.blending = THREE.NoBlending;
    this.copyScene.add(this.copyS.mesh);
  }

  /** the bake for a build, created empty (and queued) on first request */
  get(build: number, frame: number): Bake {
    let b = this.bakes.get(build);
    if (!b) {
      const rt = pixelTarget(AW, AH);
      b = {build, rt, batch: new SpriteBatch(rt.texture), done: new Uint8Array(COLS * ROWS), next: 0, seen: frame, ms: 0};
      b.batch.mesh.renderOrder = -5e7;      // before the props: they then sort against the crowd by depth
      this.scene.add(b.batch.mesh);
      this.bakes.set(build, b);
    }
    b.seen = frame;
    return b;
  }

  /** bake waiting frames: up to maxFrames, and stop once maxMs of CPU time is used */
  step(live: LiveMech, maxFrames: number, maxMs: number) {
    const t0 = performance.now();
    let n = 0, painted = false;
    // most recently needed builds first
    const queue = [...this.bakes.values()].filter(b => b.next < ORDER.length).sort((a, b) => b.seen - a.seen);
    for (const b of queue) {
      if (n >= maxFrames || performance.now() - t0 > maxMs) break;
      const tb = performance.now(), B = BUILDS[b.build];
      live.setPalette(paletteFor(live.meta, B.paint)); painted = true;
      if (b.next === 0) { this.gl.setRenderTarget(b.rt); this.gl.setClearColor(0, 0); this.gl.clear(); }
      while (b.next < ORDER.length && n < maxFrames && performance.now() - t0 <= maxMs) {
        const idx = ORDER[b.next++], f = idx / COLS | 0, ci = idx % COLS, P = live.poses[BAKE_COLS[ci]];
        live.pose(f * 22.5 + P.yaw, P, B.head, B.weapon);
        live.render(this.tmp);
        // copy into the atlas on the GPU
        this.copyS.map = this.tmp.texture; this.copyS.place(ci * SF, f * SF, SF, SF);
        this.gl.setRenderTarget(b.rt); this.gl.render(this.copyScene, this.copyCam.cam);
        b.done[idx] = 1; n++; this.framesBaked++;
      }
      b.ms += performance.now() - tb;
    }
    if (painted) live.setPalette(null);
    this.msFrame = performance.now() - t0;
  }

  /** drop the least recently needed bakes beyond the limit (never one needed this frame) */
  evict(frame: number) {
    while (this.bakes.size > this.max) {
      let old: Bake | null = null;
      for (const b of this.bakes.values()) if (b.seen < frame && (!old || b.seen < old.seen)) old = b;
      if (!old) return;
      this.scene.remove(old.batch.mesh); old.batch.dispose(); old.rt.dispose();
      this.bakes.delete(old.build);
    }
  }

  /** frames baked so far and frames wanted, over all live bakes */
  progress() { let done = 0; for (const b of this.bakes.values()) done += b.next; return {done, total: this.bakes.size * ORDER.length}; }
  /** GPU memory held by atlases (RGBA8) */
  bytes() { return this.bakes.size * AW * AH * 4; }
}
