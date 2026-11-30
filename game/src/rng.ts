// Seeded randomness. The world generator and the procedural art draw from one stream in a fixed order, so a seed
// always builds the same city (and the same city as the old single-file prototype).
export interface Rng { R: () => number; RI: (a: number, b: number) => number }

export function makeRng(seed: number): Rng {
  let s = seed;
  const R = () => {
    s |= 0; s = s + 0x6D2B79F5 | 0;
    let t = Math.imul(s ^ s >>> 15, 1 | s);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
  const RI = (a: number, b: number) => a + Math.floor(R() * (b - a + 1));
  return {R, RI};
}

// position hash in [0, 1)
export const hash = (x: number, y: number) => {
  let h = x * 374761393 + y * 668265263;
  h = (h ^ h >>> 13) * 1274126177;
  return ((h ^ h >>> 16) >>> 0) / 4294967296;
};
