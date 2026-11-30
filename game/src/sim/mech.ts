// Mech movement: hover-skating and flight with inertia. Mechs never walk. One fixed tick at a time: inputs in,
// state and events out. Nothing here draws, so it can run on a server unchanged.
import {FLY, k} from '../config';
import type {World} from './world';

/** What a pilot (the player, or an AI) asks the mech to do this tick. */
export interface MechInput {
  ix: number; iy: number;     // thrust direction (any length; normalised here)
  quickBoost: boolean;        // Shift: a short burst far past top speed
  toggleFly: boolean;         // Space: take off or land
  cruise: boolean;            // throttled (the autopilot cruises slower)
}
export const NO_INPUT: MechInput = {ix: 0, iy: 0, quickBoost: false, toggleFly: false, cruise: false};

export interface MechState {
  x: number; y: number; vx: number; vy: number;
  z: number; vz: number;      // flight height
  hov: number;                // hover height while boosting
  fly: boolean;               // flight engaged (climbs to cruise height)
  boost: boolean;             // moving fast enough to be boosting
  qb: number; qbCd: number;   // quick boost time left, cooldown
  dir: number;                // 8-way facing: 0 down, 1 down-right, 2 right ... 7 down-left
  tx: number; ty: number;     // normalised thrust this tick (0, 0 when coasting)
}

export type MechEvent =
  | {type: 'quickBoost'; dx: number; dy: number}
  | {type: 'bump'}            // hit something hard
  | {type: 'land'};

export function newMech(x: number, y: number): MechState {
  return {x, y, vx: 0, vy: 0, z: 0, vz: 0, hov: 0, fly: false, boost: false, qb: 0, qbCd: 0, dir: 0, tx: 0, ty: 0};
}

const DIR_X = [0, .7, 1, .7, 0, -.7, -1, -.7], DIR_Y = [1, .7, 0, -.7, -1, -.7, 0, .7];

export const isAir = (m: MechState) => m.z > FLY;
export const speed = (m: MechState) => Math.hypot(m.vx, m.vy);

export function stepMech(m: MechState, inp: MechInput, world: World, dt: number, t: number, out: MechEvent[]): void {
  let ix = inp.ix, iy = inp.iy;
  const il = Math.hypot(ix, iy); if (il > 0) { ix /= il; iy /= il; }
  m.tx = il > 0 ? ix : 0; m.ty = il > 0 ? iy : 0;
  if (inp.toggleFly) { m.fly = !m.fly; if (m.fly) m.vz = k(170); }
  const air = isAir(m);
  let MAX = (inp.cruise ? k(190) : k(250)) * (air ? 1.25 : 1);
  const ACC = inp.cruise ? k(520) : k(780), FR = air ? k(260) : k(520);
  // quick boost
  m.qbCd = Math.max(0, m.qbCd - dt);
  if (inp.quickBoost && m.qbCd === 0) {
    const sp = speed(m);
    const dx = il > 0 ? ix : sp > 1 ? m.vx / sp : DIR_X[m.dir];
    const dy = il > 0 ? iy : sp > 1 ? m.vy / sp : DIR_Y[m.dir];
    m.vx = dx * k(560); m.vy = dy * k(560); m.qb = .32; m.qbCd = .55;
    out.push({type: 'quickBoost', dx, dy});
  }
  if (m.qb > 0) { m.qb -= dt; MAX = k(560); }
  if (il > 0) { m.vx += ix * ACC * dt; m.vy += iy * ACC * dt; }
  else { const sp = speed(m), f = sp > 0 ? Math.max(0, sp - FR * dt) / sp : 0; m.vx *= f; m.vy *= f; }
  { const sp = speed(m), cap = m.qb > 0 ? MAX : Math.max(MAX, sp - k(900) * dt); if (sp > cap) { m.vx *= cap / sp; m.vy *= cap / sp; } }
  // sub-stepped so a fast mech can't tunnel through thin props
  {
    const steps = Math.max(1, Math.ceil(speed(m) * dt / 4));
    for (let i = 0; i < steps; i++) {
      const nx = m.x + m.vx * dt / steps, ny = m.y + m.vy * dt / steps;
      if (!world.hits(nx, m.y, isAir(m))) m.x = nx; else { if (Math.abs(m.vx) > k(200)) out.push({type: 'bump'}); m.vx *= -.25; }
      if (!world.hits(m.x, ny, isAir(m))) m.y = ny; else { if (Math.abs(m.vy) > k(200)) out.push({type: 'bump'}); m.vy *= -.25; }
    }
  }
  const spd = speed(m);
  if (spd > k(18)) { const a = Math.atan2(m.vy, m.vx), oct = (Math.round(a / (Math.PI / 4)) + 8) % 8; m.dir = [2, 1, 0, 7, 6, 5, 4, 3][oct]; }
  m.boost = spd > k(24);
  // hover height and take-off: skims k(6) px off the street, cruises ~k(34) px up when flying
  m.hov += ((m.boost ? k(6) : 0) - m.hov) * Math.min(1, dt * 8);
  const tz = m.fly ? k(34) + Math.sin(t * 2.2) * k(2) : 0;
  m.vz += ((tz - m.z) * 18 - m.vz * 7) * dt; m.z = Math.max(0, m.z + m.vz * dt);
  if (!m.fly && m.z === 0 && m.vz < -k(40)) out.push({type: 'land'});
  if (m.z === 0) m.vz = Math.max(0, m.vz);
  // if flying ends over a wreck, keep hovering until clear
  if (!m.fly && m.z < FLY && world.hits(m.x, m.y, false)) { m.z = FLY + 1; m.vz = 0; }
}
