// The patrol autopilot: an AI pilot that flies the route when the player leaves the controls alone. It produces the
// same MechInput a player does, which is how every AI mech will drive.
import {k} from '../config';
import {NO_INPUT, speed, type MechInput, type MechState} from './mech';
import type {World} from './world';

export class Autopilot {
  private ri = 1;       // index into the route
  private stuck = 0;    // time spent not moving
  constructor(private world: World) {}

  input(m: MechState, dt: number): MechInput {
    const route = this.world.route;
    if (speed(m) < k(10)) { this.stuck += dt; if (this.stuck > 1.2) { this.ri = (this.ri + 1) % route.length; this.stuck = 0; } }
    else this.stuck = 0;
    const p = route[this.ri], dx = p[0] - m.x, dy = p[1] - m.y, l = Math.hypot(dx, dy);
    if (l < k(14)) { this.ri = (this.ri + 1) % route.length; return {...NO_INPUT, cruise: true}; }
    return {...NO_INPUT, ix: dx / l, iy: dy / l, cruise: true};
  }

  /** forget being stuck (the player took over) */
  reset() { this.stuck = 0; }
}
