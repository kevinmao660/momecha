// Draws the enemy crowd and its shots. Enemies come from their build's baked atlas (one instanced, depth-sorted
// draw per build), or from Heron's sprite sheet while a frame is still baking. Shots are instanced tracers with a
// light splat each; muzzle flashes, hits and sparks react to the simulation's effect events. Everything here is
// cosmetic and only reads the simulation.
import * as THREE from 'three';
import {SF, SG, VH, VW, k} from '../config';
import {FX_HIT, FX_MUZZLE, FX_WALL, SHOT_CANNON, type Crowd, type CrowdFx} from '../sim/crowd';
import {isAir, speed} from '../sim/mech';
import {DT} from '../sim/sim';
import {BAKE_IDX, BakeCache, COLS} from './bake';
import type {LiveMech} from './game';
import {RectBatch, SpriteBatch, StreakBatch, depthZ, type Rgba} from './gl';

const BAKE_FRAMES = 4, BAKE_MS = 4;     // per display frame
const C = {
  shadow: [4, 14, 18, .55] as Rgba, thruster: [110, 190, 255, .12] as Rgba,
  glow: [[255, 120, 50, .35], [255, 90, 40, .45]] as Rgba[], core: [[255, 222, 160, .95], [255, 200, 120, 1]] as Rgba[],
  shotLight: [255, 140, 70, .14] as Rgba, flashLight: [255, 190, 120, .3] as Rgba,
  spark: [[255, 230, 170, 1], [255, 140, 60, .9], [160, 170, 165, .8]] as Rgba[], flash: [255, 244, 214, 1] as Rgba, flashRay: [255, 150, 70, .8] as Rgba,
};
const TRACER = [.014, .022];             // tracer length in seconds of flight, per shot kind
const WIDTH = [[3, 1], [6, 3]];          // glow and core widths, per shot kind

/** short-lived sparks and flashes (render-only), as parallel arrays */
class Particles {
  n = 0; readonly cap = 8192;
  x = new Float32Array(this.cap); y = new Float32Array(this.cap); z = new Float32Array(this.cap);
  vx = new Float32Array(this.cap); vy = new Float32Array(this.cap); vz = new Float32Array(this.cap);
  life = new Float32Array(this.cap); kind = new Uint8Array(this.cap);   // 0 spark, 1 ember, 2 dust, 3 flash
  add(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, kind: number) {
    if (this.n >= this.cap) return;
    const i = this.n++;
    this.x[i] = x; this.y[i] = y; this.z[i] = z; this.vx[i] = vx; this.vy[i] = vy; this.vz[i] = vz; this.life[i] = life; this.kind[i] = kind;
  }
}

export class CrowdRenderer {
  readonly bakes: BakeCache;
  private shadows = new RectBatch('normal');
  private sheetB: SpriteBatch | null = null; private sheetW = 1; private sheetH = 1;
  private streaks = new StreakBatch('add');
  private parts = new Particles();
  private face = new Float32Array(0); private faceT = new Float32Array(0);
  private frame = 0;
  onScreen = 0;            // enemies drawn this frame
  fromSheet = 0;           // of those, still waiting for their baked frame

  constructor(gl: THREE.WebGLRenderer, private scene: THREE.Scene, addScene: THREE.Scene) {
    this.bakes = new BakeCache(gl, scene);
    this.shadows.mesh.renderOrder = -1e8;       // on the ground, under everything standing on it
    scene.add(this.shadows.mesh);
    this.streaks.mesh.renderOrder = 1;
    addScene.add(this.streaks.mesh);
  }

  setSheet(tex: THREE.Texture, w: number, h: number) {
    this.sheetB = new SpriteBatch(tex); this.sheetW = w; this.sheetH = h;
    this.sheetB.mesh.renderOrder = -5e7; this.scene.add(this.sheetB.mesh);
  }

