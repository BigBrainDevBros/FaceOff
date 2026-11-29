# Menu Extras: Tutorials, Feedback, Shells And Paints

These features live in `src/meta/` and are packed into the main packs as `assets/meta/`. `src/zombie/entry.js` evaluates them at startup in the order given by `src/meta/manifest.json`. They read the game through its client context and DOM only; the simulation and the base bundle are not changed, so 1v1 rules are unaffected. If they fail to load the game still starts.

## Files

- `core.js`: storage (`localStorage` key `faceoff.meta.v1`), language helper, modal and toast, module lifecycle.
- `menu.js`: blurbs beside the main-menu entries, the dock (shells, sign-in, tutorial, feedback) and the first-visit tutorial offer.
- `tutorial.js`: the tutorial engine (`_foM.tutor`) and the basic tutorial.
- `feedback.js`: the feedback panel (`F9`).
- `wallet.js`: shells, daily sign-in, match payouts.
- `skins.js`: gun paints and the wardrobe.
- `touch.js`: touch controls and phone layout.
- `src/zombie/client/tutorial.js`: the zombie tutorial (in the lazy zombie pack).

## Tutorials

- Basic: offered once on the first visit and always available from the menu dock. It starts a Classic practice match on `range` against the easy bot and shows one task at a time; a task is ticked off when the game itself reports the action (events such as `weapon:fire`, `eco:buy`, or the player state). 150 shells on first completion.
- Zombie: starts by itself the first time a zombie run begins, never in the benchmark, the daily challenge, with `?zbot`, or for the guest of an online game. It can be replayed from the menu tutorial chooser. 150 shells on first completion.
- `F10` skips the current step, `Shift` + `F10` closes the tutorial.

## Feedback

There is no server. The panel collects the player's text, version, mode, map, round or wave, frame time, window size, browser string, the last eight script errors and a JPEG of the current frame. The player can copy the text, save the picture or open a pre-filled GitHub issue. Nothing leaves the browser unless the player sends it.

## Shells And Paints

- Sign-in: 50 shells on day one, plus 10 per consecutive day, capped at 120.
- Matches: 40 for a 1v1 win, 25 for a draw, 15 for a loss; a zombie run pays 12 per wave reached plus 1 per 4 kills, capped at 400. Spectated and automated matches pay nothing.
- Paints cost 200 to 900 shells, are bought once and can be put on any gun. A paint recolours the vertices a gun marks as its signature paint and accent strip (the `pbr` vertex attribute) and nothing else.
- Everything is stored in this browser only: no sync between devices, and other players do not see your paints. Because a gun geometry is shared per weapon id, every copy of that gun on your screen shows your paint.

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
