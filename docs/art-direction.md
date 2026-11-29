# Art direction

## Camera and scale

- **Fixed camera**, angled down like Stardew Valley: it never rotates, the view follows your mech.
- Native view 1408 x 792, scaled up with pixelated filtering.
- About **6.3 px per metre**: a 10 m mech is ~63 px tall, a storey 21 px, a car ~30 px, a four-lane road 88 px. Tiles are 22 px.

## Lighting and mood

Inspired by Three of June / Arksync (structural reference only):

- A teal ambient light map multiplied over everything; only light sources add light: lamps, fires, lit windows and thrusters, warm orange and cold blue, in stepped bands.
- **Diorama feel:** y-sorted objects, outlined sprites, parallax fog and foreground girders.

## Mechs

Mechs are **3D models built from swappable parts and drawn live as pixel art** in the game, so any part combination works and shows. The Python kit in `art/` builds the parts; nothing is hand-drawn frame by frame.

Design rules (from the owner's feedback, kept in detail in `CLAUDE.md`):

- **All designs are original.** Armored Core is a structural reference only; never copy its parts, names, emblems or art.
- Slim and upright, narrow at the waist and joints; not blocky or "transformer"-like. Torsos stay straight.
- Heads are sharp and hawk-like with a single sensor slit. At game size a head is ~6 px wide, so it reads through colour contrast, not fine detail.
- Mechs never walk: they hover-skate and fly, fast, with inertia. The torso leads and the legs follow; in flight the body pitches near horizontal with the legs spread and still.
- **Heron** (reverse-joint legs, raptor head, cream / navy / crimson) is the hero mech and its study stance is the approved look.

## How rarity looks

Lower tiers are rustic; higher tiers are more elaborate.

| Tier | Look |
|---|---|
| Common | Scrap-built: exposed frame, mismatched plates, welded patches, rust, dull paint, few pieces |
| Uncommon / Rare | Proper armour, still worn: some layered plates, faction paint, light wear |
| Elite | Clean layered plating, sharp edges, trim colours, small lights |
| Exotic | Most elaborate: extra fins and layers, glowing parts, a signature silhouette |

At ~63 px the tier must read from a distance: rustic parts get broken outlines and muddy colour; Elite and Exotic get a crisp outline and one bright accent. Heron sits around Elite.

## Ideas from research (not yet decided)

From the Armored Core VI research (structural only, all designs stay original): manufacturer style families with their own shape language and stat personality, thruster glow colour set by the power core, thrusters that re-aim as you move, and a stagger gauge with hit-stop when it breaks.
