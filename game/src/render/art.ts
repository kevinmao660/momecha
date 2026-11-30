// Procedural pixel art for the city, drawn once at load on 2D canvases and uploaded as textures: the ground, the
// buildings and rubble, and the props. Continues the world's random stream (after genWorld) so a seed always gives
// the same city. Nothing here runs per frame.
import {K, MH, MW, T, k} from '../config';
import {hash, type Rng} from '../rng';
import type {Light, World, WorldObj} from '../sim/world';

export const P = {
  out: '#081316', asp: ['#1f2b2e', '#253336', '#2c3b3e', '#34464a'], side: ['#3d4d4d', '#475958', '#55686a', '#677a79'],
  plaza: ['#4a5654', '#556260', '#62706d', '#73817c'], dirt: ['#2a3330', '#33403a', '#3e4b42'], weed: ['#3f5a43', '#527250', '#6a8a5e'],
  roof: ['#3e4c4d', '#4b5b5b', '#5b6c6a', '#71817c'], wall: ['#24363a', '#2c4044', '#354b4e', '#41585a'],
  win: '#0b1a1f', glass: '#1d3c44', lit: ['#ffb26b', '#ffd59a'], rust: ['#5a2f22', '#7d412a', '#a3583a'], line: '#8a8f6e',
  rub: ['#2e3a3a', '#3c4a49', '#4e5d5b', '#63726e'], car: ['#2a3235', '#3a4448', '#5a3b2c', '#7a4c33'],
};

export function mk(w: number, h: number) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
const ctx2d = (c: HTMLCanvasElement) => c.getContext('2d', {willReadFrequently: true})!;

/** a sprite drawn on its own canvas; (ox, oy) is where the canvas's top-left sits relative to the object's position */
export interface ArtSprite { img: HTMLCanvasElement; ox: number; oy: number }

export interface CityArt {
  ground: HTMLCanvasElement;
  sprites: Map<WorldObj, ArtSprite[]>;   // per object; fires have 3 flame frames
  lights: Light[];                       // the world's lights plus lit windows
}

