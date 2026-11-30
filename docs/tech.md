# Tech

## Single player first (decided 2026-11-29)

The first release is a single-player game on the website, built so it can grow into the online game later. It has no server: the whole game, simulation included, runs in the browser and ships as static files. The player fights tons of AI-piloted enemy mechs at once, so crowd performance is a requirement from the start, not something saved for multiplayer.

What single player means for each system:

- **Simulation:** runs in the browser, behind the same boundary a server would use: inputs go in, game state comes out, and rendering only reads that state. Moving it to a server later (or to a Web Worker sooner, if profiling says so) is a swap, not a rewrite.
- **Loot:** the AI-generated catalog is built offline, as planned, and ships as static data files split by tier, loaded as needed. Rolls stay seeded and deterministic.
- **Saves:** in the browser (IndexedDB). Accounts and server-side saves come with multiplayer.
- **Markets:** an NPC trader stands in for player markets.
- **Hosting:** any static host (for example Cloudflare Pages, GitHub Pages or itch.io); no running costs.

Deferred to multiplayer: the game server, Postgres, interest management, anti-cheat, the player economy.

## Stack

- **Client:** TypeScript + Vite, web-first. Everything draws through one Three.js WebGL renderer on one canvas: the world as flat textured quads under a fixed top-down orthographic camera, mechs rendered live as 3D meshes with a pixel-art look into off-screen textures that are drawn into the world like sprites, and the night lighting as a shader pass (decided 2026-11-29). This is how the game works since v0.11.0 (`game/`). Phaser is dropped: it would add little on top of this and fight the live 3D renderer. WebGL 2 now; WebGPU later only as an enhancement (about 68% of web players had it in mid-2026).
- **Art pipeline:** Python (`art/`). Builds mechs from parts, exports meshes for the live renderer, renders reference sprites and the sprite sheets for crowd enemies.
- **Item generation:** an offline worker that calls a small Claude model to build catalog batches, validated before they ship. It never talks to players.
- **Server (later, for multiplayer):** a TypeScript server that owns all game state, so client and server share one language and the same simulation code. Plain WebSockets and our own fixed-tick simulation, not a room-based framework: an open world needs interest management (send each player only what is near them) anyway. Postgres for items, trades and markets. If one area gets more fighting than the server can simulate, slow the clock in that area only (as EVE Online's Time Dilation does) rather than lagging everyone.
- **Desktop / Steam:** later, by wrapping the web client (Electron or Tauri).

## Architecture rules

- **Simulation separate from rendering.** Movement, combat, enemy AI, loot rolls, inventory and economy live in code that takes inputs and returns state, so it can move to a server unchanged.
- **Treat the simulation as the authority even in single player.** The renderer and UI never change game state directly; they send inputs, and show items by id.
- **Deterministic, seeded rolls,** so any drop can be re-checked.

## Built for crowds

Tons of enemies, projectiles and effects on screen at once, in a browser, from the first release. Rules that keep that cheap:

- **No GPU-to-CPU copies.** Mech images stay on the GPU: each live mech renders into its own slot of a shared texture atlas, and the world draws every slot as a quad.
- **Live mechs carry depth.** Each live mech renders a depth image alongside its colour, so it sorts and lights against buildings, girders and fog per pixel (as Brigador does with its pre-rendered sprites). Since v0.12.0 the world scene already sorts through a depth buffer, at each sprite's base y, so a crowd drawn as one instanced batch still sorts against props drawn one by one; per-pixel mech depth is still to come.
- **Stepped animation is also the performance budget.** A live mech re-renders only when its pose step (60 a second by default for the player's mech; crowds can step slower) or its 16-way facing changes; in between, its last image is reused. Off-screen mechs don't render, and far or less important ones can update less often. Re-renders are spread across frames under a per-frame budget.
- **Enemy mechs are baked to sprites in the browser.** Enemies are mechs built from parts, so they can't use fixed sprite sheets. The first time a build appears, the live renderer bakes its frames (16 facings x the key poses) into a texture atlas in the background; from then on that enemy draws as a cheap batched sprite. Enemies with the same build share one bake, and unused bakes are evicted. Built in v0.12.0 (`render/bake.ts`): 8 poses x 16 facings in full 120 x 120 frames is 7.4 MB per build, so 16 builds hold about 120 MB of GPU memory; packing frames to their own bounds (the mech never uses the top third of its frame) should cut that several times before real builds arrive. Stepped animation already quantises facing and pose, so baked frames look the same as live. Fully live rendering is for the player's mech and bosses.
- **Enemies are data too.** Enemies, projectiles and effects are pooled and update in tight loops. Projectiles and effects are flat typed arrays; an enemy's mech state is a pooled object stepped by the same `stepMech` as the player's (v0.12.0, `sim/crowd.ts`). Bullets, shells, missiles, sparks and thruster trails draw as instanced quads, a few draw calls for thousands of them. Lights from shots, explosions and thrusters splat into a low-resolution light buffer.
- **AI pilots, same rules as the player.** Enemy AI produces the same inputs a player does (boost, aim, fire, use module), run through the same simulation, so enemies obey fitting, budgets and inertia, and an AI mech and a player are interchangeable to the simulation when multiplayer comes. Navigation uses shared flow fields (one field toward the player, shared by every enemy) plus local avoidance, not per-enemy pathfinding; each mech picks a simple behaviour (keep range, strafe, boost in, take cover, retreat). Enemies far from the player think less often or sleep.
- **Spatial hashing** for collisions and queries (hits, nearby targets), so cost grows with what's nearby, not with the whole world.
- **Fixed simulation tick,** decoupled from the render frame rate; the renderer interpolates between ticks. The game itself still draws at full frame rate.
- **Small download.** Load a small core at start and fetch meshes, sprite sheets and catalog data as they're needed: every extra megabyte loses players.
- **Measure early:** the stress scene (`?stress`, v0.12.0) fills the city with AI mechs across several builds and their shots, with a frame-time readout, to find how many enemy mechs and distinct builds fit on screen, so regressions show up before content does. `?stress=400&builds=8&fire=2` sets it up; in game `-` / `=` change the crowd, B the builds, F the fire rate. There is no damage yet: shots hit the player and walls and report it. First numbers (headless Chrome, CPU only, so frame times there mean nothing): the simulation costs about 0.25 ms a tick for 400 enemies and 1 ms for 1,600, and drawing about 1-1.5 ms of CPU a frame; GPU cost needs measuring on real hardware.
