# Bundle Patches (`build/unpacked/assets/game.js`)

Base: build/base/game.js (pristine). All patches are on line 4256 (the simulation line) and lie inside the headless slice `var Nr={` .. `var av={`. Each is a single unique-string replacement; replay them in order. A replay script equivalent to this document is a simple loop of `assert s.count(before)==1; s=s.replace(before,after)`.

## Size

- `diff build/base/game.js build/unpacked/assets/game.js | grep -c '^[<>]'` = 2 (one physical line changed: line 4256).
- Characters: 1843634 -> 1844400 bytes, +766 characters, in 10 snippet replacements.

## Hook API

- `globalThis._foHooks.modes[gameMode]` : ModeConfig, looked up by `_foModeCfg` in `_foMode` and in `vT` (`_foMc`). Fields read: `refillAmmoOnRound`, `clearDropsOnRound`, `bulletContinuesAfterHit`. Declared, not yet read: `economyTable`, `allowedWeapons`, `minPlayers`, `maxPlayers`.
- `globalThis._foHooks.step(sim, commands)` : called at the end of every sim tick (`he`) when `_foMc` is set.
- Populated by src/zombie/mode.js. With `_foHooks` absent, gameMode "zombie" falls back to "classic" and nothing changes.

## Verification

- `node --check build/unpacked/assets/game.js`
- Full bot matches for classic/mirror/escalation on two maps, hashing `JSON.stringify(sim.state)` every 600 ticks: identical between base and patched bundle, with and without src/zombie/mode.js loaded.
- `node src/zombie/dry-run.js` : 1-player zombie sim, 600 ticks, exit 0.

## Patches

### P1. Hook dispatcher, enemy query, zombie-aware `_foMode`

Anchor: Top-level, line 4256, existing `function _foMode` (just after the `_FO_MIR` table).

Before:

```js
function _foMode(m){return m==="mirror"||m==="escalation"?m:"classic"}
```

After:

```js
function _foH(){return typeof globalThis!="undefined"&&globalThis._foHooks||null}function _foModeCfg(m){let h=_foH();return h&&h.modes&&h.modes[m]||null}function _foCall(k,a,b){let h=_foH();return h&&typeof h[k]=="function"?h[k](a,b):void 0}var _FO_NOBODY={alive:!1,pos:[0,0,0],crouched:!1,yaw:0};function _foEnemies(st,p){return st.players.filter(q=>q!==p&&q.team!==p.team)}function _foEnemy(st,p){return st.players.length===2?st.players[1-p.id]:_foEnemies(st,p)[0]||_FO_NOBODY}function _foMode(m){return m==="zombie"&&_foModeCfg(m)?m:m==="mirror"||m==="escalation"?m:"classic"}
```

Why: Adds the only hook entry points: `_foH()` returns `globalThis._foHooks` or null (guarded with `typeof globalThis`, safe in Node and browser); `_foModeCfg(m)` returns `_foHooks.modes[m]`; `_foCall(k,a,b)` calls `_foHooks[k]` if it is a function. `_foEnemies(state,p)` returns all players on other teams; `_foEnemy(state,p)` keeps the exact old `players[1-p.id]` lookup when there are exactly 2 players, otherwise the first enemy or the dead stub `_FO_NOBODY` (so bullet/melee code that reads `.alive` does not crash with 1 player). `_foMode` returns "zombie" only if a zombie ModeConfig is registered; otherwise unchanged. Note `_foMode` is also used by UI/net code; with no hooks those still see "classic" for "zombie".

### P2. Active mode config

Anchor: `function vT` (sim constructor), first `let` statement.

Before:

```js
let s="1v1",gm=_foMode(vO&&vO.gameMode),
```

After:

```js
let s="1v1",gm=_foMode(vO&&vO.gameMode),_foMc=gm==="zombie"?_foModeCfg(gm):null,
```

Why: `_foMc` is the active ModeConfig, non-null only for gameMode "zombie" with hooks registered. Every other patch tests `_foMc` first, so classic/mirror/escalation never touch the hook objects.

### P3. Player count 1 to 4

Anchor: `function vT`, the player-count check right after `x=(I,$)=>...` emitter.

Before:

```js
if(i=i||sv(n),i.length!==2)throw
```

After:

```js
if(i=i||sv(n),_foMc?i.length<1||i.length>4:i.length!==2)throw
```

Why: Task 1. Zombie accepts 1..4 players; all other modes still require exactly 2 with the same error message.

### P4. Opponent lookup

Anchor: `function vT`, helper arrow `F` (between `C=I=>WS(...)` and `function A(I,$)`). Used by the hitscan loop (`Qe=F(I)`) and melee (`ce=F(I)`).

Before:

```js
F=I=>y.players[1-I.id];
```

After:

```js
F=I=>_foEnemy(y,I);
```

Why: Task 2. In 2-player games `_foEnemy` returns `y.players[1-I.id]`, identical object. The bot controller `IT` and UI/HUD/net code (`[1-r]`, `matchPoint[1-e.team]` etc.) were left alone.

### P5. Gate drop clearing on round reset

Anchor: `function vT` > `function se()` (round reset), after `y.smokes.length=0;`.

Before:

