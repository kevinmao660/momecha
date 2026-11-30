// The game's renderer: one Three.js WebGL renderer draws everything, in layers, each frame:
//   1. the live mech (only on its animation step) into a render target, which the world then samples as a sprite
//   2. the light map (teal ambient, warm and cold pools in stepped bands) into a render target
//   3. the world: ground, then y-sorted props and the mech, then dust
//   4. the light map multiplied over the world; hot light cores and embers added on top
//   5. screen-space overlay: fog, ash, foreground girders, speed lines
// It only reads the simulation; effects (dust, exhaust, embers...) are cosmetic and live here.
import * as THREE from 'three';
import {MH, MW, SF, SG, T, VH, VW, k} from '../config';
import {hash} from '../rng';
import type {Crowd, CrowdFx} from '../sim/crowd';
import {speed, type MechEvent, type MechState} from '../sim/mech';
import type {World, WorldObj} from '../sim/world';
import type {CityArt} from './art';
import {CrowdRenderer} from './crowd';
import {RectBatch, Sprite, depthZ, hex, pixelCamera, pixelTarget, pixelTexture, type Rgba} from './gl';
import type {HeronAnim} from './heronAnim';

export interface LiveMech {
  W: number; H: number; meta: any; poses: any[]; lerpPose: (a: any, b: any, t: number) => any;
  pose: (yaw: number, A: any, head: string, weapon: string) => void;
  render: (target?: THREE.WebGLRenderTarget | null) => void;
  setPalette: (ramps: string[][] | null) => void;
}
export interface DrawOptions { liveOn: boolean; stepOn: boolean; animFps: number; reduce: boolean }
/** the enemy crowd to draw: a is how far between the last two ticks to show; fx its effect events since last frame */
export interface CrowdView { crowd: Crowd; fx: CrowdFx; a: number }

const AMB = 0x6a9a9c;
const C = {
  shadow: [4, 14, 18, .55] as Rgba, cloud: [10, 30, 36, .16] as Rgba, core: [255, 190, 120, .35] as Rgba, beaconCore: hex('#ff5a4a'),
  beacon: [255, 70, 60, .22] as Rgba, fog: [120, 170, 170, .05] as Rgba, ash: [190, 210, 205, .55] as Rgba, speed: [220, 240, 255, .28] as Rgba,
  border: [3, 10, 12, .35] as Rgba, beam: hex('#071113'), rivet: hex('#0f2327'), cable: hex('#061012'),
  exh: [hex('#e8f6ff'), hex('#7cc4ff'), hex('#3a7f9a')], ember: [hex('#ffb26b'), hex('#a8502a')],
};
const LIVE_SLOTS = 32;   // live frames are kept in a ring so afterimages can show earlier frames without copies

interface Particle { x: number; y: number; vx: number; vy: number; life: number; z?: number }
interface Ghost { x: number; y: number; z: number; d: number; p: number; l: number; slot: number }
interface Placed { o: WorldObj; s: Sprite; x: number; y: number; w: number; h: number; frames: THREE.Texture[] }

export class GameRenderer {
  readonly gl: THREE.WebGLRenderer;
  private world = pixelCamera(VW, VH);
  private screen = pixelCamera(VW, VH);
  private worldScene = new THREE.Scene();
  private lightScene = new THREE.Scene();
  private compScene = new THREE.Scene();
  private addScene = new THREE.Scene();
  private overScene = new THREE.Scene();
  private lightRT = pixelTarget(VW, VH);
  private placed: Placed[] = [];
  private fires: WorldObj[];
  // batches
  private heronFx = new RectBatch('normal');     // the mech's ground shadow and exhaust (y-sorted with it)
  private dustB = new RectBatch('normal');
  private cloudB = new RectBatch('normal');
  private lightB = new RectBatch('add');
  private addB = new RectBatch('add');
  private overB = new RectBatch('normal');
  // the mech
  private mechS = new Sprite(null, 'normal', true);
  private ghostS: Sprite[] = [];
  private sheet: THREE.Texture | null = null;
  private sheetW = 0; private sheetH = 0;
  private slots: THREE.WebGLRenderTarget[] = [];
  private slot = -1;          // ring slot holding the current live frame
  private liveT = 0;
  liveFrames = 0;
  // effects
  private dust: Particle[] = []; private exh: Particle[] = []; private embers: Particle[] = [];
  private ghosts: Ghost[] = [];
  private ash: {x: number; y: number; z: number; s: number}[] = [];
  private fogs: {x: number; y: number; w: number; h: number}[] = [];
  private girders: {x: number; y: number; w: number; t: 'beam' | 'cable'}[] = [];
  private GW = k(3000);
  private shake = 0; private camLX = 0; private camLY = 0;
  camX = 0; camY = 0;
  readonly crowd: CrowdRenderer;
  /** last frame's draw calls and triangles, over every pass */
  stats = {calls: 0, tris: 0};

