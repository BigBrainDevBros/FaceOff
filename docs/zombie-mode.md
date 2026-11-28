# Zombie mode

[简体中文](zombie-mode.zh-cn.md)

Status: playable beta. Solo, solo with an AI teammate, and an experimental online duo. The main map is a moving train; the 1v1 range works as a greybox map. 15 waves, then endless. Values below are the current `src/zombie/config.json`; the balance history is in `docs/zombie-decisions.md`.

## How to play

1. Main menu: **僵尸模式 ZOMBIES**. The zombie runtime loads on first use (a separate pack, nothing changes in 1v1 before that).
2. Pick a mode (Solo, Solo + AI teammate, Online duo (experimental)) and a map (Train, Freight lift, Range), then **Start**. The **Daily challenge** button is in the same lobby.
3. You start with a USP and $150. Between waves the train stops at a station: press `B` at the shop (the armory car door) to buy guns, magazines and utilities. During waves the shop is closed.
4. Hold out. When everybody is down and nobody can get up, the run ends.

Direct links: `index.html?zombie` (train), `?zombie&zmap=range`, `?zombie&zbot` (with AI teammate), `?zdaily` (today's daily), `?zbench=150` (benchmark).

## Rules

| Gun | Price | Magazine | Headshot | Notes |
|---|---|---|---|---|
| USP | start | $20 / 12, one free per break | x4 | |
| Desert Eagle | $300 | $30 / 7 | x4 | |
| P90 | $900 | $80 / 50 | x2 | |
| AK-47 | $1100 | $80 / 30 | x4 | |
| Negev | $1500 | $300 / 150 | x1.5 | damage x0.75, reserve max one box, slowest gun; buy as many as you like |
| AWP | $1900 | $100 / 5 | x2 | penetrates zombies, see below |

- Guns come empty: ammo is always bought, between waves, in the shop area.
- A second gun of a full slot goes to the ground at your feet. Ground guns keep their ammo and stay across waves (global cap 50). Zombies ignore them. Swap with `E`.
- Money: kill $30 (runner $35, exploder $45, armoured $70, boss $600), knife kills x2, clear bonus $120 + $30 per wave, at least $60 after a clear. 5 % of kills drop half a magazine for 20 s.
- AWP penetration (share of the current wave's normal zombie HP): body 102 %, 102 %, 60 %, 30 %, then the bullet stops; head 102 %, 102 %, 102 %, 60 %. An armoured zombie counts as two targets; the boss stops the bullet.
- Utilities (max 2 of a kind, 4 in total): HE $300, flash $150, smoke $200, decoy $200, molotov $350.
- Downed players can be revived by a teammate (hold `E` 3 s, back with 40 HP). Solo: self-revive $600, one charge, gets up after 1.6 s with 60 HP and stuns zombies within 5 m. Everybody gets up and is healed when a wave is cleared.

## Waves and zombies

- Wave size 4 + 3 x wave, HP +8 % per wave (boss: square root of that), two players x1.6.
- From wave 10 the horde: 110 + 15 per wave zombies, up to 50 alive at once, horde zombies have 60 % HP.
- Types: normal (wave 1), runner (3, fast, weak), armoured (5, body shots x0.45), exploder (7, blows up next to you and also hurts zombies), boss (waves 5, 10, 15, charges in a straight line).
- Wave 15 cleared: finish, or go endless (a boss every 5 waves).

## The train

Front to back: cab, armory car (shop at the station-side door), passenger car, dining car, cargo car, rear platform. Stairs on the rear platform lead to the roof.

- Zombies come in at the rear, through roof hatches from wave 4, and through side windows from wave 8 while the train is in a tunnel. Active entries are marked (hatches drop dust, windows blink red), and a red light and roar warn before each wave.
- Stations: 20 s stops, 40 s before waves 5, 10 and 15 (big stations). A horn signals the next wave.
- Decoupling: hold `E` for 3 s at the lever of the last coupling (no shooting meanwhile). The last car falls behind with every zombie and ground gun in it. At most 3 times (cargo, dining, passenger). Big stations sell **Add a car** ($2500): the last dropped car comes back, empty.

## The freight lift

An optional second map: a 12 x 12 m open platform rising up a shaft, stopping at a lit landing in every break. Zombies climb over the edge at the striped gates: north and south from wave 1, east from wave 3, west from wave 5. The shop is the supply cage in the south-east corner. It is harder than the train (no cars to fall back to and no decoupling).

## Mods

At the big stations before waves 5, 10 and 15, pick one of three (press `B`). The offers depend on the run seed, so both players in a duo and everybody in a daily see the same ones.

Extended mags, Blood knife, Arms cache, Speed loader, Overpenetration, Headhunter, Run and gun, Utility pouch, Payday, Field medic, Pistolero. Descriptions are in the game.

## AI teammate and online duo

- **Solo + AI teammate:** the teammate fights, follows you, revives you and has free ammo (it still buys guns). Its skill follows the bot difficulty setting. Waves are sized for two players.
- **Online duo (experimental):** both players open the zombie lobby and pick Online duo first; then the host creates a normal online room, chooses **Zombie co-op (beta)** as the mode and a map. Only the 1v1 maps are offered; the train is solo / AI teammate for now. Not tested over a real connection yet.

## Daily challenge

Same run for everybody on the same UTC day: train map, a seed from the date and one modifier (plain, tin day, sprint day, lean day, blood moon). Solo only. Results stay in your browser; the end screen gives a line to copy and share.

## For developers

- Code: readable modules in `src/zombie/` (sim: `waves.js`, `zombies.js`, `combat.js`, `shop.js`, `perks.js`, `coop.js`, `items.js`, `train.js`, `trainmap.js`, `daily.js`, `brain.js`; client: `client/*.js`). Load order: `src/zombie/manifest.json`. `assets/game.js` only has small hooks, each listed in `docs/bundle-patches.md`.
- Build: `bash tools/build-zombie.sh` (patches, packs `assets/zombie-pack.js`, verifies).
- Tests (all in CI): `tools/regress.js --check` and `--check --with-zombie` (the 1v1 hashes must not change), `tools/zombie-dry-run.js`, `tools/zombie-rules-test.js`, `tools/zombie-features-test.js`, `tools/zombie-determinism-test.js`, `tools/zombie-balance.js --ci`.
- Balance: `node tools/zombie-balance.js --map train --seeds 8 [--perk <mod>] [--set path=json]`.
- Performance: `node tools/zombie-bench.js` (sim only) and `index.html?zbench=N` (render + sim). Results in `docs/zombie-progress.md`.
- Weapon sources for Negev and P90: `docs/zombie-weapon-sources.md`.
