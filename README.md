# momecha

A top-down pixel-art mech game set in a ruined night city. Long-term goal: a web-first online game with thousands of players. First milestone: a single-player game that teaches the basics.

![Heron](art/renders/heron.png)

## What's here

| Path | What it is |
|---|---|
| `prototype/` | The playable mockup: one HTML file, plain JavaScript + canvas, no build step. Heron flies around the Dry Canal District. |
| `art/mechkit/` | Python mech kit: a small SDF raymarch renderer (`r3d.py`), the part library and mech specs (`specs/*.json`). Builds 3D mechs from parts and renders them to quantized pixel sprites (`mech3.py`). `kit3.py` is the current part set; it layers on `kit.py` (shared helpers) and `kit2.py` (weapons). |
| `art/mechkit/export_mesh.py` | Exports a mech as swappable 3D mesh pieces (legs, upper body, each head, each weapon) for the live renderer. |
| `art/sprites/heron_sheet.py` | Poses Heron 16 ways x 8 directions and renders the game sprite sheet. |
| `art/renders/` | Reference renders of the four study mechs (Heron, Vane, Bastion, Lance). |

## Run the prototype

It loads `heron.png` with a relative path, so serve the folder rather than opening the file directly. `serve.py` turns browser caching off, so a refresh always shows the latest build:

```
python3 prototype/serve.py
# open http://localhost:8000
```

The version number at the top centre of the game changes with every update, so you can tell which build you're looking at.

Controls: WASD / arrows to boost, Shift to quick boost, Space to take off or land, click to fly there, L to switch sprites / live 3D. Left alone, it patrols on autopilot.

## Re-render the Heron sprite sheet

Needs Python 3 with `pip install numpy pillow`. Takes about 8 minutes on 4 cores.

```
python3 art/sprites/heron_sheet.py prototype/heron.png 120 1.1825 38
```

Arguments: frame size (px), model scale (1.1825 ≈ 63 px tall, i.e. 6.3 px per metre), camera pitch (degrees). Add a direction (0-7) as a 5th argument to render one row only while iterating.

## Render a single mech

```
python3 art/mechkit/mech3.py art/mechkit/specs/ac_heron.json out/          # pixel sprite -> out/main.png
python3 art/mechkit/mech3.py art/mechkit/specs/ac_heron.json out/ clay     # smooth grey form check, 3 angles
```

## Live 3D spike

Press **L** in the game to switch Heron between the sprite sheet and a live 3D render (`prototype/live3d.js`) that turns smoothly and blends between poses. `prototype/spike3d.html` (open http://localhost:8000/spike3d.html) shows the live render next to the sprite sheet for any of the 16 poses and 8 directions, with spin, torso lean, swappable heads and weapons, a pixel-match score and the render time. The meshes come from the same parts as the sprites, and the poses from the sheet script:

```
pip install scikit-image
python3 art/mechkit/export_mesh.py art/mechkit/specs/ac_heron.json prototype/mech
python3 art/sprites/heron_sheet.py --poses prototype/mech/heron_poses.json
```

Three.js r170 is bundled in `prototype/vendor/` (MIT licence alongside), so it works offline.

## Next step

Port `prototype/` to TypeScript + Phaser 3 + Vite (see `CLAUDE.md`).
