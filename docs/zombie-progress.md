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
