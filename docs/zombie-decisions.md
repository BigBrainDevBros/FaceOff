# Zombie Mode: Decisions Made Without The Owner

Per the task rules, details the spec leaves open are decided here ("simplest, most fun for the player") and logged. Newest at the bottom of each section.

## Architecture
- The zombie runtime lives in `src/zombie/*.js` (plain IIFE files on a shared `globalThis._foZ` namespace, loaded in `manifest.json` order). game.js only gets small gated hooks (`tools/bundle-patches.js`, documented in `docs/bundle-patches.md`).
- Zombie state is plain JSON inside `sim.state` (`state.zm`, `state.enemies`) so snapshots, hashes and network sync work like the 1v1 state. Derived data (walk grid, flow fields) is cached outside the state.
- Zombie RNG: own mulberry32 state in `state.zm.rng`; mod options use a separate hash of (seed, station) so they do not depend on what happened in the waves.
- Shop purchases and mode actions (pick mod, endless, ready) travel in the existing command `buy` string list, so they work offline, for bots and over the network without changing the 1v1 command format.
- Downed players are `alive=false` in the sim (the sim stops driving them; zombies ignore them). Revive = `player:spawn` event at the same place and yaw.

## Rules And Numbers (Initial; See M5 For Tuning)
- Wave count above wave 10 ("大尸潮"): 110 + 15 x (wave - 10), at most 150 alive at once; before wave 10 at most 45 alive.
- Buying a gun whose slot is occupied puts the new gun on the ground at your feet (your carried gun stays in hand). This is how stockpiling works; the 50-gun global cap refuses further purchases with a message.
- Ammo is bought per magazine for a gun you carry; reserve caps per gun: USP 60, Deagle 42, P90 200, AK 120->150, Negev 600 (four boxes; was one box until the owner asked for more on 2026-11-30), AWP 25.
- Start: USP with one loaded magazine; every break adds one free USP magazine (12 rounds) to the reserve.
- Money floor after a wave clear: at least $60 (three USP magazines).
- Ammo drop: 5 % per kill (not bosses), half a magazine of your primary (secondary when the primary is full), disappears after 20 s.
- Knife damage grows 6 % per wave so it stays useful; knife head hits x1.5.
- HE damage against zombies scales with the wave HP growth (otherwise grenades become useless after wave 8).
- AWP penetration slots: body [102 %, 102 %, 60 %, 30 %], head [102 %, 102 %, 102 %, 60 %] of the current wave's normal zombie max HP (2 % margin so "必杀" survives rounding). Against armoured bodies the armour multiplier still applies. Wall penetration multiplier applies on top.
- Exploder death blast and fuse blast also damage other zombies (chain reactions are fun).
- Boss charges in a straight line at the nearest visible player (on the train this is down the aisle), knocks players back and shoves ground guns aside.
- "换弹时移速不降" does not exist as a problem in this game (reloading never slows you), so that mod became "快速换弹" (reload 35 % faster).
- Added an eleventh mod "手枪专精" (pistol damage +35 %) so the pistol-only style has a mod.
- Utilities in zombie mode: up to 2 of each kind, 4 in total. Prices: HE $300, flash $150, smoke $200, decoy $200, molotov $350.
- Self-revive $600, one charge (two with the medic mod), solo only. Revive takes 3 s (1.5 s with medic); revived players have 40 HP, self-revive 60 HP and stuns zombies within 5 m.
- Everybody downed with no self-revive coming = run over. Downed players get up at the end of a wave.

## Negev And P90
- Base stats follow CS2 (sources in `docs/zombie-weapon-sources.md`): Negev 35 dmg, 800 rpm, 150 box, 5.7 s reload, 150 u/s, range modifier 0.97; P90 26 dmg, 857 rpm, 50 mag, 3.3 s reload, 230 u/s, range modifier 0.86. CS2's own headshot multiplier is 4 for both; the zombie table (Negev 1.5, P90 2) is a design rule of this mode and wins.
- Negev "开头十几发乱飘": the first 12 shots of a burst get up to 2.6 degrees of extra scatter (shrinking per shot); after that the shot is pulled 75 % towards the aim point (CS2 sources: accurate after about 10-15 shots / 1 s).

