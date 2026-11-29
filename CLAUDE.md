# momecha — notes for Claude

## Goal
Web-first, online open-world pixel mech game: EVE-style fitting and markets, Stardew-style pixel art and fixed camera, Armored Core-style mech presentation (structural reference only). The hook is endless AI-generated loot per rarity tier. The full design lives in `docs/` (start at `docs/README.md`); keep it up to date when a design decision changes. Not cozy: no farming or home layer.
Players assemble their mechs from frame parts (helmet, hull/core, arms, legs, back) plus modules in high / mid / low slots, so any part combination must work in game. The helmet's rarity sets CPU, the hull's sets power.

## Stack
- Client: TypeScript + Vite, web-first; world on a 2D canvas, mechs live in 3D (Three.js) with a pixel look. No Phaser (decided 2026-11-29). Maps may move to Tiled.
- Art pipeline stays in Python (`art/`): mechs are 3D models built from parts and rendered to pixel sprites. Don't hand-draw mech frames; change poses/parts and re-render.
- Mechs render live in the browser as 3D meshes (decided: keep the 3D parts); the pre-rendered sprite sheet is the reference look. `prototype/spike3d.html` compares the two.
- Multiplayer later (TypeScript server, Postgres): server owns game state, clients send inputs only. Design game logic so it can run server-side (keep simulation separate from rendering).

## Design rules (from the owner's feedback)
- All designs are original. Armored Core is a structural reference only: never copy specific AC parts, names, emblems or art.
- Mechs are slim and upright, not blocky or "transformer"-like; thinner at the waist and joints. Torsos stay straight, not hunched.
- Heads are sharp and hawk-like, not boxy. Sensor eyes are a single slit, not "angry eyes".
- At game size a head is only ~6 px wide, so head detail comes from colour contrast seen from above, not fine geometry: Heron's raptor head has a dark helmet, cream beak, crimson keel stripe and one bright slit, scaled up (headScale 1.8) and raised so it stands clear of the cream shoulders. The old head is kept as `raptor_v1`. Part seams (`seams`) look dirty at this size; keep them off.
- Both knees bend the same way (`matchKnees`); a mismatched leg reads as broken.
- Heron (`specs/ac_heron.json`, reverse-joint legs, raptor head) is the hero mech and its study stance is the approved look.
- Mechs never walk. They hover-skate on thrusters or fly, fast, with inertia.
- Stepped animation for the pixel look: the game runs at full frame rate, but the live mech re-poses only ~12 times a second and faces 16 directions, like drawn frames (P toggles smooth, [ ] change the rate). Don't lower the game's own frame rate.
- Animation: the torso leads and the legs follow. Whenever moving or flying the feet are set wide (about the idle stance width, spreading as they sweep back; v0.3.0 was too wide). In flight the body pitches near horizontal and the legs spread widest and hold still (no flutter). While moving or flying (not fighting) the rifle hangs at the side, angled down and back, trailing behind in flight; aiming poses come with combat. Standing uses the angled 3/4 study stance with staggered feet, never a stiff straight front-on pose.

## Scale and look
- About 6.3 px per metre (raised from 4.6 on 2026-11-27 so mechs show more detail; owner chose a sharper render over a closer camera): Heron is ~63 px (10 m), a storey is 21 px, a car is about 30 px, a lamp about 38 px, a four-lane road 88 px. Tiles are 22 px.
- Native view 1408 x 792, drawn with pixelated scaling; it shows the same area of city as the old 1024 x 576 view at 4.6 px/m.
- In `prototype/index.html` every size is written in the old 4.6 px/m units and passed through `k()` (x1.375). Keep doing that for new sizes, and keep 1-px lines at 1 px.
- Night palette: teal ambient light map multiplied over the scene; only lamps, fires, lit windows and thrusters add light (warm orange, cold blue), in stepped bands.
- Diorama feel: y-sorted objects, outlined sprites, parallax fog and foreground girders.

