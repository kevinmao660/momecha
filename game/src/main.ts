// momecha: boots the simulation, the renderer and the HUD, and runs the loop. The simulation advances in fixed
// ticks; each display frame draws the latest state, interpolated between the last two ticks.
import {K, SIM_HZ, T, VERSION, VH, VW, k} from './config';
import {PlayerInput} from './client/input';
import {buildCityArt} from './render/art';
import {GameRenderer, type LiveMech} from './render/game';
import {HeronAnim} from './render/heronAnim';
import {CrowdFx} from './sim/crowd';
import {isAir, speed, type MechEvent, type MechState} from './sim/mech';
import {DT, Sim} from './sim/sim';
// the live 3D mech renderer and rig are shared with the pose editor (plain JS modules)
import {createLiveMech} from './mech/live3d.js';
import {blendMove} from './mech/rig.js';

const $ = (id: string) => document.getElementById(id)!;
const qs = new URLSearchParams(location.search);
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
// live 3D is the default; the sprite sheet shows while it loads, or with L / ?live=0
let liveOn = qs.get('live') !== '0';
// stepped animation (the pixel-art look): the live mech re-poses at animFps and faces 16 directions, like drawn
// frames; movement, camera, effects and lighting stay at full frame rate. P toggles, [ and ] change the rate.
const FPS_STEPS = [6, 8, 10, 12, 15, 20, 24, 30, 60];
let stepOn = qs.get('step') !== '0', animFps = FPS_STEPS.includes(+qs.get('afps')!) ? +qs.get('afps')! : 60;
const showVer = () => { $('ver').textContent = 'v' + VERSION + (liveOn ? ' · live 3D' + (stepOn ? ` · stepped ${animFps} fps` : ' · smooth') : ' · sprites'); };
showVer();

const sim = new Sim(7031);

// stress scene (?stress, ?stress=400&builds=8&fire=1): a crowd of AI enemy mechs and their shots, with a frame-time
// readout, to measure how many enemies and distinct builds fit. - / = change the crowd, B the builds, F the fire rate.
const COUNTS = [0, 25, 50, 100, 200, 400, 800, 1600], BUILD_STEPS = [1, 2, 4, 8, 16, 24], FIRE_STEPS = [0, .5, 1, 2, 4];
const stressOn = qs.has('stress');
const stress = {count: +(qs.get('stress') || 200) || 0, builds: +(qs.get('builds') || 8) || 1, fire: qs.has('fire') ? +qs.get('fire')! : 1};
// the next step up or down a list from v (v need not be in it); cycle: wrap around past the top
const up = (list: number[], v: number) => list.find(x => x > v) ?? list[list.length - 1];
const down = (list: number[], v: number) => [...list].reverse().find(x => x < v) ?? list[0];
const cycle = (list: number[], v: number) => list.find(x => x > v) ?? list[0];
if (stressOn) sim.stress(stress);
const art = buildCityArt(sim.world, sim.rng, reduce);
const canvas = $('c') as HTMLCanvasElement;
let gfx: GameRenderer;
try { gfx = new GameRenderer(canvas, sim.world, art); }
catch (e) { $('hint').textContent = 'This game needs WebGL 2, which this browser does not provide.'; throw e; }

const sheet = new Image();
sheet.onload = () => gfx.setSheet(sheet);
sheet.src = 'heron.png?v=' + VERSION;   // versioned so a new sheet is never served from cache

let live: (LiveMech & {blendMove: typeof blendMove}) | null = null;
createLiveMech({renderer: gfx.gl, timing: false})
  .then(m => { gfx.attachLive(); live = Object.assign(m, {blendMove}); })
  .catch((e: unknown) => console.warn('live 3D unavailable:', e));

// ---- controls ----
const hint = $('hint');
setTimeout(() => hint.classList.add('off'), 9000);
const input = new PlayerInput(canvas, (fx, fy) => ({x: gfx.camX + fx * VW, y: gfx.camY + fy * VH}), key => {
  if (key === 'l') { liveOn = !liveOn; showVer(); return true; }
  if (key === 'p') { stepOn = !stepOn; showVer(); return true; }
  if (key === '[' || key === ']') { const i = FPS_STEPS.indexOf(animFps) + (key === ']' ? 1 : -1); animFps = FPS_STEPS[Math.max(0, Math.min(FPS_STEPS.length - 1, i))]; showVer(); return true; }
  if (stressOn) {
    if (key === '-' || key === '_') stress.count = down(COUNTS, stress.count);
    else if (key === '=' || key === '+') stress.count = up(COUNTS, stress.count);
    else if (key === 'b') stress.builds = cycle(BUILD_STEPS, stress.builds);
    else if (key === 'f') stress.fire = cycle(FIRE_STEPS, stress.fire);
    else return false;
    sim.stress(stress); return true;
  }
  return false;
});
input.onActivity = () => { hint.classList.add('off'); sim.autopilot.reset(); };