## Client And Menu (M1)
- One main-menu entry "僵尸模式 ZOMBIES" only. A seventh menu row pushed "操作说明 / How to play" under the footer bar at 1280x720, which would change the 1v1 menu. The daily challenge is a button in the zombie lobby instead of a second menu row.
- Zombie mode does not emit the base `match:end` event. All its listeners (1v1 end screen, account stats, announcer) assume an opponent; the zombie client shows its own end screen on `zombie:end`.
- The zombie shop sets the base `hud.buyOpen` flag while open, the same flag the 1v1 buy menu uses, so releasing the mouse for the shop does not open the pause page.
- All zombie CSS classes are prefixed `zb-` (the base stylesheet already styles `.go`, `.k`, ...).

## Balance Groundwork (M5, Part 1)
- Players are healed to 100 HP when a wave is cleared. The design document does not say; without it a bad wave 2 decides the whole run, which is not fun.
- Zombies cannot hit through walls, railings or floors (attack needs a clear line at chest height).
- Stuck zombies: the nav grid misses some crate edges and door frames. A zombie that makes no progress for 4 s is snapped to the best walkable cell nearby; after 12 s it climbs in again at the entry nearest to the players. Separation pushes only onto walkable cells.
- Early waves trickle in: at most 10 + 3 x (wave - 1) zombies alive (cap 45), spawn rate 1.8/s (was 45 alive and 2.5/s from wave 1).
- Order change: the balance targets are tuned on the train map (the main map, built in M6). The 1v1 range is a cramped arena and not representative. M5 delivers the balance tool and the scripted player; the tuning rounds run after M6 on the train.

## Balance Tuning Rounds 2-5 (M5, On The Train Map)
All values below are in the "tunable" list of the design document (zombie HP / count / speed / damage). Fixed rules (six guns, headshot table, AWP table, unlimited Negev, recoil, paid ammo) were not touched.
- Round 2 - boss: HP 4200 -> 1600, contact damage 38 -> 25; boss HP grows with the square root of the wave HP growth (the full +8 % per wave made the wave 15 boss a 12 000 HP wall for a single player).
- Round 3 - normal zombie HP 100 -> 85, damage 12 -> 10, attack every 1.1 s -> 1.25 s; armoured damage 20 -> 16; exploder blast on players 45 -> 35; boss charge damage 45 -> 25, charge every 7 s -> 10 s.
- Round 4 - armoured: body multiplier 0.3 -> 0.45 and HP 240 -> 170 (the armour is still clearly felt, but a mid player no longer empties a full AK magazine into one); runner HP 65 -> 50, speed 3.8 -> 3.4; boss 1600 -> 1300.
- Round 5 (final) - wave size 6 + 4 x wave -> 4 + 3 x wave (the narrow train funnels zombies, the old count stacked up in the aisle); normal HP 85 -> 75; runner speed 3.4 -> 3.1; boss 1300 -> 1100. Horde (from wave 10): still 110 + 15 per wave zombies in total, but at most 50 alive at once (was 150), 5 spawns/s (was 9) and horde fodder has 60 % HP. The horde stays "100+ zombies", it just arrives as a stream instead of a wall.
- Result after round 5 (`node tools/zombie-balance.js --map train --seeds 8`): low median wave 5 (5-5), mid median 10 (5-10), high median 10 (10-12), no wins. Money: about $430 / 600 / 850 / 950 after waves 1-4 (tight; first real gun around wave 3-4), $1800-2800 after waves 5-9, high bots own 2-3 Negevs after wave 10. Mods (mid and high, 6 seeds each, mod forced at the first station): medians 7.5-10 for every mod, none clearly stronger (best: speed loader / pistolero / extended mags, weakest: payday for mid).
- Known limit of the simulation: the scripted player cannot throw grenades, dodge boss charges, use the decoupling lever or the roof, so the "high skill clears but not easily" target is 未实测 with real players. The bots hit a wall at wave 10 (horde + second boss) even with no boss at all, which points at the bot, not at the boss. The CI check therefore tests what the bot can show: mid median wave inside 6-13 and high reaching wave 10.
- The range map is no longer a balance target: mid bots there die around wave 5 because the open arena lets zombies come from all sides. `--ci` runs on the train.

