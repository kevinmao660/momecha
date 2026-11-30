// The player's controls, turned into the same MechInput an AI pilot produces. Keyboard: WASD / arrows to boost,
// Shift quick boost, Space take off / land. Click: fly to that point. Left alone for 4 s, the autopilot takes over.
import {k} from '../config';
import {NO_INPUT, type MechInput, type MechState} from '../sim/mech';

const MOVE_KEYS = ['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'w', 'a', 's', 'd'];

export class PlayerInput {
  private keys: Record<string, boolean> = {};
  private target: {x: number; y: number} | null = null;
  private qb = false; private hop = false;
  lastInput = -1e9;
  onActivity: () => void = () => {};

  constructor(private canvas: HTMLCanvasElement, private toWorld: (sx: number, sy: number) => {x: number; y: number}, onKey: (key: string) => boolean) {
    addEventListener('keydown', e => {
      const kk = e.key.toLowerCase();
      if (onKey(kk)) return;
      const focusGame = document.activeElement === document.body || document.activeElement === canvas;
      if (kk === 'shift') { this.qb = true; this.touch(); return; }
      if (kk === ' ') { this.hop = true; this.touch(); if (focusGame) e.preventDefault(); return; }
      if (MOVE_KEYS.includes(kk)) { this.keys[kk] = true; this.target = null; this.touch(); if (focusGame) e.preventDefault(); }
    });
    addEventListener('keyup', e => { this.keys[e.key.toLowerCase()] = false; });
    addEventListener('blur', () => { this.keys = {}; });
    canvas.addEventListener('pointerdown', e => {
      const r = this.canvas.getBoundingClientRect();
      this.target = this.toWorld((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
      this.touch();
    });
  }
  private touch() { this.lastInput = performance.now(); this.onActivity(); }

  /** this tick's input, or null when the player has left the controls alone (the autopilot flies) */
  sample(m: MechState, now: number): MechInput | null {
    const K = this.keys;
    let ix = (K.d || K.arrowright ? 1 : 0) - (K.a || K.arrowleft ? 1 : 0), iy = (K.s || K.arrowdown ? 1 : 0) - (K.w || K.arrowup ? 1 : 0);
    if (!ix && !iy && this.target) {
      const dx = this.target.x - m.x, dy = this.target.y - m.y, l = Math.hypot(dx, dy);
      if (l < k(10)) this.target = null; else { ix = dx / l; iy = dy / l; }
    }
    const quickBoost = this.qb, toggleFly = this.hop;
    this.qb = false; this.hop = false;
    if (!ix && !iy && now - this.lastInput > 4000) {
      if (!quickBoost && !toggleFly) return null;
    }
    return {...NO_INPUT, ix, iy, quickBoost, toggleFly};
  }
}
