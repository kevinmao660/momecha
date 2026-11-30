// The enemy crowd: AI-piloted mechs and their projectiles. Every enemy is a MechState stepped by the same stepMech
// as the player, from the same MechInput a player's controls produce, so an AI mech and a player are
// interchangeable to the simulation. Mech states are pooled objects (reused, never reallocated); projectiles and
// effect events are flat typed arrays, since there are thousands of them.
// There is no damage yet: shots hit mechs and walls and report it, which is what the stress scene measures.
import {MH, MW, T, k} from '../config';
import {makeRng, type Rng} from '../rng';
import {BUILDS, MAX_BUILDS, type Weapon} from './builds';
import {FlowField} from './flow';
import {NO_INPUT, newMech, speed, stepMech, type MechEvent, type MechInput, type MechState} from './mech';
import {SpatialHash} from './spatial';
import type {World} from './world';

export interface Enemy {
  m: MechState;
  build: number;
  px: number; py: number; pz: number; phov: number;   // state at the start of the last tick, for interpolation
  inp: MechInput;              // the pilot's last decision, reused until it thinks again
  range: number;               // preferred distance from the target
  orbit: number; orbitT: number;   // strafing direction (+1 / -1) and time until it may flip
  cd: number;                  // weapon cooldown
  stuck: number; jitT: number; jx: number; jy: number;   // getting unstuck: time stuck, and a random push
  qbT: number;                 // time until the next quick boost
  flyer: boolean;
}

// projectile kinds
export const SHOT_RIFLE = 0, SHOT_CANNON = 1;
const SHOT = [
  {speed: k(640), life: .9, cd: .3},       // rifle: fast and frequent
  {speed: k(380), life: 1.6, cd: 1.2},     // cannon: slow, heavy shells
];

// effect events, read by the renderer: type, x, y, z, angle
export const FX_MUZZLE = 1, FX_HIT = 2, FX_WALL = 3;
export class CrowdFx {
  n = 0;
  d = new Float32Array(5 * 1024);
  push(type: number, x: number, y: number, z: number, a: number) {
    if ((this.n + 1) * 5 > this.d.length) { const d = new Float32Array(this.d.length * 2); d.set(this.d); this.d = d; }
    const o = this.n++ * 5; this.d[o] = type; this.d[o + 1] = x; this.d[o + 2] = y; this.d[o + 3] = z; this.d[o + 4] = a;
  }
}

/** projectiles as parallel arrays; removal swaps in the last one */
export class Shots {
  n = 0; cap = 0;
  x = new Float32Array(0); y = new Float32Array(0); z = new Float32Array(0);
  vx = new Float32Array(0); vy = new Float32Array(0); life = new Float32Array(0);
  kind = new Uint8Array(0); owner = new Int32Array(0);
  constructor() { this.grow(4096); }
  private grow(cap: number) {
    const g = <A extends Float32Array | Uint8Array | Int32Array>(a: A, C: new (n: number) => A) => { const b = new C(cap); b.set(a); return b; };
    this.x = g(this.x, Float32Array); this.y = g(this.y, Float32Array); this.z = g(this.z, Float32Array);
    this.vx = g(this.vx, Float32Array); this.vy = g(this.vy, Float32Array); this.life = g(this.life, Float32Array);
    this.kind = g(this.kind, Uint8Array); this.owner = g(this.owner, Int32Array); this.cap = cap;
  }
  add(x: number, y: number, z: number, vx: number, vy: number, life: number, kind: number, owner: number) {
    if (this.n >= this.cap) this.grow(this.cap * 2);
    const i = this.n++;
    this.x[i] = x; this.y[i] = y; this.z[i] = z; this.vx[i] = vx; this.vy[i] = vy; this.life[i] = life; this.kind[i] = kind; this.owner[i] = owner;
  }
  remove(i: number) {
    const j = --this.n;
    this.x[i] = this.x[j]; this.y[i] = this.y[j]; this.z[i] = this.z[j]; this.vx[i] = this.vx[j]; this.vy[i] = this.vy[j];
    this.life[i] = this.life[j]; this.kind[i] = this.kind[j]; this.owner[i] = this.owner[j];
  }
}

export interface StressConfig { count: number; builds: number; fire: number }

const HIT_R = k(11);            // a mech's hit radius around its ground position
const SEP_R = k(30);            // enemies push apart inside this distance
const NEAR = k(900);            // closer than this to the target, a pilot thinks every tick
const FIRE_RANGE = k(420);

