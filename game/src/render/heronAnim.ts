// Heron's animation, driven by the simulation state each render frame: the torso leads and the legs follow.
// ln (torso lean) eases fast, lg (leg sweep) eases slowly; a hard turn resets the legs partway.
// Produces the sprite-sheet pose (column) and, once the live renderer is loaded, a blended joint-angle pose.
import {k} from '../config';
import {isAir, speed, type MechEvent, type MechState} from '../sim/mech';

// the live renderer's pose helpers (src/mech/live3d.js and rig.js)
export interface PoseSource { poses: any[]; lerpPose: (a: any, b: any, t: number) => any; blendMove: (idle: any, move: any, tu: number, tl: number) => any }

export class HeronAnim {
  ln = 0; lg = 0;
  pose = 0;               // sheet column: 0-3 idle loop, 4+a*3+b speeding up, 13 moving, 14/15 brake
  face = 0; faceT = 0;    // continuous facing (degrees) for the live renderer
  lp: any = null;         // live joint-angle pose
  private dir = 0;

  update(m: MechState, events: MechEvent[], dt: number, t: number, live: PoseSource | null) {
    const spd = speed(m), air = isAir(m);
    for (const e of events) if (e.type === 'quickBoost') { this.ln = 1; this.lg = Math.min(this.lg, .2); }
    // a hard turn: torso swings round first, legs catch up
    if (m.dir !== this.dir) { const df = Math.min((m.dir - this.dir + 8) % 8, (this.dir - m.dir + 8) % 8); if (df >= 2) this.lg *= .35; this.dir = m.dir; }
    const thrusting = m.tx !== 0 || m.ty !== 0;
    const braking = !thrusting && spd > k(70) || (thrusting && (m.tx * m.vx + m.ty * m.vy) < -.3 * spd && spd > k(70));
    this.ln += ((spd > k(24) || thrusting ? Math.min(1, .45 + spd / k(260)) : 0) - this.ln) * Math.min(1, dt * (this.ln < .5 ? 14 : 5));
    this.lg += ((air ? 1 : Math.min(1, Math.max(0, (spd - k(40)) / k(170)))) - this.lg) * Math.min(1, dt * (this.lg < .5 ? 3.2 : 2.2));
    if (braking && !air) this.pose = spd > k(200) ? 15 : 14;
    else if (this.ln < .3 && !air) this.pose = [0, 1, 2, 3][Math.floor(t * 3.2) % 4];
    else { const a = this.ln < .6 ? 0 : this.ln < .85 ? 1 : 2, b = this.lg < .25 ? 0 : this.lg < .65 ? 1 : 2; this.pose = 4 + a * 3 + b; }
    if (m.qb > 0) this.pose = m.qb > .24 ? 4 : 12;
    // live 3D: the torso turns smoothly toward travel, and the pose blends from the sheet poses
    if (spd > k(18)) this.faceT = 90 - Math.atan2(m.vy, m.vx) * 180 / Math.PI;
    { const d = ((this.faceT - this.face) % 360 + 540) % 360 - 180; this.face += d * Math.min(1, dt * 9); }
    if (live) {
      const P = live.poses, lp = live.lerpPose; let tgt;
      if (this.pose < 4) { const ph = t * 3.2, i = Math.floor(ph) % 4; tgt = lp(P[i], P[(i + 1) % 4], ph - Math.floor(ph)); }   // breathing loop, blended
      else if (this.pose <= 12) {        // speeding up: idle -> moving, torso first (tu), legs follow (tl)
        let tu, tl;
        if (m.qb > 0) { const a = (this.pose - 4) / 3 | 0, b = (this.pose - 4) % 3; tu = (a + 1) / 3; tl = b / 2; }
        else { tu = (Math.max(0, Math.min(2, (this.ln - .45) / .275)) + 1) / 3; tl = Math.max(0, Math.min(2, (this.lg - .1) / .35)) / 2; }
        tgt = live.blendMove(P[0], P[13], tu, tl);
      } else tgt = P[this.pose];
      this.lp = this.lp ? lp(this.lp, tgt, Math.min(1, dt * 10)) : tgt;
    }
  }
}
