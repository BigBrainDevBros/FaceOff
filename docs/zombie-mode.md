# Zombie Mode

[简体中文](zombie-mode.zh-cn.md)

Status: playable beta. Solo, solo with an AI teammate, and an experimental online duo. The main map is a moving train; the 1v1 range works as a greybox map. 15 waves, then endless. Values below are the current `src/zombie/config.json`; the balance history is in `docs/zombie-decisions.md`.

## How To Play

1. Main menu: **僵尸模式 ZOMBIES**. The zombie runtime loads on first use (a separate pack, nothing changes in 1v1 before that).
2. Pick a mode (Solo, Solo + AI teammate, Online duo (experimental)) and a map (Train, Freight lift, Range), then **Start**. The **Daily challenge** button is in the same lobby.
3. You start with a USP and $150. Between waves the train stops at a station: press `B` at the shop (the armory car door) to buy guns, magazines and utilities. During waves the shop is closed.
4. Hold out. When everybody is down and nobody can get up, the run ends.

Direct links: `index.html?zombie` (train), `?zombie&zmap=range`, `?zombie&zbot` (with AI teammate), `?zdaily` (today's daily), `?zbench=150` (benchmark).

## Rules

| Gun | Price | Magazine | Headshot | Notes |
|---|---|---|---|---|
| USP | start | $20 / 12, one free per break | x2.5 | damage x1.3 |
| Dual Berettas | $300 | $40 / 30 | x2 | two pistols, 500 rounds a minute; replaced the Desert Eagle on 2026-11-30 |
| P90 | $900 | $80 / 50 | x2 | |
| AK-47 | $1100 | $80 / 30 | x2.5 | damage x1.3 |
| Negev | $1500 | $360 / 180 | x1.5 | damage x0.65, reserve max four boxes (720), slowest gun; buy as many as you like |
| AWP | $1900 | $100 / 5 | see below | penetrates zombies; several times the damage on armoured zombies and bosses |

- Guns come empty: ammo is always bought, between waves, in the shop area.
- A second gun of a full slot goes to the ground at your feet. Ground guns keep their ammo and stay across waves (global cap 50). Zombies ignore them. Swap with `E`.
- Money: kill $30 (runner $35, exploder $45, armoured $70, boss $600), knife kills x2, clear bonus $120 + $30 per wave, at least $60 after a clear. 5 % of kills drop half a magazine for 20 s.
- AWP penetration: one bullet kills up to 4 zombies through the body and up to 7 in all; a zombie hit in the head does not use up the body count, so a line taken at head height goes through 7. Every zombie it passes takes 102 % of the current wave's normal zombie HP. An armoured body counts as two; armoured zombies take x3 with their armour ignored and bosses x4 (x8 to the head). The boss stops the bullet.
- Hit reaction: a bullet or knife hit pushes the zombie back along the shot (USP 0.08 m, P90 0.05, Negev 0.07, AK-47 0.18, Dual Berettas 0.10, AWP 0.9, knife 0.25; headshots x1.5) and slows it to 45 % speed for 0.25 s (further hits refresh the slow, they do not stack). The push stops short of walls and ledges. Armoured zombies take 40 % of the push and half the slow, bosses neither; an exploder with a lit fuse still blows up on time.
- Utilities (max 2 of a kind, 4 in total): HE $150, flash $80, smoke $100, decoy $100, molotov $180.
- Body armour (one piece, no helmet), bought in the break: light $250, medium $600, heavy $1200. It absorbs 15 / 30 / 45 % of zombie damage (zombie hits, exploder blasts, the boss; not your own molotov fire) and has 100 points that wear down by the damage absorbed; at 0 it breaks. A higher tier replaces the one you wear, the same tier repairs it (half the price times the missing share, at least $10), a lower tier is refused. Armour stays across waves and when you are downed and revived.
- Every zombie hit kicks your aim up (the shot really goes higher, then settles back): 4.0 degrees without armour, 2.4 / 1.2 / 0.3 with light / medium / heavy, more for heavy hits (boss, exploder), at most 6 degrees in total, with a small random sideways part.
- Downed players can be revived by a teammate (hold `E` 3 s, back with 40 HP). Solo: self-revive $600, one charge, gets up after 1.6 s with 60 HP and stuns zombies within 5 m. Everybody gets up and is healed when a wave is cleared.

## Waves And Zombies

- Wave size 4 + 3 x wave, HP +8 % per wave (boss: square root of that), two players x1.6.
- From wave 10 the horde: 110 + 15 per wave zombies, up to 110 alive at once (9 spawns per second), horde zombies have 60 % HP.
- Types: normal (wave 1), runner (3, fast, weak), armoured (5, body shots x0.45), exploder (7, blows up next to you and also hurts zombies), boss (waves 5, 10, 15, charges in a straight line).
- Wave 15 cleared: finish, or go endless (a boss every 5 waves).

## The Train

Front to back: cab, armory car (shop at the station-side door), passenger car, dining car, cargo car, rear platform. Stairs on the rear platform lead to the roof.

- Zombies come in at the rear, through roof hatches from wave 4, and through side windows from wave 8 while the train is in a tunnel. Active entries are marked (hatches drop dust, windows blink red), and a red light and roar warn before each wave.
- Stations: 20 s stops, 40 s before waves 5, 10 and 15 (big stations). A horn signals the next wave.
- Decoupling: hold `E` for 3 s at the lever of the last coupling (no shooting meanwhile). The last car falls behind with every zombie and ground gun in it. At most 3 times (cargo, dining, passenger). Big stations sell **Add a car** ($2500): the last dropped car comes back, empty.

## The Freight Lift

An optional second map: a 12 x 12 m open platform rising up a shaft, stopping at a lit landing in every break. Zombies climb over the edge at the striped gates: north and south from wave 1, east from wave 3, west from wave 5. The shop is the supply cage in the south-east corner. It is harder than the train (no cars to fall back to and no decoupling).

## Mods

At the big stations before waves 5, 10 and 15, pick one of three (press `B`). The offers depend on the run seed, so both players in a duo and everybody in a daily see the same ones.

Extended mags, Blood knife, Arms cache, Speed loader, Overpenetration, Headhunter, Run and gun, Utility pouch, Payday, Field medic, Pistolero. Descriptions are in the game.

## AI Teammate And Online Duo

- **Solo + AI teammate:** the teammate fights, follows you, revives you and has free ammo (it still buys guns). Its skill follows the bot difficulty setting. Waves are sized for two players.
- **Online duo (experimental):** both players open the zombie lobby and pick Online duo first; then the host creates a normal online room, chooses **Zombie co-op (beta)** as the mode and a map. Only the 1v1 maps are offered; the train is solo / AI teammate for now. Not tested over a real connection yet.

## Daily Challenge

Same run for everybody on the same day in Beijing time (UTC+8; the day changes at midnight Beijing time, 16:00 UTC): train map, a seed from the date and one modifier (plain, tin day, sprint day, lean day, blood moon). Solo only. Results stay in your browser; the end screen gives a line to copy and share.

## Models And Kill Feedback

- The Negev, the P90, the decoy and the molotov are built in code (`src/zombie/client/modelkit.js`); nothing is downloaded. They use the frame of the base guns: +z towards the muzzle, +y up, +x to the shooter's left, metres. Hand poses come from the closest base gun (Negev: AK-47, P90: MAC-10), so grips and fore-ends are placed where those hands already are.
- `client/guns.js` installs them when a run starts: first- and third-person guns, guns on the ground, held and thrown utilities, and the inventory-strip silhouettes and names (bundle patches P24 and P25).
- `node tools/zombie-models.js` prints triangle counts and bounds; `--obj DIR` writes `.obj` files for a look. Budgets: 3000 triangles per gun, 700 per utility.
- Kill feedback lives in `client/fx.js`: blood and spark bursts along the shot, hit flinch, corpses thrown by the killing shot, headshot pops, floating money, kill streaks, multi-kill callouts, exploder blasts with camera shake. Particles, corpses and floating texts are capped and halve automatically when frame time gets bad.

## For Developers

- Code: readable modules in `src/zombie/` (sim: `waves.js`, `zombies.js`, `combat.js`, `shop.js`, `perks.js`, `coop.js`, `items.js`, `train.js`, `trainmap.js`, `daily.js`, `brain.js`; client: `client/*.js`). Load order: `src/zombie/manifest.json`. `assets/game.js` only has small hooks, each listed in `docs/bundle-patches.md`.
- Build: `bash tools/build-zombie.sh` (patches, packs `assets/zombie-pack.js`, verifies).
- Tests (all in CI): `tools/regress.js --check` and `--check --with-zombie` (the 1v1 hashes must not change), `tools/zombie-dry-run.js`, `tools/zombie-rules-test.js`, `tools/zombie-features-test.js`, `tools/zombie-determinism-test.js`, `tools/zombie-balance.js --ci`.
- Balance: `node tools/zombie-balance.js --map train --seeds 8 [--perk <mod>] [--set path=json]`.
- Performance: `node tools/zombie-bench.js` (sim only) and `index.html?zbench=N` (render + sim). Results in `docs/zombie-progress.md`.
- Weapon sources for Negev and P90: `docs/zombie-weapon-sources.md`.
