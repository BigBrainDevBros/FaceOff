# Zombie mode progress log

Branch `feat/zombie-mode`. One entry per milestone (newest last). "Not measured" marks things that could not be verified here.

## M0 - round-1 wrap-up (2026-11-28)
- `tools/regress.js` now plays every case to the end of the match (limit 60000 ticks; all 9 cases end between 14.7k and 25.1k ticks). Baseline rewritten from the unmodified main bundle. New flag `--with-zombie` loads the zombie runtime first; hashes must stay identical (CI runs both).
- New patch tooling: `tools/bundle-patches.js` (patch list), `tools/apply-patches.js` (apply / `--doc`), `tools/build-zombie.sh` (base -> patches -> packs -> verify -> doc section).
- P11: `_foEnemy` uses teams in zombie mode (co-op partner is never an enemy). P13: all zombie-mode players on team 0. P11b: zombie mode accepts 1-2 players.
- Tests: 9/9 regression hashes unchanged with and without the zombie runtime loaded, `node --check`, `pack.py verify --check-roundtrip`.

## M1 - solo greybox on the range (2026-11-28)
- Lazy zombie pack: `assets/zombie-pack.js` (about 70 KB) holds everything under `src/zombie/` except `entry.js`; it is loaded only when the player enters zombie mode (`tools/pack.py` writes and verifies it; boot.js TOTAL is unchanged for 1v1). Patch P19 adds the only client entry point; P20-P23 keep the 1v1 settings, bot, player list and account stats untouched in zombie runs.
- Menu entry, lobby (solo / solo + AI teammate / online duo), HUD (wave, zombies left, timer, kills), shop panel (B, keys 1-9), hitmarkers, money pops, end screen with records in localStorage.
- Sim: flow field on a layered nav grid, crawl-in, melee, per-part hit detection with per-gun headshot multipliers, wave machine (intermission -> warning -> combat -> clear bonus), kill money.
- Tested in headless Chromium (swiftshader) with manual sim stepping: menu entry loads the pack, zombies render and walk to the player, the shop opens without the pause page and refuses buys with a "not enough money" toast, Esc closes it, the end screen appears after death. A 1v1 `?auto` match still starts without loading the zombie runtime.
- Tests: regression 9/9 unchanged (with and without the zombie runtime), zombie dry run deterministic, `pack.py verify --check-roundtrip`.
- Not measured: real-browser frame rate, real mouse/pointer-lock behaviour.

## M2 - shop, ammo, six guns, AWP penetration, ground guns (2026-11-28)
- Shop rules in `src/zombie/shop.js`: guns come without ammo, magazines only between waves and only in the shop area, the USP gets one free magazine per break, extra guns of a full slot go to the ground (any number of Negevs, global cap 50 ground guns), ground guns keep their ammo and stay across waves, zombies ignore them.
- Negev / P90 now have their own spray patterns (Negev: hard climb and wobble for 13 shots, then a tight plateau; P90: soft climb). Base numbers follow CS2, see `docs/zombie-weapon-sources.md`.
- New test `tools/zombie-rules-test.js` (in CI): 62 checks of the fixed rules on the real sim - prices / magazine sizes / headshot multipliers of all six guns, Negev x0.75 damage, 5.7 s reload, slowest gun, one-box reserve, no ammo during a wave, ground-gun cap, ammo stays with a dropped gun, free USP magazine, money floor after a clear, and the AWP table (body 2 kills / 60 % / 30 % / stop, head 3 kills / 60 % / stop, armoured = 2 targets, boss stops the bullet, AWP mod pierces one more).
- Fixed: `combat.kill` crashed when called without the info argument.