```js
for(let I of y.drops)x("drop:remove",{id:I.id});y.drops.length=0,y.breakables.forEach(
```

After:

```js
if(!_foMc||_foMc.clearDropsOnRound!==!1){for(let I of y.drops)x("drop:remove",{id:I.id});y.drops.length=0}y.breakables.forEach(
```

Why: Task 3. Skips the drop:remove events and clearing only when the mode config says `clearDropsOnRound:false`.

### P6. Gate ammo refill on round reset

Anchor: `function vT` > `function se()`, inside `for(let I of y.players)` after `I.roundKills=0;`.

Before:

```js
I.roundKills=0;for(let V in I.ammo)I.ammo[V].mag=
```

After:

```js
I.roundKills=0;if(!_foMc||_foMc.refillAmmoOnRound!==!1)for(let V in I.ammo)I.ammo[V].mag=
```

Why: Task 3. Skips the per-round mag/reserve refill only when `refillAmmoOnRound:false`.

### P7. Bullet continues after character hit (interface)

Anchor: `function vT`, hitscan loop `for(let rs=0;rs<10;rs++)`, end of the `if(Ri&&Ri.t<oc){...}` player-hit branch.

Before:

```js
penetrated:Fs>0,distance:+mr.toFixed(2)});break}
```

After:

```js
penetrated:Fs>0,distance:+mr.toFixed(2)});if(!(_foMc&&_foMc.bulletContinuesAfterHit))break}
```

Why: Task 5. Default (flag absent) = `break` as before. Caveat: setting the flag true today would re-raycast from the same origin and hit the same target again (up to 10 iterations); a real penetration implementation must advance `ke`/`Ai`/`xn` past the victim and track already-hit targets. Not implemented.

### P8. Step tolerates a missing second player

Anchor: `function vT` > `function he(I)` (sim step), the `D.alive`/`D.hp` fill.

Before:

```js
D.alive[0]=Y[0].alive,D.alive[1]=Y[1].alive,D.hp[0]=Math.max(0,Y[0].hp),D.hp[1]=Math.max(0,Y[1].hp),
```

After:

```js
D.alive[0]=Y[0].alive,D.alive[1]=!!Y[1]&&Y[1].alive,D.hp[0]=Math.max(0,Y[0].hp),D.hp[1]=Y[1]?Math.max(0,Y[1].hp):0,
```

Why: Needed for 1-player zombie. `alive` is always a boolean, so `!!Y[1]&&Y[1].alive` equals `Y[1].alive` whenever Y[1] exists; hp likewise. Match logic `YS` still only knows two slots (index 0/1).

### P9. Step loop null-guard + per-step hook

Anchor: `function he(I)`, end: player loop and `fe()`.

Before:

```js
let V=Y[y.tick&1?1-pe:pe];V.alive&&qe(V,I&&I[V.id]||z)}fe()}}
```

After:

```js
let V=Y[y.tick&1?1-pe:pe];V&&V.alive&&qe(V,I&&I[V.id]||z)}fe(),_foMc&&_foCall("step",Ze,I)}}
```

Why: Task 4. `V&&` guards the 2-slot player loop; `_foCall("step",Ze,I)` (sim object, commands) runs after `fe()` each tick, only when `_foMc` is set. `Ze` is the sim object, declared later in vT but initialised before any step.

### P10. Empty enemies list

Anchor: `function vT`, right after the `let y={tick:0,...,mode:s},v=[];` state literal.

Before:

```js
nextId:1,mode:s},v=[];
```

After:

```js
nextId:1,mode:s},v=[];_foMc&&(y.enemies=[]);
```

Why: Task 4. `state.enemies=[]` exists only in zombie mode so the 1v1 state/snapshot shape is unchanged.

# Round 2 (Zombie Mode)

Source of truth: `tools/bundle-patches.js` (applied by `node tools/apply-patches.js`, whole rebuild by `tools/build-zombie.sh`). The section below is generated from it by `node tools/apply-patches.js --doc`; do not edit it by hand. Every new branch is gated by `_foMc` (zombie ModeConfig active), `gm==="zombie"` or `st.enemies` (zombie-only state key), so classic/mirror/escalation run the old code; `node tools/regress.js --check` and `--check --with-zombie` prove it on 9 full matches.

<!-- round2:begin -->
Patch count: 16. The bundle is now 1848318 bytes. P15 was rewritten inside the bundle by the later 3v3 change, so its text below is historical.

### P11. Enemy lookup by team in zombie mode

Before:

```js
function _foEnemy(st,p){return st.players.length===2?
```

After:

```js
function _foEnemy(st,p){return st.enemies?_foEnemies(st,p)[0]||_FO_NOBODY:st.players.length===2?
```

Why: M0. `state.enemies` only exists in zombie mode (P10). There, the opponent is the first player of another team, else the dead stub, so a co-op partner is never an enemy. 1v1 states have no `enemies` key, so the old `players[1-id]` path is unchanged.

### P11b. Zombie mode: at most 2 players

Before:

```js
_foMc?i.length<1||i.length>4:
```

After:

```js
_foMc?i.length<1||i.length>2:
```

Why: M0. Zombie mode is solo or 2-player co-op (the per-tick player loop only drives slots 0 and 1).

### P12. Zombie data override

