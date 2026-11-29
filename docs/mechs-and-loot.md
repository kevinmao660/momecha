# Mechs and loot

## Two layers on every mech

A mech is a set of **frame parts** (what you see, Armored Core style) with **modules** slotted into it (EVE style).

### Frame parts

| Part | Supplies | Also sets |
|---|---|---|
| Helmet (head) | **CPU**: the helmet's rarity sets the CPU budget | Sensors, lock-on |
| Hull (core) | **Power**: the hull's rarity sets the power budget | HP, frame class, how many high / mid / low slots |
| Arms | Aim speed, recoil control | Which weapons the hands can hold |
| Legs | Load (how much weight the mech carries), top speed | Movement feel |
| Back | Booster thrust | Dash and flight |

Frame parts drop as loot too, so finding a better helmet or hull is exciting on its own: it opens builds you couldn't fit before.

### Module slots

| Slot | Holds | Drawn on the mech? |
|---|---|---|
| **High** | Weapons | Yes, in the hands and on the shoulders |
| **Mid** | Active gear: shields, scanners, jammers, boost overdrive | Small visual cues |
| **Low** | Passives: armor, heat sinks, power boosters | Not drawn, or small indicators |

The hull decides the slot counts (for example a heavy hull might give 4 high, 2 mid, 3 low). Exact counts are for tuning.

### Budgets

- **CPU** (from the helmet) and **power** (from the hull) are spent by every module and by the frame parts that draw power.
- **Load** (from the legs) is spent by the weight of everything above the legs.
- Going over power can be allowed a little with a penalty (a "brownout" that slows fire rate and thrust); CPU is a hard cap. These rules and all numbers are placeholders until combat exists to tune them.

## Rarity tiers

Five tiers: **Common, Uncommon, Rare, Elite, Exotic**. Higher tiers give more output (CPU, power, load, damage) for the same fitting cost, and can carry more or stronger effects. Exotics may bend one rule (for example, guided weapons cost no CPU but everything else costs double).

Tier also shows in the look: low tiers are rustic, high tiers elaborate. See [art-direction.md](art-direction.md#how-rarity-looks).

## AI-generated items

**Code rolls the numbers, AI dresses them up.**

1. **Roll (server, deterministic, seeded):** from the source (enemy, chest, zone) pick slot, tier and a stat budget.
2. **Compose (AI):** a small language model gets only server-built context (faction, zone, slot, tier; never player text) and returns structured data: name, short description, a stat spread within budget, effects picked from a fixed library with parameters, and visual choices (base pieces, paint, decals).
3. **Validate (server):** clamp or reject anything off-list, over budget or out of range. The model can never invent a mechanic the engine doesn't support.
4. **Store:** an owned item is a catalog id plus a small roll and seed, so items are tiny and easy to sync and trade.

Items are generated offline into a large, reviewed catalog per tier, and drops pick from it with a small roll. Players see a practically endless variety while balance stays checkable. Text generation is cheap (roughly $10-20 per 100,000 items with a small model); the real costs are review, moderation and keeping the catalog balanced.

### What makes items feel new

- **Behaviour:** effects come from a library of engine-supported triggers (on hit, on kill, on overheat, while boosting...). Variety comes from combining them.
- **Look:** mechs are built from 3D parts, so weapons and parts can be assembled from 3D pieces (barrel, body, sights, magazine...) and painted, so every item looks like itself on the mech.

### Guard rails

Fixed stat budgets per tier, hard caps per stat, an automated balance pass over new catalog batches, a name filter and moderation pass, a server that owns every item (clients only display ids), and atomic trades.
