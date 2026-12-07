# Cleanup Candidates

Suspected dead config and assets. Nothing here has been deleted. Evidence comes from
grepping the pristine `build/base/game.js` (identical to the unpacked `assets/game.js` of
current main). Line numbers refer to that file; most code lives on very long lines (4256 =
sim/config bundle, 4746 = renderer/animation), so anchors are given as unique strings to
search for. Every item needs a manual confirmation (including the regress harness
`node tools/regress.js --check`) before removal.

## 1. Old-Mode Config In The Sim Data (Line 4256)

The block after `winRounds:Nr.rules.winRounds,maxRounds:...` is a leftover of the earlier
asymmetric "blackout / switch" mode:

- `swapEvery:9999` - effectively disables side swapping; the unused `Nr.phases.swap`,
  `warmup`, `overload` are forced to 0 by `Object.assign(Nr.phases,{warmup:0,overload:0,swap:0})`.
- `switch:{pullTime:5,resetTime:6,resetCheckpoint:.5,kitResetTime:3,radius:1.6,maxHeightDiff:1.5,discharge:{...}}`
  - the power-switch ("拉闸" / pull the breaker) configuration. Grep finds no read of
  `.switch.`, `pullTime`, `resetTime`, `resetCheckpoint` or `kitResetTime` outside this
  literal. Candidate for removal.
- `discharge:{interval:5,radius:10,revealTime:1.5}` - the "放电" (discharge) pulse that
  revealed players. Appears only inside the literal above; no `.discharge` reader found.
- `blackout:{outlineTime:0,defenderFireExposeTime:1}` - the blackout-mode outline/expose
  timers. Only occurrence is the literal.
- Map loader `Td(n)` still accepts `n.format==="blackout-map/1"` besides `"duel-map/1"`.
  Keep unless map files are confirmed to be all `duel-map/1`.

## 2. Role Skills (Line 4256)

- The role factory sets every role to `accessory:"role_"+n` and
  `skill:{id:"none",name:"",charges:0,duration:0,speedMul:1,radius:0,revealTime:0,width:0,height:0,placeDistance:0,placeRange:0}`.
  All skill fields are zeroed placeholders (`id:"none"`), so skill code paths driven by
  `charges`, `duration`, `speedMul`, `radius`, `revealTime`, `width`, `height`,
  `placeDistance`, `placeRange` are dormant.
- Role table `zD={runner:...,anchor:...,wire:...}` (anchor / runner / wire): the old
  attacker/defender/wire roles. `wire` has an empty display name. Check whether `wire`
  is referenced anywhere beyond this table.

## 3. Role Anchor Models (`role_anchor`)

- `assets/models/role_anchor.glb` (160 KB) and `role_anchor_lod1.glb` (79 KB): referenced via
  `kit:"role_anchor"` in `ht.models` and `mk=()=>ht.models.kit||"role_anchor"`, and loaded
  through the `Cs=["base"]` accessory list (`mk()+".glb"`, `mk()+kitSuffix+".glb"`). The
  `accessory:"role_"+n` value in section 2 suggests per-role models originally existed; only
  the anchor kit is shipped. If accessories are no longer shown for 1v1 modes, both files
  and the `Cs` / `mk` code are removable (verify visually first).

## 4. Unused Animation Clips In `assets/models/operator_animated.glb` (2.0 MB)

The GLB contains 41 clips (read from its JSON chunk). Game code builds clip names as
`weapon.anim + "_" + state` (for example `v+"_CrouchIdle"` / `v+"_CrouchWalk"` near
`runBlendSpeed`, line 4746). The `anim:` prefixes used by weapons in the data are only:
`Knife`, `MAC10`, `Pistol`, `Rifle`, `Sniper`.

Clips whose prefix is never referenced (grep for the prefix string yields no weapon
`anim:` value):

- `DMR_*` (CrouchIdle, CrouchWalk, Idle, Run, Walk) - 0 occurrences of "DMR" in game.js.
- `SMG_*` (5 clips) - "SMG" appears only in UI strings and class labels, never as `anim:`.
- `Shotgun_*` (5 clips) - only a dead branch `t.prefix==="Shotgun"` (line 4746); no weapon
  uses it.
- `Unarmed_Walk` - 0 occurrences of "Unarmed".

That is 16 of 41 clips. Also check whether `Sniper_*`/`Knife_*` sets are all used (all five
states each). Removing clips requires re-exporting the GLB; `assets/models/anim/speeds_measured.json`
and `sockets_viewer.json` (loaded via `ht.models.speeds` / `sockets`) may hold entries
keyed by the same clip names and should be pruned in step.

## 5. Unreferenced Or Suspicious Weapon Models

Models in `assets/models/`: `rifle_dmr.glb`, `rifle_ar.glb`, `sniper.glb`, `mac10.glb`,
`deagle.glb`, `pistol.glb`, `knife.glb`. Weapon data uses `model:"..."` names; check each
file name against `model:"` values (for example `rifle_dmr` pairs with the unused DMR
animation prefix). Not verified here beyond the animation analysis.

## 6. Other

- `helmet_lod1.glb`, `operator_lod1.glb`: used (`files:{operator:"operator_lod1",helmet:"helmet_lod1",kitSuffix:"_lod1"}`),
  keep.
- `Object.assign(Nr.phases,{warmup:0,overload:0,swap:0})`: see section 1.