  constructor(canvas: HTMLCanvasElement, private w: World, art: CityArt) {
    THREE.ColorManagement.enabled = false;
    this.gl = new THREE.WebGLRenderer({canvas, antialias: false, alpha: false, powerPreference: 'high-performance'});
    this.gl.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.gl.setPixelRatio(1); this.gl.setSize(VW, VH, false);
    this.gl.autoClear = false;
    this.gl.info.autoReset = false;
    // ground
    const ground = new Sprite(pixelTexture(art.ground)); ground.place(0, 0, MW * T, MH * T); ground.mesh.renderOrder = -1e9;
    this.worldScene.add(ground.mesh);
    // props, each a sprite sorted by its base y (ties keep world order, as the canvas version did)
    const texOf = new Map<HTMLCanvasElement, THREE.Texture>();
    const tex = (c: HTMLCanvasElement) => { let t = texOf.get(c); if (!t) { t = pixelTexture(c); texOf.set(c, t); } return t; };
    [...w.objs, w.mast].forEach((o, i) => {
      const a = art.sprites.get(o); if (!a) return;
      const s = new Sprite(tex(a[0].img)), x = Math.round(o.x) + a[0].ox, y = Math.round(o.y) + a[0].oy;
      s.place(x, y, a[0].img.width, a[0].img.height, depthZ(o.by)); s.mesh.renderOrder = o.by + i * 1e-7; s.depth(true);
      this.worldScene.add(s.mesh);
      this.placed.push({o, s, x, y, w: a[0].img.width, h: a[0].img.height, frames: a.map(f => tex(f.img))});
    });
    for (const t of texOf.values()) this.gl.initTexture(t);   // upload every texture now, so flying into a new area never hitches
    this.gl.initTexture(ground.mat.uniforms.map.value);
    this.fires = w.objs.filter(o => o.k === 'fire');
    this.lights = art.lights;
    // the mech and its afterimages
    for (let i = 0; i < 40; i++) { const g = new Sprite(null).depth(false); g.mesh.visible = false; this.ghostS.push(g); this.worldScene.add(g.mesh); }
    this.mechS.depth(true);
    this.mechS.mesh.visible = false; this.worldScene.add(this.mechS.mesh, this.heronFx.mesh);
    this.dustB.mesh.renderOrder = 1e9; this.worldScene.add(this.dustB.mesh);
    // light map and compositing
    this.cloudB.mesh.renderOrder = 0; this.lightB.mesh.renderOrder = 1; this.lightScene.add(this.cloudB.mesh, this.lightB.mesh);
    const comp = new Sprite(this.lightRT.texture, 'multiply', true); comp.place(0, 0, VW, VH); this.compScene.add(comp.mesh);
    this.addScene.add(this.addB.mesh);
    this.overScene.add(this.overB.mesh);
    this.crowd = new CrowdRenderer(this.gl, this.worldScene, this.addScene);
    // ambient particles and parallax layers
    for (let i = 0; i < 230; i++) this.ash.push({x: Math.random() * VW * 1.4, y: Math.random() * VH * 1.4, z: .5 + Math.random(), s: Math.random() * 6});
    for (let i = 0; i < 5; i++) this.fogs.push({x: Math.random() * k(900), y: Math.random() * k(700), w: k(160) + Math.random() * k(180), h: k(40) + Math.random() * k(40)});
    { let x = 0; while (x < this.GW) { this.girders.push({x, y: k(-8) + Math.random() * k(14), w: k(30) + Math.random() * k(90), t: Math.random() < .5 ? 'beam' : 'cable'}); x += k(140) + Math.random() * k(260); } }
  }
  private lights: CityArt['lights'];