Before:

```js
function vT({data:n,map:e,seed:t=1,players:i,options:vO={}}){
```

After:

```js
function vT({data:n,map:e,seed:t=1,players:i,options:vO={}}){{let _zc=_foMode(vO&&vO.gameMode)==="zombie"?_foModeCfg("zombie"):null;_zc&&_zc.data&&(n=_zc.data(n,vO))}
```

Why: Lets the zombie ModeConfig hand the sim a cloned data table (extra weapons negev/p90, zombie economy, decoy/molotov, zombie head multipliers). The global `Bi` table is never mutated by this path.

### P13. All zombie-mode players on team 0

Before:

```js
team:(I.team!=null?I.team:$%2),isBot
```

After:

```js
team:_foMc?0:(I.team!=null?I.team:$%2),isBot
```

Why: Co-op: both humans are on the same team, so `_foEnemy` (P11) finds no human enemy and friendly fire by bullets is off. (Anchor updated after the 3v3 mode changed the default team expression from `$` to `I.team!=null?I.team:$%2`.)

### P14. Match state machine hook

Before:

```js
Ge(YS($,r,c,D))
```

After:

```js
Ge(_foMc&&_foMc.match?_foMc.match(Ze,D):YS($,r,c,D))
```

Why: Zombie waves replace the 1v1 round machine (`YS`), which ended a round instantly with one player. The hook returns the same kind of event list, which `Ge` emits.

### P15. Hitscan trace hook

Before:

```js
r.hitbox):null;if(Ri&&Ri.t<oc){
```

After:

```js
r.hitbox):null;if(_foMc&&_foMc.trace&&_foMc.trace(Ze,I,$,Y,ke,We,oc,Ai,Fo,St,rs,Me,Se))break;if(Ri&&Ri.t<oc){
```

Why: Per ray segment (origin `ke`, dir `We`, free length `oc`, travelled `Ai`, wall-penetration multiplier `Fo`) the hook tests zombies, applies damage and pushes traces into `St`. It returns true when the bullet stopped inside a zombie. AWP zombie penetration is handled entirely inside the hook, so the round-1 flag `bulletContinuesAfterHit` stays unused (its re-hit caveat no longer matters).

### P16. Melee hook

Before:

```js
T(I,De),Ll(I.yaw,I.pitch,We);let Se=h.raycast(De,We,V.range)
```

After:

```js
T(I,De),Ll(I.yaw,I.pitch,We);if(_foMc&&_foMc.melee&&_foMc.melee(Ze,I,$,Y,V,pe,De,We))return;let Se=h.raycast(De,We,V.range)
```

Why: Knife against zombies. When the hook hits a zombie it does the bookkeeping (`lastShotAt`, `nextFireAt`, `weapon:fire`) itself and returns true; otherwise the normal knife code runs.

### P17. Buy hook

Before:

```js
function Rt(I,$){
```

After:

```js
function Rt(I,$){if(_foMc&&_foMc.buy)return void _foMc.buy(Ze,I,$);
```

Why: Zombie shop (guns without ammo, magazines, utilities, actions such as picking a mod) goes through the existing command `buy` list, so it works offline, with bots and over the network without new command fields.

### P18. Expose sim internals to the zombie module

Before:

```js
useAction:I=>I.alive&&ye(I)>=0?"pickup":null};return Ge($e),Ze}
```

After:

```js
useAction:I=>I.alive&&ye(I)>=0?"pickup":null};_foMc&&(Ze._fo={give:(p,w,s)=>Rh(p,w,n,s),take:Eh,drop:Ne,pick:Ye,near:ye,sw:te,dmg:Ve,kill:ze,emit:x,pred:()=>!!f,hitbox:tv,eye:T,spread:we,respawn:se});_foMc&&_foMc.init&&_foMc.init(Ze);return Ge($e),Ze}
```

Why: Internal helpers (give/take weapon, spawn a ground gun, damage, emit with prediction awareness) are closures inside `vT`; the zombie module reaches them through `sim._fo`, which only exists in zombie mode. `init` runs once before the first event is emitted.

### P19. Client: zombie loader module

Before:

```js
var fu=[GT,Lk,Nk,zk,Gk,PE,cE,ME,oA,CR,PR,e3,nR,eR,cR,bR,wR];
```

After:

```js
var _foZL={name:"zombie",m:null,async init(b){try{let r=await fetch("assets/zombie/entry.js");if(!r.ok)return;let c=await r.text(),u=URL.createObjectURL(new Blob([c],{type:"text/javascript"}));try{await import(u)}catch(e){let s=document.createElement("script");s.textContent=c;document.head.appendChild(s)}finally{URL.revokeObjectURL(u)}let h=_foH();_foZL.m=h&&h.client||null;_foZL.m&&_foZL.m.init&&await _foZL.m.init(b)}catch(e){console.error("[zombie]",e)}},onMapChange(b){return _foZL.m&&_foZL.m.onMapChange&&_foZL.m.onMapChange(b)},onMatchStart(b){_foZL.m&&_foZL.m.onMatchStart&&_foZL.m.onMatchStart(b)},onMatchEnd(b){_foZL.m&&_foZL.m.onMatchEnd&&_foZL.m.onMatchEnd(b)},update(t,b){_foZL.m&&_foZL.m.update&&_foZL.m.update(t,b)}};var fu=[GT,Lk,Nk,zk,Gk,PE,cE,ME,oA,CR,PR,e3,nR,eR,cR,bR,wR,_foZL];
```

