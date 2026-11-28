# Zombie mode progress log

Branch `feat/zombie-mode`. One entry per milestone (newest last). "Not measured" marks things that could not be verified here.

## M0 - round-1 wrap-up (2026-11-28)
- `tools/regress.js` now plays every case to the end of the match (limit 60000 ticks; all 9 cases end between 14.7k and 25.1k ticks). Baseline rewritten from the unmodified main bundle. New flag `--with-zombie` loads the zombie runtime first; hashes must stay identical (CI runs both).
- New patch tooling: `tools/bundle-patches.js` (patch list), `tools/apply-patches.js` (apply / `--doc`), `tools/build-zombie.sh` (base -> patches -> packs -> verify -> doc section).
- P11: `_foEnemy` uses teams in zombie mode (co-op partner is never an enemy). P13: all zombie-mode players on team 0. P11b: zombie mode accepts 1-2 players.
- Tests: 9/9 regression hashes unchanged with and without the zombie runtime loaded, `node --check`, `pack.py verify --check-roundtrip`.