  /**
   * a: how far between the last two ticks to show; lb, ab: the frame's light-map and additive batches (screen
   * space). live: bake from it (null or useLive false: everything from the sheet).
   */
  draw(crowd: Crowd, fx: CrowdFx, a: number, camX: number, camY: number, t: number, dt: number, live: LiveMech | null, useLive: boolean, lb: RectBatch, ab: RectBatch) {
    const fr = ++this.frame, P = this.parts;
    // ---- effects from this frame's events ----
    for (let j = 0; j < fx.n; j++) {
      const o = j * 5, type = fx.d[o], x = fx.d[o + 1], y = fx.d[o + 2], z = fx.d[o + 3], ang = fx.d[o + 4];
      if (x < camX - 40 || x > camX + VW + 40 || y < camY - 40 || y > camY + VH + 80) continue;   // off screen: nothing to show
      if (type === FX_MUZZLE) P.add(x, y, z, 0, 0, 0, .05, 3);
      else {
        const n = type === FX_HIT ? 5 : 3, back = ang + Math.PI;
        for (let s = 0; s < n; s++) {
          const sa = back + (Math.random() - .5) * 2.2, sp = k(40) + Math.random() * k(90);
          P.add(x, y, z, Math.cos(sa) * sp, Math.sin(sa) * sp * .6, k(30) + Math.random() * k(40), .18 + Math.random() * .2, type === FX_WALL ? (s ? 2 : 0) : s % 2);
        }
        if (type === FX_HIT) P.add(x, y, z, 0, 0, 0, .05, 3);
      }
    }

    // ---- enemies ----
    const n = crowd.n;
    if (this.face.length < n) { const f = new Float32Array(n * 2), g = new Float32Array(n * 2); f.set(this.face); g.set(this.faceT); this.face = f; this.faceT = g; }
    for (const b of this.bakes.bakes.values()) b.batch.clear();
    this.sheetB?.clear(); this.shadows.clear();
    this.onScreen = 0; this.fromSheet = 0;
    const canBake = useLive && !!live;
    for (let i = 0; i < n; i++) {
      const e = crowd.enemies[i], m = e.m, spd = speed(m);
      // facing eases toward travel (render-only, like the player's)
      if (spd > k(18)) this.faceT[i] = 90 - Math.atan2(m.vy, m.vx) * 180 / Math.PI;
      { const d = ((this.faceT[i] - this.face[i]) % 360 + 540) % 360 - 180; this.face[i] += d * Math.min(1, dt * 9); }
      const x = e.px + (m.x - e.px) * a, y = e.py + (m.y - e.py) * a;
      const alt = Math.round(e.phov + (m.hov - e.phov) * a + e.pz + (m.z - e.pz) * a);
      const X = Math.round(x), Y = Math.round(y), sx = X - SF / 2, sy = Y - SG - alt;
      if (sx > camX + VW || sx + SF < camX || sy > camY + VH || sy + SF < camY) continue;
      this.onScreen++;
      const col = this.poseCol(i, t, spd, isAir(m), m.tx, m.ty, m.vx, m.vy, m.qb), z = depthZ(y);
      let drawn = false;
      if (canBake) {
        const b = this.bakes.get(e.build, fr), f = ((Math.round(this.face[i] / 22.5) % 16) + 16) % 16, idx = f * COLS + BAKE_IDX[col];
        if (b.done[idx]) {
          const ci = BAKE_IDX[col], AW = COLS * SF, AH = 16 * SF;
          b.batch.push(sx, sy, SF, SF, ci * SF / AW, 1 - f * SF / AH, (ci + 1) * SF / AW, 1 - (f + 1) * SF / AH, z);
          drawn = true;
        }
      }
      if (!drawn && this.sheetB) {
        const W = this.sheetW, H = this.sheetH;
        this.sheetB.push(sx, sy, SF, SF, col * SF / W, m.dir * SF / H, (col + 1) * SF / W, (m.dir + 1) * SF / H, z);
        this.fromSheet++;
      }
      const sw = Math.max(k(6), k(15) - alt * .2) | 0;
      this.shadows.fill(X - sw, Y - 1, sw * 2, k(3), C.shadow); this.shadows.fill(X - sw + k(3), Y - 2, sw * 2 - k(6), k(5), C.shadow);
      if (m.boost) lb.ellipse(x - camX, y - camY - k(4), k(30), k(17), C.thruster);
    }
    for (const b of this.bakes.bakes.values()) b.batch.upload();
    this.sheetB?.upload(); this.shadows.upload();
    if (canBake) { this.bakes.step(live!, BAKE_FRAMES, BAKE_MS); this.bakes.evict(fr); }
    else this.bakes.msFrame = 0;

    // ---- shots: tracers in the air, a light splat on the ground below ----
    const s = crowd.shots, st = this.streaks; st.clear();
    for (let j = 0; j < s.n; j++) {
      const back = DT * (1 - a), x = s.x[j] - s.vx[j] * back, y = s.y[j] - s.vy[j] * back;
      const px = x - camX, py = y - camY - s.z[j];
      if (px < -20 || px > VW + 20 || py < -20 || py > VH + 40) continue;
      const kd = s.kind[j], L = TRACER[kd], tx = px - s.vx[j] * L, ty = py - s.vy[j] * L;
      st.line(tx, ty, px, py, WIDTH[kd][0], C.glow[kd]); st.line(tx, ty, px, py, WIDTH[kd][1], C.core[kd]);
      const r = kd === SHOT_CANNON ? k(24) : k(14);
      lb.ellipse(px, y - camY, r, r * .62, C.shotLight);
    }
    st.upload();

    // ---- sparks and flashes ----
    let w = 0;
    for (let j = 0; j < P.n; j++) {
      P.life[j] -= dt;
      if (P.life[j] <= 0) continue;
      P.x[j] += P.vx[j] * dt; P.y[j] += P.vy[j] * dt; P.vz[j] -= k(260) * dt; P.z[j] = Math.max(0, P.z[j] + P.vz[j] * dt);
      const px = Math.round(P.x[j] - camX), py = Math.round(P.y[j] - P.z[j] - camY), kd = P.kind[j];
      if (kd === 3) { ab.fill(px - 3, py, 7, 1, C.flashRay); ab.fill(px, py - 3, 1, 7, C.flashRay); ab.fill(px - 1, py - 1, 3, 3, C.flash); lb.ellipse(P.x[j] - camX, P.y[j] - camY, k(26), k(16), C.flashLight); }
      else ab.fill(px, py, 1, 1, C.spark[kd]);
      if (w !== j) {
        P.x[w] = P.x[j]; P.y[w] = P.y[j]; P.z[w] = P.z[j]; P.vx[w] = P.vx[j]; P.vy[w] = P.vy[j]; P.vz[w] = P.vz[j]; P.life[w] = P.life[j]; P.kind[w] = P.kind[j];
      }
      w++;
    }
    P.n = w;
  }

  /** which sprite-sheet column (pose) an enemy shows, from its motion (a cut-down HeronAnim, no per-enemy easing) */
  private poseCol(i: number, t: number, spd: number, air: boolean, tx: number, ty: number, vx: number, vy: number, qb: number) {
    const thrusting = tx !== 0 || ty !== 0;
    if (qb > 0) return 8;
    if (!air && spd > k(70) && (!thrusting || tx * vx + ty * vy < -.3 * spd)) return spd > k(200) ? 15 : 14;
    if (!air && !thrusting && spd < k(24)) return Math.floor(t * 3.2 + i * .37) % 4;
    if (!air && spd < k(150)) return 8;
    return 13;
  }
}
