// The Dry Canal District: a seeded city of roads, buildings, props and the things that block movement.
// Pure data (no drawing), so the same world can be built on a server later.
import {MH, MW, T, k} from '../config';
import {hash, type Rng} from '../rng';

export type ObjKind = 'bld' | 'rubble' | 'lamp' | 'car' | 'fire' | 'fountain' | 'tower';
export interface WorldObj {
  k: ObjKind; x: number; y: number;
  by: number;                 // the y it sorts by (its base)
  w?: number; h?: number; d?: number;       // bld: w x d footprint, h wall height; rubble/car: w x h
  dmg?: number; sd?: number;  // bld: damage and art seed
  on?: boolean;               // lamp: lit
  rust?: boolean; vert?: boolean;           // car
}
export interface Blocker { x: number; y: number; w: number; h: number; s?: boolean }   // s: low enough to fly over
export interface Light { x: number; y: number; r: number; c: [number, number, number]; f: number; ph: number }   // f: 0 steady, 1 flicker, 2 fire

export interface World {
  tile: Uint8Array;           // 0 asphalt, 1 sidewalk, 2 plaza, 3 dirt
  objs: WorldObj[];
  blockers: Blocker[];
  lights: Light[];            // street lamps and fires (the art adds lit windows)
  route: [number, number][];  // the autopilot's patrol loop
  start: {x: number; y: number};
  fountain: {x: number; y: number};
  mast: WorldObj;             // radio mast with a blinking beacon
  isRoadX: (x: number) => boolean; isRoadY: (y: number) => boolean;
  /** does a mech at (x, y) hit something? Flying mechs (air) clear low blockers but not buildings. */
  hits: (x: number, y: number, air: boolean) => boolean;
  /** is the point (x, y) inside a building (or off the map)? What stops projectiles. */
  solid: (x: number, y: number) => boolean;
}

