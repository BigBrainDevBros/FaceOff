# FaceOff Next - architecture and contracts

A round-based tactical shooter for the browser, one against one (`duel`) or two against two (`duo`), rebuilt from scratch in readable source.
The gameplay is inspired by Counter-Strike 2. It is not affiliated with Valve. It uses none of
Valve's assets or code and nothing was reverse engineered; numbers come from public references
(wikis, patch notes, community measurements). Every model, texture, sound, icon, map and string
here is made for this project, or is CC0 and listed in `credits.md`.

## Ground rules (everyone)
- Never look for, open or use Valve files, decompiled or leaked code, extracted models, sounds, icons, fonts
  or map geometry. No Valve logos or trademarks as branding, no copies of Valve maps. Same *genre conventions*
  (health bottom left, ammo bottom right, buy menu in columns, kill feed top right) are fine; draw them ourselves.
- Plain ES modules, no TypeScript, no framework. Runtime deps: three, peerjs. Nothing loaded from a CDN: one bundle.
- All tracked file names lowercase. Code comments and docs in English. All player-facing text goes through `t(zh, en)`
  from `src/i18n.js`; Chinese is the default language.
- `src/sim`, `src/maps`, `src/bot` are pure: no DOM, no three, no Date.now/Math.random (use `sim.rng`). They run in Node.
- Only edit files you own (table below). Need something elsewhere? Work around it and write the request in your final
  report. Shared contract files (this file, `src/app.js`, `src/i18n.js`, `src/shared.js`) belong to the lead.
- Performance target: 60 fps at 1080p on integrated graphics at "medium"; bundle <= 6 MB; first load < 5 s.
- The machine has 2 cores and 8 agents. Run browser checks only through `node tools/shot.mjs` (it takes a lock),
  few and short. No long busy loops. Kill only processes you started. Do not run git commands that write.

## Units and axes
World and sim: 1 unit = 1 inch (0.0254 m), Y up, right-handed, angles in radians. yaw 0 looks along -Z and grows to the left
(three.js YXZ); pitch > 0 looks up. Player origin = centre of the feet. Hull 32x32, 72 tall (54 ducked), eye 64 (46 ducked).
The first-person weapon is authored in metres in its own scene (`renderer.vmScene`, `renderer.vmCamera`).
Tick 1/64 s. Times in the sim are seconds of `sim.time`.

## Data
`Cmd` { seq, buttons, yaw, pitch, slot (0 = keep, 1 primary, 2 pistol, 3 knife, 4 grenade), fireFrac (0..1: when inside the tick
the trigger went down, -1 none), viewTick (float: remote tick being displayed, for lag compensation) } - buttons = `BTN` in shared.js.

`Player` { id, team 0|1, seat (place in the team from 0; stays the same when a bot and a person trade places), name, bot, pos[3], vel[3], yaw, pitch, onGround, duck (0..1 amount), hp, armor, helmet, alive, money,
weapons: { 1: W|null, 2: W|null, 3: W, 4: [grenade ids] }, slot, lastSlot, punch: [pitch, yaw] (aim punch, radians),
stats: { kills, deaths, assists, damage, headshots, mvps }, scope (0,1,2), lastCmdSeq, move:{...movement private}, fire:{...combat private} }
`W` { id, mag, reserve } (plain JSON; everything in Player must be JSON-serialisable: snapshots and prediction copy it).

`Sim` = createSim({ map, mode: 'duel'|'duo', profile, seed, wait }) -> { tick, time, map, world, mode, profile, players (Map id->Player), rules, rng, events[],
addPlayer(opt), removePlayer(id), step(cmdsById), snapshot(), restore(s) }. `step` clears `events` first.
`sim.rules.state` = { phase: 'warmup'|'freeze'|'live'|'end'|'over', until, round, score:[a,b], lossStreak:[a,b], winner, reason, wait, zone, marked }.

`profile` = 'casual' (default; first shot exact, reduced random spray, recoil about 60 %, crosshair follows recoil) or
'competitive' (values close to public CS2 numbers).

