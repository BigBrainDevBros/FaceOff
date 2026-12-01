# Bot Difficulty And Collision Reports

[简体中文](bot-ai-and-ballistics.zh-cn.md) · [Player Guide](home.md)

This specification covers the four practice bot tiers and the duel maps' shared visibility, ballistic, collision, and navigation data. It describes current behavior, not a promise that every future tuning value will remain fixed. The implementation and static invariants are recorded in [the changelog](../../changelog.md) and [the regression checks](../../tools/regression.mjs).

## Bot Decision Tree

The bot makes decisions from evidence available to it, rather than reading the opponent's hidden state:

1. **Can it see an opponent?**
   - **Yes:** update the observed position and visible body parts; choose an exposed part, then aim and fire according to weapon, distance, and accuracy state.
   - **No:** check for fresh audible events, delayed teammate callouts, or timed Expose information. Treat these as uncertain location clues, not direct sight.
2. **Is there a recent known position?**
   - **Yes:** keep it as a decaying last-known position and use it to choose a cautious peek, hold, or route.
   - **No:** do not invent a target location; follow the current route or team plan and gather new evidence.
3. **What is the best next action?** Weigh confirmed threats, uncertainty, weapon suitability, team spacing, and recent opponent habits; choose a reachable route, hold or clear an angle, reposition, or use available utility.
4. **When should the plan change?** New sight, sound, damage, teammate information, or round-state evidence can update the threat and action. Otherwise, expire stale position information and continue the plan.

The reaction profile, memory window, decision quality, and movement tactics in this tree vary by tier.

The decision quality, reaction profile, memory, and tactics vary by tier. The tiers do not receive different health, armor, damage, or weapon-spread rules.

## Perception Honesty

- The bot does not know an unseen opponent's current position, weapon, or health. It can act on its last observed position, but that information ages out; Easy forgets an unseen opponent after about 2.5 seconds.
- Sight checks sample hitbox-aligned points rather than assuming that a visible model means every body part is visible. Smoke blocks sight. Glass is transparent to vision; thin wood and metal remain visually opaque even when a bullet can penetrate them.
- Sound, gunfire, grenades, delayed teammate callouts, and timed Expose information can suggest a location. These are uncertain clues, not continuous wall vision. Shared team callouts are delayed (about 0.25–0.6 seconds).
- Smoke suppression is a controlled response to a recent disappearance or audible shot, with tier-specific likelihood and angular error. Easy does not suppress through smoke; higher tiers can, but do not get an exact target position.
- Pro can use the match's accumulated position habits and the timed Expose ping to choose a reposition. Neither grants knowledge of an opponent's hidden weapon or health.

## Difficulty Tiers

| Tier | Reaction Profile | Decisions And Memory | Movement And Utility |
| --- | --- | --- | --- |
| **Easy** | Slowest reaction profile; aim quality and firing choices are forgiving. | Uses direct routes and a short memory (about 2.5 seconds after losing sight). | Stops inconsistently before shooting; rarely uses grenades and almost never turns away from flashes. |
| **Normal** | Faster and steadier than Easy, without Hard/Pro response timing. | Counter-strafes, buys around the economy, clears angles one at a time, and adjusts routes using the last 2 rounds. | Uses restrained smoke suppression and straightforward utility. |
| **Hard** | Faster reaction and stronger aim than Normal. | Uses weapon-aware exposed-part selection and counters habits observed over the last 4 rounds. | Uses flashes, smokes, and HE to open areas; jiggle-peeks to bait an AWP shot and wide-peeks during its bolt cycle. |
| **Pro** | First-sighting reaction is kept within about 180–240 ms. | Pre-aims at head level, estimates opponent economy from public round results, and remembers recurring positions through the match. | Can fake a route with loud footsteps before silently changing direction and repositions after timed Expose pings. |

These are behavior profiles, not guaranteed outcomes. Round seeds, map routes, weapon choice, and available utility still affect a match.

## Hitboxes And Narrow Shots

Head hitboxes are centered on the head and represented by a vertical center and radius. The audited dimensions are:

| Stance | Legs (Bottom, Top, Radius) | Body (Bottom, Top, Radius) | Head (Center, Radius) |
| --- | --- | --- | --- |
| Standing | 0, 0.80, 0.24 m | 0.80, 1.54, 0.30 m | 1.68, 0.16 m |
| Crouched | 0, 0.45, 0.26 m | 0.45, 1.07, 0.32 m | 1.20, 0.15 m |