export function genWorld(rng: Rng): World {
  const {R, RI} = rng;
  const tile = new Uint8Array(MW * MH);
  const isRoadX = (x: number) => x % 20 >= 9 && x % 20 <= 12, isRoadY = (y: number) => y % 18 >= 8 && y % 18 <= 11;
  const isSideX = (x: number) => x % 20 === 8 || x % 20 === 13, isSideY = (y: number) => y % 18 === 7 || y % 18 === 12;
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
    let t = 3;
    if (isRoadX(x) || isRoadY(y)) t = 0; else if (isSideX(x) || isSideY(y)) t = 1;
    tile[y * MW + x] = t;
  }
  // central plaza block (between road columns 12..29 and road rows 11..26)
  const PX0 = 14, PX1 = 27, PY0 = 13, PY1 = 24;
  for (let y = PY0; y <= PY1; y++) for (let x = PX0; x <= PX1; x++) tile[y * MW + x] = 2;

  const objs: WorldObj[] = [], blockers: Blocker[] = [], lights: Light[] = [];
  const FX = 21 * T, FY = 19 * T;
  // autopilot loop through the plaza and the streets around it (props are kept off this path)
  const route: [number, number][] = [[FX, FY + k(52)], [FX + k(70), FY + k(52)], [29 * T, 19 * T], [30 * T + k(8), 9 * T + k(8)], [44 * T, 9 * T + k(8)], [50 * T + k(8), 16 * T], [50 * T + k(8), 27 * T + k(8)], [36 * T, 28 * T + k(8)], [22 * T, 28 * T + k(8)], [11 * T, 27 * T + k(8)], [10 * T + k(8), 19 * T], [FX - k(70), FY + k(52)]];
  const segD = (px: number, py: number, a: number[], b: number[]) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], q = Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - a[0] - q * dx, py - a[1] - q * dy);
  };
  const nearRoute = (x: number, y: number, r: number) => route.some((p, i) => segD(x, y, p, route[(i + 1) % route.length]) < r);
  const block = (x: number, y: number, w: number, h: number) => blockers.push({x, y, w, h});
  const blockS = (x: number, y: number, w: number, h: number) => blockers.push({x, y, w, h, s: true});

  // buildings per city block
  const spansX: [number, number][] = [], spansY: [number, number][] = [];
  for (let x = 0; x < MW;) { if (!isRoadX(x) && !isSideX(x)) { const s = x; while (x < MW && !isRoadX(x) && !isSideX(x)) x++; spansX.push([s, x - 1]); } else x++; }
  for (let y = 0; y < MH;) { if (!isRoadY(y) && !isSideY(y)) { const s = y; while (y < MH && !isRoadY(y) && !isSideY(y)) y++; spansY.push([s, y - 1]); } else y++; }
  for (const [sx, ex] of spansX) for (const [sy, ey] of spansY) {
    if (sx <= PX1 && ex >= PX0 && sy <= PY1 && ey >= PY0) continue;   // plaza
    let x = sx;
    while (x <= ex - 2) {
      const w = Math.min(ex - x + 1, RI(4, 7)); if (w < 3) break;
      let y = sy;
      while (y <= ey - 2) {
        const d = Math.min(ey - y + 1, RI(3, 5)); if (d < 2) break;
        const r = R();
        if (r < .16) { objs.push({k: 'rubble', x: x * T, y: y * T, w: w * T, h: d * T, by: (y + d) * T}); blockS(x * T + k(4), y * T + k(6), w * T - k(8), d * T - k(8)); }
        else if (r < .24) { /* empty lot with weeds */ }
        else {
          const hgt = Math.min(d * T - k(18), RI(2, 4) * k(15) + (r < .5 ? 0 : k(7)));
          objs.push({k: 'bld', x: x * T, y: y * T, w: w * T, d: d * T, h: hgt, by: (y + d) * T, dmg: R(), sd: R() * 1e5 | 0});
          block(x * T, y * T - k(2), w * T, d * T + k(2));
        }
        y += d;
      }
      x += w;
    }
  }
  // street lamps along sidewalks
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
    if (tile[y * MW + x] !== 1) continue;
    if ((isSideY(y) && x % 6 === 2 && !isRoadX(x) && !isSideX(x)) || (isSideX(x) && y % 6 === 3 && !isRoadY(y) && !isSideY(y))) {
      const on = hash(x, y) < .22;
      objs.push({k: 'lamp', x: x * T + k(8), y: y * T + k(12), by: y * T + k(12), on});
      blockS(x * T + k(6), y * T + k(9), k(4), k(4));
      if (on) lights.push({x: x * T + k(8), y: y * T + k(2), r: k(34), c: [255, 176, 96], f: hash(y, x) < .25 ? 1 : 0, ph: hash(x, x) * 9});
    }
  }
  // wrecked cars on roads
  for (let i = 0; i < 120; i++) {
    const x = RI(0, MW - 3), y = RI(0, MH - 2);
    if (tile[y * MW + x] !== 0 || tile[y * MW + x + 1] !== 0) continue;
    if (Math.abs(x * T - 21 * T) < k(80) && Math.abs(y * T - 19 * T) < k(70)) continue;
    if (nearRoute(x * T + k(13), y * T + k(8), k(30))) continue;
    const vert = isRoadX(x) && !isRoadY(y), w = vert ? k(12) : k(22), h = vert ? k(21) : k(12);
    objs.push({k: 'car', x: x * T + 1, y: y * T, w, h, by: y * T + h, rust: R() < .4, vert});
    blockS(x * T + k(2), y * T + k(4), w - k(2), h - k(5));
  }
  // burning barrels
  for (const [bx, by] of [[34, 6], [6, 30], [47, 37], [22, 48], [58, 16], [63, 44], [78, 8], [86, 30], [74, 58], [42, 66], [12, 62], [92, 68], [106, 22], [112, 50], [100, 84], [58, 82]]) {
    if (nearRoute(bx * T + k(8), by * T + k(12), k(24))) continue;
    objs.push({k: 'fire', x: bx * T + k(8), y: by * T + k(12), by: by * T + k(12)});
    blockS(bx * T + k(4), by * T + k(8), k(8), k(6));
    lights.push({x: bx * T + k(8), y: by * T + k(6), r: k(58), c: [255, 140, 60], f: 2, ph: bx});
  }
  // plaza: dead fountain + broken statue + lamps that still work
  objs.push({k: 'fountain', x: FX, y: FY, by: FY + k(20)}); blockS(FX - k(30), FY - k(14), k(60), k(34));
  for (const [a, b] of [[-56, -38], [56, -38], [-56, 40], [56, 40]]) {
    const A = k(a), B = k(b);
    objs.push({k: 'lamp', x: FX + A, y: FY + B, by: FY + B, on: true}); blockS(FX + A - k(2), FY + B - k(3), k(4), k(4));
    lights.push({x: FX + A, y: FY + B - k(10), r: k(36), c: [255, 184, 110], f: 0, ph: a + b});
  }
  // radio mast on the tallest roof near the plaza
  let tallest: WorldObj | null = null;
  for (const o of objs) if (o.k === 'bld' && Math.hypot(o.x - FX, o.y - FY) < k(520) && (!tallest || o.h! > tallest.h!)) tallest = o;
  const mast: WorldObj = {k: 'tower', x: tallest!.x + tallest!.w! / 2 | 0, y: tallest!.y + k(10), by: tallest!.by + 1};

  // blockers bucketed by tile, each grown by a mech's half-size, so a query looks at one cell instead of every blocker
  const cellStart = new Int32Array(MW * MH + 1), cellOf: number[][] = Array.from({length: MW * MH}, () => []);
  blockers.forEach((b, i) => {
    const x0 = Math.max(0, Math.floor((b.x - k(9)) / T)), x1 = Math.min(MW - 1, Math.floor((b.x + b.w + k(9)) / T));
    const y0 = Math.max(0, Math.floor((b.y - k(2)) / T)), y1 = Math.min(MH - 1, Math.floor((b.y + b.h + k(5)) / T));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) cellOf[y * MW + x].push(i);
  });
  for (let c = 0; c < MW * MH; c++) cellStart[c + 1] = cellStart[c] + cellOf[c].length;
  const cellItems = new Int32Array(cellStart[MW * MH]);
  cellOf.forEach((l, c) => cellItems.set(l, cellStart[c]));
  const cell = (x: number, y: number) => Math.min(MH - 1, Math.max(0, Math.floor(y / T))) * MW + Math.min(MW - 1, Math.max(0, Math.floor(x / T)));

  const hits = (x: number, y: number, air: boolean) => {
    if (x < k(10) || y < k(8) || x > MW * T - k(10) || y > MH * T - k(4)) return true;
    const c = cell(x, y);
    for (let j = cellStart[c], e = cellStart[c + 1]; j < e; j++) {
      const b = blockers[cellItems[j]];
      if (air && b.s) continue;
      if (x + k(9) > b.x && x - k(9) < b.x + b.w && y + k(2) > b.y && y - k(5) < b.y + b.h) return true;
    }
    return false;
  };
  const solid = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= MW * T || y >= MH * T) return true;
    const c = cell(x, y);
    for (let j = cellStart[c], e = cellStart[c + 1]; j < e; j++) {
      const b = blockers[cellItems[j]];
      if (!b.s && x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h) return true;
    }
    return false;
  };
  return {tile, objs, blockers, lights, route, start: {x: FX, y: FY + k(52)}, fountain: {x: FX, y: FY}, mast, isRoadX, isRoadY, hits, solid};
}