Why: Only client entry point. Loads the small `assets/zombie/entry.js` (menu entries, lazy loader) and forwards the client module callbacks to `_foHooks.client`. The zombie runtime and its resources sit in a separate pack loaded on first entry into zombie mode. If entry.js is missing the module does nothing.

### P20. Client: do not persist zombie as the default mode/map

Before:

```js
!se&&!K&&(i.get("mapId")!==b.mapId
```

After:

```js
!se&&!K&&gm!=="zombie"&&(i.get("mapId")!==b.mapId
```

Why: Starting a zombie run must not change the saved 1v1 map / difficulty / mode settings.

### P21. Client: zombie player list

Before:

```js
sv(Bi,{spectate:se,botName:Bi.bots.names[ze%Bi.bots.names.length]})
```

After:

```js
(gm==="zombie"&&_foModeCfg(gm).players?_foModeCfg(gm).players(J,Bi):sv(Bi,{spectate:se,botName:Bi.bots.names[ze%Bi.bots.names.length]}))
```

Why: Solo = 1 player, solo + AI teammate = 2. Other modes unchanged.

### P22. Client: zombie bot controller

Before:

```js
b.bots=We||!Xe.length?
```

After:

```js
b.bots=gm==="zombie"&&!We&&_foModeCfg(gm).bots?_foModeCfg(gm).bots(b.sim,J,ue,ze):We||!Xe.length||gm==="zombie"?
```

Why: Zombie mode never starts the 1v1 duel bot against the player; the AI teammate controller comes from the zombie module.

### P23. Client: zombie runs are not account matches

Before:

```js
counts(n){return!n.spectate&&n.localId>=0&&!n.params.has("auto")}
```

After:

```js
counts(n){return n.gameMode!=="zombie"&&!n.spectate&&n.localId>=0&&!n.params.has("auto")}
```

Why: The account module records every match against "the opponent" (players[1-id]) for career stats and rank. Zombie runs have no opponent and must not change 1v1 stats; they keep their own records (localStorage, zombie module).

### P24. Client: HUD icons for zombie-only items

Before:

```js
function Zs(n,e=""){let t=n+"|"+e;if(bb[t])return bb[t];let i="";if(Ig[n])i=Ig[n];
```

After:

```js
function Zs(n,e=""){let t=n+"|"+e;if(bb[t])return bb[t];let i="",_zi=!Ig[n]&&!s6[n]&&!i6[n]?_foCall("icon",n):null;_zi&&(_zi.name&&(Aa[n]=_zi.name),_zi.nade?Ig[n]=_zi.nade:(s6[n]={base:n},i6[n]=_zi));if(Ig[n])i=Ig[n];
```

Why: The inventory strip draws item silhouettes from tables inside the bundle (`Ig` grenades, `s6` / `i6` guns). The Negev, the P90, the decoy and the molotov are not in them, so their slots were blank. Only for ids the tables do not know, the hook `_foHooks.icon(id)` may return `{nade: "<path .../>"}` or `{body: [polygon point strings], cut: "path"}`, plus an optional `name` for the held-utility label table (`Aa`); with no zombie runtime loaded `_foCall` returns undefined and nothing changes.

### P25. Client: thrown-grenade pool accepts new kinds

Before:

```js
let M=i[x.kind];if(!M)continue;m=M.find(
```

After:

```js
let M=i[x.kind];if(!M&&e[x.kind]){M=i[x.kind]=[];for(let _l=0;_l<t;_l++){let _c=e[x.kind].clone();_c.visible=!1,_c.name="utilProj_"+x.kind,n.add(_c),M.push({o:_c,id:-1,axis:new O(1,0,0),spin:0,seen:0})}}if(!M)continue;m=M.find(
```

Why: The pool of thrown-grenade meshes is built once for smoke / flash / he, so a thrown decoy or molotov was invisible in flight. When a projectile of another kind appears and the utility effects module has a template for it (`utilityFx.models[kind]`, added by `src/zombie/client/guns.js`), the pool for that kind is created on first use exactly like the built-in ones. The base game only ever has the three built-in templates, so nothing changes there.

<!-- round2:end -->

## Community Gameplay And HUD Patches

The following additions are applied cleanly on top of the packed `assets/game.js` bundle while keeping all 1v1 fixed-seed hashes in `tools/regress-baseline.json` bit-for-bit identical:

- **3v3 Team Mode (`b0abb11`, `610b23b`)**: Added `3v3` in `_foMode`/`_foCanBuy`, `sv3v3()`, 6-player `he()` stepping, team `D.alive`/`D.hp` aggregation, distinct 3v3 team spawns (preserving original 1v1 RNG path), multi-enemy hitscan (`gt`) and melee (`Mt`), per-team `QS` loss-streak updates, friendly-fire-safe HE grenades, role-based 3v3 AI lane dispersion, team-based `relation`, dead-player teammate spectating, 6-player scoreboard, and Solo/Room UI mode selectors.
- **Tactical 2D Radar (`b19f087`)**: Registered `_foRadar` in `fu` (`M` toggle, pre-baked map/nav canvas, teammates, FOV cone, Blackboard callout blips, Expose reveals, smoke clouds, ping pulses, and `areaOf` callout footer).
- **3v3 Team HUD, Assists, And Spectator Cycling (`74e9af5`)**: Registered `_foTeamHud` in `fu` (top-bar alive strip, event-driven Assists and Flash Assists with scoreboard column, and `LMB`/`RMB` teammate spectator cycling).
- **Human-To-AI Tactical Pings (`2f80fe6`)**: Registered `_foPings` in `fu` (`Z`/`MMB` target ping, `X` Follow Me, `V` Hold Position) writing orders to `_tb.order` consumed by AI teammates in `lF`.
- **3v3 Team Economy Coordination (`36fde29`)**: Added 3v3-only `teamEco` / `teamFull` coordination in `_T()` based on team average cash and readiness.
- **Solo Aim And Spray Practice Trainer (`8ce273b`)**: Registered `_foTrainer` in `fu` (`F6` live 30-shot recoil/spray canvas + accuracy/HS telemetry, `F7` solo infinite ammo toggle).
## Mode Memory Patches

Three patches keep a 5v5 match from becoming the remembered menu mode. They touch only the client menu and the match settings, so every fixed-seed 1v1 hash in `tools/regress-baseline.json` is unchanged.

### P26. Do not remember 5v5 as the menu play mode

Before:

```js
!se&&!K&&gm!=="zombie"&&gm!=="100v100"&&(i.get("mapId")!==b.mapId&&i.set("mapId",b.mapId),
```

After:

```js
!se&&!K&&gm!=="zombie"&&gm!=="100v100"&&gm!=="5v5"&&(i.get("mapId")!==b.mapId&&i.set("mapId",b.mapId),
```

Why: every match start writes the mode and map it ran with back to the settings so the menu remembers them. 5v5 is launched from its own BETA card with an explicit mode and map, so it must not write them; otherwise one 5v5 match leaves `gameMode: "5v5"` and `mapId: "airfield"` behind and the next match from the plain Play Modes button becomes another 5v5 on Airfield.

### P27. Menu GO falls back to a 1v1 mode, not to 5v5

Before:

```js
gameMode:_foMode(X.pick.gameMode||e.settings.get("gameMode")),
```

After:

```js
gameMode:(function(m){m=_foMode(X.pick.gameMode||m);return m==="5v5"||m==="100v100"?"classic":m})(e.settings.get("gameMode")),
```

Why: the mode picker only offers classic / mirror / escalation / 3v3, so `pick.gameMode` is empty until the player touches it and GO falls back to the remembered mode. The ranked-bot button (`startBot`) goes through this path with no mode, which is how a ranked match turned into 5v5. 5v5 / 100v100 now fall back to classic, which also heals a save written before P26.

### P28. Direct startMatch falls back to a 1v1 mode, not to 5v5

Before:

```js
gm=K?_foMode(K.gameMode||J.gameMode):_foMode(J.gameMode||t.get("mode")||i.get("gameMode")),
```

After:

```js
gm=K?_foMode(K.gameMode||J.gameMode):_foMode(J.gameMode||t.get("mode")||(function(m){return m==="5v5"||m==="100v100"?"classic":m})(i.get("gameMode"))),
```

Why: same guard for callers that reach the match starter without a mode (restart, console, any future button). 5v5 and 100v100 always pass their mode explicitly, and the URL `?mode=` override is untouched.

### P29. Refund a gun bought this round (1v1 buy menu)

Before:

```js
function Rt(I,$){if(_foMc&&_foMc.buy)return void _foMc.buy(Ze,I,$);let Y=ZS(I,$,n,J(I));Y.ok?(Y.dropped&&Ne(Y.dropped,I.pos,!0),x("eco:buy",{playerId:I.id,item:$,cost:Y.price,money:I.money}),
```

After:

```js
function _foRfAdd(I,e){let L=I._fr;(!L||L.r!==y.match.round)&&(L={r:y.match.round,l:[]},Object.defineProperty(I,"_fr",{value:L,writable:!0,configurable:!0,enumerable:!1})),L.l.push(e),L.l.length>8&&L.l.shift()}function _foRfFind(I){if(!I||!I.alive)return{ok:!1,reason:"dead"};if(y.match.phase!=="buy")return{ok:!1,reason:"phase"};if(!_foCanBuy(y.match.gameMode||gm))return{ok:!1,reason:"mode"};if(!C(I))return{ok:!1,reason:"zone"};let L=I._fr;if(L&&L.r===y.match.round)for(let i=L.l.length-1;i>=0;i--){let e=L.l[i],a=I.ammo[e.w],d=n.weapons[e.w];if(I.inv[e.k]===e.w&&a&&d&&a.mag===d.mag&&a.reserve===d.reserve)return{ok:!0,i,item:e.w,slot:e.k,refund:e.p}}return{ok:!1,reason:"nothing"}}function _foRf(I){let f=_foRfFind(I);if(!f.ok)return void x("eco:buyFailed",{playerId:I.id,item:"!refund",reason:f.reason});let e=I._fr.l.splice(f.i,1)[0];Eh(I,e.k),I.money=Math.min(l.maxMoney??1e9,I.money+e.p);let j=e.d>=0?y.drops.findIndex(D=>D.id===e.d):-1;j>=0?Ye(I,j):I.slot===e.k&&te(I,I.inv.primary?"primary":I.inv.secondary?"secondary":"knife",!0),x("eco:refund",{playerId:I.id,item:e.w,refund:e.p,money:I.money,restored:j>=0})}Object.defineProperty(y,"_foRf",{value:_foRfFind,enumerable:!1,configurable:!0});function Rt(I,$){if(_foMc&&_foMc.buy)return void _foMc.buy(Ze,I,$);if($==="!refund")return void _foRf(I);let Y=ZS(I,$,n,J(I)),_od=null;Y.ok?(Y.dropped&&(_od=Ne(Y.dropped,I.pos,!0)),(Y.item.kind==="primary"||Y.item.kind==="secondary")&&_foRfAdd(I,{w:Y.item.id,k:Y.item.kind,p:Y.price,d:_od?_od.id:-1}),x("eco:buy",{playerId:I.id,item:$,cost:Y.price,money:I.money}),
```

