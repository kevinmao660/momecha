// The simulation: the authority on game state. It advances in fixed ticks from inputs; the renderer and the UI only
// read it. In single player it runs in the browser; for multiplayer the same code moves to the server.
import {SIM_HZ} from '../config';
import {makeRng, type Rng} from '../rng';
import {Autopilot} from './autopilot';
import {Crowd, type CrowdFx, type StressConfig} from './crowd';
import {newMech, stepMech, type MechEvent, type MechInput, type MechState} from './mech';
import {genWorld, type World} from './world';

export const DT = 1 / SIM_HZ;

export class Sim {
  readonly world: World;
  readonly rng: Rng;            // the world's stream; the procedural art continues it so a seed builds one city
  readonly player: MechState;
  readonly autopilot: Autopilot;
  readonly crowd: Crowd;        // AI enemy mechs and their shots
  tick = 0;
  private pending: StressConfig | null = null;
  get time() { return this.tick * DT; }

  constructor(seed = 7031) {
    this.rng = makeRng(seed);
    this.world = genWorld(this.rng);
    this.player = newMech(this.world.start.x, this.world.start.y);
    this.autopilot = new Autopilot(this.world);
    this.crowd = new Crowd(this.world, seed ^ 0x5bd1e995);   // its own stream: spawning never changes the city
  }

  /** stress scene: ask for a crowd (applied at the start of the next tick, like an input) */
  stress(c: StressConfig) { this.pending = c; }

  /** advance one tick. input null: the autopilot flies. The player's events are appended to out, the crowd's to fx. */
  step(input: MechInput | null, out: MechEvent[], fx: CrowdFx): MechInput {
    if (this.pending) { this.crowd.configure(this.pending, this.player); this.pending = null; }
    const inp = input ?? this.autopilot.input(this.player, DT);
    stepMech(this.player, inp, this.world, DT, this.time, out);
    this.crowd.step(this.player, DT, this.time, fx);
    this.tick++;
    return inp;
  }
}
