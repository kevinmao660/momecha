# Tech

## Stack

- **Client:** TypeScript + Vite, web-first. The world draws on a 2D canvas; mechs draw live as 3D meshes with a pixel-art look (Three.js) composited into the scene. This is how the prototype already works. Phaser is dropped: it would add little on top of this and fight the live 3D renderer.
- **Art pipeline:** Python (`art/`). Builds mechs from parts, exports meshes for the live renderer, renders reference sprites.
- **Server (when multiplayer comes):** a TypeScript server that owns all game state, so client and server share one language and the same simulation code. Postgres for items, trades and markets.
- **Item generation:** an offline worker that calls a small Claude model to build catalog batches, validated before they ship. It never talks to players.
- **Desktop / Steam:** later, by wrapping the web client (Electron or Tauri).

## Architecture rules

- **Simulation separate from rendering.** Movement, combat, loot rolls, inventory and economy live in code that takes inputs and returns state, so it can move to the server unchanged.
- **The server is authoritative.** Clients send inputs only and show items by id.
- **Deterministic, seeded rolls,** so any drop can be re-checked.
