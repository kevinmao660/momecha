// Types for rig.js (plain JS, shared with the pose editor). Only what the TypeScript game uses is typed closely.
export const MOVE: number;
export const STATE_NAMES: string[];
/** blend idle -> moving: torso and arms by tu, legs and height by tl (0..1) */
export function blendMove(idle: any, move: any, tu: number, tl: number): any;
export function deriveSheet(poses: any[]): any[];
export function createRig(refPose: any, lengths?: Record<string, number>): any;
export const SIDES: {R: number; L: number};
export const LENGTHS: string[];
export const TOE_BASE: number[];
export const LIMITS: any;
export function restAngles(height?: number, yaw?: number): any;
export function ballRot(ang: number[], s: number): any;
export function fromEuler(R: any, s: number): number[];
export function frameAt(a: any, b: any): any;