## Train Map (M6, Sim Side)
- Car order front to back as in the document: cab, armory (shop counter at its station-side door), passenger, dining, cargo, rear platform; stairs on the rear platform lead to the walkable roof.
- Tunnels from wave 1 (every 40 s, 12 s long) so the windows from wave 8 have a reason to exist; windows open only while in a tunnel.
- Decoupling: the lever sits at the rear end of the last attached coupling; holding E for 3 s within 1.3 m drops the car behind it with every zombie and ground gun in it. Players still inside are moved just in front of the new wall (simplest fair option).
- "Add a car" costs $2500 (big stations only) and brings back the last dropped car, empty. The rear entry moves back with it.
- Roof hatches belong to their car: a dropped car's hatch closes too.

## Train Map, Client Side (M6)
- The train GLB is generated in the browser from the same box list the collision comes from (`src/zombie/client/trainview.js`), one node per car, flat vertex colours, about 3 800 triangles and 5 draw calls. It is put into the single-file asset memory as `assets/maps/train/`, and the map is added to the game's map table with `modes: ["zombie"]`, so the 1v1 map list does not change.
- The base ink outline is merged over the whole map, so a dropped car would leave its outline behind. Car meshes are marked `noInk` and carry their own thin edge lines instead.
- Scenery (ground, sleepers, poles, trees, slower far hills) scrolls in a loop at up to 16 m/s; the train accelerates when a wave starts and brakes to a stop at the station, the platform (canopy, lamps, kiosk) slides in on the braking curve on the shop (-z) side. Tunnels are a dark tube with passing lamps.
- Decoupled cars roll back and disappear after about 90 m; the coupling wall and the next lever show up. "Add a car" puts the car back in place.
- Warnings: active roof hatches rattle and drop dust, open windows (wave 8+, tunnels) blink red. Glass is not broken visually (simplest option).
- The base 1v1 "position reveal" tag (`.h-note`) is hidden in zombie mode; the wave time counts up and made it appear.
- `?zombie&zmap=train` selects the map from the URL (`map=` also works, but the base game then tries to load the not-yet-registered map once and logs a harmless 404).

## Look, View Models, Audio (M7)
- Palette: the train map has a dusk preset (purple sky, orange horizon band, soft fog). `src/zombie/client/look.js` blends the base look module's day/night "power" from 1.0 at wave 1 to 0.38 at wave 15 (endless 0.34), and down to 0.2 in tunnels. Restored to 1.0 when the run ends.
- Negev and P90 view models: built at run start from the base AK-47 / MAC-10 geometry plus a few boxes (Negev: box magazine, barrel shroud, carry handle, folded bipod; P90: bullpup shell, top magazine, thumbhole grip, muzzle shroud). They reuse the AK / MAC-10 hand poses, so no new animation data is needed. Removed again when the run ends.
- Buy toasts showed raw ids (`am_negev`); the zombie shop ids are added to the toast name table for the run.
- Audio (`client/audio.js`) is pure Web Audio synthesis. In headless Chromium it loads and handles every event without errors; how it sounds is 未实测 (no speakers in the test box).

## AI Teammate, Revive, Online Duo (M8)
- The AI teammate uses the same scripted player as the balance simulation (moved to `src/zombie/brain.js`, `tools/zbot.js` re-exports it) instead of the 1v1 bot AI: the 1v1 AI hunts the other team and knows nothing about zombies, the zombie brain already kites, buys, stockpiles and picks mods. Added: it revives a downed player (walks there along the nav grid and holds E) and keeps within about 6 m of the player when no zombie is within 5 m. Skill follows the bot difficulty setting (easy = low, normal = mid, hard = high).
- "队友弹药免费": the sim keeps the reserve of every gun an AI teammate carries full (`players.botFreeAmmo`). It still pays for guns.
- Solo + AI teammate gets the duo wave size (x1.6) and no self-revive in the shop (solo only); the teammate revives instead. Mid player + mid teammate on the train reached waves 11-13 (4 seeds) versus a solo mid median of 10.
- Online duo (experimental): the base online rooms run both sides on the same deterministic sim, so zombie mode only needs to be selectable there. A "僵尸合作（实验）" mode button is added to the room page, but only after the zombie runtime has been loaded in that browser, so the 1v1 room stays as it was for everyone who never opens zombie mode. Both players open the zombie lobby -> Online duo first. Limits: 1v1 maps only (the room lists 1v1 maps), no train. A real two-machine test was not possible here (the relay host is blocked in the test box): 未实测.