export function buildCityArt(world: World, rng: Rng, reduce: boolean): CityArt {
  const {R, RI} = rng;
  const {tile, objs, isRoadX, isRoadY} = world;
  // ---------- ground ----------
  const G = mk(MW * T, MH * T), g = ctx2d(G);
  const px = (c: string, x: number, y: number, w = 1, h = 1) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
  for (let ty = 0; ty < MH; ty++) for (let tx = 0; tx < MW; tx++) {
    const t = tile[ty * MW + tx], X = tx * T, Y = ty * T;
    const base = t === 0 ? P.asp : t === 1 ? P.side : t === 2 ? P.plaza : P.dirt;
    px(base[1], X, Y, T, T);
    for (let i = 0; i < 26; i++) { const h = hash(tx * 31 + i, ty * 17 + i * 3); px(base[h < .5 ? 0 : 2], X + (h * 977 | 0) % T, Y + (h * 7919 | 0) % T); }
    if (t === 1) { px(base[0], X, Y + T - 1, T, 1); px(base[0], X + T - 1, Y, 1, T); px(base[2], X, Y, T, 1); }
    if (t === 2) { if ((tx + ty) % 2 === 0) px(base[2], X + 1, Y + 1, T - 2, T - 2); px(base[0], X, Y, T, 1); px(base[0], X, Y, 1, T); }
    if (t === 3) { for (let i = 0; i < 9; i++) { const h = hash(tx * 7 + i, ty * 13); if (h < .5) { const c = P.weed[(h * 6 | 0) % 3]; px(c, X + (h * 311 | 0) % (T - 1), Y + (h * 733 | 0) % (T - 2), 1, k(2)); } } }
    if (t === 0) {   // faded lane marks
      if (isRoadY(ty) && ty % 18 === 9 && !isRoadX(tx) && tx % 2 === 0) px(P.line, X + k(2), Y + T - 1, k(9), 1);
      if (isRoadX(tx) && tx % 20 === 10 && !isRoadY(ty) && ty % 2 === 0) px(P.line, X + T - 1, Y + k(2), 1, k(9));
    }
  }
  // cracks
  for (let i = 0; i < 1286; i++) { let x = RI(0, MW * T), y = RI(0, MH * T); const dx = R() < .5 ? 1 : -1; for (let j = 0; j < RI(k(6), k(22)); j++) { px('#121c1e', x, y); x += R() < .6 ? dx : 0; y += R() < .6 ? 1 : 0; } }
  // puddles on roads
  for (let i = 0; i < 105; i++) {
    const tx = RI(0, MW - 2), ty = RI(0, MH - 1); if (tile[ty * MW + tx] !== 0) continue;
    const X = tx * T + RI(0, k(8)), Y = ty * T + RI(k(2), k(10)), w = RI(k(8), k(18)), ph = k(3);
    px('#173439', X + 2, Y, w - 4, 1); px('#173439', X, Y + 1, w, ph); px('#173439', X + 2, Y + 1 + ph, w - 4, 1); px('#2c5a60', X + 3, Y + 1, RI(k(2), k(5)), 1);
  }
  // weeds at curb edges and in plaza seams
  for (let i = 0; i < 4538; i++) {
    const x = RI(0, MW * T - 1), y = RI(0, MH * T - 1), t = tile[(y / T | 0) * MW + (x / T | 0)];
    if (t === 0 && R() < .9) continue;
    const c = P.weed[RI(0, 2)]; px(c, x, y, 1, RI(1, k(3))); if (R() < .4) px(c, x + 1, y + 1);
  }

  // ---------- building and rubble sprites ----------
  function outline(cn: HTMLCanvasElement) {
    const c = ctx2d(cn), W = cn.width, H = cn.height, d = c.getImageData(0, 0, W, H), a = d.data, o = new Uint8ClampedArray(a);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4; if (a[i + 3]) continue;
      if ((x > 0 && a[i - 4 + 3]) || (x < W - 1 && a[i + 4 + 3]) || (y > 0 && a[i - W * 4 + 3]) || (y < H - 1 && a[i + W * 4 + 3])) { o[i] = 8; o[i + 1] = 19; o[i + 2] = 22; o[i + 3] = 255; }
    }
    d.data.set(o); c.putImageData(d, 0, 0);
  }
  const winLights: {x: number; y: number}[] = [];
  function bldSprite(b: WorldObj) {
    const W = b.w!, D = b.d! - b.h!, H = b.h!, cn = mk(W + 2, D + H + 2), c = ctx2d(cn);
    let s = b.sd!; const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    const f = (col: string, x: number, y: number, w = 1, h = 1) => { c.fillStyle = col; c.fillRect(x + 1, y + 1, w, h); };
    // jagged damage profile along the top
    const prof: number[] = []; let cut = 0;
    for (let x = 0; x < W; x++) { if (b.dmg! > .55 && r() < .12) cut = Math.min(H - k(10), cut + RI(k(3), k(10))); else if (r() < .25) cut = Math.max(0, cut - RI(1, k(4))); prof.push(b.dmg! > .55 ? cut : 0); }
    // roof (top-down plane)
    for (let x = 0; x < W; x++) { const top = prof[x]; f(P.roof[1], x, top, 1, D); }
    f(P.roof[3], 0, 0, W, 1);
    for (let x = 0; x < W; x++) f(P.roof[2], x, prof[x], 1, 2);
    for (let i = 0; i < W * D / 30; i++) f(P.roof[r() < .5 ? 0 : 2], r() * W | 0, (r() * (D - 2) | 0) + 2);
    // parapet rim
    for (let x = 0; x < W; x++) { f(P.roof[3], x, prof[x]); f(P.roof[0], x, prof[x] + D - 1); }
    f(P.roof[3], 0, 0, 1, D); f(P.roof[0], W - 1, 0, 1, D);
    // roof details: vents / water tank / hole
    const nd = 1 + (r() * 3 | 0);
    for (let i = 0; i < nd; i++) { const vx = k(2) + (r() * (W - k(12)) | 0), vy = k(3) + (r() * (D - k(12)) | 0), vw = k(8), vh = k(7); f(P.out, vx, vy, vw, vh); f(P.roof[0], vx + 1, vy + 1, vw - 2, vh - 2); f(P.roof[2], vx + 1, vy + 1, vw - 2, 1); f(P.roof[1], vx + 2, vy + 3, vw - 4, 1); }
    if (b.dmg! > .4) { const hx = k(3) + (r() * (W - k(16)) | 0), hy = k(3) + (r() * (D - k(10)) | 0), hw = k(6) + (r() * k(8) | 0), hh = k(4) + (r() * k(5) | 0); f('#0a1517', hx, hy, hw, hh); f('#16292d', hx + 1, hy + hh - 2, hw - 2, 2); for (let i = 0; i < 7; i++) f(P.rust[1], hx + (r() * hw | 0), hy - 1, 1, 2); }
    // front wall
    f(P.wall[1], 0, D, W, H);
    f(P.wall[3], 0, D, W, 1); f(P.wall[0], 0, D + H - 2, W, 2);
    // floors + windows (a storey is k(15) px)
    const ww = k(6), wh = k(9);
    for (let fy = D + k(4); fy < D + H - k(14); fy += k(15)) {
      f(P.wall[0], 0, fy + k(11), W, 1);
      for (let wx = k(3); wx < W - k(7); wx += k(10)) {
        const q = r();
        if (q < .05) { f(P.lit[0], wx, fy, ww, wh); f(P.lit[1], wx + 1, fy + 1, 2, k(4)); winLights.push({x: b.x + wx + k(3), y: b.y + fy + k(4)}); }
        else { f(P.out, wx, fy, ww, wh); f(q < .6 ? P.win : P.glass, wx + 1, fy + 1, ww - 2, wh - 2); if (q > .6) f('#2e5a62', wx + 1, fy + 1, 1, k(3)); f(P.out, wx + 1, fy + (wh >> 1), ww - 2, 1); f(P.wall[2], wx, fy + wh, ww, 1); }
      }
    }
    // ground floor: shop opening + door
    const gy = D + H - k(14); const dw = Math.min(W - k(6), k(14) + (r() * k(10) | 0)), dx = k(3) + (r() * (W - dw - k(6)) | 0), dh = k(12);
    f(P.out, dx, gy, dw, dh); f('#0c1a1d', dx + 1, gy + 1, dw - 2, dh - 1); f(P.rust[1], dx, gy - 1, dw, 1);
    for (let i = 0; i < dw; i += 3) f('#16292c', dx + 1 + i, gy + 1, 1, dh - 1);
    // stains / rust streaks
    for (let i = 0; i < W / 6; i++) { const x = r() * W | 0, y = D + (r() * H * .6 | 0); f(r() < .5 ? P.wall[0] : P.rust[0], x, y, 1, k(4) + (r() * k(8) | 0)); }
    // damage: knock the wall top out under the jagged profile and expose rebar
    for (let x = 0; x < W; x++) { if (prof[x] > 0) { c.clearRect(x + 1, 1, 1, prof[x]); f(P.roof[0], x, prof[x], 1, 1); if (r() < .2) f(P.rust[2], x, prof[x] - 2, 1, 2); } }
    outline(cn); return cn;
  }
  function rubbleSprite(o: WorldObj) {
    const W = o.w!, H = o.h!, cn = mk(W + 2, H + k(10)), c = ctx2d(cn);
    let s = (o.x * 13 + o.y * 7) | 1; const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    const f = (col: string, x: number, y: number, w = 1, h = 1) => { c.fillStyle = col; c.fillRect(x + 1, y + 1, w, h); };
    for (let i = 0; i < W * H / (22 * K * K); i++) {
      const cx0 = r() * W, cy0 = k(6) + r() * (H - 2), rw = k(3) + r() * k(9), rh = k(2) + r() * k(6), sh = r() * 2 | 0;
      for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) { const dx = (x - rw / 2) / (rw / 2), dy = (y - rh / 2) / (rh / 2); if (dx * dx + dy * dy < 1) { const yy = cy0 - rh + y; f(y < 1 ? P.rub[3] : y < rh * .5 ? P.rub[2 - sh] : P.rub[0], cx0 + x | 0, yy | 0); } }
    }
    for (let i = 0; i < W / k(5); i++) { const x = r() * W | 0, y = k(4) + r() * (H - k(6)) | 0; f(P.rust[2], x, y, 1, k(3) + (r() * k(4) | 0)); f(P.rust[0], x + 1, y + 2, 1, 2); }
    outline(cn); return cn;
  }

  const sprites = new Map<WorldObj, ArtSprite[]>();
  for (const o of objs) {
    if (o.k === 'bld') sprites.set(o, [{img: bldSprite(o), ox: -1, oy: -1}]);
    else if (o.k === 'rubble') sprites.set(o, [{img: rubbleSprite(o), ox: -1, oy: -k(6)}]);
  }
  // props: drawn once into small canvases (shared between identical props)
  const cache = new Map<string, ArtSprite>();
  const prop = (key: string, ox: number, oy: number, w: number, h: number, draw: (c: CanvasRenderingContext2D, X: number, Y: number) => void) => {
    let s = cache.get(key);
    if (!s) { const img = mk(w, h), c = ctx2d(img); draw(c, -ox, -oy); s = {img, ox, oy}; cache.set(key, s); }
    return s;
  };
  for (const o of [...objs, world.mast]) {
    if (o.k === 'lamp') sprites.set(o, [prop('lamp' + o.on, -k(4), -k(32), k(14), k(36), (c, X, Y) => drawLamp(c, X, Y, !!o.on))]);
    else if (o.k === 'car') sprites.set(o, [prop(`car${o.w}x${o.h}${o.rust}${o.vert}`, -k(4), -k(4), o.w! + k(8), o.h! + k(10), (c, X, Y) => drawCar(c, X, Y, o))]);
    else if (o.k === 'fire') sprites.set(o, [0, 1, 2].map(fl => prop('fire' + (reduce ? 0 : fl), -k(6), -k(14), k(12), k(16), (c, X, Y) => drawFire(c, X, Y, reduce ? 0 : fl))));
    else if (o.k === 'fountain') sprites.set(o, [prop('fountain', -k(34), -k(28), k(68), k(48), drawFountain)]);
    else if (o.k === 'tower') sprites.set(o, [prop('tower', -k(6), -k(36), k(12), k(38), drawTower)]);
  }

  // shadows cast to the lower right onto the ground (key light from upper left)
  g.fillStyle = 'rgba(4,16,20,.3)';
  for (const o of objs) {
    if (o.k !== 'bld') continue;
    const x = o.x + o.w!, y0 = o.y + o.d!, s = Math.min(k(30), o.h! * .45);
    g.beginPath(); g.moveTo(x, o.y + k(4)); g.lineTo(x + s, o.y + k(4) + s * .5); g.lineTo(x + s, y0 + k(4)); g.lineTo(x, y0); g.closePath(); g.fill();
    g.fillRect(o.x + k(2), y0, o.w!, k(3));
  }
  const lights = [...world.lights];
  for (const w of winLights) lights.push({x: w.x, y: w.y + k(10), r: k(22), c: [255, 170, 90], f: hash(w.x, w.y) < .3 ? 1 : 0, ph: w.x});
  return {ground: G, sprites, lights};
}

