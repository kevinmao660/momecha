# Vision

## Pitch

An online, open-world mech game in pixel art. You pilot a mech you built yourself from parts, explore a large world, fight NPCs and other players, and trade on markets. Think EVE Online's fitting and economy, Stardew Valley's pixel art and fixed camera, and Armored Core's way of presenting mechs, in an original world.

The first release is single player on the website, with an NPC trader in place of player markets; the online game grows from it (see [tech.md](tech.md#single-player-first-decided-2026-11-29)).

## The hook: endless, AI-generated loot

Every enemy kill, wreck and chest can drop parts from a rarity tier, and each tier holds a huge catalog of AI-generated weapons, modules and frame parts. In most games (Genshin, for example) you keep finding the same handful of weapons. Here a drop is very often something you haven't seen, and every item has CPU and power costs, so each find is also a fitting puzzle: can my mech run this, and what do I give up?

Two things make this work (details in [mechs-and-loot.md](mechs-and-loot.md)):

- **Code decides power, AI decides identity.** Stats come from rules and budgets per tier; AI writes names and flavour, picks behaviours from a fixed library and composes the look. Balance stays testable.
- **Items differ in behaviour and look, not just numbers.** Ten thousand items that only differ by +3% damage feel like ten. Each item combines effects from a library (ricochet, chain hits, overheat bursts...) and is assembled from 3D pieces so it looks like itself in game.

## Pillars

1. **Your mech is yours.** Any combination of parts works and shows on the mech. Builds come from fitting choices, not levels.
2. **Loot always matters.** Lots of tiers, lots of items, every one with a real fitting cost.
3. **A big world to explore.** One continuous open world made of different environments, dangerous and worth exploring.
4. **Player-driven economy.** Markets and trading, as in EVE.
5. **Fast, weighty mechs.** Mechs hover-skate and fly with inertia; they never walk.

Not a cozy game: there is no farming or home-decorating layer.
