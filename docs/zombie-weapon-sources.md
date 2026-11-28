# CS2 base stats: Negev and P90

Researched 2026-11-28. Values are base (unarmored body-shot) stats. "not found" = no source gave it.

| Stat | Negev | P90 | Sources / notes |
|---|---|---|---|
| Base damage | 35 | 26 | [1][2][3][4] |
| Armor penetration | 71% (csdb says 75%) | 69% | Negev: [1][2] 71 vs [5] 75 (disagree). P90: [1][3][4][5] |
| Fire rate (RPM) | 800 | 857 (857.14) | [1][2][3][4][5] |
| Magazine | 150 | 50 | all |
| Reserve ammo | 300 [4]; 200 [5]; 450 total [1] | 100 [4][5]; 150 total [1] | Sources disagree for Negev. [1] lists "2 magazines (450 total)" and P90 "150 total", which looks like a loaded-mag-inclusive count under a March 2026 reserve model. Treat Negev reserve as unresolved. |
| Reload time (s) | 5.7 | 3.3 [1]; 3.37 [4]; 3.4 [5][6] | [1][4][5] |
| Movement speed (units/s) | 150 | 230 | [1][2][3][4] |
| Range modifier (per 500 u) | 0.97 | 0.86 | Negev [2][5]; P90 [3][5]. [1] states falloff as 3% / 14%, consistent. |
| Headshot multiplier | 4x | 4x | [1][2][3][5] |
| Price | $1,700 | $2,350 | [1][2][3][4][6] |
| Kill reward | $300 | $300 | [1][2][3][4][6] |
| Standing inaccuracy | 0.0102 | 0.0137 | [5] only |
| Crouching inaccuracy | 0.0076 | 0.0102 | [5] only |
| Moving/running inaccuracy | 0.159 | 0.031 | [5] only; labelled "moving" |

## Negev spray behavior
- Qualitative: very inaccurate at the start of continuous fire, then recoil settles and the stream stays tight until the trigger is released ([5], [6], [7]).
- Duration: [5] says "after about one second" of continuous fire (about 13 shots at 800 RPM). The Fandom wiki ([6]) says recoil is eliminated "after the first 15 rounds" in its body text, but its overview cites the first 10 shots. Rough answer: about 10-15 shots, about 1 s. No datamined numeric curve was found.
- Also: 150 units/s run speed drops to about 75 while firing (CS:GO figure, [6]).

## Caveats
- Source [1] says its data was checked 2026-07-20 against a community spreadsheet with a weapon baseline dated 2026-03-18. No other source gave a patch or date.
- The Fandom wiki ([6]) and Liquipedia ([8]) pages mostly carry CS:GO-era data, so they are used for cross-checking only. Liquipedia gave no usable CS2 values for the Negev and was inconsistent on P90 price.
- Blitz ([7]) lists armor penetration as "7,100%" and "6,900%". These look like 71% and 69% with a formatting error (they match [1]).
- Damage-by-distance example ([2]): Negev body 35 at 0 m, 34 at 10 m, 33 at 20 m; head 140, 137, 133.

## Sources
1. https://tradeit.gg/blog/cs2-weapon-stats/
2. https://metabot.gg/cs2/weapon/negev/overview
3. https://metabot.gg/cs2/weapon/p90/overview
4. https://blitz.gg/cs2/database/weapons/weapon_p90/overview (and https://blitz.gg/cs2/database/weapons/weapon_negev/overview)
5. https://csdb.gg/weapon/negev and https://csdb.gg/weapon/p90
6. https://counterstrike.fandom.com/wiki/Negev and https://counterstrike.fandom.com/wiki/P90
7. https://blitz.gg/cs2/database/weapons/weapon_negev/overview
8. https://liquipedia.net/counterstrike/Negev and https://liquipedia.net/counterstrike/P90