export class Crowd {
  readonly enemies: Enemy[] = [];   // the pool; enemies[0..n) are alive
  n = 0;
  builds = 1; fire = 1;
  readonly shots = new Shots();
  hits = 0;                         // shots that hit a mech (for the readout)
  private rng: Rng;
  private ground: FlowField | null = null; private air: FlowField | null = null;
  private flowT = 0;
  private hash = new SpatialHash(MW * T, MH * T, 32);
  private hx = new Float32Array(64); private hy = new Float32Array(64);
  private scratch: MechEvent[] = [];
  private v = {x: 0, y: 0};
  private tick = 0;

  constructor(private world: World, seed: number) { this.rng = makeRng(seed); }

  /** set the crowd size, how many distinct builds it uses, and the fire-rate multiplier */
  configure(c: StressConfig, near: {x: number; y: number}) {
    this.builds = Math.max(1, Math.min(MAX_BUILDS, c.builds | 0));
    this.fire = Math.max(0, c.fire);
    const want = Math.max(0, c.count | 0);
    if (want > 0 && !this.ground) { this.ground = new FlowField(this.world, false); this.air = new FlowField(this.world, true); }
    while (this.n < want) this.spawn(near);
    this.n = want;
    for (let i = 0; i < this.n; i++) this.enemies[i].build = i % this.builds;
  }

  private spawn(near: {x: number; y: number}) {
    const {R} = this.rng, open = this.ground!.open;
    let x = near.x, y = near.y;
    for (let tries = 0; tries < 200; tries++) {
      const a = R() * Math.PI * 2, d = k(300) + R() * k(900);
      const cx = Math.floor((near.x + Math.cos(a) * d) / T), cy = Math.floor((near.y + Math.sin(a) * d) / T);
      if (cx < 1 || cy < 1 || cx >= MW - 1 || cy >= MH - 1 || !open[cy * MW + cx]) continue;
      x = cx * T + T / 2; y = cy * T + T / 2; break;
    }
    const i = this.n++;
    let e = this.enemies[i];
    if (!e) { e = {m: newMech(x, y), build: 0, px: 0, py: 0, pz: 0, phov: 0, inp: {...NO_INPUT}, range: 0, orbit: 1, orbitT: 0, cd: 0, stuck: 0, jitT: 0, jx: 0, jy: 0, qbT: 0, flyer: false}; this.enemies[i] = e; }
    Object.assign(e.m, newMech(x, y));
    e.px = x; e.py = y; e.pz = 0; e.phov = 0;
    Object.assign(e.inp, NO_INPUT);
    e.flyer = R() < .3;
    e.inp.toggleFly = e.flyer;           // flyers take off on their first tick
    e.range = k(130) + R() * k(170);
    e.orbit = R() < .5 ? 1 : -1; e.orbitT = 1 + R() * 3;
    e.cd = R() * 1.5; e.stuck = 0; e.jitT = 0; e.qbT = 2 + R() * 6;
  }

  weaponOf(e: Enemy): Weapon { return BUILDS[e.build].weapon; }

  /** one tick: the target is the player's mech; effect events go to fx */
  step(target: MechState, dt: number, t: number, fx: CrowdFx) {
    const n = this.n;
    this.tick++;
    if (n === 0 && this.shots.n === 0) return;
    // index every mech (enemies, then the target at index n) for separation and hits
    if (this.hx.length < n + 1) { this.hx = new Float32Array((n + 1) * 2); this.hy = new Float32Array((n + 1) * 2); }
    for (let i = 0; i < n; i++) { const m = this.enemies[i].m; this.hx[i] = m.x; this.hy[i] = m.y; }
    this.hx[n] = target.x; this.hy[n] = target.y;
    this.hash.build(this.hx, this.hy, n + 1);
    // the shared flow fields follow the target, at most 4 times a second
    this.flowT -= dt;
    if (this.ground && this.flowT <= 0) { if (this.ground.update(target.x, target.y)) this.flowT = .25; this.air!.update(target.x, target.y); }

    for (let i = 0; i < n; i++) {
      const e = this.enemies[i], m = e.m;
      e.px = m.x; e.py = m.y; e.pz = m.z; e.phov = m.hov;
      const dx = target.x - m.x, dy = target.y - m.y, d = Math.hypot(dx, dy) || 1;
      // near pilots think every tick, far ones every 6th (staggered), and keep their last decision in between
      const every = d < NEAR ? 1 : 6;
      if ((this.tick + i) % every === 0) this.think(e, i, dx / d, dy / d, d, dt * every);
      stepMech(m, e.inp, this.world, dt, t, this.scratch);
      this.scratch.length = 0;
      e.inp.quickBoost = false; e.inp.toggleFly = false;
      // fire
      e.cd -= dt;
      const w = this.weaponOf(e);
      if (e.cd <= 0 && this.fire > 0 && w !== 'blade' && d < FIRE_RANGE) {
        const kind = w === 'cannon' ? SHOT_CANNON : SHOT_RIFLE, S = SHOT[kind];
        const a = Math.atan2(dy, dx) + (this.rng.R() - .5) * .14, ca = Math.cos(a), sa = Math.sin(a);
        const z = m.z + m.hov + k(24);
        this.shots.add(m.x + ca * k(12), m.y + sa * k(6), z, ca * S.speed, sa * S.speed, S.life, kind, i);
        fx.push(FX_MUZZLE, m.x + ca * k(12), m.y + sa * k(6), z, a);
        e.cd = S.cd / this.fire * (.8 + this.rng.R() * .4);
      }
    }
    this.stepShots(dt, fx);
  }