### Events (sim.events, all JSON; the same objects reach fx, audio, hud, viewmodel, characters)
{ t:'shot', id, weapon, from[3], dir[3], shotIndex, seq, impacts:[{ pos[3], n[3], mat, exit:bool, player:id|0 }], end[3], silenced }
{ t:'dryfire', id } { t:'reload', id, weapon, dur } { t:'draw', id, weapon, dur } { t:'scope', id, level } { t:'swing', id, heavy, hit:'none'|'world'|'player', pos }
{ t:'hurt', id, by, weapon, dmg, armorDmg, hp, group:'head'|'chest'|'stomach'|'arm'|'leg', pos[3], dir[3], kill:bool, wall:bool }
{ t:'death', id, by, weapon, head, wall, pos[3], dir[3], assist }
{ t:'step', id, pos[3], mat, loud } { t:'jump', id } { t:'land', id, speed }
{ t:'throw', id, kind, gid } { t:'bounce', gid, pos, mat } { t:'detonate', gid, kind:'he'|'flash'|'smoke'|'fire', pos, n } { t:'expire', gid } { t:'blind', id, by, dur, amount }
{ t:'phase', phase, round, dur } { t:'roundend', winner, reason:'elim'|'time'|'bomb'|'defuse', score } { t:'matchend', winner, score } { t:'buy', id, item, cost } { t:'chat', id, text }

Later additions: { t:'pin', id, kind } { t:'reloadcancel', id } { t:'net', state, left } { t:'sideswap' }; roundend/matchend carry mvp; `hurt` also armored, dist, smoke, blind, noscope, air, back;
a helmet hit is group 'head' with armored. The local player's own events carry seq. `Cmd` may carry fireYaw, firePitch (aim at the click), tick, last, cycle.
`Player` also: tagMul, blind (seconds), move.stepOffset, face; a remote player with `hidden: true` is not known to this client.
Session: eye(), status, on('status'|'peer'|'lost'|'ident'), chat(text), code, link, peer, net, ident, paused (local matches only).

### MapDef (`src/maps/<id>.js`, default export)
{ id, name:{zh,en}, brushes:[Brush], props:[{ kind, pos, yaw, scale, solid? }], spawns:[[{pos,yaw}...],[...]], sky, sun:{dir,color,intensity}, lights:[...],
nav:{ nodes:[[x,y,z]...], links:[[a,b,'walk'|'jump'|'drop']...] }, callouts:[{name:{zh,en},min,max}], bounds:{min,max}, cover:[...] }
Brush { type:'box', min, max, mat, pen? } | { type:'ramp', min, max, dir:'+x'|'-x'|'+z'|'-z' (up towards), mat } | { type:'convex', planes:[[nx,ny,nz,d]], verts, mat }
flags: clip:true (players only, invisible), noshoot... `mat` is a key of `MATERIALS` in shared.js (sound, penetration, decal, texture).

### World (`src/sim/world.js`): createWorld(mapDef)
ray(from, dir, maxDist) -> null | { dist, pos, n, mat, brush }   exitDist(brush, pos, dir) -> thickness
hull(from, to, halfW, height) -> { frac 0..1, pos, n, startSolid, mat }   visible(a, b) -> bool

## Modules (factory -> object). Every view object has onEvent(ev, ctx) and update(dt, ctx).
`ctx` (built each frame by app.js) = { sim, me (predicted local Player), meId, view:{ pos[3] eye, yaw, pitch, fov, thirdPerson }, alpha, now, settings, spectating:id|0,
remotes: Map id -> interpolated { ...Player fields } , ping, fps, profile, session }.

