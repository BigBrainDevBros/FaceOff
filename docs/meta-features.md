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
- Synced with the account: shells, sign-in streak, paints, knives, tutorials and career numbers. Look, outline and touch settings stay with the device. Signing in to an account that has progress replaces the local progress; the guest progress is set aside and returns on signing out. A new account starts with the guest's progress.
- The developer account is the account named `DEV`: its row has `is_dev = true`, which makes every paint and knife usable. No password is in the source.
- The key in `account.js` is the project's publishable key and is meant to be public. The secret key must never be committed.
- Limits: the progress is written by the client, so a determined player can edit their own; do not base rankings on it. If the server cannot be reached, the game continues as a guest. Reachability from mainland China and from inside the Bilibili Toy host is untested. Free Supabase projects are paused after a week without activity.
- `tools/account-test.js` runs the module against an in-memory stand-in for the two endpoints.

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
