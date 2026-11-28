# Bot Difficulty And Collision Reports

[简体中文](bot-ai-and-ballistics.zh-cn.md) · [Player Guide](home.md)

Practice offers four bot difficulty settings. To compare them, keep the arena, starting position and build the same and record the selected setting for each round. A single outcome cannot distinguish a difficulty change from variation between rounds.

## Difficulty Tiers

All four tiers use the same damage, health, armor and spread rules as the player. They differ in reaction range, aim skill and, above all, the decisions they make.

- **Easy:** takes direct routes, stops unevenly before shooting, forgets an unseen opponent after about 2.5 seconds and almost never throws grenades or turns away from flashes.
- **Normal:** counter-strafes, buys by economy, clears angles one at a time and adjusts its route based on the last 2 rounds.
- **Hard:** opens areas with flashes, smokes and HE grenades, jiggle-peeks to bait an AWP shot and wide-peeks during the bolt cycle, and counters your habits from the last 4 rounds.
- **Pro:** reacts to a new sighting within 180 to 240 milliseconds, pre-aims at head level, fakes one route with loud footsteps before walking silently to another, estimates your economy from round results, moves right after each 2-second expose ping and remembers where you tend to stand.

For a collision report, record the arena, landmark, camera position and whether the visible obstacle agreed with the movement or hit result. A screenshot from each side of the same obstacle makes mismatches easier to locate. For an online report, identify which view belonged to the host. Omit room codes and account details.

The difficulty model and collision specification are tracked in [issue 13](https://github.com/BigBrainDevBros/FaceOff/issues/13). Use that issue to distinguish documented behavior from changes under discussion.
