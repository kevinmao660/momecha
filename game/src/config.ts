// Shared constants. Bump VERSION on every change to the game or its sprite sheet (patch for tweaks, minor for
// features); it shows top centre so the owner can see which build is running.
export const VERSION = '0.11.1';

// Scale: about 6.3 px per metre (K = 1.375 x the original 4.6). Sizes are written in the original pixel units and
// passed through k(), so proportions hold; 1-px lines stay 1 px.
export const K = 1.375;
export const k = (v: number) => Math.round(v * K);

export const VW = 1408, VH = 792;   // native view, drawn with pixelated scaling
export const T = 22;                 // tile size (px)
export const MW = 120, MH = 90;      // map size (tiles)
export const SF = 120, SG = 106;     // mech sprite frame size and its ground line
export const FLY = k(14);            // above this height a mech clears low blockers (cars, lamps, rubble)
export const SIM_HZ = 60;            // fixed simulation tick; rendering runs at the display's rate and interpolates