Why: CS2-style refund. Every gun bought through the normal buy path is written to a small per-player ledger for the current round (`I._fr`, a non-enumerable property, so state hashes, snapshots and the regression baseline never see it). The buy id `!refund` gives back the newest gun of that ledger that is still in its slot and has never been fired (magazine and reserve still full), at the price paid, during buy time inside the buy zone. If the purchase had pushed an older gun onto the ground and that gun is still there, it is put back in the hand. Zombie mode keeps its own buy hook (`_foMc.buy`, src/zombie/shop.js), so this only runs in the buying 1v1 / team modes. Nothing changes unless `!refund` is sent. The same check is reachable read-only as `sim.state._foRf(player)` (non-enumerable) so the buy menu (src/meta/refund.js) only shows its button when the command would succeed.

### P31. Bots spray into smoke less often

Before:

```js
gn={pro:.78,hard:.55,normal:.15}[t]||0
```

After:

```js
gn={pro:.4,hard:.25,normal:.1}[t]||0
```

Why: Hard and pro bots answered almost every lost sight or heard step with a burst into the smoke (55% / 78%), which players read as bots locking on through smoke. Now 25% / 40% (normal 10%).

### P32. Smoke sprays aim at an area, not at you

Before:

```js
let qt=t==="pro"?.28:t==="hard"?.38:.65,ys=[D[0]+(h.next()-.5)*2*qt,D[1]+(h.next()-.5)*.35,D[2]+(h.next()-.5)*2*qt]
```

After:

```js
let qt=t==="pro"?1.1:t==="hard"?1.3:1.6,ys=[D[0]+(h.next()-.5)*2*qt,D[1]+(h.next()-.5)*.8,D[2]+(h.next()-.5)*2*qt]
```

Why: The point a bot sprays into smoke was within 28 cm (pro) of the last known position, so the burst landed on the player. It is now anywhere within about 1.1 / 1.3 / 1.6 m (pro / hard / normal) sideways and 40 cm up or down: a guess, the way a person sprays a smoke.

### P33. Shorter smoke sprays

Before:

```js
shots:Te.auto?Math.round(v([3,t==="pro"?6:5])):1,startShots:g.myShots,smoke:!0
```

After:

```js
shots:Te.auto?Math.round(v([2,4])):1,startShots:g.myShots,smoke:!0
```

Why: A smoke spray is 2-4 shots (was 3-6).

### P34. Sounds from inside a smoke are harder to place

Before:

```js
R=(U,q=1)=>{let me=h.next()*Math.PI*2,ge=u.hearError*q*h.next();
```

After:

```js
R=(U,q=1)=>{let me=h.next()*Math.PI*2,ge=(r.smokes.some(S=>(U[0]-S.pos[0])**2+(U[1]+1-S.pos[1])**2+(U[2]-S.pos[2])**2<S.radius*S.radius)?Math.max(u.hearError*3,2.5):u.hearError)*q*h.next();
```

Why: A step or shot heard from inside a smoke is placed with three times the bot's usual hearing error (at least 2.5 m), so a sharp-eared pro bot no longer knows exactly where in the smoke you are.


## Online Command Validation

### P35. Host-side command sanitizer

Before:

```js
function vT({data:n,map:e,seed:t=1,players:i,options:vO={}}){
```

After:

```js
function _foAC(sim,c,id){...}function _foACReport(sim){...}function vT({data:n,map:e,seed:t=1,players:i,options:vO={}}){
```

Why: Network input is untrusted. `_foAC` clamps remote yaw/pitch to finite values and at most 3 rad of turn per tick, clamps `fwd`/`strafe` to `[-1, 1]`, masks `buttons` to the 8 defined bits and bounds `select`/`buy`. Violations are counted in `sim._ac` (readable with `_foACReport`); `sim.state` is untouched, so state hashes and deterministic replays do not change.

### P36. Sanitize the remote player command

Before:

```js
se&&(se.fillCommands?se.fillCommands(A):A[se.remoteId]=se.nextCommand()),J.step(A)
```

After:

