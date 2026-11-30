#!/usr/bin/env python3
"""Export a mech spec as 3D meshes for live rendering in the browser (game/src/mech/live3d.js; compare in game/spike3d.html).

usage: python3 export_mesh.py spec.json out_dir [voxel=0.3]   (small detailed pieces use 0.6x that)

The mech is split into rigid pieces the game can pose and swap at runtime:
  leg<side>/<bone>   thigh, shin, meta (hock to ball), foot; placed from the live joint positions
  upper              core, back and shoulder units; leans/twists/rolls about the waist pivot
  arm<side>/<bone>   ua (upper arm), fa (forearm incl. hand); placed from shoulder/elbow/hand
  head/<part>        one per head part; counter-pitches about the neck pivot
  weapon/<part>      one per weapon part; rides in the hand along the aim direction
Pieces are exported in the spec's own pose with lean/twist/roll zeroed (the reference pose); the browser computes
joints for the reference pose and the current pose with the same code and moves each bone between them.
Each piece is meshed from the same SDF parts the sprite renderer uses (marching cubes),
with per-vertex normal, material role, part group and baked ambient occlusion.
Writes <name>.json (layout, palette, pivots) and <name>.bin (vertex data).
Needs numpy, pillow, scikit-image (scipy comes with it).
"""
import sys, os, json, copy
import numpy as np
from scipy.ndimage import maximum_filter
from skimage.measure import marching_cubes
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import mech3, r3d

MATS = ['A', 'J', 'F', 'W', 'N', 'V', 'T', 'gE', 'gL', 'gK']   # material roles; index is what the shader sees
HEADS = ['raptor', 'raptor_v1', 'hawk', 'blade', 'hood']
# part groups (kit grp names without the side suffix) -> bone
LEG_BONES = {'rj': {'thigh': 'hipJ thighF thigh thighO knee kneeC', 'shin': 'shinF shin shinB',
                    'meta': 'hock hockS meta metaP', 'foot': 'foot heel'}}
ARM_BONES = {'kite': {'ua': 'ua uaP elb', 'fa': 'fa faP', 'hand': 'hand fing thumb'}}       # anything else (shoulder unit) stays on the torso
import re
def split_side(g):
    m = re.match(r'^([A-Za-z]+)(-?1)$', g); return (m.group(1), int(m.group(2))) if m else (g, 0)
WEAPONS = ['rifle', 'cannon', 'blade']


def sdf_set(p, prims):
    """distance to the union of prims, and which prim is nearest (same culling as r3d.scene)"""
    best = np.full(len(p), 1e9); idx = np.full(len(p), -1)
    for i, pr in enumerate(prims):
        c, r = r3d.bound(pr)
        lb = np.linalg.norm(p - c, axis=1) - r
        sel = np.where(lb < best)[0]
        if not len(sel): continue
        d = lb[sel].copy(); near = d <= 4.0
        if near.any(): d[near] = r3d.sdf(p[sel[near]], pr)
        m = d < best[sel]; best[sel[m]] = d[m]; idx[sel[m]] = i
    return best, idx


