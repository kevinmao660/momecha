// A uniform-grid spatial hash over the map, rebuilt each tick from flat position arrays (a counting sort, no
// allocation once warm). Queries cost what is nearby, not the size of the crowd.
export class SpatialHash {
  readonly cw: number; readonly ch: number;
  private start: Int32Array;
  private items = new Int32Array(0);
  private cellOf = new Int32Array(0);
  /** results of the last query: indices in res[0..count) */
  res = new Int32Array(256);

  constructor(w: number, h: number, readonly cs: number) {
    this.cw = Math.ceil(w / cs); this.ch = Math.ceil(h / cs);
    this.start = new Int32Array(this.cw * this.ch + 1);
  }

  private cell(x: number, y: number) {
    const cx = Math.min(this.cw - 1, Math.max(0, Math.floor(x / this.cs))), cy = Math.min(this.ch - 1, Math.max(0, Math.floor(y / this.cs)));
    return cy * this.cw + cx;
  }

  /** index n points (xs[i], ys[i]) */
  build(xs: Float32Array, ys: Float32Array, n: number) {
    if (this.items.length < n) { this.items = new Int32Array(n * 2); this.cellOf = new Int32Array(n * 2); }
    const st = this.start; st.fill(0);
    for (let i = 0; i < n; i++) { const c = this.cell(xs[i], ys[i]); this.cellOf[i] = c; st[c + 1]++; }
    for (let c = 0; c < this.cw * this.ch; c++) st[c + 1] += st[c];
    // place each item, using start[c] as a cursor, then shift the cursors back
    for (let i = 0; i < n; i++) this.items[st[this.cellOf[i]]++] = i;
    for (let c = this.cw * this.ch; c > 0; c--) st[c] = st[c - 1];
    st[0] = 0;
  }

  /** every indexed point in the cells overlapping the circle (x, y, r); the caller checks exact distance */
  query(x: number, y: number, r: number): number {
    const cs = this.cs;
    const x0 = Math.max(0, Math.floor((x - r) / cs)), x1 = Math.min(this.cw - 1, Math.floor((x + r) / cs));
    const y0 = Math.max(0, Math.floor((y - r) / cs)), y1 = Math.min(this.ch - 1, Math.floor((y + r) / cs));
    let n = 0;
    for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) {
      const c = cy * this.cw + cx;
      for (let j = this.start[c], e = this.start[c + 1]; j < e; j++) {
        if (n >= this.res.length) { const r2 = new Int32Array(this.res.length * 2); r2.set(this.res); this.res = r2; }
        this.res[n++] = this.items[j];
      }
    }
    return n;
  }
}