// ---------- props (each draws at (X, Y), the object's position) ----------
function fill(c: CanvasRenderingContext2D, col: string, x: number, y: number, w: number, h: number) { c.fillStyle = col; c.fillRect(x, y, w, h); }

function drawLamp(c: CanvasRenderingContext2D, X: number, Y: number, on: boolean) {
  const LH = k(28);
  fill(c, 'rgba(4,14,18,.5)', X - k(2), Y, k(6), k(2)); fill(c, P.out, X - 1, Y - LH + 2, 3, LH - 1); fill(c, '#4a5a5a', X, Y - LH + 3, 1, LH - 3);
  fill(c, P.out, X - 1, Y - LH, k(8), 3); fill(c, '#5b6c6a', X, Y - LH + 1, k(8) - 2, 1); fill(c, on ? '#ffd59a' : '#24363a', X + k(3), Y - LH + 2, k(3), 1);
}
function drawCar(c: CanvasRenderingContext2D, X: number, Y: number, o: WorldObj) {
  const w = o.w!, h = o.h!;
  fill(c, 'rgba(4,14,18,.5)', X + k(2), Y + h - k(3), w, k(4)); fill(c, P.out, X - 1, Y + k(2), w + 2, h - k(2) + 1);
  fill(c, o.rust ? P.car[2] : P.car[1], X, Y + k(3), w, h - k(3)); fill(c, o.rust ? P.car[3] : '#4c585c', X, Y + k(3), w, k(2));
  if (o.vert) { fill(c, '#0b1a1f', X + k(2), Y + k(6), w - k(4), k(4)); fill(c, '#0b1a1f', X + k(2), Y + h - k(7), w - k(4), k(3)); }
  else { fill(c, '#0b1a1f', X + k(5), Y + k(5), k(5), h - k(8)); fill(c, '#0b1a1f', X + w - k(9), Y + k(5), k(4), h - k(8)); }
  if (o.vert) { fill(c, '#14100d', X - 1, Y + k(5), 1, k(4)); fill(c, '#14100d', X + w, Y + h - k(8), 1, k(4)); }
  else { fill(c, '#14100d', X + k(3), Y + h - 1, k(4), 1); fill(c, '#14100d', X + w - k(7), Y + h - 1, k(4), 1); }
}
function drawFire(c: CanvasRenderingContext2D, X: number, Y: number, fl: number) {
  fill(c, P.out, X - k(4), Y - k(9), k(9), k(10)); fill(c, P.rust[1], X - k(3), Y - k(8), k(7), k(8)); fill(c, P.rust[0], X - k(3), Y - k(5), k(7), 1); fill(c, P.rust[0], X - k(3), Y - k(2), k(7), 1);
  fill(c, '#ff8a3c', X - k(2), Y - k(11) - fl, k(5), k(3) + fl); fill(c, '#ffd59a', X - 1, Y - k(10) - fl, 2, 2);
}
function drawFountain(c: CanvasRenderingContext2D, x: number, y: number) {
  fill(c, P.out, x - k(30), y - k(10), k(60), k(26)); fill(c, P.plaza[3], x - k(29), y - k(9), k(58), k(4)); fill(c, P.plaza[1], x - k(29), y - k(5), k(58), k(20));
  fill(c, '#10262a', x - k(25), y - k(5), k(50), k(12)); fill(c, '#183338', x - k(24), y + k(3), k(20), 2);
  // broken plinth with toppled fragments (original)
  fill(c, P.out, x - k(8), y - k(16), k(16), k(13)); fill(c, P.plaza[2], x - k(7), y - k(15), k(14), k(11)); fill(c, P.plaza[3], x - k(7), y - k(15), k(14), 2);
  fill(c, P.out, x - k(5), y - k(22), k(7), k(7)); fill(c, P.rub[2], x - k(4), y - k(21), k(5), k(6)); fill(c, P.rust[2], x - 1, y - k(24), 1, k(3)); fill(c, P.rust[2], x - k(3), y - k(23), 1, k(2));
  fill(c, P.out, x + k(8), y + k(4), k(16), k(7)); fill(c, P.rub[2], x + k(9), y + k(5), k(14), k(5)); fill(c, P.rub[3], x + k(9), y + k(5), k(14), 1);
  fill(c, P.out, x - k(22), y + 1, k(9), k(6)); fill(c, P.rub[1], x - k(21), y + 2, k(7), k(4));
}
function drawTower(c: CanvasRenderingContext2D, x: number, y: number) {
  const TH = k(28), TW = k(6); c.fillStyle = P.out;
  for (let i = 0; i < TH; i++) {
    const w = Math.round(TW - i * .15 * TW / 6);
    c.fillRect(x - w / 2 - 1, y - i, 1, 1); c.fillRect(x + w / 2, y - i, 1, 1);
    if (i % k(6) === 0) c.fillRect(x - w / 2, y - i, w, 1);
    if (i % k(6) === k(3)) c.fillRect(x - 1, y - i, 2, 1);
  }
  c.fillRect(x - 1, y - k(32), 3, k(4));
}