// ---- loop ----
const anim = new HeronAnim();
const events: MechEvent[] = [];
const crowdFx = new CrowdFx();
let prev: MechState = {...sim.player};
let acc = 0, last = performance.now();
const t0 = last;
const spdEl = $('spd'), coordsEl = $('coords'), perfEl = $('perf');
if (stressOn) { perfEl.hidden = false; hint.textContent = 'Stress scene · - / = enemies · B builds · F fire rate · L live 3D / sprites · WASD to fly, or leave it on autopilot'; }
// frame timing for the readout: frame intervals, and CPU time in the simulation, the renderer and baking
const perf = {frames: [] as number[], ticks: 0, sim: 0, draw: 0, bake: 0, n: 0, shown: 0, fps: 0, avg: 0, worst: 0};

function frame(now: number) {
  const dt = Math.min(.05, (now - last) / 1000); last = now;
  const t = (now - t0) / 1000;
  // fixed ticks: catch up on the time that passed (capped so a stalled tab doesn't spiral)
  acc = Math.min(acc + dt, DT * 6);
  events.length = 0; crowdFx.n = 0;
  const ts = performance.now();
  let ticks = 0;
  while (acc >= DT) {
    ticks++;
    prev = {...sim.player};
    sim.step(input.sample(sim.player, now), events, crowdFx);
    acc -= DT;
  }
  const td = performance.now();
  // show the state between the last two ticks
  const a = acc / DT, cur = sim.player;
  const view: MechState = {...cur, x: prev.x + (cur.x - prev.x) * a, y: prev.y + (cur.y - prev.y) * a, z: prev.z + (cur.z - prev.z) * a, hov: prev.hov + (cur.hov - prev.hov) * a};
  anim.update(view, events, dt, t, live);
  gfx.draw(view, anim, events, live, dt, t, now, {liveOn, stepOn, animFps, reduce}, {crowd: sim.crowd, fx: crowdFx, a});
  if (stressOn) readout(now, ticks, td - ts, performance.now() - td);
  // HUD
  const spd = speed(cur), air = isAir(cur);
  spdEl.innerHTML = `<b>${Math.round(spd / K * 1.1)}</b> km/h<br>${cur.fly || air ? 'FLIGHT' : cur.qb > 0 ? 'QUICK BOOST' : cur.boost ? 'BOOST' : 'HOVER'}`;
  spdEl.className = 'spd' + (air ? ' ab' : '');
  coordsEl.textContent = `${(cur.x / T | 0).toString().padStart(2, '0')} · ${(cur.y / T | 0).toString().padStart(2, '0')}`;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

function readout(now: number, ticks: number, simMs: number, drawMs: number) {
  const p = perf;
  p.ticks += ticks;
  p.frames.push(now); while (p.frames.length && p.frames[0] < now - 1000) p.frames.shift();
  p.sim += simMs; p.draw += drawMs; p.bake += gfx.crowd.bakes.msFrame; p.n++;
  if (now - p.shown < 500) return;
  const f = p.frames, gaps = f.slice(1).map((x, i) => x - f[i]);
  p.fps = f.length > 1 ? (f.length - 1) / ((f[f.length - 1] - f[0]) / 1000) : 0;
  p.avg = gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : 0;
  p.worst = gaps.length ? Math.max(...gaps) : 0;
  const c = sim.crowd, cr = gfx.crowd, bk = cr.bakes.progress(), ms = (v: number) => (v / p.n).toFixed(2);
  perfEl.textContent =
    `STRESS  ${c.n} enemies · ${cr.onScreen} on screen · ${c.builds} builds · fire x${c.fire}\n` +
    `frame ${p.avg.toFixed(1)} ms avg · ${p.worst.toFixed(1)} worst · ${p.fps.toFixed(0)} fps\n` +
    `cpu per frame: sim ${ms(p.sim)} · draw ${ms(p.draw)} (bake ${ms(p.bake)}) ms · sim ${(p.sim / Math.max(1, p.ticks)).toFixed(2)} ms/tick\n` +
    `bakes ${cr.bakes.bakes.size} · ${bk.done}/${bk.total} frames · ${(cr.bakes.bytes() / 1048576).toFixed(0)} MB · ${cr.fromSheet} from sheet\n` +
    `shots ${c.shots.n} · hits ${c.hits} · draw calls ${gfx.stats.calls}`;
  Object.assign(p, {ticks: 0, sim: 0, draw: 0, bake: 0, n: 0, shown: now});
}

// for debugging and headless checks
Object.assign(window, {momecha: {sim, gfx, anim, input, perf, get live() { return live; }, SIM_HZ, k}});
