// momecha: boots the simulation, the renderer and the HUD, and runs the loop. The simulation advances in fixed
// ticks; each display frame draws the latest state, interpolated between the last two ticks.
import {K, SIM_HZ, T, VERSION, VH, VW, k} from './config';
import {PlayerInput} from './client/input';
import {buildCityArt} from './render/art';
import {GameRenderer, type LiveMech} from './render/game';
import {HeronAnim} from './render/heronAnim';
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
  return false;
});
input.onActivity = () => { hint.classList.add('off'); sim.autopilot.reset(); };

// ---- loop ----
const anim = new HeronAnim();
const events: MechEvent[] = [];
let prev: MechState = {...sim.player};
let acc = 0, last = performance.now();
const t0 = last;
const spdEl = $('spd'), coordsEl = $('coords');

function frame(now: number) {
  const dt = Math.min(.05, (now - last) / 1000); last = now;
  const t = (now - t0) / 1000;
  // fixed ticks: catch up on the time that passed (capped so a stalled tab doesn't spiral)
  acc = Math.min(acc + dt, DT * 6);
  events.length = 0;
  while (acc >= DT) {
    prev = {...sim.player};
    sim.step(input.sample(sim.player, now), events);
    acc -= DT;
  }
  // show the state between the last two ticks
  const a = acc / DT, cur = sim.player;
  const view: MechState = {...cur, x: prev.x + (cur.x - prev.x) * a, y: prev.y + (cur.y - prev.y) * a, z: prev.z + (cur.z - prev.z) * a, hov: prev.hov + (cur.hov - prev.hov) * a};
  anim.update(view, events, dt, t, live);
  gfx.draw(view, anim, events, live, dt, t, now, {liveOn, stepOn, animFps, reduce});
  // HUD
  const spd = speed(cur), air = isAir(cur);
  spdEl.innerHTML = `<b>${Math.round(spd / K * 1.1)}</b> km/h<br>${cur.fly || air ? 'FLIGHT' : cur.qb > 0 ? 'QUICK BOOST' : cur.boost ? 'BOOST' : 'HOVER'}`;
  spdEl.className = 'spd' + (air ? ' ab' : '');
  coordsEl.textContent = `${(cur.x / T | 0).toString().padStart(2, '0')} · ${(cur.y / T | 0).toString().padStart(2, '0')}`;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// for debugging and headless checks
Object.assign(window, {momecha: {sim, gfx, anim, input, get live() { return live; }, SIM_HZ, k}});
