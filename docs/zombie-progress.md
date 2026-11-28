# Zombie Mode Progress Log

Branch `feat/zombie-mode`. One entry per milestone (newest last). "Not measured" marks things that could not be verified here.

## M0 - Round-1 Wrap-up (2026-11-28)
- `tools/regress.js` now plays every case to the end of the match (limit 60000 ticks; all 9 cases end between 14.7k and 25.1k ticks). Baseline rewritten from the unmodified main bundle. New flag `--with-zombie` loads the zombie runtime first; hashes must stay identical (CI runs both).
- New patch tooling: `tools/bundle-patches.js` (patch list), `tools/apply-patches.js` (apply / `--doc`), `tools/build-zombie.sh` (base -> patches -> packs -> verify -> doc section).
- P11: `_foEnemy` uses teams in zombie mode (co-op partner is never an enemy). P13: all zombie-mode players on team 0. P11b: zombie mode accepts 1-2 players.
- Tests: 9/9 regression hashes unchanged with and without the zombie runtime loaded, `node --check`, `pack.py verify --check-roundtrip`.

## M1 - Solo Greybox On The Range (2026-11-28)
- Lazy zombie pack: `assets/zombie-pack.js` (about 70 KB) holds everything under `src/zombie/` except `entry.js`; it is loaded only when the player enters zombie mode (`tools/pack.py` writes and verifies it; boot.js TOTAL is unchanged for 1v1). Patch P19 adds the only client entry point; P20-P23 keep the 1v1 settings, bot, player list and account stats untouched in zombie runs.
- Menu entry, lobby (solo / solo + AI teammate / online duo), HUD (wave, zombies left, timer, kills), shop panel (B, keys 1-9), hitmarkers, money pops, end screen with records in localStorage.
- Sim: flow field on a layered nav grid, crawl-in, melee, per-part hit detection with per-gun headshot multipliers, wave machine (intermission -> warning -> combat -> clear bonus), kill money.
- Tested in headless Chromium (swiftshader) with manual sim stepping: menu entry loads the pack, zombies render and walk to the player, the shop opens without the pause page and refuses buys with a "not enough money" toast, Esc closes it, the end screen appears after death. A 1v1 `?auto` match still starts without loading the zombie runtime.
- Tests: regression 9/9 unchanged (with and without the zombie runtime), zombie dry run deterministic, `pack.py verify --check-roundtrip`.
- Not measured: real-browser frame rate, real mouse/pointer-lock behaviour.

## M2 - Shop, Ammo, Six Guns, AWP Penetration, Ground Guns (2026-11-28)
- Shop rules in `src/zombie/shop.js`: guns come without ammo, magazines only between waves and only in the shop area, the USP gets one free magazine per break, extra guns of a full slot go to the ground (any number of Negevs, global cap 50 ground guns), ground guns keep their ammo and stay across waves, zombies ignore them.
- Negev / P90 now have their own spray patterns (Negev: hard climb and wobble for 13 shots, then a tight plateau; P90: soft climb). Base numbers follow CS2, see `docs/zombie-weapon-sources.md`.
- New test `tools/zombie-rules-test.js` (in CI): 62 checks of the fixed rules on the real sim - prices / magazine sizes / headshot multipliers of all six guns, Negev x0.75 damage, 5.7 s reload, slowest gun, one-box reserve, no ammo during a wave, ground-gun cap, ammo stays with a dropped gun, free USP magazine, money floor after a clear, and the AWP table (body 2 kills / 60 % / 30 % / stop, head 3 kills / 60 % / stop, armoured = 2 targets, boss stops the bullet, AWP mod pierces one more).
- Fixed: `combat.kill` crashed when called without the info argument.

