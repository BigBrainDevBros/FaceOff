# Menu Extras: Tutorials, Feedback, Shells And Paints

These features live in `src/meta/` and are packed into the main packs as `assets/meta/`. `src/zombie/entry.js` evaluates them at startup in the order given by `src/meta/manifest.json`. They read the game through its client context and DOM only; the simulation and the base bundle are not changed, so 1v1 rules are unaffected. If they fail to load the game still starts.

## Files

- `core.js`: storage (`localStorage` key `faceoff.meta.v1`), language helper, modal and toast, module lifecycle.
- `menu.js`: blurbs beside the main-menu entries, the dock (shells, sign-in, tutorial, feedback) and the first-visit tutorial offer.
- `tutorial.js`: the tutorial box (`_foM.tutor`) and the loader that starts a course.
- `feedback.js`: the feedback panel (`F9`).
- `wallet.js`: shells, daily sign-in, match payouts.
- `rank.js`: the rank of a signed-in account is kept by the server (`docs/server-rank.md`).
- `skins.js`: gun paints and the wardrobe.
- `knife.js`: the knife grip and the two extra knives.
- `gfx.js`: the picture settings (look, outlines).
- `maptex.js`: photo textures on the shipped 1v1 maps.
- `stairs.js`: draws players standing on the step under their feet (the stairs collide as smooth ramps); picture only.
- `refund.js`: the Refund button in the 1v1 buy menu (`R`, or right-click the gun) for a gun bought this round and never fired.
- `account.js`: online accounts (register, sign in, change the user name, progress sync).
- `cloudsave.js`: joins the progress of two devices.
- `signal.js`: how two browsers find each other before an online match.
- `touch.js`: touch controls and phone layout.
- `src/zombie/campmap.js`, `src/zombie/course.js`, `src/zombie/client/campview.js`: the training camp and the two courses (in the lazy zombie pack).

## Tutorials

- Both tutorials are courses on the training camp (map `camp`), a straight row of five rooms with a roller door between each two. It is not a match: there are no waves, rounds, timer or opponent, nothing is saved or recorded, and the player's health never drops below 35. A door opens when the task of its room is done.
- Basic (11 stages): offered once on the first visit and always available from the menu dock. Walk to the pad, jump the low wall, crouch under the beam, shoot three standing dummies, reload, spray an AK-47, aim down sights, switch weapons, buy something in the shop room, then take down a dummy that paces left and right. 150 shells on first completion, then back to the menu.
- Zombie (8 stages): offered the first time the player opens zombie mode, and available from the menu tutorial chooser. It starts in the shop room: buy a pistol magazine, kill three standing dummies, get a headshot kill, get a knife kill, buy a primary weapon, buy a magazine for it, then hold off five slow real zombies. 150 shells on first completion, then the zombie lobby opens.
- The course runs inside the zombie mode machinery (`mode.js` hands the match step to `course.js` when the map layout has `course`), which is why the basic course uses the zombie shop. The sim decides when a stage is done; the tutorial box only shows it. `tools/zombie-course-test.js` plays both courses from start to finish with scripted input.
- `F10` skips the current stage (its door opens), `Shift` + `F10` closes the tutorial and leaves the camp.

## Feedback

There is no server. The panel collects the player's text, version, mode, map, round or wave, frame time, window size, browser string, the last eight script errors and a JPEG of the current frame. The player can copy the text, save the picture or open a pre-filled GitHub issue. Nothing leaves the browser unless the player sends it.

## Shells And Paints

- Sign-in: 50 shells on day one, plus 10 per consecutive day, capped at 120.
- Matches: 40 for a 1v1 win, 25 for a draw, 15 for a loss; a zombie run pays 12 per wave reached plus 1 per 4 kills, capped at 400. Spectated and automated matches pay nothing.
- Paints cost 200 to 900 shells, are bought once and can be put on any gun. A paint recolours the vertices a gun marks as its signature paint and accent strip (the `pbr` vertex attribute) and nothing else.
- Everything is stored in this browser only: no sync between devices, and other players do not see your paints. Because a gun geometry is shared per weapon id, every copy of that gun on your screen shows your paint.

## Knives

