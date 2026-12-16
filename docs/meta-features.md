# Menu Extras: Tutorials, Feedback, Shells And Paints

These features live in `src/meta/` and are packed into the main packs as `assets/meta/`. `src/zombie/entry.js` evaluates them at startup in the order given by `src/meta/manifest.json`. They read the game through its client context and DOM only; the simulation and the base bundle are not changed, so 1v1 rules are unaffected. If they fail to load the game still starts.

## Files

- `core.js`: storage (`localStorage` key `faceoff.meta.v1`), language helper, modal and toast, module lifecycle.
- `menu.js`: blurbs beside the main-menu entries, the dock (shells, sign-in, tutorial, feedback) and the first-visit tutorial offer.
- `tutorial.js`: the tutorial box (`_foM.tutor`) and the loader that starts a course.
- `feedback.js`: the feedback panel (`F9`).
- `wallet.js`: shells, daily sign-in, match payouts.
- `skins.js`: gun paints and the wardrobe.
- `knife.js`: the knife grip and the two extra knives.
- `gfx.js`: the picture settings (look, outlines).
- `maptex.js`: photo textures on the shipped 1v1 maps.
- `stairs.js`: draws players standing on the step under their feet (the stairs collide as smooth ramps); picture only.
- `refund.js`: the Refund button in the 1v1 buy menu (`R`, or right-click the gun) for a gun bought this round and never fired.
- `account.js`: online accounts (register, sign in, progress sync).
- `cloudsave.js`: keeps the rank account and the zombie records with the online account.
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
- Synced with the account: shells, sign-in streak, paints, knives, tutorials and career numbers, plus the rank and the zombie records (next section). Look, outline and touch settings stay with the device. Signing in to an account that has progress replaces the local progress; the guest progress is set aside and returns on signing out. A new account starts with the guest's progress.
- The developer account is the account named `DEV`: its row has `is_dev = true`, which makes every paint and knife usable. No password is in the source.
- The key in `account.js` is the project's publishable key and is meant to be public. The secret key must never be committed.
- Limits: the progress is written by the client, so a determined player can edit their own; do not base rankings on it. If the server cannot be reached, the game continues as a guest. Reachability from mainland China and from inside the Bilibili Toy host is untested. Free Supabase projects are paused after a week without activity.
- `tools/account-test.js` runs the module against an in-memory stand-in for the two endpoints.

### Rank And Records In The Account

`cloudsave.js` keeps the rank account of the base game and the zombie records with the online account, so they follow the player to another browser, device or site address. Guests are not touched.

- Where: two more keys inside the same progress column, `data.core` (the base game's own `FO1-` save code, the one the rank page exports, plus a mark for the copy and the marks of the copies before it) and `data.zrec` (the zombie records with a mark of their own). No table or column is added, and `tools/accounts.sql` is unchanged. In the test a rank copy with its backup stays below 12 KB, and together with 50 zombie runs below 16 KB; the column allows 64 KB.
- How: only through the base game's own account interface (`exportCode`, `previewImport`, `applyImport`, `createLocal`, `switchTo`). No bundle patch, and no direct write to the base game's storage keys. A copy that fails the base game's own checks is never loaded.
- Which copy wins, without a question: the account has no rank yet (this browser's is uploaded; this is what happens to today's players on their next visit), both are the same, this browser has no matches (the account's is loaded), or one side only went on from the other (the newer one is taken). Every copy lists the copies it grew out of, and every browser notes the copies it has held, so "went on from" is known and not guessed from the numbers. That also holds when a page was closed before it saw the answer to its last write.
- Everything else asks the player: two different ranks at sign-in, both sides played since the last sync, or a save code imported on another device. The dialog shows both and has no default. It opens once no other dialog is up and no match is running, and it is drawn again when either side changes while it is open; a press under numbers that are out of date does nothing. "Use the account's" loads it into a new local account and leaves the device's own in the rank page's list; "Use this device's" uploads it and keeps the replaced copy once as `data.core.prev`. A pick settles the question on that device only: every other device that holds a different copy is asked once, and none is overwritten. "Decide later" changes nothing, and the account panel keeps the question open.
- One local rank account belongs to at most one online account. A second online account that signs in on the same browser gets a local account of its own (empty, or loaded from its copy), so two people sharing a computer never write into each other's rank. That stays true after the link has moved to another local account: a copy that was once one account's never becomes another account's.
- Signing out returns to the local account that was in use before signing in. Signing in again on that device takes the account's local copy out again. A local account that was itself linked (the common case for today's players) stays in use after signing out; what is played on it then is uploaded at the next sign-in.
- Writes: the write still replaces the whole progress column, but it now carries a condition on the two marks (`data->core->>rev` and `data->zrec->>rev` as filters of the request). If another device wrote in between, the request changes nothing; the client reads the row again, takes over or asks, and sends its own change on the next try. So a page left open, a second tab or a closing page cannot put an old copy back or drop another device's zombie runs. The cost: the last change of a page that is behind can be lost when that page closes at that moment. The form of the filter is the documented one but was not tried against the live server; if the server refuses it, or it never matches, the client falls back to reading the marks before every write, and in that fallback a closing page writes nothing.
- A second tab of the same browser that falls behind says so in the account panel and uploads nothing until it is reloaded.
- Nothing is written before the row was read in this visit. A sign-in whose first read fails is finished as a sign-in later (also after a reload), so a guest's progress is never written over the account's.
- A cached copy of the old client drops the two keys when it saves; any linked device uploads them again.
- Not synced: a Bilibili identity, a temporary or memory-only account, an account forced with `?acct=`, another local account picked on the rank page (the panel offers the way back), a zombie run in progress and the daily challenge state.
- Zombie records: the lists of the browser and the account are merged (each run once, 50 at most, the higher best wave). Two runs with the same wave, kills, map, date, result and mode count as one. At sign-in a guest's records are set aside and return on signing out; an account without records starts with them. Runs that could not be uploaded before the session ended wait on that browser and go up at that account's next sign-in. A whole-profile save code imported while signed in adds its runs to the account's and drops none. Records that stayed in the browser when an account signed out (no guest's had been set aside) do not start another account. A tab whose account was signed out or changed in another tab sends no records.
- Limits: the rank is still worked out by the client, so this moves it and does not make it trustworthy. That needs match results on the server. Local accounts made by "Use the account's" are never removed. Not tried in a real browser yet.
- `tools/cloudsave-test.js` runs both modules against the base game's real account code, cut out of the bundle, with several devices on one in-memory server that checks the write condition the way the database would, including random sequences of play, reload, sign-in, sign-out and picks.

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
- **`src/meta/knife.js` (knife motion, bundle patch P41)**: draw, forehand and backhand cuts that alternate, a stab (a rising hook for the karambit), a hit-stop and camera knock on a hit, a bounce off walls, and an F inspect with a trick for each knife. The sim's damage, range and timing are unchanged (`tools/knife-check.js`, 104 assertions).
