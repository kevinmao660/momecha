// Enemy paint schemes: replacement 5-colour ramps for some of the mech's material roles (A armour, T trim, gE the
// eye slit). Enemy eyes glow red so a crowd never reads as the player's mech.
type Ramp = string[];
interface Paint { name: string; A?: Ramp; T?: Ramp; gE?: Ramp }

const RED_EYE: Ramp = ['#6e1a1f', '#ff5a4a', '#ff5a4a', '#ff5a4a', '#ff5a4a'];
export const PAINTS: Paint[] = [
  {name: 'rust', A: ['#1e0f0a', '#3d1e12', '#73391f', '#b0602f', '#e39a5a']},
  {name: 'olive', A: ['#121509', '#22281a', '#3d4630', '#66724e', '#9aa67a'], T: ['#211a06', '#4a3a0c', '#7a6218', '#b08f2c', '#e0c060']},
  {name: 'gunmetal', A: ['#0b1016', '#18222d', '#2c3d4f', '#4f6a82', '#89a4ba']},
  {name: 'desert', A: ['#211a10', '#3e3220', '#6e5c3c', '#a8916a', '#d9c49c'], T: ['#10161a', '#1c2a30', '#2e4650', '#4a6c78', '#7aa0aa']},
  {name: 'black and gold', A: ['#08080a', '#121216', '#22222a', '#3a3a46', '#5c5c6c'], T: ['#2a1a04', '#5a3a08', '#8f6412', '#c99a2a', '#f0cf6a']},
  {name: 'bone and teal', A: ['#2a2a28', '#4a4a46', '#7d7d76', '#b9b9b0', '#f0f0e8'], T: ['#04201f', '#0a3d3a', '#13645e', '#22968c', '#5cd1c2']},
  {name: 'crimson', A: ['#1a0608', '#3e0d12', '#6e1a1f', '#a8333a', '#e46a5e'], T: ['#08090c', '#15161b', '#25272e', '#3d4049', '#6a6e79']},
];

/** the full palette for paint i, from the mech's own (meta.mats names the roles, meta.palette their ramps) */
export function paletteFor(meta: {mats: string[]; palette: string[][]}, i: number): string[][] {
  const p = PAINTS[i % PAINTS.length], out = meta.palette.map(r => [...r]);
  const set = (role: string, r?: Ramp) => { const j = meta.mats.indexOf(role); if (r && j >= 0) out[j] = r; };
  set('A', p.A); set('T', p.T); set('gE', p.gE ?? RED_EYE);
  return out;
}
