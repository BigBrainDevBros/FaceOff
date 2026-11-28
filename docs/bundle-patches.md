# Bundle patches (build/unpacked/assets/game.js)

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
