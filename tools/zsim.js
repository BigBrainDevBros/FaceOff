/** @module tools/zsim.js — Zsim module. */

const fs = require('fs'), os = require('os'), path = require('path');

function load(opts = {}) {
  const repo = path.resolve(__dirname, '..');
  const game = path.resolve(opts.game || path.join(repo, 'build/unpacked/assets/game.js'));
  const maps = path.resolve(opts.maps || path.dirname(game));
  const src = fs.readFileSync(game, 'utf8');
  const i0 = src.indexOf('var Nr={'), i1 = src.indexOf('var av={');
  if (i0 < 0 || i1 < 0) throw new Error('sim section markers not found in ' + game);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zsim-'));
  const mod = path.join(tmp, 'simmod.js');
  fs.writeFileSync(mod, src.slice(i0, i1) + '\nmodule.exports={Bi,vT,IT,Td,sv,Dl,Et};\n');
  const S = require(mod);
  fs.rmSync(tmp, { recursive: true, force: true });
  const Z = require(path.join(repo, 'src/zombie/index.js'));
  const mapCache = {};
  function mapJson(id) {
    if (mapCache[id]) return mapCache[id];
    let j;
    if (Z.trainMap && id === 'train') j = Z.trainMap.build().json;
    else if (Z.liftMap && id === 'lift') j = Z.liftMap.build().json;
    else if (Z.campMap && id === 'camp') j = Z.campMap.build().json;
    else j = JSON.parse(fs.readFileSync(path.join(maps, 'maps', id, 'map.json'), 'utf8'));
    return (mapCache[id] = j);
  }
  function create({ map = 'range', seed = 1, players = 1, names, bots = [] } = {}) {
    const m = S.Td(JSON.parse(JSON.stringify(mapJson(map))));
    const pl = [];
    for (let i = 0; i < players; i++) pl.push({ name: (names && names[i]) || 'P' + i, team: 0, isBot: bots.indexOf(i) >= 0 });
    const sim = S.vT({ data: S.Bi, map: m, seed, players: pl, options: { gameMode: 'zombie' } });
    return { sim, map: m };
  }
  return { S, Z, create, mapJson };
}

function cmd(o = {}) { return Object.assign({ yaw: 0, pitch: 0, fwd: 0, strafe: 0, buttons: 0, select: null, buy: null }, o); }

module.exports = { load, cmd };