- Grip: the hand of the rig is one rigid shape made to close around a pistol grip. The knife used to lie under a flat hand; it now sits where a pistol grip sits (the handle inside the fist, the blade leaving it at the top), and the first-person pose is recomputed with the same maths the base game uses. This applies to every knife, in every mode.
- Two knives can be bought with shells in the wardrobe: a karambit (600) that spins on its finger ring, and a butterfly knife (900) whose blade and second handle are separate parts: it flicks open when drawn and fans when inspected with `F`.
- Inspecting: `F` inspects the weapon in hand (on touch, tap the slot button of the weapon that is already out). The base game refused this after the first weapon switch of a match because it compared a time stamp with 0; `knife.js` now takes the key itself, for guns as well. Each knife has its own motion: the stock knife is tossed once, the karambit spins on its finger ring, the butterfly knife fans shut and open twice.
- They change looks and motion only. Damage, reach and speed are the sim's and are not touched, and other players do not see your knife.
- The rig's toon shader takes a vertex colour only where the second `pbr` component is 1.5 or more. 2 marks the paint area that gun paints recolour; 3 is used for knife steel and pins, which keep their colour under any paint.
- `tools/knife-check.js` builds the models without a browser and checks the meshes.

## Picture Settings

The "Picture" chip in the menu dock opens two settings (`gfx.js`), both stored in this browser.

- Look: "Photo textures" (default) or "Flat colours". Photo textures exist on the generated zombie maps that declare them, so far the train and the training camp: photo materials with normal maps, see-through windows, ceiling lamps with real lights in the train cars, and no black hulls on the station. The shipped 1v1 maps are finished models without UVs; `maptex.js` re-dresses them at run time: each triangle gets a texture class from its colour and facing, UVs come from a box projection in world space, the vertex colour stays as the tint, the map ink lines are hidden and the sky photo replaces the flat sky. The map files are not changed, and the textures are fetched from the zombie pack on the first textured match (the map shows flat for a moment until they arrive). The setting is read when a map is generated, so it applies after a reload. Sources and licence: `docs/textures.md`.
- Black outlines: "Full", "Thin" (about half width) or "Off", for the lines round map geometry and the hull round characters, on every map. Applies at once.

## Accounts

The "Account" chip in the menu dock opens registration and sign-in with a user name and a password (`account.js`). Playing without an account still works and keeps progress in the browser.

- Backend: a Supabase project, reached with plain `fetch`. Supabase Auth keeps the passwords (hashed); this code sends them to the auth endpoint over HTTPS and stores them nowhere. Supabase identifies users by e-mail, so a user name is turned into a made-up address that players never see, and e-mail confirmation is off. No mail is sent, and there is no password recovery.
- Database: `tools/accounts.sql` creates `public.profiles` (user name, `is_dev`, a JSON copy of the progress) with row level security: a user reads only their own row and can change only the progress column. A trigger makes the row at registration.
- Synced with the account: shells, sign-in streak, paints, knives, tutorials and career numbers. Look, outline and touch settings stay with the device. Zombie records, daily results and the run in progress follow the account as well. Signing in to an account that has progress replaces the local progress; the guest progress is set aside and returns on signing out. A new account starts with the guest's progress.
- Several devices: a write goes through only if the row is still the version this device read (`updated_at`). Otherwise the row is read again and the two are joined against the last state both agreed on (`cloudsave.js`): counters add up both gains, lists are joined without doubles, a setting follows the side that changed it. Each write leaves a mark in `data.sync`, so a write whose answer was lost is not counted twice.
- User names have 1 to 24 characters, with single spaces, dots or hyphens allowed between them. Names that differ only in those count as the same (`bb_name_key` in the database). The made-up address holds 62 characters of the encoded name; a longer one is replaced by a digest. bbarcade.fun (`site-kit/bb-auth.js`) and the database (`bb_name_local`) use the same rule: change all three together. The pencil in the account panel calls `bb_rename` (repository bbarcade, `supabase/bb-rename.sql`; run it again after `tools/accounts.sql`).
- The developer account is the account named `DEV`: its row has `is_dev = true`, which makes every paint and knife usable. No password is in the source.
- The key in `account.js` is the project's publishable key and is meant to be public. The secret key must never be committed.
- Limits: the progress is written by the client, so a determined player can edit their own; do not base rankings on it. If the server cannot be reached, the game continues as a guest. Reachability from mainland China and from inside the Bilibili Toy host is untested. Free Supabase projects are paused after a week without activity.
- `tools/account-test.js` runs the module against an in-memory stand-in for the endpoints, `tools/cloudsave-test.js` several devices on one account.