def mesh(prims, h):
    """marching cubes over a narrow band around the surface: coarse pass every 4 voxels, fine pass near the surface"""
    b = [r3d.bound(pr) for pr in prims]
    lo = np.min([c - r for c, r in b], 0) - 1; hi = np.max([c + r for c, r in b], 0) + 1
    n = np.ceil((hi - lo) / h).astype(int) + 1; n = ((n + 3) // 4) * 4 + 1
    ax = [lo[k] + h * np.arange(n[k]) for k in range(3)]
    cx = [a[::4] for a in ax]
    C = np.stack(np.meshgrid(*cx, indexing='ij'), -1).reshape(-1, 3)
    dc = sdf_set(C, prims)[0].reshape([len(a) for a in cx])
    band = maximum_filter(np.abs(dc) < 4 * h * 1.8 + h, size=3)          # coarse cells that may hold surface
    up = lambda a: np.repeat(np.repeat(np.repeat(a, 4, 0), 4, 1), 4, 2)[:n[0], :n[1], :n[2]]
    vol = up(dc); need = up(band)
    F = np.stack(np.meshgrid(*ax, indexing='ij'), -1)[need]
    vol[need] = sdf_set(F, prims)[0]
    v, f, _, _ = marching_cubes(vol, 0.0, spacing=(h, h, h))
    return v + lo, f


def piece(prims, everything, gid_of, h):
    v, f = mesh(prims, h)
    d, idx = sdf_set(v, prims)
    e = .05
    nr = np.stack([sdf_set(v + np.eye(3)[k] * e, prims)[0] - sdf_set(v - np.eye(3)[k] * e, prims)[0] for k in range(3)], 1)
    nr /= np.linalg.norm(nr, axis=1, keepdims=True) + 1e-9
    ao = np.zeros(len(v))                                                 # same AO as r3d.render, against the whole mech
    for k in (1, 2, 3.5): ao += np.clip(k - sdf_set(v + nr * k, everything)[0], 0, k) / k
    ao = 1 - ao / 3 * .7
    mat = np.array([MATS.index(prims[i]['mat']) for i in idx], np.uint8)
    grp = np.array([gid_of(prims[i]['grp']) for i in idx], np.uint8)
    return dict(pos=v.astype(np.float32), nrm=np.round(nr * 127).astype(np.int8), mat=mat, grp=grp,
                ao=np.clip(np.round(ao * 254) + 1, 1, 255).astype(np.uint8), idx=f.astype(np.uint32))


def build_split(S):
    """build the mech with no lean/twist/roll and return its prims split into legs / upper / head / weapon"""
    S = copy.deepcopy(S); P = S['pose']; P['lean'] = 0; P['twist'] = 0; P['roll'] = 0
    rec = {}
    def wrap(slot, fn):
        def w(*a, **k):
            s = len(r3d.PR); fn(*a, **k); rec.setdefault(slot, []).append((s, len(r3d.PR)))
        return w
    saved = {k: dict(r3d.SLOTS3[k]) for k in ('core', 'head', 'weapon')}
    try:
        for k in saved:
            for name, fn in saved[k].items(): r3d.SLOTS3[k][name] = wrap(k, fn)
        r3d.build(S)
    finally:
        for k in saved: r3d.SLOTS3[k].clear(); r3d.SLOTS3[k].update(saved[k])
    PR = list(r3d.PR)
    (c0, _), = rec['core'][:1]; (h0, h1), = rec['head']; (w0, w1), = rec['weapon']
    taken = set(range(h0, h1)) | set(range(w0, w1))
    out = dict(upper=[], head=PR[h0:h1], weapon=PR[w0:w1], all=PR); toe_count = {}
    lb = {n: b for b, ns in LEG_BONES[S['ac']['legs']].items() for n in ns.split()}
    ab = {n: b for b, ns in ARM_BONES[S['ac']['arms']].items() for n in ns.split()}
    for i, p in enumerate(PR):
        if i in taken: continue
        name, side = split_side(p['grp'])
        if i < c0:
            if name not in lb: raise SystemExit(f'leg group {p["grp"]!r} has no bone in LEG_BONES')
            bone = lb[name]
            if name == 'foot' and S['ac']['legs'] == 'rj':      # each of the three toe plates is its own posable piece
                n = toe_count[side] = toe_count.get(side, -1) + 1; bone = f'toe{n}'
            out.setdefault(f'leg{side}/{bone}', []).append(p)
        elif name in ab: out.setdefault(f'arm{side}/{ab[name]}', []).append(p)
        else: out['upper'].append(p)
    return out


if __name__ == '__main__':
    spec, out = sys.argv[1], sys.argv[2]; h = float(sys.argv[3]) if len(sys.argv) > 3 else .3
    fine = lambda k: h * .6 if any(t in k for t in ('/hand', '/toe', '/foot', 'head', 'weapon')) else h   # hands, toes, heads, guns
    S = json.load(open(spec)); name = os.path.splitext(os.path.basename(spec))[0]; os.makedirs(out, exist_ok=True)
    design = copy.deepcopy(S['pose'])           # the designed stance: the rig takes its proportions from it (game/src/mech/rig.js)
    # build the meshes in the rig's bind pose when the pose file provides it, so the live renderer never stretches a bone
    pf = os.path.join(out, 'heron_poses.json'); bind = None
    if os.path.exists(pf):
        d = json.load(open(pf))
        if isinstance(d, dict) and d.get('bind'): bind = copy.deepcopy(d['bind']); bind.pop('yaw', None); S['pose'] = bind
    gids = {}
    def gid_for(piece_key):
        return lambda g: gids.setdefault((piece_key, g), len(gids) + 1) % 255 + 0
    base = build_split(S)
    pieces = {k: piece(v, base['all'], gid_for(k), fine(k)) for k, v in base.items() if k.startswith(('leg', 'arm', 'upper'))}
    for hd in HEADS:
        T = copy.deepcopy(S); T['ac']['head'] = hd; sp = build_split(T)
        pieces['head/' + hd] = piece(sp['head'], sp['all'], gid_for('head/' + hd), fine('head'))
    for wp in WEAPONS:
        T = copy.deepcopy(S); T['ac']['weapon'] = wp; sp = build_split(T)
        pieces['weapon/' + wp] = piece(sp['weapon'], sp['all'], gid_for('weapon/' + wp), fine('weapon'))
    # pack: every array 4-byte aligned in one .bin
    blob = bytearray(); layout = {}
    for k, pc in pieces.items():
        layout[k] = {'count': int(len(pc['pos'])), 'tris': int(len(pc['idx']))}
        for a in ('pos', 'nrm', 'mat', 'grp', 'ao', 'idx'):
            while len(blob) % 4: blob.append(0)
            layout[k][a] = len(blob); blob += pc[a].tobytes()
    roles = dict(A='cream', J='brown', F='dark', W='gun', N='navy', V='void', T='gold'); roles.update(S.get('ramps', {}))
    glow = {'gE': S.get('eye', ['#a46007', '#f89a20']), 'gL': S.get('light', ['#1a89e7', '#53b6f5']), 'gK': mech3.RAMPS[roles['T']][2:4]}
    palette = [mech3.RAMPS[roles[m]] if m in roles else glow[m] + [glow[m][1]] * 3 for m in MATS]
    P = S['pose']; hy = P['hipY']
    meta = dict(name=S['name'], mats=MATS, palette=palette, bias=[mech3.BIAS.get(m, 0) for m in MATS],
                light=S.get('L', (-.6, .45, .7)), rim=(.8, .5, -.5), thresholds=[.15, .28, .45, .66], outline='#0b0705',
                pivots={'upper': [0, hy + 5, -1], 'head': [0, hy + 16, 0]}, headLevel=S.get('headLevel', .75),
                default={'head': S['ac']['head'], 'weapon': S['ac']['weapon']}, legs=S['ac']['legs'], arms=S['ac']['arms'],
                refPose=dict(design, lean=0, twist=0, roll=0), exportPose=bind,
                heads=HEADS, weapons=WEAPONS, bin=name + '.bin', pieces=layout,
                gidPiece={str(g % 255): k for (k, _), g in gids.items()})   # part-group id -> piece, for clicking parts in the editor
    open(os.path.join(out, name + '.bin'), 'wb').write(bytes(blob))
    json.dump(meta, open(os.path.join(out, name + '.json'), 'w'), indent=1)
    print(f"{name}: {sum(v['count'] for v in layout.values())} verts, {sum(v['tris'] for v in layout.values())} tris, "
          f"{len(blob) / 1e6:.1f} MB, {len(gids)} groups")
    for k, v in layout.items(): print(f"  {k:16s} {v['count']:7d} verts {v['tris']:7d} tris")
