// The simulation: the authority on game state. It advances in fixed ticks from inputs; the renderer and the UI only
// read it. In single player it runs in the browser; for multiplayer the same code moves to the server.
import {SIM_HZ} from '../config';
import {makeRng, type Rng} from '../rng';
import {Autopilot} from './autopilot';
import {newMech, stepMech, type MechEvent, type MechInput, type MechState} from './mech';
import {genWorld, type World} from './world';

export const DT = 1 / SIM_HZ;

export class Sim {
  readonly world: World;
  readonly rng: Rng;            // the world's stream; the procedural art continues it so a seed builds one city
  readonly player: MechState;
  readonly autopilot: Autopilot;
  tick = 0;
  get time() { return this.tick * DT; }

  constructor(seed = 7031) {
    this.rng = makeRng(seed);
    this.world = genWorld(this.rng);
    this.player = newMech(this.world.start.x, this.world.start.y);
    this.autopilot = new Autopilot(this.world);
  }

  /** advance one tick. input null: the autopilot flies. Events are appended to out. */
  step(input: MechInput | null, out: MechEvent[]): MechInput {
    const inp = input ?? this.autopilot.input(this.player, DT);
    stepMech(this.player, inp, this.world, DT, this.time, out);
    this.tick++;
    return inp;
  }
}