The head spans 1.52–1.84 m standing and 1.05–1.35 m crouched. The body and head overlap by 0.02 m to avoid a neck gap; the legs-to-body boundary is continuous. The regression check verifies positive hitbox radii and no uncovered waist or neck seam in either stance. Model crowns and collision are audited together; map scenery must likewise have collision where it appears solid.

Narrow slits are handled by checking which hitbox-aligned body points are actually exposed. The bot should target an exposed part rather than repeatedly firing at a covered head. Visibility checks also reject micro-seams narrower than about 0.03 m, so a tiny mesh crack cannot become an unintended sightline.

## Bullet Penetration And Surface Rules

Each collision triangle has a surface reference and flags. The material and penetration flag jointly determine whether a surface blocks vision or a shot:

| Surface Or Flag | Vision | Bullet Behavior |
| --- | --- | --- |
| Solid geometry (`triFlags = 0`) | Blocks | Blocks. |
| Concrete | Blocks | Always blocks. |
| Glass (`triFlags & 2` set; value `2` for the current glass panels) | Transparent | Penetrable by all firearms; each layer retains `min(1, weapon penetration × 1.15)` of bullet energy/damage. |
| Thin wood (`triFlags & 2` set) | Opaque | Allows one layer below weapon penetration `0.45`, or two layers at/above `0.45`; each layer retains `weapon penetration × 0.9`. |
| Thin metal (`triFlags & 2` set on Depot) | Opaque | Requires weapon penetration at/above `0.45`; lower-penetration pistols and SMGs are blocked. Each layer retains `weapon penetration × 0.7`. |

Penetration factors apply once per penetrated layer, with a maximum of two layers per shot. Entry and exit faces of one thick or stacked crate count as one penetrated object, not multiple penalties for its mesh faces. The post-hit clearance step is 0.004 m to avoid skipping a target immediately behind thin cover. AI wallbang decisions use the same material rules as bullet collision.

The numeric `0.45` is a weapon-penetration threshold, not a promise that every weapon deals the same damage through cover. Do not mark a surface penetrable just because it looks thin: check its material, collision flags, and intended visibility.

## Thrown-Item Collision

Grenades use a five-ray swept-sphere collision envelope rather than a single zero-thickness ray. Contact normals are smoothed across mesh seams and the grenade is depenetrated along the collision normal, reducing clipping through doorframes and railings and preventing erratic seam bounces. Flash-dodge decisions use the simulated grenade trajectory and turn-away timing, rather than only the grenade's initial direction.

## Navigation And Map Collision Data

Each duel map packages a navigation graph and triangle collision data. Before adding or changing a map:

- Give every nav node a unique ID and valid position. Every edge endpoint must reference an existing node.
- Connect the walkable graph: no isolated nodes or disconnected components. Validate that both attack and defend spawn groups are present and can use the graph. Model intentional drops as explicit, collision-validated edges.
- Keep collision geometry aligned with visible walls, doors, railings, glass, and model hitboxes. Include solid collision for scenery that appears solid; do not rely on render meshes to define physics.
- Store collision vertices as finite XYZ triples and indices as valid vertex references in triangle triples.
- Keep `triSurface` and `triFlags` at exactly one entry per collision triangle. Each `triSurface` value indexes `collision.surfaces`; each `triFlags` value is an integer bitmask from `0` through `7`.
- Use `triFlags = 0` for blocking geometry. Set the value-2 mask (`triFlags & 2`) only for intended penetrable triangles. Every glass triangle must have that mask set. Other flag bits should only be used when their meaning is defined by the game.
- Check the finished map with `node tools/regression.mjs --static`. It verifies graph connectivity, spawn presence, triangle/index/material references, valid flag ranges, and the penetrable-glass invariant.

## Collision Reports

For a collision report, include the arena, landmark, camera position, and whether the visible obstacle agreed with movement or hit results. Screenshots from both sides of the same obstacle help locate misalignment. For an online report, identify which view belonged to the host. Omit room codes and account details.

The difficulty model and collision specification are tracked in [issue 13](https://github.com/BigBrainDevBros/FaceOff/issues/13). Keep confirmed behavior separate from proposals under discussion.