  private think(e: Enemy, i: number, ux: number, uy: number, d: number, dt: number) {
    const m = e.m, inp = e.inp, v = this.v, blade = this.weaponOf(e) === 'blade';
    const range = blade ? k(40) : e.range;
    let ix: number, iy: number;
    e.orbitT -= dt; e.qbT -= dt;
    if (e.orbitT <= 0) { e.orbitT = 1.5 + this.rng.R() * 3; if (this.rng.R() < .4) e.orbit = -e.orbit; }
    if (e.jitT > 0) { e.jitT -= dt; ix = e.jx; iy = e.jy; }
    else if (d > range + k(60)) {
      // far: follow the shared flow field (straight at the target if there's no path)
      (m.fly ? this.air! : this.ground!).dir(m.x, m.y, v);
      if (v.x || v.y) { ix = v.x; iy = v.y; } else { ix = ux; iy = uy; }
    } else {
      // in range: strafe around the target, easing back toward the preferred distance
      const r = Math.max(-1, Math.min(1, (d - range) / k(60)));
      ix = -uy * e.orbit + ux * r; iy = ux * e.orbit + uy * r;
      if (e.qbT <= 0) { inp.quickBoost = true; e.qbT = 3 + this.rng.R() * 6; }
    }
    // separation: push away from close neighbours (a few are enough)
    {
      const cnt = this.hash.query(m.x, m.y, SEP_R), res = this.hash.res;
      let sx = 0, sy = 0, seen = 0;
      for (let j = 0; j < cnt && seen < 8; j++) {
        const o = res[j]; if (o === i) continue;
        const ox = m.x - this.hx[o], oy = m.y - this.hy[o], dd = ox * ox + oy * oy;
        if (dd >= SEP_R * SEP_R || dd === 0) continue;
        const l = Math.sqrt(dd), w = (SEP_R - l) / SEP_R;
        sx += ox / l * w; sy += oy / l * w; seen++;
      }
      ix += sx * 1.5; iy += sy * 1.5;
    }
    // stuck against something while trying to move: shove off in a random direction for a moment
    if (speed(m) < k(20) && (ix || iy)) { e.stuck += dt; if (e.stuck > .8) { const a = this.rng.R() * Math.PI * 2; e.jx = Math.cos(a); e.jy = Math.sin(a); e.jitT = .6; e.stuck = 0; } }
    else e.stuck = 0;
    inp.ix = ix; inp.iy = iy;
    inp.cruise = d < range + k(200);
  }

  private stepShots(dt: number, fx: CrowdFx) {
    const s = this.shots, hash = this.hash, hx = this.hx, hy = this.hy, R2 = HIT_R * HIT_R;
    let i = 0;
    outer: while (i < s.n) {
      s.life[i] -= dt;
      if (s.life[i] <= 0) { s.remove(i); continue; }
      // two half steps, so a fast shot can't skip over a mech or a thin wall
      for (let h = 0; h < 2; h++) {
        const x = s.x[i] += s.vx[i] * dt * .5, y = s.y[i] += s.vy[i] * dt * .5;
        if (this.world.solid(x, y)) { fx.push(FX_WALL, x, y, s.z[i], Math.atan2(s.vy[i], s.vx[i])); s.remove(i); continue outer; }
        const cnt = hash.query(x, y, HIT_R), res = hash.res, target = this.n;
        for (let j = 0; j < cnt; j++) {
          // enemy shots only hit the player (no friendly fire); the player is the last mech indexed
          const o = res[j]; if (o === s.owner[i] || (s.owner[i] < target && o < target)) continue;
          const ox = x - hx[o], oy = y - hy[o];
          if (ox * ox + oy * oy < R2) { fx.push(FX_HIT, x, y, s.z[i], Math.atan2(s.vy[i], s.vx[i])); this.hits++; s.remove(i); continue outer; }
        }
      }
      i++;
    }
  }
}
