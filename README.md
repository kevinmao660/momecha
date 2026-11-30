# momecha

A web-first, online open-world pixel-art mech game. Build your mech from parts, explore, fight, and trade, with endless AI-generated loot in every rarity tier. The first zone is a ruined wasteland city at night. The design is in [`docs/`](docs/README.md).

![Heron](art/renders/heron.png)

## What's here

| Path | What it is |
|---|---|
| `docs/` | Game design: vision, mechs and loot, world, art direction, tech, open questions. |
| `game/` | The game: TypeScript + Vite, drawn with one Three.js WebGL renderer. Heron flies around the Dry Canal District. `src/sim/` is the simulation (world, movement, autopilot; no drawing), `src/render/` draws it, `src/client/` reads the controls, `src/mech/` is the live 3D mech renderer and rig (shared with the editor). `editor.html` is the mech pose editor, `spike3d.html` compares live 3D with the sprite sheet. Assets (meshes, poses, sprite sheet, icons) live in `public/`. |
| `art/mechkit/` | Python mech kit: a small SDF raymarch renderer (`r3d.py`), the part library and mech specs (`specs/*.json`). Builds 3D mechs from parts and renders them to quantized pixel sprites (`mech3.py`). `kit3.py` is the current part set; it layers on `kit.py` (shared helpers) and `kit2.py` (weapons). |
| `art/mechkit/export_mesh.py` | Exports a mech as swappable 3D mesh pieces (legs, upper body, each head, each weapon) for the live renderer. |
| `art/sprites/icon.py` | Renders the website icon (Heron's head) into `game/public/icons/` and `game/public/favicon.ico`. |
| `art/sprites/heron_sheet.py` | Poses Heron 16 ways x 8 directions and renders the game sprite sheet. |
| `art/renders/` | Reference renders of the four study mechs (Heron, Vane, Bastion, Lance). |

## Run the game

Needs Node.js 20 or newer. The dev server turns browser caching off, so a refresh always shows the latest build, and it saves the mech editor's changes:

```
cd game
npm install        # first time only
npm run dev        # open http://localhost:8000
```

`npm run build` type-checks and builds static files into `game/dist/`, which any static host can serve (the editor's Save only works under `npm run dev`). `npm run typecheck` checks types only.

The version number at the top centre of the game changes with every update, so you can tell which build you're looking at.

Controls: WASD / arrows to boost, Shift to quick boost, Space to take off or land, click to fly there, L to switch between live 3D (default) and the pre-rendered sprites, P to switch Heron's animation between stepped (pixel-art style, default) and smooth, [ and ] to change the stepped animation rate. Left alone, it patrols on autopilot.

## Re-render the Heron sprite sheet

Needs Python 3 with `pip install numpy pillow`. Takes about 8 minutes on 4 cores.

```
python3 art/sprites/heron_sheet.py game/public/heron.png 120 1.1825 38
```

Arguments: frame size (px), model scale (1.1825 ≈ 63 px tall, i.e. 6.3 px per metre), camera pitch (degrees). Poses come from `game/public/mech/heron_poses.json`. Add a direction (0-7) as a 5th argument to render one row only while iterating.

## Render a single mech

```
python3 art/mechkit/mech3.py art/mechkit/specs/ac_heron.json out/          # pixel sprite -> out/main.png
python3 art/mechkit/mech3.py art/mechkit/specs/ac_heron.json out/ clay     # smooth grey form check, 3 angles
```

## Live 3D spike

The game draws Heron live in 3D by default (`game/src/mech/live3d.js`), turning smoothly and blending between poses; press **L** for the pre-rendered sprite sheet. `game/spike3d.html` (open http://localhost:8000/spike3d.html) shows the live render next to the sprite sheet for any of the 16 poses and 8 directions, with spin, torso lean, swappable heads and weapons, a pixel-match score and the render time. The meshes come from the same parts as the sprites, and the poses from the sheet script:

```
pip install scikit-image
python3 art/mechkit/export_mesh.py art/mechkit/specs/ac_heron.json game/public/mech
```

## Mech editor

Open http://localhost:8000/editor.html (with `npm run dev` running). Pick a state (idle breathing 1-4, moving, brake, hard brake), then pose the robot. Moving covers both boosting and flying; as Heron speeds up, the game blends from idle into it, torso and arms first and legs after, so there are no in-between poses to make:

- **Click a part** to select its joint and **drag it** to rotate (Shift+drag twists hips and shoulders). The panel shows just that joint's angles, with limits so knees and elbows only bend their natural way.
- **Drag the ring on a hand or foot** to place it; the limb's angles are solved for you and lengths never change. Feet slide along the ground, Shift lifts.
- Mirror edits, keep feet planted, compare with another state, undo/redo (Cmd+Z), arrow keys to nudge, a 3x detail view and game-size previews.
- **Proportions** tab: pick a limb and set its bone length; it applies to every state.

**Save to game** writes `game/public/mech/heron_poses.json`: joint angles for the live renderer, plus the same poses baked to joint positions for the sprite sheet. Refresh the game and press L to see them live; re-render the sprite sheet to update sprite mode.