## M3 - Zombie Types, Utilities, Horde, Endless (2026-11-28)
- Types: normal (wave 1), runner (3), armoured (5, body x0.3, P90 body x0.06), exploder (7, fuse next to a player + smaller death blast that also hits zombies), boss (5/10/15, 4200 HP, charges in a straight line, knocks players and ground guns away). Wave size 6 + 4 x wave, HP +8 % per wave, duo x1.6, horde from wave 10 (110 + 15 per wave, up to 150 alive). Endless after wave 15 with a boss every 5 waves.
- Utilities: flash stuns for 2 s (not the boss), smoke hides players (zombies inside wander and do not attack), HE scales with wave HP, decoy lures for 8 s (not the boss), molotov burns 7 s and hurts players too.
- Head sway: the head hit sphere moves with the walk cycle; the renderer draws the head from the same function.
- New test `tools/zombie-features-test.js` (in CI, 126 checks): wave sizes and type schedule for waves 1-15, horde size, duo multiplier, HP growth, head sway, every utility thrown through the normal game throw code, exploder fuse and chain blast, boss charge knocking a ground gun, wave 15 -> victory -> endless wave 16, mod options.

## M4 - Mods (2026-11-28)
- 11 mods in `src/zombie/perks.js`, offered 3 at a time at the big stations before waves 5, 10 and 15. Options depend only on the run seed, the station index and the mods already taken, so co-op partners see the same three, the daily challenge offers everyone the same mods, and a taken mod never comes back. A player who does not pick gets the first option when the wave starts.
- Effects checked in `tools/zombie-features-test.js` (now 141 checks): speed loader (Negev reload 5.70 s -> 3.71 s), extended mags (AK 45 after a reload), payday (clear bonus x1.6), utility pouch (3 of a kind), field medic (2 self-revive charges), pistolero (x1.35), headhunter (+$20), blood knife (+20 HP; knife kills pay x2 anyway), arms cache (ground guns refill), overpenetration (AWP pierces one more, in the rules test). Run and gun is only checked by code review (it pulls moving shots 55 % towards the crosshair).

## M5 (Part 1) - Balance Tool (2026-11-28)
- `tools/zombie-balance.js`: runs full solo runs with the scripted player (`tools/zbot.js`) per skill (low / mid / high: aim error, headshot share, reaction time, kiting) and seed; prints wave reached, money after each wave, guns bought (Negev count), mods, and a summary per skill. `--perk <id>` forces one mod to compare mods; `--ci` checks the targets.
- The scripted player now walks to the shop along a flow field, kites to the most open direction (16 directions on the nav grid, avoids dead ends and zombies in the way, notices when it is stuck on geometry), keeps its target instead of flicking, and reloads early when nothing is close.
- Tuning round 1 (range map): normal zombie speed 2.0 -> 1.7 m/s, runner 4.3 -> 3.8, exploder 2.7 -> 2.5, spawn rate 2.5 -> 1.8/s, alive cap 10 + 3/wave. Result on the range: low median wave 3, mid 5, high 4 (6 seeds each). The range is a cramped 1v1 map; the real tuning continues on the train map after M6.

## M5 - Balance (2026-11-28)
- Tuning rounds 2-5 on the train map, all logged in `docs/zombie-decisions.md`. Final result (8 seeds per skill): low median wave 5, mid 10, high 10 (best 12), no wins; money tight in waves 1-4, several Negevs affordable after wave 10; every mod lands within 7.5-10 median waves.
- `tools/zombie-balance.js --ci` (train map, 4 seeds, about 6 s) runs in CI.
- Not reached with the scripted player: a high-skill clear of all 15 waves. The bot uses no utilities and no lever; real-player balance is 未实测.

## M6 (Part 1) - Train Map, Sim Side (2026-11-28)
- `src/zombie/trainmap.js` builds the train (collision boxes, nav graph, entries, shop, couplings, look) in code; `src/zombie/train.js` runs the stations, horn, tunnels, rear / roof / window entries, the 3 s decoupling lever (no shooting while pulling) and "add a car".
- Features test now has a train section (entries by wave and tunnel, roof reachable over the stairs, lever progress / cancel / decouple, zombies and guns dropped with the car, new rear entry, add-a-car at a big station): 161 checks.
- Sim fixes found on the train: zombies no longer stand on rail tops, stuck detection uses real distance, boss HP uses the square root of the wave growth.
- `src/zombie/client/audio.js`: Web Audio sounds for zombies, boss, horde, train clatter, horn and lever (synthesised, nothing downloaded). Browser check comes with M7.