## Prototype internals (`prototype/index.html`)
- `VERSION` at the top of the script is shown in the top centre of the game. Bump it on every change to the prototype or its sprite sheet (patch for tweaks, minor for features) so the owner can see which build is running.
- Run it with `python3 prototype/serve.py` (localhost:8000); it turns caching off so a refresh always loads the latest files, and saves the pose editor's changes.
- Seeded procedural city (120 x 90 tiles); buildings sized so a roof never overhangs a road.
- Sprite sheet: 120 px frames, ground line at y=106 (`python3 art/sprites/heron_sheet.py prototype/heron.png 120 1.1825 38`). Rows are directions (0 down, 1 down-right, 2 right, 3 up-right, 4 up, 5 up-left, 6 left, 7 down-left); columns are poses: 0-3 idle loop, 4-12 speeding up (derived: idle blended toward moving, torso level a and leg level b at 4+a*3+b), 13 moving (ground and air; flight is just moving), 14/15 brake.
- `H.ln` (torso lean) eases fast, `H.lg` (leg sweep) eases slowly; a hard turn resets the legs partway.
- Movement (old px units, through `k()`): ~250 px/s boost (~275 km/h on the gauge), x1.25 in flight, Shift quick boost to 560 px/s; motion is sub-stepped so it can't tunnel through props. Flying (z above `FLY`) ignores low blockers (cars, lamps, rubble) but not buildings.
- Live 3D is the game's default renderer (L or `?live=0` switches to the sprite sheet, which also shows while live loads or without WebGL; the sheet is now mostly the reference for checking live): `prototype/live3d.js` renders Heron from the exported meshes every frame, with a continuous facing angle and poses blended (as joint angles) from the 16 states. Every piece moves rigidly with its bone from the bind pose via the rig. A new leg or arm type needs its bone groups in `export_mesh.py` and its joints in `rig.js`. Ambient occlusion is baked in the bind pose.
- Rig (`prototype/rig.js`, shared by game, editor and viewer): a pose is joint angles, as changes from a symmetric bind pose (legs straight down, arms hanging), so equal angles on both sides are mirror images. Bone lengths are fixed per rig (from the designed stance in the spec, averaged across sides) and only change through `rig.lengths` (the editor's Proportions tab); poses never stretch a limb. Ball joints (hips, shoulders) are Ry*Rz*Rx (swing fwd +, spread/raise out +, turn out +); knees, hocks and elbows are hinges (+ folds); feet stay level and turn with the hip; toes turn/curl; wrists bend/turn. Joint limits live in `LIMITS`. IK (`solveLeg`, `solveArm`) is analytic two-bone with a pole from the current knee/elbow.
- Pose file `prototype/mech/heron_poses.json` (format 2): `poses` (16 joint-angle poses, one per sheet column; the owner edits only the key states: idle 0-3, moving 13, brake 14/15; columns 4-12 are derived by `rig.deriveSheet` and the game blends idle -> moving live with `rig.blendMove`, torso and arms first, legs and height after), `rig.lengths`, `baked` (each pose as kit joint positions, which `heron_sheet.py` renders), and `bind` (the bind pose baked; `export_mesh.py` builds the meshes in it so the live renderer never stretches a bone). The editor writes all of it on save; after editing poses or lengths, re-render the sprite sheet so sprite mode matches.
- Kit side: `kit3.build_ac` takes the baked explicit joints (`rjKnee`, `rjHock`, `legFwd`), `footPitch`, `toes`, arm `wrist`, `headYaw`/`headPitch`. Hands are articulated (`hand3`) and are their own piece; meshes use a 0.3-unit voxel, 0.18 for hands, toes, heads and weapons.
- Mech editor `prototype/editor.html` (the art center): click a part to select its joint and drag to rotate it, rings on hands and feet for IK placement (feet slide on the ground, Shift lifts), skeleton list, per-joint angle fields with limits, mirror editing, keep-feet-planted, undo/redo, compare against another state, 3x detail view; a Proportions tab sets bone lengths. The owner can't describe poses in words, so give them tools to pose directly rather than asking for numbers. Planned tabs: Build (swap parts), Paint, Motion, Scene, Bake.
- Regenerate meshes after changing parts or the spec: `python3 art/mechkit/export_mesh.py art/mechkit/specs/ac_heron.json prototype/mech`.
- Headless testing: `requestAnimationFrame` doesn't advance under Chrome's `--virtual-time-budget`; shim it with `setTimeout` in a test copy. WebGL pages also need `--use-angle=swiftshader --enable-unsafe-swiftshader`, and timings read 0 under virtual time.