  setSheet(img: HTMLImageElement) {
    this.sheet = pixelTexture(img); this.sheetW = img.naturalWidth; this.sheetH = img.naturalHeight;
    this.crowd.setSheet(this.sheet, this.sheetW, this.sheetH);
  }

  /** live frames go into a ring of render targets shared with the live mech renderer */
  attachLive() { for (let i = 0; i < LIVE_SLOTS; i++) this.slots.push(pixelTarget(SF, SF)); }

  /**
   * Draw one frame. m: the mech state to show (positions interpolated between ticks); events: what happened in the
   * ticks since the last frame; dt: real frame time; t: seconds since start; now: performance.now().
   */
  draw(m: MechState, anim: HeronAnim, events: MechEvent[], live: LiveMech | null, dt: number, t: number, now: number, o: DrawOptions, cv?: CrowdView) {
    const {reduce} = o, gl = this.gl, spd = speed(m);
    gl.info.reset();
    // ---- effects that react to the simulation ----
    for (const e of events) {
      if (e.type === 'quickBoost') {
        this.shake = .18;
        if (!reduce) for (let j = 0; j < 14; j++) this.dust.push({x: m.x + (Math.random() - .5) * k(20), y: m.y, vx: -e.dx * k(120) + (Math.random() - .5) * k(60), vy: -e.dy * k(120) - Math.random() * k(20), life: .6});
      } else if (e.type === 'bump') this.shake = .12;
      else if (e.type === 'land') {
        if (!reduce) for (let j = 0; j < 12; j++) this.dust.push({x: m.x + (Math.random() - .5) * k(20), y: m.y, vx: (Math.random() - .5) * k(60), vy: -Math.random() * k(12), life: .7});
        this.shake = .1;
      }
    }
    // exhaust, afterimages and street spray
    if (m.boost && !reduce) {
      const ux = m.vx / spd, uy = m.vy / spd, n = spd > k(300) ? 5 : spd > k(150) ? 3 : 2;
      for (let j = 0; j < n; j++) this.exh.push({x: m.x - ux * (k(9) + Math.random() * k(6)) + (Math.random() - .5) * k(5), y: m.y - uy * k(6), z: m.hov + m.z + k(20) + Math.random() * k(8), vx: -ux * (k(40) + spd * .25) + (Math.random() - .5) * k(16), vy: -uy * (k(40) + spd * .25) + (Math.random() - .5) * k(16), life: .5});
      if (m.z < 4 && Math.random() < .8) this.dust.push({x: m.x - ux * k(10) + (Math.random() - .5) * k(14), y: m.y + 1, vx: -ux * k(40) + (Math.random() - .5) * k(30), vy: -uy * k(40) - Math.random() * k(8), life: .55});
    }
    if (!reduce && spd > k(300)) this.ghosts.push({x: m.x, y: m.y, z: m.hov + m.z, d: m.dir, p: anim.pose, l: .22, slot: o.liveOn ? this.slot : -1});
    for (const g of this.ghosts) g.l -= dt;
    while (this.ghosts.length && this.ghosts[0].l <= 0) this.ghosts.shift();
    // camera leads in the direction of travel, so you see where you're heading at speed
    this.camLX += (m.vx * .42 - this.camLX) * Math.min(1, dt * 3); this.camLY += (m.vy * .32 - this.camLY) * Math.min(1, dt * 3);
    this.shake = Math.max(0, this.shake - dt);
    const sh = reduce ? 0 : this.shake > 0 ? Math.round((Math.random() - .5) * k(4) * this.shake / .18) : 0;
    let camX = Math.round(m.x + this.camLX - VW / 2) + sh, camY = Math.round(m.y - k(24) + this.camLY - VH / 2);
    camX = Math.max(0, Math.min(MW * T - VW, camX)); camY = Math.max(0, Math.min(MH * T - VH, camY));
    this.camX = camX; this.camY = camY;
    this.world.moveTo(camX, camY);

    // ---- the live mech: re-posed only on its animation step (stepped) or every frame (smooth) ----
    const useLive = o.liveOn && !!live && !!anim.lp && this.slots.length > 0;
    if (useLive) {
      const step = 1000 / o.animFps;
      if (!o.stepOn || this.slot < 0 || now - this.liveT >= step) {
        this.slot = (this.slot + 1) % LIVE_SLOTS;
        live!.pose((o.stepOn ? Math.round(anim.face / 22.5) * 22.5 : anim.face) + anim.lp.yaw, anim.lp, live!.meta.default.head, live!.meta.default.weapon);
        live!.render(this.slots[this.slot]);
        this.liveT = o.stepOn && this.liveT && now - this.liveT < step * 2 ? this.liveT + step : now;
        this.liveFrames++;
      }
    }

    // ---- world objects: cull to the view, animate fires ----
    const fl = reduce ? 0 : Math.floor(t * 10) % 3;
    for (const p of this.placed) {
      const vis = p.x < camX + VW && p.x + p.w > camX && p.y < camY + VH && p.y + p.h > camY;
      p.s.mesh.visible = vis;
      if (vis && p.frames.length > 1) p.s.map = p.frames[fl];
    }
    // the mech: shadow, exhaust, afterimages, body; sorted with the props by its base y
    const X = Math.round(m.x), Y = Math.round(m.y), base = m.y + 5e-4;
    const alt = Math.round(m.hov + m.z), sw = Math.max(k(6), k(15) - alt * .2) | 0;
    const fx = this.heronFx; fx.clear(); fx.mesh.renderOrder = base; fx.depth(depthZ(base));
    fx.fill(X - sw, Y - 1, sw * 2, k(3), C.shadow); fx.fill(X - sw + k(3), Y - 2, sw * 2 - k(6), k(5), C.shadow);
    for (const e of this.exh) {
      const ex = Math.round(e.x), ey = Math.round(e.y - e.z!), i = e.life > .34 ? 0 : e.life > .18 ? 1 : 2, s2 = [k(3), 2, 1][i];
      fx.fill(ex, ey, s2, s2, C.exh[i]);
    }
    fx.upload();
    const haveArt = useLive || !!this.sheet;
    this.ghostS.forEach((g, i) => {
      const gh = this.ghosts[i]; g.mesh.visible = !!gh && haveArt && (gh.slot >= 0 ? this.slots.length > 0 : !!this.sheet);
      if (!g.mesh.visible) return;
      g.opacity = Math.max(0, gh.l / .22) * .35; g.mesh.renderOrder = base + 1e-5 + i * 1e-6;
      g.place(Math.round(gh.x) - SF / 2, Math.round(gh.y - SG - gh.z), SF, SF, depthZ(gh.y));
      if (gh.slot >= 0) { g.map = this.slots[gh.slot].texture; g.flipV = true; g.frame(0, 0, 1, 1, 1, 1); }
      else { g.map = this.sheet; g.flipV = false; g.frame(gh.p * SF, gh.d * SF, SF, SF, this.sheetW, this.sheetH); }
    });
    this.mechS.mesh.visible = haveArt;
    this.mechS.mesh.renderOrder = base + 2e-4;
    this.mechS.place(X - SF / 2, Y - SG - alt, SF, SF, depthZ(base));
    if (useLive) { this.mechS.map = this.slots[this.slot].texture; this.mechS.flipV = true; this.mechS.frame(0, 0, 1, 1, 1, 1); }
    else if (this.sheet) { this.mechS.map = this.sheet; this.mechS.flipV = false; this.mechS.frame(anim.pose * SF, m.dir * SF, SF, SF, this.sheetW, this.sheetH); }
    // dust puffs
    const db = this.dustB; db.clear();
    for (const d of this.dust) { d.x += d.vx * dt; d.y += d.vy * dt; d.life -= dt; db.fill(Math.round(d.x), Math.round(d.y), 1, 1, [150, 170, 165, Math.max(0, d.life) * .7]); }
    db.upload();
    this.dust = this.dust.filter(d => d.life > 0);
    for (const e of this.exh) { e.x += e.vx * dt; e.y += e.vy * dt; e.z = Math.max(0, e.z! - k(12) * dt); e.life -= dt; }
    this.exh = this.exh.filter(e => e.life > 0);

    // ---- light map: teal ambient with drifting cloud shadows, warm stepped pools, the mech's cold sensor light ----
    const cb = this.cloudB; cb.clear();
    for (let i = 0; i < 6; i++) {
      const wx = ((i * k(420) + t * k(6)) % (MW * T)), wy = (i * k(233) + k(60)) % (MH * T);
      for (const ox of [0, -MW * T, MW * T]) { const sx = Math.round(wx + ox - camX), sy = Math.round(wy - camY); if (sx < -k(160) || sx > VW + k(160) || sy < -k(80) || sy > VH + k(80)) continue; cb.ellipse(sx, sy, k(130), k(48), C.cloud); }
    }
    cb.upload();
    const lb = this.lightB; lb.clear();
    const flick = (L0: CityArt['lights'][number]) => {
      let f = 1;
      if (L0.f === 1) f = (Math.sin(t * 23 + L0.ph) > .6 && Math.sin(t * 3.1 + L0.ph) > .2) ? .25 : 1;
      if (L0.f === 2) f = .82 + .18 * Math.sin(t * 11 + L0.ph) * Math.sin(t * 7.3);
      return reduce ? 1 : f;
    };
    for (const L0 of this.lights) {
      const x = L0.x - camX, y = L0.y - camY; if (x < -k(80) || y < -k(80) || x > VW + k(80) || y > VH + k(80)) continue;
      const f = flick(L0), [r, g, b] = L0.c;
      for (let s = 0; s < 3; s++) { const rad = Math.round(L0.r * (1 - s * .3)); lb.ellipse(Math.round(x), Math.round(y + k(4)), rad, Math.round(rad * .62), [r, g, b, .2 * f]); }
    }
    { const x = m.x - camX, y = m.y - camY - k(4), b = m.boost ? 1.6 : 1; for (let s = 0; s < 3; s++) lb.ellipse(x, y, (k(46) - s * k(13)) * b, (k(26) - s * k(8)) * b, [110, 190, 255, .15 * b]); }
    const bOn = (t % 2.2) < .25 && !reduce || reduce, MX = this.w.mast.x, MY = this.w.mast.y;
    if (bOn) lb.ellipse(MX - camX, MY - camY - k(30), k(26), k(26), C.beacon);

    // ---- additive: hot light cores, the beacon, embers rising from fires ----
    const ab = this.addB; ab.clear();
    for (const L0 of this.lights) { const x = Math.round(L0.x - camX), y = Math.round(L0.y - camY); if (x < -10 || y < -10 || x > VW + 10 || y > VH + 10) continue; ab.fill(x - 1, y - 1, 3, 2, C.core); }
    if (bOn) ab.fill(MX - camX - 1, MY - camY - k(30) - 1, 3, 3, C.beaconCore);
    if (!reduce && Math.random() < .6 && this.fires.length) {
      const f = this.fires[Math.random() * Math.min(6, this.fires.length) | 0];
      this.embers.push({x: f.x + (Math.random() - .5) * k(4), y: f.y - k(8), vy: -k(12) - Math.random() * k(14), vx: (Math.random() - .5) * k(6), life: 1.2 + Math.random()});
    }
    for (const e of this.embers) {
      e.x += e.vx * dt + Math.sin(t * 3 + e.y) * .1; e.y += e.vy * dt; e.life -= dt;
      const x = Math.round(e.x - camX), y = Math.round(e.y - camY);
      if (x >= 0 && y >= 0 && x < VW && y < VH) ab.fill(x, y, 1, 1, e.life > .6 ? C.ember[0] : C.ember[1]);
    }
    this.embers = this.embers.filter(e => e.life > 0);
    // the enemy crowd: its sprites (baking new builds as they appear), shots, sparks and their lights
    if (cv) this.crowd.draw(cv.crowd, cv.fx, cv.a, camX, camY, t, dt, live, useLive, lb, ab);
    lb.upload();
    ab.upload();

    // ---- overlay: fog band (parallax 0.6), ash (by depth), foreground girders and cables (1.35), speed lines ----
    const ob = this.overB; ob.clear();
    for (const f of this.fogs) {
      const x = Math.round(((f.x + t * k(4) - camX * .6) % k(1100) + k(1100)) % k(1100) - k(250)), y = Math.round(((f.y - camY * .6) % k(800) + k(800)) % k(800) - k(120));
      ob.fill(x, y, f.w, f.h, C.fog); ob.fill(x + k(12), y - k(6), f.w - k(24), f.h + k(12), C.fog);
    }
    for (const a of this.ash) {
      if (!reduce) { a.y += dt * (k(5) + a.z * k(4)); a.x += dt * (k(3) + Math.sin(t + a.s) * k(3)); }
      const x = Math.round(((a.x - camX * a.z) % (VW + 20) + VW + 20) % (VW + 20) - 10), y = Math.round(((a.y - camY * a.z) % (VH + 20) + VH + 20) % (VH + 20) - 10);
      ob.fill(x, y, 1, 1, C.ash);
    }
    const GW = this.GW;
    for (const gd of this.girders) {
      const x = Math.round(gd.x - camX * 1.35 % GW), xx = ((x % GW) + GW) % GW - k(200);
      if (xx > VW + 20 || xx + gd.w < -20) continue;
      if (gd.t === 'beam') { ob.fill(xx, gd.y, gd.w, k(7), C.beam); for (let i = k(4); i < gd.w; i += k(8)) ob.fill(xx + i, gd.y + k(2), k(3), k(3), C.rivet); }
      else for (let i = 0; i < gd.w; i++) ob.fill(xx + i, gd.y + k(4) + Math.round(Math.sin(i / gd.w * Math.PI) * k(10)), 1, 1, C.cable);
    }
    if (!reduce && spd > k(260)) {
      const ux = m.vx / spd, uy = m.vy / spd, n = Math.min(22, (spd - k(260)) / k(12) | 0);
      for (let i = 0; i < n; i++) {
        const r1 = hash(i, (t * 20 | 0)), r2 = hash((t * 20 | 0), i + 7), px0 = r1 * VW, py0 = r2 * VH, ln = k(14) + r1 * k(30);
        if (Math.hypot(px0 - VW / 2, py0 - VH / 2) < k(150)) continue;
        for (let j = 0; j < ln; j++) ob.fill(Math.round(px0 - ux * j), Math.round(py0 - uy * j), 1, 1, C.speed);
      }
    }
    ob.fill(0, 0, VW, 2, C.border); ob.fill(0, VH - 2, VW, 2, C.border);
    ob.upload();

    // ---- render the layers ----
    gl.setRenderTarget(this.lightRT); gl.setClearColor(AMB, 1); gl.clear(); gl.render(this.lightScene, this.screen.cam);
    gl.setRenderTarget(null); gl.setClearColor(0x061114, 1); gl.clear();
    gl.render(this.worldScene, this.world.cam);
    gl.render(this.compScene, this.screen.cam);
    gl.render(this.addScene, this.screen.cam);
    gl.render(this.overScene, this.screen.cam);
    this.stats.calls = gl.info.render.calls; this.stats.tris = gl.info.render.triangles;
  }
}

