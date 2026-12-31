# FaceOff Next

[简体中文](readme.zh-cn.md)

A round-based 1v1 tactical shooter that runs in the browser, rebuilt from scratch in readable source.

**Disclaimer.** The gameplay imitates Counter-Strike 2, but nothing was reverse engineered. This project is not
affiliated with or endorsed by Valve. It uses none of Valve's assets or code; numbers come from public references.
Models, sounds, icons, maps and text are made for this project or are CC0 (see `credits.md`).

## Run

```sh
npm ci
npm run build          # writes index.html and app.js next to this file
python3 -m http.server # or any static server, then open http://localhost:8000/
```

The game needs WebGL2. `?auto=1` starts a bot match at once (`?auto=2` and higher pick stronger bots).

## Build, test, ship

| command | what it does |
|---|---|
| `npm run build` | minified, deterministic `app.js` + `index.html`; fails over 6 MB, warns over 4 MB |
| `node tools/build.mjs --report` | the same, plus the size of each module |
| `node tools/build.mjs --check` | writes nothing; fails if the committed files differ from a fresh build |
| `node tools/build.mjs --dev --out dir` | unminified build elsewhere |
| `npm test` | Node tests, including the contract tests for the rules below |
| `node tools/soak.mjs --seconds 30` | bot against bot without a browser: exceptions, NaN, stuck players, round lengths, tick time |
| `node tools/smoke.mjs` | real browser: plays, checks page errors, draw calls, triangles and leaks |
| `node tools/shot.mjs --name x --q auto=1` | screenshot into `shots/`; one browser at a time |
| `node tools/zip.mjs --out file.zip` | upload for a static host such as Bilibili Toy: `index.html` + `app.js`, relative paths |
| `node tools/trial.mjs` | `dist/trial/`: the game in one HTML file, without accounts or live saves, to try before a release |

The browser tools look for Playwright and Chrome; set `PLAYWRIGHT` and `CHROME` to override. Without a browser they
print `SKIP` and succeed. The CI job is `next` in `.github/workflows/ci.yml`.

## Structure and owners

`architecture.md` holds the contracts (units, commands, events, map format, module exports).

| path | contents | owner |
|---|---|---|
| `src/app.js`, `src/i18n.js`, `src/shared.js`, `architecture.md` | wiring and shared contracts | lead |
| `src/sim` (weapons, combat, hitboxes, grenades), `src/fx`, `src/view` | gunplay, effects, camera feel | gunplay |
| `src/sim` (world, movement, sim, rng), `src/net`, `src/client` | physics, sessions, prediction, input | movement and net |
| `src/sim/rules.js`, `src/sim/economy.js`, `src/menu`, `src/settings.js` | rounds, money, menus, settings | menu and rules |
| `src/viewmodel` | first-person weapon, characters, models | models |
| `src/maps`, `src/render` | maps and rendering | map |
| `src/hud`, `src/audio`, `src/ui` | HUD, synthesised sound, theme and icons | ui and audio |
| `src/account`, `src/bot` | accounts, progress, bots | account and bots |
| `test`, `tools` | tests, build and packaging | tests |

`src/sim`, `src/maps` and `src/bot` run in Node: no DOM, no three, no `Math.random`, `Date.now` or `performance`.
Player-facing text is written as `t(zh, en)` or a `{ zh, en }` pair. File names are lowercase.

## Add a weapon

1. `src/sim/weapons.js`: a recoil path and an entry in `WEAPONS` (copy a weapon of the same class). Set both names.
2. `src/viewmodel/weapons.js`: a model builder in `BUILD` under the same id. Icons are rendered from the model.
3. `src/viewmodel/grips.js` and `clips.js`: hand placement, position, kick and animations.
4. `src/audio/synth.js`: a voice in `GUNS` (without one the class default plays).
5. `src/menu/catalog.js`: the buy category. `src/bot/buy.js` if bots should buy it.
6. `src/net/codec.js`: add the id to its word list.
7. `npm test`, then look at it with `tools/shot.mjs`.

## Add a map

1. `src/maps/<id>.js`: default export of a `MapDef`, built with `createKit()` from `kit.js` (`yard.js` is the example).
   Original layouts only, no copies of existing games' maps.
2. Navigation: put `NAV_SEEDS` in `<id>.nav.js`, then `node src/maps/navgen.js <id>`.
3. Register it in `src/maps/index.js`.
4. `npm test`, `node tools/soak.mjs --map <id>`.

The code of this repository is under the MIT licence (`../license`). The bundle keeps the licence notices of its
third-party packages.