## Finding Each Other Online

A match runs directly between two browsers (WebRTC). A server is needed only to introduce them. `signal.js` does that over a Supabase Realtime channel per peer (`fo-sig:<peer id>`) and over the PeerJS broker at the same time; whichever answers is used, and a copy that arrives second is dropped. One introduction takes about five of the project's messages.

- The match itself cannot go through Supabase: it sends about 64 messages a second each way, and the free plan allows 100 a second for the whole project (bbarcade.fun shares it) and 200 connections.
- Room codes and the lobby have one holder: the id is claimed on Supabase first, then on PeerJS.
- The channels are public. Who knows a room code can listen to its introduction (network addresses, as with any broker), but not to the match.
- `window.FACEOFF_NET = { peer: ... }` (your own broker) is not touched; `{ signal: "peerjs" }` switches `signal.js` off.
- `tools/signal-test.js` runs it against a pretend Realtime server and a pretend broker, with each of them blocked, full or failing.

## Touch Controls

`touch.js` turns on when the device has a coarse pointer and no mouse, or when the address has `?touch=1`. It adds an on-screen pad during a match and hides it in menus, the shop and the pause screen.

- Left half: a floating stick. A light push walks, a full push runs.
- Right half: drag to look. The fire button can also be dragged, so you can aim while shooting.
- Buttons: fire, aim (toggle), jump, crouch (toggle), reload, pick up (hold), weapon slots 1 to 4, shop (only where the shop is open) and pause.
- The pad presses the same key bindings the keyboard uses, so rebinding still works and the simulation is unchanged.
- On phones the menu, radar, zombie lobby and shop are scaled down, the weapon list is hidden in favour of the slot buttons, and the tutorial box moves to the bottom centre with tap buttons to skip a step or close it. The tutorials use touch wording.
- Portrait shows a "rotate your phone" notice. The first run on a touch device sets graphics quality to low.

## Not Verified

Checked in headless Chromium: menu layout at 1280 x 720, sign-in, wardrobe, paints on the AK-47 and the Negev, the feedback panel with screenshot, both tutorials starting and advancing, the run payout. Touch controls were checked only in phone emulation (844 x 390): menu layout, both tutorials, moving, looking, firing, reloading, switching weapons, pausing and buying in the zombie shop. Not checked: a real phone, iOS Safari, real-device frame rate, and the Bilibili Toy host.

## Progression, Analytics, Loadouts And Utilities

- **`src/meta/contracts.js` (Tactical Contracts)**: Deterministic 3 Daily + 2 Weekly objectives tracking PvP and Zombie combat events (`sim.events`), paying Shells via `M.wallet.add`, with Claim All and 1 free Daily Reroll.
- **`src/meta/telemetry.js` (Match Telemetry, `F6`)**: Live tactical callout banners (First Blood, Multi-Kills, Wallbang, No-Scope, Longshot HS, 1vN Clutch), real-time ADR/KAST%/HS%/Accuracy%/per-weapon/round-timeline analytics, composite Performance Grades (`S+`–`D`), and 12-match Scorecard history (including Zombie runs).
- **`src/meta/loadouts.js` (Tactical Loadouts, `F1`–`F4`)**: 3 customizable presets (`F1`–`F3`), `F4` Last-Round Rebuy, smart budget-aware Eco Fallback, optional round-start Auto-Buy, and a live Buy-Phase Quick Bar with Economy Advisor and one-click `!refund` integration.
- **`src/meta/profiles.js` (Crosshair & Profile Lab)**: Interactive SVG crosshair preview on Dark/Light/Sand backdrops, 5 pro presets, live `ctx.settings` sync, and checksum-verified `FOXH:` shareable codes.
- **`src/meta/aimassist.js` (Aim Assist & View Lab, `F7`)**: Tunable upper-torso target magnetism with quadratic cone/distance falloff, ADS boost, exponential smoothing, strict `sim.canSee` occlusion guard, Horizontal FOV (`75°–105°`), Compact Viewmodel toggle, and exposure/contrast tuning.
- **`src/meta/perf.js` (Performance & Auto-Quality, `F8`)**: Zero-allocation 90-frame FPS/P95/WebGL draw-call overlay at 4Hz with hysteresis-guarded adaptive quality downshift (`< 42 FPS` for 3s) and recovery (`>= 58 FPS` for 12s).
- **`src/meta/combatux.js` (Kill-Feed & Hitmarkers)**: Top-right 5-row team-colored Kill-Feed with `[HS]`/`[WB]`/`[NS]` and map area/distance callout badges plus responsive SVG hitmarkers across PvP and Zombie modes.
- **`src/meta/palette.js` (Tactical Command Palette, `Ctrl+K` / `F10`)**: Bilingual (`EN / 中文`) fuzzy-search launcher for all meta panels and quick toggles without colliding with Feedback (`F9`).