```js
se&&(se.fillCommands?se.fillCommands(A):A[se.remoteId]=_foAC(J,se.nextCommand(),se.remoteId)),J.step(A)
```

Why: Only the remote (guest) command goes through the sanitizer. The host local command and bot commands are produced by this client's own code, and with no net object the expression is unchanged.

### P37. Wall-track telemetry

Before:

```js
if(bad){s.bad++;ac.flags++;...}return c}
```

After:

```js
if(bad){s.bad++;ac.flags++;...}if((ac.tick&3)===0&&sim.canSee&&st.players.length===2){...}return c}
```

Why: Every fourth tick the host checks whether the guest aim ray points within about 3 degrees of an enemy it cannot see. 45 consecutive samples (3 s) record a `wallTrack` event and a counter. Detection only; the simulation is not changed.

### P38. Cap commands per message

Before:

```js
l.onMessage=(M,_)=>{if(!(_.t!=="c"||!Array.isArray(_.c))){for(let g of _.c){
```

After:

```js
l.onMessage=(M,_)=>{if(!(_.t!=="c"||!Array.isArray(_.c))){if(_.c.length>16)_.c=_.c.slice(-16);for(let g of _.c){
```

Why: A guest controls the array length. Keeping the newest 16 entries is far above a normal batch (one command per tick, at most six catch-up ticks per frame).

### P39. Cap the pending command queue

Before:

```js
l.queue.length>l.stats.maxQueue&&(l.stats.maxQueue=l.queue.length)
```

After:

```js
l.queue.length>l.stats.maxQueue&&(l.stats.maxQueue=l.queue.length),l.queue.length>240&&(l.stats.dropped=(l.stats.dropped||0)+l.queue.length-240,l.queue.splice(0,l.queue.length-240))
```

Why: 240 entries is four seconds at 60 Hz. Older inputs beyond the cap are stale and are dropped (and counted) instead of growing without bound; the host still plays every kept command in order.

### P40. Bound lag compensation by measured RTT

Before:

```js
let g=Math.max(a.tick-r,Math.min(a.tick,l.curVt)),R=Math.floor(g)
```

After:

```js
let _r=l.session&&typeof l.session.rtt=="number"&&isFinite(l.session.rtt)?Math.min(r,Math.max(3,Math.ceil(l.session.rtt*.03)+3)):r,g=Math.max(a.tick-_r,Math.min(a.tick,l.curVt)),R=Math.floor(g)
```

Why: The guest used to choose any rewind up to 15 ticks (250 ms), which allowed a modified client to resolve shots against a past host pose. The cap is now one-way RTT plus three ticks of jitter, never above `maxRewind`; without a session or RTT the old cap is kept.

### P41. Knife motion hook in the first-person rig

Before:

```js
if(this.slashT>=0)if(this.slashT+=e,this.heavy){let ie=ft.heavy
```

After:

```js
if(this._foKn){let _o=this._foKn(e);_o&&(N+=_o[0],H+=_o[1],j+=_o[2],W+=_o[3],ee+=_o[4],re+=_o[5])}if(this.slashT>=0)if(this.slashT+=e,this.heavy){let ie=ft.heavy
```

Why: The first-person rig adds up its pose offsets (fist x / y / z, pitch, yaw, roll) inside one function, so nothing outside could move the arm. If the rig carries a `_foKn` function it is now called once a frame with the frame time and its six numbers are added to the pose, just before the old slash code. src/meta/knife.js sets it and plays the knife draw, slashes, stab, hit reactions and inspect through it (and keeps slashT at -1, so the old slash motion never runs for the knife). Without the hook the rig behaves exactly as before. View only: the sim is not touched.

### P42. Result card text for a match voided by the anti-cheat

Before:

```js
same:()=>"
```

After:

```js
cheat:()=>"\u68C0\u6D4B\u5230\u4F5C\u5F0A \xB7 \u8FD9\u5C40\u80DC\u5229\u4E0D\u8BA1\u6BB5\u4F4D\u5206",same:()=>"
```

Why: The account keeps an "unscored" reason on a match and the result card looks the reason up in a table of texts; an unknown reason only says "this match is not scored". src/meta/anticheat.js enters a tainted win with the reason "cheat" (no rank points), and this adds its text: cheating was detected, a win in this match gives no rank points. View only.

### P43. Mode hooks are taken off the global object

Before:

```js
function _foH(){return typeof globalThis!="undefined"&&globalThis._foHooks||null}
```

After:

```js
var _foDv,_foHk;function _foDev(){if(_foDv===void 0)_foDv=typeof window=="undefined"||typeof location=="undefined"||/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)&&!/[?&]seal\b/.test(location.search);return _foDv}function _foPub(o){return _foDev()?o:{ready:!1}}function _foH(){if(typeof globalThis=="undefined")return null;if(_foDev())return globalThis._foHooks||null;if(!_foHk&&globalThis._foHooks){_foHk=globalThis._foHooks;try{delete globalThis._foHooks}catch(e){}}return _foHk||null}
```

Why: Almost every cheat seen in reports was one line in the browser console: the game kept its whole client context on window. _foDev() is true in Node (tests) and on localhost without ?seal, where everything stays reachable for debugging. On the public site the hooks object of src/zombie/entry.js is read once, right after that script ran, kept in a module variable and removed from the global object.

