# Zombie mode

Status: round 1 is groundwork only. It adds data files and documentation. There is no zombie AI, no models, no maps and no UI yet.

## File layout

- `src/zombie/config.json` - rules and economy data (`version` 1, `economyTable` "zombie"). Data only; formulas are stored as coefficients.
- `src/zombie/weapons.json` - definitions for `negev` and `p90`, using the same field structure as the weapon entries in the game bundle (`build/base/game.js`). Flagged `zombieOnly` and `excludeFromBuyMenu`: these weapons live outside game.js and must not appear in the 1v1 buy menu.
- `docs/zombie-mode.md` and `docs/zombie-mode.zh-cn.md` - this document in English and Chinese. Keep them in sync.

## Weapons and prices

Allowed weapons: usp, deagle, p90, ak47, negev, awp.

| Weapon | Gun price | Magazine price | Notes |
|---|---|---|---|
| usp | starting pistol | $20 | 1 free magazine per wave |
| deagle | $300 | $30 | |
| p90 | $900 | $80 | |
| ak47 | $1100 | $80 | |
| negev | $1500 | $300 | 150-round box, reserve max 1 box, damage x0.75 |
| awp | $1900 | $100 | 5 rounds per magazine |

Headshot multipliers: usp, deagle, ak47 = 4; p90, awp = 2; negev = 1.5.

### AWP penetration

Damage per successive target, as a fraction of the current wave's normal-zombie max HP: 1, 1, 0.6, 0.3. Penetration stops from the 5th target. An armored zombie counts as 2 targets of thickness. The boss cannot be penetrated.

## Waves

- Zombie count = 6 + 4 x wave number.
- Zombie HP grows 8% per wave.
- Two players: count x1.6.
- 15 waves, then optional endless mode.
- Buy time is 20 s, and 40 s before waves 5, 10 and 15.

Zombie types and first wave: normal 1, runner 3, armored 5, exploder 7, boss every 5 waves.

## Rewards

Normal zombie kill: $30. Knife kill: x2.

## Ground guns

No per-player cap. Global cap of 50 dropped guns.

## weapons.json details

Field structure was copied from game.js: negev from the `ak47` entry (anchor `ak47:{headMul`), p90 from the `mac10` entry (anchor `mac10:{headMul`). The separate visual table (anchors `ak47:{hide`, `mac10:{tint`) is copied into the `visuals` key. Models: negev uses `rifle_ar` (the ak47 model), p90 uses `mac10`. The `price` field holds the zombie-mode price, not the CS2 price.

Source of values: CS2 in-game weapon values / Valve weapon data, as of 2025, from memory and not re-verified against the game.

Negev: damage 35, armor penetration 0.75, 800 RPM, 150-round magazine, reload 5.7 s, move speed 150 u/s, range modifier 0.97, headshot 1.5.
P90: damage 26, armor penetration 0.69, 857 RPM, 50-round magazine, reload 3.3 s, move speed 230 u/s, range modifier 0.86, headshot 2.

Confident: damage, armor penetration, magazine size, headshot multipliers (from the design spec), prices (from the design spec).
Less certain: RPM (800 and 857), reload times, move speeds, range modifiers, and the derived `moveMul` (negev 0.6, p90 0.96, scaled from the template).
Copied from the template, not real values: `penetration`, `range`, `drawTime`, `tag`, `class`, `killReward`, `anim`, `reserve` for negev (150, one box), `spread`, `recoil`, `ads`, `sights`, `feel`, `scope`.

## TODO

- Real recoil/spray patterns, spread and feel values (currently placeholders).
- Verify the uncertain CS2 numbers above.
- Correct `class`, `killReward` and `penetration` for negev and p90.
- Zombie AI, models, maps, UI, wave director and the buy-menu integration (later rounds).
- Wire the economy table "zombie" into the game and enforce that zombie-only weapons stay out of the 1v1 buy menu.