- **`src/meta/layout.js` (Responsive Layout & Overlap Prevention)**: Fluid viewport classification (`sm`/`md`/`lg`/`ultra`/`short`/`portrait`), safe-area insets (`viewport-fit=cover`), explicit HUD/modal z-index layering, ultrawide centering, laptop fluid columns, and vertical scrollable mobile/portrait homepage stacking.

All extension states persist cleanly across browser reloads (`src/meta/core.js`), `FO2:` offline save codes (`src/meta/wallet.js`), and cloud account sync (`src/meta/account.js`).

## Fair play, server wallet and knife motion

- **`src/meta/acfog.js`, `acwatch.js`, `anticheat.js` (online fair play)**: the host stops sending the position of a player the guest can neither see nor hear, each side keeps aim statistics on the other, the guest checks the host's simulation against the rules, and each client reports edits made to itself. Findings go to a banner, the match log (Labs > Fair play) and, for signed-in players, the database. Nothing is automatic. Details and limits: `docs/anti-cheat.md`.
- **`src/meta/wallet.js` (server wallet)**: for a signed-in account the shell balance, owned paints and knives, the sign-in streak and gifts are kept by database functions (`tools/accounts.sql`, part 2) with their own caps and prices; the local copy is only a mirror. Rewards earned offline are queued and sent later. Guests keep the local wallet. If the database has no wallet functions yet, the client falls back to the old behaviour.
- **Gifts**: a row in the `gifts` table (amount, who may claim it by registration date, when it ends). A gold chip in the player card shows a claimable gift; `2026-12-veterans` gives 1000 shells to accounts registered before 16 December 2026 12:00 (Beijing), until the end of 23 December.
- **Warnings**: a text written to `profiles.warning` from the dashboard is shown to that account once, the next time its wallet loads outside a match; closing it calls `fo_ack_warning`. The text stays in the row as a record.
- **`src/meta/knife.js` (knife hand and motion, bundle patch P41)**: while a knife is out, the half-open glove of the first-person arms (which have no finger bones) is closed into a fist round the handle by moving its finger vertices onto a curled centre line, and the knife is held in a hammer grip with a straight wrist. Motion is a smooth curve through key poses: draw, a forehand and a backhand cut that alternate, a stab (a rising hook for the karambit), a hit-stop and camera knock on a hit, a bounce off walls, and an F inspect with something of its own for each knife (fingers settle, a spin on the index finger, a fan). The sim's damage, range and timing are unchanged (`tools/knife-check.js`, 136 assertions).
- **`src/meta/cloudacct.js` (online accounts only)**: rank, placement, match history and statistics used to live in the browser (`faceoff.acct.v1`); they are now sent as `profiles.data.acct` and follow the account. Two copies are joined by `cloudsave.js`: the matches of both count, each once. The public site needs an account to play; when the server cannot be reached a visit without saving or rank is offered. On localhost the gate is off unless the address has `?gate`.
- **`src/meta/rank.js` (server rank)**: with `tools/rank.sql` in the database, a ranked match is registered when it starts and reported when it ends, and the server works out the points with the game's own rules; the rank in the save is only a mirror of the server's and editing it changes nothing. Online a match counts only between two signed-in players who both registered it, and a win is paid when the other side confirms it or never comes back. Practice, rooms, the developer auto mode and visits without an account are never reported. If the database has no rank functions, the client works the old way. Details and limits: `docs/server-rank.md`.