### P44. window.__game is an empty stub on the public site

Before:

```js
window.__game={ctx:n.ctx,
```

After:

```js
window.__game=_foPub({ctx:n.ctx,
```

Why: window.__game.ctx gave a console user the simulation, the weapon table and the input state. The loader (boot.js) only needs `ready`, which the stub keeps.

### P45. window.__game stub, closing half

Before:

```js
ready:!1},rc.has("auto")
```

After:

```js
ready:!1}),rc.has("auto")
```

Why: Closes the call opened by P44.

### P46. window.__net only in development

Before:

```js
window.__net={get phase()
```

After:

```js
(_foDev()?window:{}).__net={get phase()
```

Why: The online session (link, engine, room) was reachable from the console: messages could be forged with one line.

### P47. window.__account only in development

Before:

```js
Ee.probe(e),window.__account=t}
```

After:

```js
Ee.probe(e),(_foDev()?window:{}).__account=t}
```

Why: The rank account could be edited from the console.

### P48. window.__ranked only in development

Before:

```js
window.__ranked=Re}
```

After:

```js
(_foDev()?window:{}).__ranked=Re}
```

Why: Same for the matchmaking module, which also holds the client context.

### P49. Result card text for a match ended because the other player cheated

Before:

```js
cheat:()=>"
```

After:

```js
peercheat:()=>"\u5BF9\u624B\u4F5C\u5F0A \xB7 \u5BF9\u5C40\u4F5C\u5E9F\uFF0C\u4E0D\u6263\u6BB5\u4F4D\u5206",cheat:()=>"
```

Why: src/meta/anticheat.js ends a match on hard evidence against the other side and enters it with the reason "peercheat": no points lost. View only.

### P50. Names up to 24 characters: renaming a rank save

Before:

```js
Yg=n=>qg(n,12)
```

After:

```js
Yg=n=>qg(n,24)
```

Why: The user name is the name in the game, and it may have 24 characters now (src/meta/account.js). An older version on the other side cuts it at 16; nothing signed contains a name.

### P51. ... the profile the other player sends

Before:

```js
name:qg(n.name,16)||
```

After:

```js
name:qg(n.name,24)||
```

Why: As P50.

### P52. ... repairing a damaged rank save

Before:

```js
r.name.slice(0,16):t||
```

After:

```js
r.name.slice(0,24):t||
```

Why: As P50.

### P53. ... the opponent in the match history

Before:

```js
name:String(d||"").slice(0,16),rp:u|0
```

After:

```js
name:String(d||"").slice(0,24),rp:u|0
```

Why: As P50.

### P54. ... reading a save code

Before:

```js
data:{name:String(i.n||"").slice(0,16)
```

After:

```js
data:{name:String(i.n||"").slice(0,24)
```

Why: As P50.

### P55. ... the guest entering a room

Before:

```js
o.peer={name:String(f.name||"\u73A9\u5BB6").slice(0,16)
```

After:

```js
o.peer={name:String(f.name||"\u73A9\u5BB6").slice(0,24)
```

Why: As P50.

### P56. ... a changed name in the lobby

Before:

```js
o.peer.name=String(f.name||"\u73A9\u5BB6").slice(0,16)
```

After:

```js
o.peer.name=String(f.name||"\u73A9\u5BB6").slice(0,24)
```

Why: As P50.

### P57. ... the host of a room

Before:

```js
{name:String(f.host.name||"\u623F\u4E3B").slice(0,16)
```

After:

```js
{name:String(f.host.name||"\u623F\u4E3B").slice(0,24)
```

Why: As P50.

### P58. ... the own name in the lobby

Before:

```js
o.me.name=String(h||"").trim().slice(0,16)
```

After:

```js
o.me.name=String(h||"").trim().slice(0,24)
```

Why: As P50.

### P59. ... matchmaking, the own name

Before:

```js
name:String(le.name||"").slice(0,16)
```

After:

```js
name:String(le.name||"").slice(0,24)
```

Why: As P50.

### P60. ... matchmaking, the opponent

Before:

```js
name:String(se.opp&&se.opp.name||"").slice(0,16)
```

After:

```js
name:String(se.opp&&se.opp.name||"").slice(0,24)
```

Why: As P50.

### P61. ... matchmaking, the players in the queue

Before:

```js
se.name=String(ue.name||"").slice(0,16)
```

After:

```js
se.name=String(ue.name||"").slice(0,24)
```

Why: As P50.

### P62. ... the name kept in the settings

Before:

```js
"netName",r.target.value.trim().slice(0,12)
```

After:

```js
"netName",r.target.value.trim().slice(0,24)
```

Why: As P50.

### P63. ... reading that name

Before:

```js
m.netName.trim().slice(0,12)
```

After:

```js
m.netName.trim().slice(0,24)
```

Why: As P50.

### P64. ... the rename box

Before:

```js
data-ra-in="rename" maxlength="12"
```

After:

```js
data-ra-in="rename" maxlength="24"
```

Why: As P50.

### P65. ... the name box in the online menu

Before:

```js
data-k="name" maxlength="12"
```

After:

```js
data-k="name" maxlength="24"
```

Why: As P50.