| file | export | owner |
|---|---|---|
| src/sim/weapons.js | WEAPONS, GRENADES, statsFor(id, profile) | gunplay |
| src/sim/combat.js | initCombat(p), combatStep(sim,p,cmd,opts), spreadOf(p,sim) , hitGroups | gunplay |
| src/sim/hitboxes.js | hitboxesFor(playerPose) -> [{group,a,b,r}] capsules | gunplay |
| src/sim/grenades.js | grenadeStep(sim), throwGrenade | gunplay |
| src/fx/** | createFx(renderer, world) | gunplay |
| src/match/** | createMatch(session, parts): one running match on this screen (events, camera, spectating, marks); createSpectate, aimPoint, createCover | lead |
| src/sim/spot.js | sees(sim, p, q), spotStep(sim): what a team knows | lead |
| src/view/camera.js | createCameraFeel(): recoil view, landing dip, shake, fov, scope sway | gunplay |
| src/sim/world.js, movement.js, sim.js, rng.js | see above; moveStep(world,p,cmd,maxSpeed,dt,events) | movement+net |
| src/net/** | createHostSession, createGuestSession, createLocalSession, prediction, interpolation, lag compensation | movement+net |
| src/client/input.js | createInput(canvas, settings) -> { sample(): Cmd parts, locked, on } | movement+net |
| src/viewmodel/** | createViewmodel(renderer), createCharacter(renderer, team), weapon model builders `buildWeapon(id)` (also used for icons) | models |
| src/maps/**, src/render/** | map, createRenderer(canvas, settings), buildMapView(mapDef, renderer), materials, sky, post | map |
| src/hud/**, src/audio/**, src/ui/theme.css.js, src/ui/icons.js | createHud(root), createAudio(settings) | ui+audio |
| src/menu/**, src/sim/rules.js, src/sim/economy.js, src/settings.js | createMenu(root, app), createBuyMenu(root, app), settings pages, createRules(sim) | menu+rules |
| src/account/**, src/bot/** | createAccount(), createProgress(account), createBot(sim, id, level) | account+bots |
| test/**, tools/**, index.html template | tests, build, shot, perf budget, ci | tests |

`app` given to menus: { settings, account, progress, audio, layer ('home'|'play'|'buy'|'pause'), start({mode:'bots'|'host'|'join', rules:'duel'|'duo', level, code, team, profile, map}), leave(), resume(), session, sim, me, buy(itemId), t }.

## Rounds and teams
- Modes live in `MODES` in rules.js; `sim.rules.config.teamSize` is the only place that says how many play. `opt.mode` is how you play (bots, host, join), `opt.rules` is the mode.
- **Zone.** Each round names one of `map.zones` during the freeze (a shuffled bag, so all come up). It opens `zoneOpen` seconds into the round; a team alone in it
  for `zoneHold` seconds in total wins. Both teams inside: both clocks stop. When time runs out the longer hold wins, then living players, then health. A map without zones plays elimination only.
- **Seats.** Bots and people are the same Player. `sim.takeSeat(id, { name })` puts a person in a bot's place, `sim.leaveSeat(id, { name })` a bot in a person's; gun, money and score stay. `createSim({ wait: true })` holds the warm-up until `rules.begin()` (the lobby).
- **Team play.** `rules.buy(p, 'gift:<gun>')` buys for a mate, `rules.mark(p, pos)` shows them a place, hits on a mate count `config.friendlyFire`. `spot` events carry what one mate sees to the other; radar and bots use only those.

## Bots (`src/bot`)
`createCrew(sim, { level })` fills the seats and gives one command per bot and tick; sessions use nothing else. One bot (`bot.js`) is a chain of small parts that share a memory `B` and the action of this tick `A`:
`senses` (what it sees and hears), `places` (where to stand), `travel` (paths), `fight` (aim, spray, peek), `quiet` (what to do with nobody in sight), `nades`, `hands` (weapon and reload); `aim`, `buy` and `levels` are plain functions and numbers.
`team.js` is the plan of one side: together, split over two routes or alone, then tasks (set up, take, cover, help, look at a mark). Mates tell each other what they see after a short delay that depends on the level. A bot knows nothing a person in its place would not.

## Tests and tools
`npm test`; `node tools/soak.mjs --rules duo --maps <file> --seconds 60` plays bots against bots and checks every event and state; `tools/smoke.mjs` and `tools/shot.mjs` need a browser and skip without one. `?auto=<level>&rules=duo&map=<id>` starts a bot match without a mouse.

## Look
Realistic, matte, slightly desaturated daylight; clean tactical UI: dark translucent panels, thin type, one accent (warm sand `#e3b341`), team A blue-grey `#7fa8d6`, team B ochre `#d9a441`.
Fonts: system stack `"Inter","Segoe UI","PingFang SC","Microsoft YaHei",system-ui,sans-serif`, tabular numbers.