## M6 (Part 2) - Train Map, Client Side (2026-11-28)
- `src/zombie/client/trainview.js`: GLB generated from the box list (5 car nodes, 3 780 triangles), map registration, scrolling scenery, station platform braking in, tunnels, decoupling lever / coupling walls / dropped cars rolling away, hatch dust and window warnings.
- Checked in headless Chromium (`?zombie`): interior of every car, roof walk, station side, tunnel darkness, decoupling wall after a drop, zombies in the aisle. Balance on the train is the M5 result above (all M5 runs were on the train map).
- All tests pass: 1v1 regression hashes (with and without the zombie module), dry run, rules 62/62, features 161/161, balance CI.

## M7 - Look, View Models, Audio (2026-11-28)
- `client/look.js`: dusk at wave 1, night by wave 15, darker in tunnels (base look "power" blend, restored afterwards).
- `client/guns.js`: low-poly Negev and P90 view models (base AK / MAC-10 body plus boxes). Checked in headless Chromium: both are held correctly.
- Buy toasts show item names for zombie shop items.
- Audio: runs without errors in the browser; sound itself 未实测.

## M8 - AI Teammate, Revive, Online Duo (2026-11-28)
- `src/zombie/brain.js` (shared scripted player) + `client/bot.js`: "Solo + AI teammate" in the lobby; the teammate follows, fights, revives and has free ammo. Headless: mid + AI teammate reached waves 11-13 on the train.
- Features test, new section (170 checks now): teammate buys a gun, its reserve stays full, it walks over to the player, it revives a downed player (40 HP) and the run continues.
- Browser check: lobby -> Solo + AI teammate starts with "队友（人机）" in the team; lobby -> Online duo shows the steps and opens the online room page; the room gets the zombie co-op mode button.
- `client/net.js`: online duo through the existing rooms. 未实测 over a real connection.

## M9 - Daily Challenge And Determinism (2026-11-28)
- `src/zombie/daily.js` (rules from the date, applied to the run) and `client/daily.js` (page in the zombie lobby, start, local results, share text). Browser check: page shows today's rule (2026-11-28: 铁皮日 / tin day), the run starts on the train with the day's seed and multipliers.
- `tools/zombie-determinism-test.js` (in CI, 13 checks, about 3 s): daily rules depend only on the UTC date and rotate; 1-player and 2-player runs of 240 s replayed from recorded commands (through JSON, as online play sends them) give identical state hashes at every 10 s checkpoint, a second scripted run too, and the modifier changes the run.

## M10 - Benchmarks, Docs (2026-11-28)
- `tools/zombie-bench.js` (sim only, Node 22, this cloud container, train map, zombies chasing a player in the armory car, 10 s each):

  | Zombies | ms per tick (avg) | p95 | share of a 16.7 ms tick |
  |---|---|---|---|
  | 50 | 0.20 | 0.49 | 1.2 % |
  | 100 | 0.15 | 0.32 | 0.9 % |
  | 150 | 0.19 | 0.36 | 1.1 % |
  | 200 | 0.19 | 0.32 | 1.2 % |

  The sim is not the limit: one flow field per tick for all zombies, separation on a grid.
- `?zbench=N` (render + sim) in headless Chromium with software rendering (SwiftShader, no GPU): 50 and 150 zombies both run at the software renderer's ceiling of about 10 fps; draw calls stay at 64 for any count (instanced zombies), triangles 47 000 (50) and 81 000 (150); sim 0.18 / 0.28 ms per tick. Frame rates on real hardware with a GPU: 未实测. The 150-zombie target is met on the sim side; run `index.html?zbench=150` on a real machine to confirm the render side.
- Docs: `docs/zombie-mode.md` / `docs/zombie-mode.zh-cn.md` rewritten as the player and developer guide; zombie mode section in `readme.md` / `readme.zh-cn.md`; changelog entry.

