// Enemy builds for the stress scene. Until parts can be swapped across frames, every build is the Heron frame
// with a different head, weapon and paint: each one still bakes and draws as its own sprite set, which is what
// the stress scene measures. Paint is an index into render/paint.ts (the simulation never needs colours).
export type Weapon = 'rifle' | 'cannon' | 'blade';
export interface Build { head: string; weapon: Weapon; paint: number }

const HEADS = ['raptor', 'hawk', 'blade', 'hood'];
const WEAPONS: Weapon[] = ['rifle', 'cannon', 'blade'];
export const MAX_BUILDS = 24;

/** build i: head i % 4, weapon (i / 4) % 3, paint i % 7 (so every build up to MAX_BUILDS is distinct) */
export const BUILDS: Build[] = Array.from({length: MAX_BUILDS}, (_, i) => ({
  head: HEADS[i % 4], weapon: WEAPONS[Math.floor(i / 4) % 3], paint: i % 7,
}));
