# Changelog

All notable changes, gameplay systems, and architectural capabilities of FaceOff (formerly DustIII) are documented in this file.

The format follows Keep a Changelog, and this project uses Semantic Versioning.

---

## [Unreleased]

### Added

- Added knife models and fixed the knife grip (`src/meta/knife.js`, base bundle untouched): the knife now sits in the fist where a pistol grip sits instead of under a flat hand. Two knives can be bought with shells in the wardrobe: a karambit that spins on its finger ring and a butterfly knife with a moving blade and second handle (flicks open on draw, fans on inspect with `F`). Looks and motion only; knife damage, reach and speed are unchanged. `tools/knife-check.js` checks the meshes.
- Added the training camp (map `camp`, `src/zombie/campmap.js`) and moved both tutorials onto it as courses (`src/zombie/course.js`): five rooms in a row with roller doors that open when the task of the room is done. A course is not a match: no waves, rounds, timer or opponent, nothing is saved, and the player cannot die. The basic course ends on a moving dummy, the zombie course on five slow zombies. The zombie course is offered the first time zombie mode is opened. The old tutorials that ran inside a real practice match and a real zombie run are gone. `tools/zombie-course-test.js` (75 checks) plays both courses.
- Added Zombie mode Boss HP bar with charge-attack telegraph (`.zb-boss`), live AI Teammate Status Chip (`.zb-mate` showing HP, armor, weapon, downed state, and active tactical order), subtle Armory Car zone badge (`.zb-zone`), silent automatic station-break checkpoint saves (`zombie:break`), tactical radio orders for the AI teammate (`X` Follow Me, `V` Hold Position, `C` Clear across `src/zombie/shop.js`, `src/zombie/brain.js`, `src/zombie/client/main.js`, and `src/zombie/client/ui.js`), Armory Stash QoL (sorted/grouped weapon cards, Sell +50% during breaks, Discard anytime, and one-click Top Up All Carried Ammo), gun paint (`skins.refresh`) sync on stash swaps/resumes, collapsible Lobby Recent Runs history, updated Zombie tutorial steps (`src/zombie/client/tutorial.js`), and a permanent 66-assertion CI regression suite (`tools/zombie-stash-test.js`) wired into `.github/workflows/ci.yml`.
- Added a dedicated Zombie mode Armory Stash (`I`), combat Quick Weapon Switching (`Q` to cycle stashed weapons in-place, `H` to refill or quick-buy active weapon ammo, plus a minimal `.zb-qsw` HUD pill — all restricted to the Armory car / shop zone and automatically closed and disabled on exit without input conflicts), and voluntary-leave Save & Resume (`fo.zombie.save.v1`, auto-saving when exiting alive or via Save & Exit and preserving wave progression, weapons, ammo, stash contents, armor, perks, drops, and decoupled train cars with a Lobby resume card) across `src/zombie/waves.js`, `src/zombie/shop.js`, `src/zombie/client/main.js`, and `src/zombie/client/ui.js`.
- Added touch controls (`src/meta/touch.js`, base bundle untouched): on touch devices a floating move stick, drag-to-look, and fire, aim, jump, crouch, reload, pick-up, weapon-slot, shop and pause buttons; phone-sized menu, lobby, shop and tutorial layout; a rotate notice in portrait. Verified in phone emulation only, not on a real device.
- Added menu-level extras in `src/meta/` (main pack, started by `src/zombie/entry.js`, base bundle untouched): a one-line rules blurb beside every main-menu entry; a first-visit offer and menu button for a step-by-step basic tutorial played inside an easy practice match (move, shoot, stop-and-shoot, reload, spray control, crouch, sights, weapon switch, buy, hit); a separate zombie-mode tutorial that starts only the first time a zombie run begins (`src/zombie/client/tutorial.js`); a feedback panel (menu button or `F9`) that gathers mode, map, wave, frame time, browser, recent script errors and a screenshot for the player to copy, save or open as a pre-filled GitHub issue (nothing is uploaded by the game).
- Added shells (弹壳), a cosmetic-only currency kept in this browser: daily sign-in with a streak bonus, payouts for finished 1v1 matches and zombie runs and for completing each tutorial, spent in a wardrobe on nine gun paints that recolour only the paint and accent areas of any gun (base guns and the code-built Negev / P90).
- Zombie mode: the Negev and the P90 now have gunshot, reload and burst-tail sounds (the closest base recordings, re-pitched through the game's audio engine; both guns were silent before).
- Zombie mode: the AWP was reworked after owner feedback: one bullet goes through up to 4 bodies and 7 zombies in all (heads do not use up the body count), armoured zombies take x3 with their armour ignored and bosses x4.
- Added `--mode 3v3` headless team benchmarking to `tools/regression.mjs` across all four maps (`depot`, `patio`, `range`, `skyline`), verifying 3v3 difficulty separation, zero friendly-fire HE, utility usage, `S.stuck`, and tick performance.
- Added an interactive solo Aim & Spray Practice Trainer overlay (`_foTrainer`, toggled with `F6`, infinite ammo toggle with `F7` in solo practice) with a live 30-shot recoil/spray offset canvas and accuracy/headshot telemetry.
- Added 3v3 team-synchronised economy coordination in `_T()` so squad bots coordinate group eco (`teamEco`) and group full-buy (`teamFull`) rounds based on team average cash and readiness while preserving 1v1 behavior.
- Added human-to-AI tactical pings and quick radio orders (`_foPings`): press `Z` or `MMB` to raycast-ping a world target, `X` for Follow Me, or `V` for Hold Position, rendering screen-projected distance markers and radar pulses while feeding orders directly into the team Blackboard (`_tb.order`) so AI teammates respond in real time.
- Added 3v3 team HUD enhancements (`_foTeamHud`): top-bar ally/enemy alive status strip with ally HP bars, round-scoped Assists (`>= 40` damage) and Flash Assists tracking with scoreboard column and local toasts, and dead-player teammate spectator cycling (`LMB`/`RMB`) with a live spectating banner.
- Added a tactical 2D minimap/radar (`_foRadar`, toggleable with `M`) rendered from `map.json` geometry and nav lanes showing teammates, facing cones, Blackboard enemy callout blips, Expose reveals, smoke clouds, active tactical pings, and the current map area callout label.
- Added full 3v3 team mode (`3v3`) across all four maps (`depot`, `patio`, `range`, `skyline`) with AI filling vacant slots in solo and online rooms: distinct per-team non-overlapping spawns, multi-enemy hitscan and knife melee detection, team alive/HP aggregation, per-team economy loss-streak tracking, friendly-fire-safe HE grenades, role-based 3v3 AI lane dispersion (`rush`/`flank`/`hold`), team-based ally/enemy rendering (`relation`), dead-player teammate spectating, a 6-player team scoreboard, and Solo/Room UI mode selectors with English i18n.
- Added automated physics/collision regression and headless 4-tier AI benchmarking suite (`tools/regression.mjs`) verifying `boot.js` `TOTAL` sync, standing/crouched hitbox continuity, 4-map navmesh connectivity and collision material/flag integrity, and 120-match pairwise headless AI benchmarks (win rates, headshot rates, return fire under suppression, utility usage, and `S.stuck` counts), with fast `--static` validation integrated into `.github/workflows/ci.yml` (#12).
- Added hand-built models for the zombie-only items (`src/zombie/client/modelkit.js`, nothing downloaded): a Negev (belt, drum pouch, bipod, skeleton stock) and a bullpup P90 with its top magazine as view, world and drop models, a decoy and a molotov as held and thrown models, and inventory-strip silhouettes and held-item names for all four (bundle patches P24 and P25); `tools/zombie-models.js` prints triangle counts and can export `.obj` files.
- Added zombie-mode kill feedback (`src/zombie/client/fx.js`): directional blood and spark bursts, hit flinch, corpses thrown along the shot, headshot pops, floating money, kill streaks with rising pitch, multi-kill callouts, exploder blasts with camera shake and a muzzle light.
- Added a playable zombie mode (beta), loaded on demand from a separate pack (`assets/zombie-pack.js`) so 1v1 play is unchanged: solo, solo with an AI teammate and an experimental online duo; 15 waves then endless on a moving train map (cab, armory car with the shop, passenger, dining and cargo cars, rear platform and a walkable roof; rear, roof-hatch and tunnel-window entries; 20 s / 40 s station stops; decoupling the last car with a 3 s lever and buying it back at big stations), plus the 1v1 range as a greybox map. Six guns with paid ammo (USP, Desert Eagle, P90, AK-47, Negev, AWP with a zombie penetration table), ground-gun stockpiles, five zombie types and a boss, a horde from wave 10, five utilities, downed / revive / self-revive, eleven mods at big stations, a daily challenge, a dusk-to-night palette, low-poly Negev and P90 view models and synthesised Web Audio sounds. Rules and developer notes: `docs/zombie-mode.md`; decisions and balance rounds: `docs/zombie-decisions.md`; progress and measurements: `docs/zombie-progress.md`.
- Added zombie-mode tests to CI: rules test, features test, determinism test (daily rules and command replay for one and two players) and a balance check with scripted players (`tools/zombie-balance.js --ci`); `tools/zombie-bench.js` and `?zbench=N` measure the cost of N zombies.
- Added zombie mode groundwork (no zombie gameplay yet): the simulation accepts 1 to 4 players (Classic, Mirror and Escalation still require exactly 2), opponent lookups go through a team-based enemy query, a hook registry lets `src/zombie/mode.js` register a `zombie` mode that declares `refillAmmoOnRound`, `clearDropsOnRound`, `economyTable` and `allowedWeapons`, and every `assets/game.js` change is recorded in `docs/bundle-patches.md`. Zombie data lives in `src/zombie/config.json` and `src/zombie/weapons.json` (negev and p90, zombie-only), documented in `docs/zombie-mode.md`.
- Added a headless fixed-seed simulation regression check (`tools/regress.js`, baseline in `tools/regress-baseline.json`) covering Classic, Mirror and Escalation bot matches, run in CI; `tools/pack.py` now packs `src/zombie/` as `assets/zombie/` and verifies the two stay in sync. Listed suspected dead configs and unused animation clips in `docs/cleanup-candidates.md`.
- Added reproducible asset unpack/pack/verify CLI (`tools/pack.py`) with SHA-256 manifest generation, deterministic chunked packaging, automatic `assets/boot.js` (`TOTAL`) and `index.html` script synchronization, and GitHub Actions CI verification (#16).
- Added tactical reasoning to hard and pro bots (#8): hurt bots break line of sight and re-peek from a different angle; flashes are aimed by simulating the real grenade bounce and burst point, followed by a wide peek inside the blind window (teammates sync their peek to each other's flashes); HE grenades are thrown only when the predicted blast should finish an opponent whose health was estimated from the bot's own hits; smokes cut AWP sightlines and are used to close distance; the last-20-second reveal phase switches between holding, repositioning after each reveal ping, and pushing based on the round clock and health difference; a team-shared opponent model records each player's opening route, holding spots, AWP use and engagement distance per side, and after three repeats picks a counter (flank, pre-aimed hold or counter-flash). Target selection now ignores unseen opponents' weapons and positions.

### Fixed

- Fixed Zombie mode GPU/GC performance leaks and menu observer overhead (`src/zombie/client/render.js`, `src/zombie/client/fx.js`, `src/meta/menu.js`, `assets/pack-00.js`, `assets/boot.js`, `assets/zombie-pack.js`): pooled Molotov flame `ConeGeometry` and horde interpolation `Map`s, gated instanced blood-splat and shard GPU buffer uploads to active/dirty frames only, and debounced the `src/meta/menu.js` `MutationObserver` via `requestAnimationFrame` while skipping active unpaused matches.
- Improved Zombie mode shop reliability, input handling, and usability (`src/zombie/client/ui.js`, `assets/zombie-pack.js`): added auto-close when combat starts or the player is downed, blocked opening the shop during active combat with a toast hint, added a click-outside `.zb-backdrop` and mouse-event isolation so clicks never leak to the 3D canvas, cleared held keys/buttons on open/close, added a live pointer-lock recovery prompt when returning to play unlocked, guarded all shop hotkeys (`B`, `Esc`, `1`–`9`, `F5`–`F7`) against key repeat (`e.repeat`) and text-input focus (`isTyping()`), added a 180 ms per-item purchase debounce plus two-step confirmation (`CONFIRM DROP`) before buying a gun into an occupied slot, preserved shop scroll position across re-renders, updated `shopSig()` for armor/drop/confirm/language changes, and added a live intermission countdown, current loadout summary bar, inline disabled-reason tags, and `[F5]`–`[F7]` station mod key badges.
- Preserved and enforced the `defer` attribute on `assets/pack-NN.js` script tags in `tools/pack.py` (`sync_index_packs` and `verify`).
- Guarded bot AI buy planning (`lF`) in Mirror and Escalation modes, fixed Escalation Tier 8 (`knife`) bot weapon-slot selection, fixed the buy-key (`B`) toast in non-classic modes, added a Classic / Mirror / Escalation mode selector to the Solo Practice Lobby, and added English i18n translations for all mode UI and buy-disabled messages.
- Synchronized Classic, Mirror, and Escalation modes across multiplayer rooms so the host authoritatively controls the game mode (overriding guest local settings), with consistent weapons, armor, buy-rule enforcement, and round/tier progression across both players (#15).

### Changed

- Upgraded Zombie mode firearm penetration (`weaponPenetration`: USP/P90 2 targets, Deagle/AK-47 3 targets, Negev 4 targets, AWP unchanged at 4 bodies / 7 heads, boss stops bullets) and made knife head strikes instantly kill any zombie (`knifeHeadshotInstantKill: true`) in `src/zombie/config.json` and `src/zombie/combat.js`; upgraded the Zombie AI teammate (`src/zombie/brain.js`, `src/zombie/client/bot.js`) to a Pro skill profile with velocity-lead aiming, full recoil and aim-punch compensation, teammate-rescue threat scoring, exploder hold-fire and blast evasion, perpendicular boss-charge sidestepping, active HE/Molotov throwing, corridor penetration line-up targeting, smart station mod ranking, and wave-aware purchasing.
- Upgraded the 3v3 post-match statistics screen (`renderEnd()` / `iA()`), in-match `Tab` scoreboard (`h-board`), and kill feed (`Oe.push`) with comprehensive squad statistics and unified **Blue (our team, `#3B9EFF`) vs. Red (opposing team, `#F04747`)** team color coding across all HUD, radar, and combat stats: added a Combined Team Totals bar with Blue-vs-Red damage-share meter, a sorted 3-teammate and 3-opponent leaderboard table (`K`, `A`, `D`, `K/D`, `DMG (Share)` with inline micro-bars, `HS%`, `ACC`, `YOU` and `MVP` badges), a compact Best Shot footer strip, `Tab` scoreboard `Team Total` summary rows, and fixed 3v3 kill feed team coloring (`a(l)`) with blue/red left accent borders.
- Enhanced bot AI visual perception, environmental cover awareness, adaptive decision making, and 3v3 team coordination without unfair information: added smooth peripheral FOV reaction scaling, Blackboard teammate-under-fire distress signals (`_tb.underFire`) driving focus-fire threat prioritization and nearby ally support rotations, friendly body-block separation in movement (`Ye`) and friendly line-of-fire hold-and-sidestep in combat (`Se`), 3v3 crossfire angle scoring (`ke`) and ally-spaced cover fallback (`Ue`), anti-repetition opening plan decay (`gt`), 3v3 man-advantage/clutch tactical weighting (`xn`), and a live teammate-under-fire distress ring on `_foRadar`; refreshed `tools/regress-baseline.json` and verified strict 4-tier 1v1 separation (`easy` 5.6% < `normal` 41.7% < `hard` 58.3% < `pro` 94.4%, 0 stuck across 72 matches) and 4-map 3v3 sweeps (Hard 4–0 Normal, 0 stuck, 0 friendly-fire HE).
- Polished QoL HUD modules (`_foRadar`, `_foTeamHud`, `_foPings`, `_foTrainer`) for usability, bilingual consistency, and runtime performance: added a shared `_foTyping()` input-focus guard across all QoL hotkeys, persisted radar visibility in `localStorage` (`fo_radar`) with a `[M]` key badge, replaced per-tick `innerHTML` rebuilds in `_foTeamHud` and `_foPings` with persistent pooled DOM nodes and GPU-composited `translate3d` ping markers, gated `_foRadar`/`_foPings`/`_foTrainer` off in Zombie mode and squad orders (`X`/`V`) off in 1v1, fixed `_foTrainer` recovery after closing Buy/Pause menus, added `F8` trainer stat reset with full `EN / 中文` live relabeling, and documented all shortcuts in `readme.md`, `readme.zh-cn.md`, and `docs/wiki/controls-and-maps*.md`.
- Re-encoded `assets/audio/amb.mp3` (48 kbps mono, 583 KB -> 350 KB) and `assets/audio/sfx.mp3` (80 kbps mono, 1.95 MB -> 1.22 MB) at exact original sample rate (44.1 kHz) and duration, reducing the packed bundle size by 1.07 MB (-13.0%) to 7.15 MB.
- Zombie mode body armour: three tiers in the shop (light $250, medium $600, heavy $1200, no helmet) that absorb 15 / 30 / 45 % of zombie damage and wear down by what they absorb; a higher tier replaces, the same tier repairs, a lower tier is refused. Zombie hits now kick the aim up (4.0 degrees without armour, 2.4 / 1.2 / 0.3 with armour), new events `zombie:armor` and `zombie:playerHit`.
- Zombie mode feel update: USP, Desert Eagle and AK-47 headshots x2.5 (was x4) with x1.3 base damage against zombies; cheaper utilities (HE $150, flash $80, smoke $100, decoy $100, molotov $180); bullet and knife hits push zombies back along the shot and slow them briefly (armoured less, bosses immune, configurable in `hitReact`); the horde from wave 10 has up to 110 zombies alive at once (was 50); richer `zombie:damage` / `zombie:death` events, a new `zombie:multikill` event and a position on kill rewards for client effects; the daily challenge day now changes at midnight Beijing time (UTC+8) instead of UTC. Balance rounds in `docs/zombie-decisions.md` ("Feel Update").
- Optimized startup loading, decoding, memory usage, and GLB model sizes: added `defer` to pack/boot scripts in `index.html`, upgraded `assets/boot.js` to use native `Uint8Array.fromBase64` with 6-way parallel decompression and lazy Blob URL allocation (41 -> 9), pruned unused `assets/models/smg.glb`, and optimized all 20 GLB assets (`WEIGHTS_0` U8 normalized, `NORMAL` I8 quantized via `KHR_mesh_quantization`, exact vertex welding, and animation keyframe pruning), cutting unpack time from 102.6 ms to 44.2 ms (-56.9%), raw assets by 17.9% (-2.67 MB), and packed bundle size by 10.3% (-945 KB) (#17).
- Layered the four bot difficulties by decision quality instead of damage, health or reaction speed: Easy keeps a 2.5s memory, takes direct routes and almost never uses grenades or flash dodging; Normal adjusts routes from the last 2 rounds; Hard opens with more flashes, smokes and HEs, baits AWP shots with jiggle peeks and wide-peeks the bolt-cycle window, and counters 4 rounds of habits; Pro stays inside a 180–240 ms reaction range and adds head-level pre-aim, loud-then-silent footstep fakes, an opponent economy estimate from public round results, repositioning right after each 2s expose ping and a match-long hot-spot memory. Updated the bilingual difficulty descriptions to match (#9).
- Refactored bot AI (`IT`/`lF`) to remove `1-e` single-target hardcoding, adding dynamic multi-target threat scoring with switch hysteresis and a shared per-team Blackboard for delayed callouts (0.25–0.6s), crossfire node spacing, utility intent de-duplication, and trade-kill responses (#10).

### Documentation

- Added English and Chinese instructions for resuming a disconnected room with a new manual invitation.

- Documented Classic, Mirror and Escalation rules in the bilingual controls and maps guide.
- Added changelog and security policy links to the English and Simplified Chinese README navigation bars.
- Added bilingual guides to first matches, arenas, bot difficulty comparisons and collision reports.
- Corrected the play, clone and star history links in both language guides.
- Added English and Simplified Chinese player guides covering practice, maps and room troubleshooting.
- Added bilingual contributor navigation and updated feedback templates.

## [10.1.0] - 2026-11-27

### Added

- Ranked page with serverless matchmaking (PeerJS lobby: the first player online coordinates, others take over when they leave), live online / searching / in-match counts, and ranked bots whose difficulty follows the player's rank (V9).
- Account and rank system: tiers Rookie to Legend, placement matches, rank page, save codes, Bilibili Toy profile support (V8).
- Quick-buy keys (`F1` full buy, `F2` eco, `F3` rebuy last round) routed through the normal buy command so they also work for online guests, plus `F4` to skip the buy phase in bot matches. Rebuilt from the community `foEnhance` prototype inside the source modules.
- Round damage summary (damage dealt, damage taken, headshot rate), expose-phase edge pulse and ring, match-point / overtime tension beat (toggle in Settings → Audio), and contact shadows under players.
- Author credit links between the GitHub Pages and Bilibili Toy builds.

### Changed

- Gunplay follows CS2: damage, armor penetration, ×4 headshots, range falloff, armor points that wear down, Kevlar $650 / Kevlar + Helmet $1000, fixed spray patterns with recoil decay, 45% view-punch tracking, run-and-gun inaccuracy, CS2 prices, fire rates, magazines, movement speeds and economy ($800 start, $16000 cap, $3250 round win, $1400–$3400 loss bonus).
- Only Ranked matches change rank points; Practice (bots) and Rooms (friends) only record stats.
- Network protocol version bumped to 5; players must run the same build to play together.
- README rewritten for FaceOff in English and Simplified Chinese.

### Fixed

- Ported the community fixes from the packed bundle into source: neck hitbox gap (standing body top 1.54, head 1.68; crouched 1.07 / 1.20), single-penetration counting through thick or stacked crates using entry / exit face detection, 0.004 m post-hit step, 5-ray grenade bounce collision, validated navigation links on `depot` and `patio`, bot fixes (no knowledge of the opponent's weapon or health, aim at visible body parts, shoot into smoke, flash-dodge using the real grenade trajectory, cross-round opponent modeling, wired `memory` / `flankChance` / `holdChance` / `peekPatience`), MSAA disabled at `devicePixelRatio >= 1.5`, and the sight description (1.35x).
- Bots no longer get stuck jumping in place: progress checks ignore vertical movement.

### Removed

- Localized READMEs other than English and Simplified Chinese.

## [8.1.0] - 2026-11-26

### Added

- Standardized repository scaffolding: `readme.md`, `changelog.md`, `license`, `security.md`, and GitHub issue and pull request templates.
- Browser-game README covering controls, local serving, architecture, diagnostics, privacy, and licensing.
- Localized README documentation in six additional languages (`readme.de.md`, `readme.es.md`, `readme.fr.md`, `readme.ja.md`, `readme.zh-cn.md`, `readme.zh-tw.md`) with multi-language selector navigation.
- GitHub Actions Pages workflow publishing the static build at [the live demo](https://amfi-disable.github.io/DustIII/), plus a live-demo badge in every localized readme.
- Custom domain configuration (`CNAME`) for GitHub Pages pointing to `dustiii.is-cool.dev`.
- Automated offline quality checks in GitHub Actions CI (`ci.yml`) validating JavaScript syntax, YAML configurations, lowercase filenames, and commit message conventions.
- Packed game bundle (`assets/pack-00.js`, `assets/pack-01.js`, `assets/pack-02.js`) with in-memory `DecompressionStream` unpacking in `index.html` for `assets/game.js`, GLB weapon and operator models, audio banks, bundled fonts, and five arenas (`depot`, `greybox`, `patio`, `range`, `skyline`).
- PeerJS/WebRTC networking configuration (`window.FACEOFF_NET`) and bundled `PeerJS` runtime support in the `FACEOFF` build.

### Changed

- Extracted the `DecompressionStream` single-file unpacker from `index.html` into `assets/boot.js` with CSP violation diagnostics, `blob:` module fallback loading, and updated bundle payloads (`assets/pack-00.js`, `assets/pack-01.js`, `assets/pack-02.js`).
- Lowercased marker texture assets to `mark_a.png` and `mark_b.png`, and updated the `js/world.js` references.
- Modernized GitHub Pages deployment workflow actions to standard versions (`actions/checkout@v6`, `actions/configure-pages@v6`, `actions/upload-pages-artifact@v5`, `actions/deploy-pages@v5`).
- Replaced the unbundled `js/*.js` ES module files and loose `assets/` subdirectories (`chars/`, `fx/`, `tex/`, `ui/weapons/`, `weapons/`, `world/`) with the packed `FACEOFF` game bundle and `index.html` loader.
- Expanded the JavaScript syntax validation glob in `.github/workflows/ci.yml` to check `assets/*.js` alongside `js/*.js`.

### Fixed

- **Game Modes**: Added Mirror Duel (identical rotating loadouts each round) and Escalation (8-weapon Gun Game 1v1 ending on knife) alongside Classic 1v1 in the Play menu and via `?mode=` URL parameters.
- **Cross-Round Bot Modeling**: Added rolling per-match player tendency tracking (rush rate, AWP frequency, contact distance) driving dynamic counter-plans across Normal, Hard, and Pro tiers.
- **Gameplay Flow Shortcuts**: Added one-key buy presets (`F1` Full Buy, `F2` Eco, `F3` Rebuy Last), `Space` skip-buy in solo bot matches, and a compact post-round damage and headshot summary bar.
- **Visual And Audio Polish**: Added dynamic operator contact shadows, Expose-phase pulsing radar ring VFX, and subtle 104 BPM adaptive in-match tension stems during Expose and Match Point / Overtime.
- **Interface Language Toggle**: Added an in-page `EN / 中文` switcher persisted in `localStorage`.
- **Distinct Bot Difficulty Behavior**: Overhauled `easy`, `normal`, `hard`, and `pro` profiles with distinct tactical plans, hold timings, peek styles, AWP bolt-cycle punishes, and Pro Expose ping-reversal jukes.
- **Loader And Render Performance**: Deferred pack and boot script tags in `index.html`, disabled MSAA when `devicePixelRatio >= 1.5`, pruned unused `assets/models/smg.glb`, and synced `assets/boot.js` `TOTAL` byte count.
- **Hitbox And AI Fixes**: Closed standing (`1.50` -> `1.54`) and crouched (`1.02` -> `1.06`) neck hitbox gaps, removed AI `enemyWeapon` / `enemyHp` omniscience, fixed projected flash-dodge trajectory and turn-away timing, wired dead `PM` keys (`memory`, `flankChance`, `holdChance`, `peekPatience`), fixed `sight` description (`1.25x` -> `1.35x`), and updated `kr.defaultMap` to `range`.
- **Tight-Space And Penetration Fixes (#2)**: Added visibility-aware exposed-part and narrow-slit targeting in `H()` so bots never empty magazines into head-glitch cover, fixed `ft()` and `g1()` entry/exit tracking so single penetrable crates (> 0.5m) incur only one penetration penalty, and reduced the post-hit surface-clear step from `0.06m` to `0.004m` so targets flush behind thin cover are never skipped.
- **Grenade Physics And Navmesh Fixes (#4)**: Upgraded `gS()` from a single zero-thickness ray to a 5-ray swept-sphere envelope with seam-normal smoothing and normal depenetration to eliminate doorframe/railing clipping and erratic seam bounces; eliminated all dead-end navmesh nodes across `range`, `depot`, `skyline`, and `patio` and added 4 collision-validated balcony `drop` edges to `patio`.
- **Under-Fire Flinch And ADS Gate Fixes (#1)**: Added a `0.18s` hit-dampening cooldown, cumulative flinch cap, and non-deferring `nextFix` recovery in `bS.punch()` so continuous 600–800 RPM sprays no longer stun-lock bots; added difficulty-scaled `aimPunch` (`f.punchY`/`f.punchP`) compensation in `H()`; and allowed bots to fire while ADSing when taking fire or in close-mid range.
- **Smoke Suppression And Edge Tactics (#3)**: Added honest difficulty-tiered smoke-suppression bursts in `Qe()` when an opponent just vanished into smoke (`< 1.5s`) or fired audibly behind smoke (`hard` 55% / `pro` 78% with realistic angular spread; `normal` 15% restrained; `easy` 0%), and replaced hardcoded post-smoke pushes with weapon-aware edge-hold, flash-through, and flank tactics in `Qe()` and `Ei()`.
- **3D Model, Hitbox, And Map Collision Alignment (#11)**: Audited `operator_animated.glb`, `operator_lod1.glb`, `helmet.glb`, `sockets_viewer.json`, and all four map GLB/collision meshes; aligned standing (`[1.68, 0.16]`, spanning `1.52–1.84m`) and crouched (`[1.20, 0.15]`, spanning `1.05–1.35m`) head hitboxes to cover the full `helmet.glb` crown (`1.561–1.835m`) with zero neck gap, and updated all 24 `skyline` skylight `glass` collision triangles from `triFlags = 0` to `triFlags = 2` (penetrable).
- **Close-Range Angular Tracking Fix (#6)**: Replaced hard-zero angular velocity cutoffs (`Math.abs(lt) < 6 ? lt : 0`) in `PL` -> `H()` with bounded clamping (`[-8, 8]` rad/s yaw, `[-6, 6]` rad/s pitch), exponential velocity smoothing, and teleport/first-engagement reset (`> 28 rad/s` or `justEngaged`) so bots track close-range strafes smoothly without stalling or twitching.
- **Bot Gunplay Intelligence (#7)**: Added weapon- and HP-aware exposed-part selection in `H()` (AWP prioritizes center-mass; Hard/Pro finish low-HP `<= 35` opponents on body mass; rifles/pistols keep head priority at full HP), weapon/distance/bloom-aware firing cadence (MAC-10 close sprays, AK/M4 mid-range 3–5 round bursts and long-range bloom-gated 1–2 round taps, Deagle bloom pacing), and deterministic dry-mag sidearm swaps on Hard/Pro.
- Updated all seven player guides and the page description for the current first-to-nine duel, four selectable arenas and online room flow.

- Corrected internal heading anchor links across documentation for table of contents navigation.

---

## [1.0.0] - 2026-10-20

Inaugural import of the Dust II Defusal browser game.

### Added

- **Competitive Ruleset**: MR12 match flow, halftime side swap, freeze time, buy window, and the full C4 plant and defuse loop.
- **Economy Model**: Starting money, round cap, loss-bonus ladder, kill awards, and plant or defuse bonuses.
- **Weapon Sandbox**: 34 firearms across pistols, SMGs, shotguns, rifles, and machine guns, plus knives, the Zeus x27, C4, and six grenades.
- **Ballistics**: Per-weapon spray patterns, recoil recovery, armor penetration, hitgroup multipliers, distance falloff, and wall penetration.
- **Bot Director AI**: Four difficulty tiers, team-level execute directors, vision and hearing perception, flash reaction, and post-plant behavior.
- **Dust II World**: Full callout coverage, baked map and navigation data, BVH-accelerated raycasts, and movement-only clip ramps.
- **HUD And Presentation**: Radar, buy menu, scoreboard, kill feed, procedural weapon and character models, first-person viewmodel, and postprocessing.
- **Synthesized Audio**: Positional gunfire, footsteps, reloads, radio lines, and bomb cues.
- **Static Delivery**: Zero-backend ES module application with a pinned import map.

### Security

- Fully client-side simulation with zero telemetry, zero analytics, and zero backend services.
