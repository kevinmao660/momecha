// A flow field toward one target (the player), shared by every enemy: one Dijkstra over the tile grid instead of a
// path per enemy. A tile is open when a mech standing at its centre hits nothing, using the same test as movement,
// so ground mechs route around rubble lots and wrecks while flyers (air) only avoid buildings.
import {MH, MW, T} from '../config';
import type {World} from './world';

const N = MW * MH;
// 8 neighbours: dx, dy, cost (diagonals only when both sides are open, so paths don't cut building corners)
const NB = [[1, 0, 10], [-1, 0, 10], [0, 1, 10], [0, -1, 10], [1, 1, 14], [1, -1, 14], [-1, 1, 14], [-1, -1, 14]];

export class FlowField {
  readonly open = new Uint8Array(N);
  readonly cost = new Float32Array(N).fill(Infinity);
  private cell = -1;
  // binary heap of (cost, cell) with lazy deletion
  private hc = new Float32Array(N * 4); private hi = new Int32Array(N * 4); private hn = 0;

  constructor(world: World, readonly air: boolean) {
    for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) this.open[y * MW + x] = world.hits(x * T + T / 2, y * T + T / 2, air) ? 0 : 1;
  }

  static cellAt(x: number, y: number) {
    return Math.min(MH - 1, Math.max(0, Math.floor(y / T))) * MW + Math.min(MW - 1, Math.max(0, Math.floor(x / T)));
  }

  private push(c: number, v: number) {
    let i = this.hn++;
    if (i >= this.hc.length) { const a = new Float32Array(this.hc.length * 2), b = new Int32Array(this.hc.length * 2); a.set(this.hc); b.set(this.hi); this.hc = a; this.hi = b; }
    while (i > 0) { const p = (i - 1) >> 1; if (this.hc[p] <= v) break; this.hc[i] = this.hc[p]; this.hi[i] = this.hi[p]; i = p; }
    this.hc[i] = v; this.hi[i] = c;
  }
  private pop(): number {
    const top = this.hi[0], n = --this.hn, v = this.hc[n], c = this.hi[n];
    let i = 0;
    for (;;) {
      let l = i * 2 + 1; if (l >= n) break;
      if (l + 1 < n && this.hc[l + 1] < this.hc[l]) l++;
      if (this.hc[l] >= v) break;
      this.hc[i] = this.hc[l]; this.hi[i] = this.hi[l]; i = l;
    }
    this.hc[i] = v; this.hi[i] = c;
    return top;
  }

  /** point the field at (x, y); returns false (no work) if the target is still in the same tile */
  update(x: number, y: number): boolean {
    const t = FlowField.cellAt(x, y);
    if (t === this.cell) return false;
    this.cell = t;
    const cost = this.cost, open = this.open;
    cost.fill(Infinity); this.hn = 0;
    cost[t] = 0; this.push(t, 0);           // the target's own tile counts even if it isn't open (a flyer over rubble)
    while (this.hn > 0) {
      const c = this.pop(), cc = cost[c], cx = c % MW, cy = (c / MW) | 0;
      for (const [dx, dy, w] of NB) {
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= MW || ny >= MH) continue;
        const n = ny * MW + nx;
        if (!open[n]) continue;
        if (dx && dy && (!open[cy * MW + nx] || !open[ny * MW + cx])) continue;
        const v = cc + w;
        if (v < cost[n]) { cost[n] = v; this.push(n, v); }
      }
    }
    return true;
  }

  /** unit direction to follow from (x, y), written to out; (0, 0) if there's no path */
  dir(x: number, y: number, out: {x: number; y: number}) {
    const c = FlowField.cellAt(x, y), cx = c % MW, cy = (c / MW) | 0;
    let best = this.cost[c], bx = 0, by = 0;
    for (const [dx, dy] of NB) {
      const nx = cx + dx, ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= MW || ny >= MH) continue;
      const v = this.cost[ny * MW + nx];
      if (v < best) { best = v; bx = dx; by = dy; }
    }
    if (!bx && !by) { out.x = 0; out.y = 0; return; }
    // head for the centre of the next tile, so mechs keep to the middle of streets
    const tx = (cx + bx) * T + T / 2 - x, ty = (cy + by) * T + T / 2 - y, l = Math.hypot(tx, ty) || 1;
    out.x = tx / l; out.y = ty / l;
  }
}