## M11 - Freight Lift (Optional, 2026-11-28)
- New map "货运电梯 / Freight lift" in the zombie lobby: generated platform, rising shaft, landing at breaks. Checked in headless Chromium (map loads as a GLB, 1 200 triangles; zombies climb in and attack). Balance sim: low 5, mid 6, high 7.5 median waves (6 seeds) - harder than the train, no tuning rounds spent on it.

## Final Summary (2026-11-28)

### What Is Done

All milestones M0 to M11 are done, including the optional freight lift. Zombie mode is playable from the main menu (僵尸模式 ZOMBIES): solo, solo with an AI teammate, experimental online duo; maps Train (main), Freight lift (optional, harder), Range (greybox); 15 waves then endless; six guns with paid ammo, ground-gun stockpiles, five zombie types and a boss, horde, five utilities, downed / revive / self-revive, eleven mods, train stations, decoupling and "add a car", daily challenge, dusk-to-night palette, Negev / P90 view models, Web Audio sounds, AI teammate, benchmark page.

### How The 1v1 Game Is Protected

- The zombie runtime is a separate, lazily loaded pack. Until zombie mode is opened nothing zombie-related runs.
- `assets/game.js` has 24 small hooks (P1-P23 plus P11b), each with before / after text in `docs/bundle-patches.md`.
- The 9 fixed-seed 1v1 regression hashes match with and without the zombie module loaded (`tools/regress.js --check`, `--check --with-zombie`), in every commit and in CI.
- The only change visible outside zombie mode: one menu row "僵尸模式 ZOMBIES". The online room gets a "僵尸合作（实验）" mode button only in a browser that has opened zombie mode.

### Tests (All In CI)

| Test | Result |
|---|---|
| `node --check` on all JS | pass |
| `tools/pack.py verify --check-roundtrip` | pass |
| `tools/regress.js --check` (1v1) | matches baseline |
| `tools/regress.js --check --with-zombie` | matches baseline |
| `tools/zombie-dry-run.js` | OK |
| `tools/zombie-rules-test.js` | 62 / 62 |
| `tools/zombie-features-test.js` | 170 / 170 |
| `tools/zombie-determinism-test.js` | 13 / 13 |
| `tools/zombie-balance.js --ci` | balance OK (train: mid median 10, high best 12) |

### Balance

Five tuning rounds on the train (`docs/zombie-decisions.md`). Scripted players: low median wave 5, mid 10, high 10 (best 12); money tight in waves 1-4, several Negevs after wave 10; every mod within 7.5-10 median waves. Mid player + AI teammate: waves 11-13. Not reached by the scripted player: a full 15-wave clear (it cannot use grenades, the lever or the roof). Fixed rules (six guns, headshot table, AWP table, unlimited Negev, recoil patterns, paid ammo) were never changed.

### Not Measured (未实测)

- How the synthesised sounds sound (no speakers in the test box; the audio code runs without errors).
- Frame rate on real hardware with a GPU (headless software rendering only; the sim needs about 0.2 ms per tick at 200 zombies, draw calls stay at 64).
- Online duo over a real connection (the relay host is blocked in the test box).
- Balance with real players, in particular whether a good player clears wave 15.

### Known Limits

- Online duo uses the 1v1 maps only; the train and the lift are solo / AI teammate.
- Train windows are not broken visually when zombies climb in (the window blinks red instead).
- The scripted player and the AI teammate do not throw grenades or pull the decoupling lever.
- `?zombie&map=train` logs one harmless 404 (the base game tries to load the map before zombie mode registers it); `?zombie&zmap=train` avoids it.

### Where To Look

- Player and developer guide: `docs/zombie-mode.md` / `docs/zombie-mode.zh-cn.md`.
- Every decision taken without the owner: `docs/zombie-decisions.md`.
- Bundle hooks: `docs/bundle-patches.md`.
- Try it: `index.html?zombie` (train), `?zombie&zmap=lift`, `?zombie&zbot`, `?zdaily`, `?zbench=150`.
