# Menu Extras: Tutorials, Feedback, Shells And Paints

These features live in `src/meta/` and are packed into the main packs as `assets/meta/`. `src/zombie/entry.js` evaluates them at startup in the order given by `src/meta/manifest.json`. They read the game through its client context and DOM only; the simulation and the base bundle are not changed, so 1v1 rules are unaffected. If they fail to load the game still starts.

## Files

- `core.js`: storage (`localStorage` key `faceoff.meta.v1`), language helper, modal and toast, module lifecycle.
- `menu.js`: blurbs beside the main-menu entries, the dock (shells, sign-in, tutorial, feedback) and the first-visit tutorial offer.
- `tutorial.js`: the tutorial engine (`_foM.tutor`) and the basic tutorial.
- `feedback.js`: the feedback panel (`F9`).
- `wallet.js`: shells, daily sign-in, match payouts.
- `skins.js`: gun paints and the wardrobe.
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

## Not Verified

Checked in headless Chromium: menu layout at 1280 x 720, sign-in, wardrobe, paints on the AK-47 and the Negev, the feedback panel with screenshot, both tutorials starting and advancing, the run payout. Not checked: other window sizes and phones, and the Bilibili Toy host.