## Daily Challenge (M9)
- Same run for everybody on the same UTC day: train map, seed from the date, one modifier of the day out of five (plain, tin day: HP +25 % and rewards +20 %, sprint day: speed +12 %, lean day: rewards -20 % and twice the ammo drops, blood moon: speed +8 % and HP -15 %). UTC so that players in different time zones share the day; the page says "UTC".
- Solo only, no AI teammate (the teammate would make results incomparable).
- Results are kept locally (best wave per day, tries, last 60 days); the end screen offers a copyable result line. No server, no leaderboard (the project has none).
- Panel titles were drawn black on dark blue (a base style wins over `.zb-panel h2`); fixed with explicit fill colour.

## Freight Lift (M11, Optional)
- Built in code like the train (`src/zombie/liftmap.js`, `client/liftview.js`, shared GLB writer `Z.mapGen`): a 12 x 12 m platform with a winch housing and four crates as cover, a supply cage as the shop, six edge gates that open by side (N/S wave 1, E 3, W 5). Invisible walls keep players on the deck; zombies climb in at the gates.
- The lift does not move in the sim (simplest, keeps nav and collision static); the shaft walls slide down during waves and a lit landing appears in breaks.
- No extra balance tuning for the lift (it is optional): scripted players reach low 5, mid 6 (5-10), high 7.5 (5-10). It is meant as the harder map.

## Feel Update
Owner requests: lower head multipliers for USP / Desert Eagle / AK-47, cheaper utilities, a sim-side hit reaction, richer client events, a bigger horde on screen and the daily on Beijing time. Fixed by the owner: head table USP / Deagle / AK x2.5, P90 x2, AWP x2, Negev x1.5; utilities HE $150, flash $80, smoke $100, decoy $100, molotov $180. Decided here:
- Compensation for the lower head multiplier: the existing per-gun `damageMultiplier` (Negev 0.75) now works for every gun; USP, Desert Eagle and AK-47 get x1.3 (allowed range 1.2-1.5). Body shots get 30 % stronger, headshots end at 3.25 x base instead of 4 x (-19 %), so low-skill players gain and headshot-heavy players lose a little.
- Hit reaction (`hitReact` in config): push along the horizontal bullet direction (USP 0.08 m, P90 0.05, Negev 0.07, AK 0.18, Deagle 0.30, AWP 0.9, knife 0.25, headshot x1.5). The push walks in 0.1 m steps over walkable nav cells at the zombie's height, stops at the first blocked cell (wall, ledge, the cut end of the train) and is cancelled if a solid line check at knee height fails. Only walking, attacking, stunned and fused zombies move (not while climbing in, not a winding-up or charging boss). Armoured x0.4, boss 0. Stagger: 45 % speed for 0.25 s after a hit, the end time is refreshed (max of old and new), never stacked; armoured half the time, boss immune, a lit exploder is not touched (the fuse timer is never delayed). Only movement is slowed, attacks keep their timing. A killing hit does not move the corpse in the sim; its `force` goes to the client in `zombie:death`.
- Death force for the client: 2 x the hit push (with the type factor), AWP at least 2.5, bosses 0. Blast deaths (not asked for, client feel only): HE 3, exploder 3, molotov 0 (`hitReact.blastDeathForce`).
- `zombie:multikill`: kills of one shot are grouped per (tick, shooter) and reported at the start of the next zombie step hook, i.e. after the shot and all its penetration segments resolved. Kills by the death blast of an exploder that the shot set off are a separate "blast" group (credited to the shooter in the event; the kills themselves stay unowned as before). Chained exploders count into the first blast. Molotov kills are never counted. Kill groups live in `sim._zr` (derived cache), not in the state.
- Horde: at most 110 alive (was 50), 9 spawns per second (was 5). On the train the aisle funnels the horde, so the bigger cap did not make it harder for the scripted player (see round 3); fodder HP (60 %), per-zombie damage and kill rewards stay as they were.
- Daily challenge: the date is the Beijing-time date (UTC+8, no daylight saving), the day flips at 16:00 UTC. The daily page shows "北京时间 / Beijing time".

