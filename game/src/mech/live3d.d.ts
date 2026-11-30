// Types for live3d.js (plain JS, shared with the pose editor and the spike page).
import type * as THREE from 'three';

export interface LiveMechOptions {
  canvas?: HTMLCanvasElement;
  /** share an existing renderer (the game's); render(target) then draws into a render target */
  renderer?: THREE.WebGLRenderer | null;
  /** wait for the GPU after each render to measure it (off in the game) */
  timing?: boolean;
  base?: string; name?: string; poseFile?: string; detail?: number; data?: any;
}
export interface LiveMechHandle {
  canvas: HTMLCanvasElement | null; W: number; H: number; SG: number; SCALE: number; detail: number;
  meta: any; data: any; poses: any[]; POSE_NAMES: string[]; times: number[];
  pose(yawDeg: number, pose: any, head: string, weapon: string): void;
  render(target?: THREE.WebGLRenderTarget | null): void;
  /** repaint with a full palette (one 5-colour ramp per material, like meta.palette); null restores the mech's own */
  setPalette(ramps: string[][] | null): void;
  lerpPose(a: any, b: any, t: number): any;
  renderer: THREE.WebGLRenderer;
  [key: string]: any;
}
export function createLiveMech(opts?: LiveMechOptions): Promise<LiveMechHandle>;
