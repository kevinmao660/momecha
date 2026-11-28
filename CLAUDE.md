# momecha — notes for Claude

## Goal
Web-first top-down pixel mech game. Milestone 1 is single player (learn the game, one fun district, real combat). Later: authoritative-server multiplayer split into district zones, then a desktop/Steam build by wrapping the web client (Electron or Tauri).
Players assemble their mechs from an inventory of parts (head, core, arms, legs, back, weapons), so any part combination must work in game.

## Planned stack
- Client: TypeScript + Phaser 3 + Vite. Maps may move to Tiled.
- Art pipeline stays in Python (`art/`): mechs are 3D models built from parts and rendered to pixel sprites. Don't hand-draw mech frames; change poses/parts and re-render.
- Direction under test (2026-11-27): because parts mix freely, render mechs live in the browser as 3D meshes with a pixel-art shader (Three.js, drawn into the 2D scene) instead of pre-rendered whole-mech sheets. Being evaluated in `prototype/spike3d.html`; the sprite sheet stays the reference look until the live render matches it.
- Multiplayer later: server owns game state, clients send inputs only. Design game logic so it can run server-side (keep simulation separate from rendering).

## Design rules (from the owner's feedback)
- All designs are original. Armored Core is a structural reference only: never copy specific AC parts, names, emblems or art.
- Mechs are slim and upright, not blocky or "transformer"-like; thinner at the waist and joints. Torsos stay straight, not hunched.
- Heads are sharp and hawk-like, not boxy. Sensor eyes are a single slit, not "angry eyes".
- At game size a head is only ~6 px wide, so head detail comes from colour contrast seen from above, not fine geometry: Heron's raptor head has a dark helmet, cream beak, crimson keel stripe and one bright slit, scaled up (headScale 1.8) and raised so it stands clear of the cream shoulders. The old head is kept as `raptor_v1`. Part seams (`seams`) look dirty at this size; keep them off.
- Both knees bend the same way (`matchKnees`); a mismatched leg reads as broken.
- Heron (`specs/ac_heron.json`, reverse-joint legs, raptor head) is the hero mech and its study stance is the approved look.
- Mechs never walk. They hover-skate on thrusters or fly, fast, with inertia.
- Animation: the torso leads and the legs follow. Whenever moving or flying the feet are set wide (about the idle stance width, spreading as they sweep back; v0.3.0 was too wide). In flight the body pitches near horizontal and the legs spread widest and hold still (no flutter). While moving or flying (not fighting) the rifle hangs at the side, angled down and back, trailing behind in flight; aiming poses come with combat. Standing uses the angled 3/4 study stance with staggered feet, never a stiff straight front-on pose.

## Scale and look
- About 6.3 px per metre (raised from 4.6 on 2026-11-27 so mechs show more detail; owner chose a sharper render over a closer camera): Heron is ~63 px (10 m), a storey is 21 px, a car is about 30 px, a lamp about 38 px, a four-lane road 88 px. Tiles are 22 px.
- Native view 1408 x 792, drawn with pixelated scaling; it shows the same area of city as the old 1024 x 576 view at 4.6 px/m.
- In `prototype/index.html` every size is written in the old 4.6 px/m units and passed through `k()` (x1.375). Keep doing that for new sizes, and keep 1-px lines at 1 px.
- Night palette: teal ambient light map multiplied over the scene; only lamps, fires, lit windows and thrusters add light (warm orange, cold blue), in stepped bands.
- Diorama feel: y-sorted objects, outlined sprites, parallax fog and foreground girders.

## Prototype internals (`prototype/index.html`)
- `VERSION` at the top of the script is shown in the top centre of the game. Bump it on every change to the prototype or its sprite sheet (patch for tweaks, minor for features) so the owner can see which build is running.
- Run it with `python3 prototype/serve.py` (port 8000); it turns caching off so a refresh always loads the latest files.
- Seeded procedural city (120 x 90 tiles); buildings sized so a roof never overhangs a road.
- Sprite sheet: 120 px frames, ground line at y=106 (`python3 art/sprites/heron_sheet.py prototype/heron.png 120 1.1825 38`). Rows are directions (0 down, 1 down-right, 2 right, 3 up-right, 4 up, 5 up-left, 6 left, 7 down-left); columns are poses: 0-3 idle, 4 + torsoLevel*3 + legLevel for ground movement, 13 flight (used when airborne and moving), 14/15 brake.
- `H.ln` (torso lean) eases fast, `H.lg` (leg sweep) eases slowly; a hard turn resets the legs partway.
- Movement (old px units, through `k()`): ~250 px/s boost (~275 km/h on the gauge), x1.25 in flight, Shift quick boost to 560 px/s; motion is sub-stepped so it can't tunnel through props. Flying (z above `FLY`) ignores low blockers (cars, lamps, rubble) but not buildings.
- Live 3D mode (L key, or `?live=1`): `prototype/live3d.js` renders Heron from exported meshes each frame, with a continuous facing angle and poses blended from the 16 sheet poses. Legs and arms are rigid bone pieces placed by a JS port of the kit's joint logic (`legac_rj`, `armac_kite`); a new leg or arm type needs its bone groups in `export_mesh.py` and its joint logic in `live3d.js`. Ambient occlusion is baked in the reference pose, so it drifts in extreme poses.
- Regenerate live assets after changing parts, the spec or the poses: `python3 art/mechkit/export_mesh.py art/mechkit/specs/ac_heron.json prototype/mech` and `python3 art/sprites/heron_sheet.py --poses prototype/mech/heron_poses.json`.
- Headless testing: `requestAnimationFrame` doesn't advance under Chrome's `--virtual-time-budget`; shim it with `setTimeout` in a test copy. WebGL pages also need `--use-angle=swiftshader --enable-unsafe-swiftshader`, and timings read 0 under virtual time.