Balance rounds (`node tools/zombie-balance.js --map train`, scripted players; 8 seeds unless noted). Before the update: low median wave 5 (5-5), mid 10 (5-10), high 10 (10-12); money after waves 1-4 about $430 / 910 / 1500 / 800 for mid and high.
- Round 1 - everything above at the starting values: low 5 (5-10), mid 10 (9-11), high 10 (5-13), money after waves 1-4 $430 / 910 / 1500 / 785-845 (unchanged: tight), high bots own 2-4 Negevs and $4200-6000 after wave 11. High had two early deaths (waves 5 and 8); the same seeds die early with the old rules at 16 seeds as well (old rules, 16 seeds: mid 10 (7-10), high 10 (5-12)), so this is bot variance.
- Round 2 - damage multiplier 1.3 / 1.35 / 1.4 (16 seeds each). Mid: 10 (9-12) / 10 (5-10) / 10 (8-10). High: 10 (5-13) / 10 (10-11) / 10 (10-12). High runs past wave 10: 6 / 3 / 5 of 16. No setting is clearly better; kept 1.3 (the owner's starting point, the widest high-skill spread, best mid range).
- Round 3 - horde cap and hit reaction (16 seeds). Horde 50 alive / 5 per s: mid 10 (9-11), high 10 (5-11); 110 / 9: mid 10 (9-12), high 10 (5-13); 110 / 9 with fodder HP 50 %: high 10 (5-14). Hit reaction off: low 5 (5-9), mid 10 (5-11), high 10 (10-12); push x1.5: mid 10 (8-11), high 10 (9-14). The hit reaction is close to neutral for the scripted player (it kites and does not exploit pushing zombies back), so no zombie HP, count, speed, damage or reward was changed. Kept 110 / 9, fodder HP 60 % and the suggested hitReact numbers.
- Result: low 5 (5-10), mid 10 (9-11), high 10 (5-13) at 8 seeds; peak 110 zombies alive in waves 12-13, sim about 0.1 ms per tick there (with the scripted player). Real players can use the push (holding a corridor with a Negev, AWP shots shoving the front of a crowd) better than the bot, so the game is probably a bit easier for people than these figures say: 未实测 with real players. If it proves too easy, the first knobs are `hitReact.stagger.speedMul` and the horde fodder HP.
- Body armour (second owner request in this update). One body piece, no helmet, three tiers sold in the "gear" row: `armor1` / `armor2` / `armor3`, $250 / 600 / 1200, absorbing 15 / 30 / 45 % of damage from zombies (config `armor.protects`: zombie, exploder, boss; molotov fire is not covered). Durability 100 in the base field `p.armor`, wear = absorbed damage x 1.0 (at least 1 point per absorbing hit); at 0 the armour breaks. The tier is kept in `zm.pl[id].armorTier`; `p.armorType` is "light" while armour is worn (the base HUD then shows its armour panel; "heavy" would mean a helmet there). Same tier = repair for 50 % x price x missing share (at least $10, refused when full); a higher tier is bought at full price (no trade-in); a lower tier is refused (reason `lowerTier`, full armour `armorFull`). Armour persists across waves, downs and revives.
- Aim punch: the base damage path adds `perDamage x damage` (max 1.6 degrees) itself. In zombie mode the data clone sets `aimPunch.perDamage` to 0 and `max` to the zombie cap, so the base code only decays the punch (14 per second, unchanged, the client camera uses the same value) and Z.coop adds the tiered kick after each zombie hit: tier punch (4.0 / 2.4 / 1.2 / 0.3 degrees) x min(1.6, 0.75 + 0.25 x damage / 10), total `punchP` capped at 6 degrees, yaw (zombie RNG) up to 25 % of it. `punchP` is in degrees and positive is up; the base shot direction adds `(recoilP + punchP)` degrees to the pitch, so the bullet really moves. The base code still draws its own RNG for the (now zero) yaw part, as before, so nothing changes for 1v1.
- Scripted player: buys light armour once it has a primary, medium with the Negev or from wave 7, heavy from wave 10, and repairs below 70 %. In practice the first armour is bought at the break before wave 6, so the money in waves 1-5 does not change.
- Round 4 - armour (16 seeds): low 5 (5-10), mid 10 (8-12), high 10 (5-13), money after waves 1-5 unchanged ($430 / 910 / 1500 / 800 / 1850-1950), $3.8-6.1k and up to 5 Negevs after wave 11. Mid and high bots absorbed about a third of the zombie damage after buying armour; armour broke about once per long run. The damage saved and the stronger punch without armour roughly cancel out for the scripted player (it does not correct the punch), so no value was changed: starting prices, reductions and punch numbers are final. 未实测 with real players: people will feel the punch more than the bot shows.

## Models And HUD (Feel Update)
- The owner asked for real models for the new guns and utilities (the Negev and P90 were an AK-47 / MAC-10 with boxes added; the decoy and molotov had none). They are now modelled in code in `client/modelkit.js` from extruded side profiles, bevelled slabs and cylinders, with the base game's vertex attributes (position / normal / color / pbr / emis). Colours: Negev sand and olive, P90 violet, both with the cyan accent strip the base guns have.
- Hand poses, sockets and sight lines are reused from the AK-47 (Negev) and MAC-10 (P90). The iron sights are a separate geometry like the base guns, placed on the base sight line, so an optic hides them the same way.
- Two more client-only bundle patches: P24 lets the inventory strip ask `_foHooks.icon(id)` for a silhouette and a name when an id is not in its tables; P25 lets the thrown-grenade pool create entries for a kind that has a template in `utilityFx.models`. Both do nothing for the ids the base game knows; the 1v1 regression hashes are unchanged.
- `tools/apply-patches.js` now skips patches that are already in the base, so it can be run on the current `game.js`.
- Not checked on real hardware: aiming down the iron sights of the two new guns (headless runs cannot hold the aim button), and how the models read under the night palette.

## AWP And Gun Sounds (Owner Feedback After Playing)
- "The AWP is rubbish": after the damage raise for the other guns it had no situation where it was the best choice (one zombie per $20 shot, 15 shots for a boss). New rule from the owner: a body shot goes through 4 zombies, a zombie hit in the head does not count against that, 7 zombies at most, and several times the damage on bosses and armoured zombies. Chosen numbers: every pierced zombie takes a kill-sized share (no falloff between targets), armoured x3 with armour ignored (one body shot kills), boss x4 and x8 to the head (about four body shots at wave 5). This replaces the earlier table (2 bodies, third needs a headshot), which was a fixed rule; the owner changed it. The Overpenetration mod now adds one body and one total.
- "The Negev has no gunshot": the base audio looks a shot up as `gun_<weapon id>` and has no recording for the Negev or the P90, so both were silent (reload sounds too). `client/audio.js` now plays the closest recording through the game's own audio engine, re-pitched: Negev = AK-47 at 0.80 with a synthesised low thump, P90 = MAC-10 at 1.16; reloads borrow the AK-47 / MAC-10 reload set; shells and the burst tail are played like the base automatic guns. No bundle change. Not checked by ear.

## 2026-11-30: Dual Berettas, Bigger Negev Box

Owner request: drop the Desert Eagle, sell Dual Berettas with 30 rounds, give the Negev 180 rounds a box.
- Dual Berettas (`elite`): $300, $40 per 30-round magazine, reserve 120, damage 38 (CS2), 500 rounds a minute, head x2, reload 3.8 s. The model is two code-built pistols; the left hand holds the second one. Bought with the USP in hand they go to the ground like any second gun.
- The Desert Eagle is no longer sold; its config entries stay so saved runs that still carry one keep working.
- Negev: 180-round box, reserve four boxes (720). With only that change the mid-skill bot reached wave 14.5 (balance gate 6-13), so the box now costs $360 (still $2 a round) and the Negev damage multiplier went from 0.75 to 0.65; the mid bot is back at 12.5.

