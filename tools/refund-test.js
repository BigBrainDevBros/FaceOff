#!/usr/bin/env node
// 1v1 refund (bundle patch P29): buy a gun, refund it during buy time.
// usage: node tools/refund-test.js [--game build/unpacked/assets/game.js]
const fs = require('fs'), os = require('os'), path = require('path');
const args = process.argv.slice(2);
const gi = args.indexOf('--game'), game = path.resolve(gi >= 0 ? args[gi + 1] : 'build/unpacked/assets/game.js');
const src = fs.readFileSync(game, 'utf8');
const i0 = src.indexOf('var Nr={'), i1 = src.indexOf('var av={');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'refund-'));
fs.writeFileSync(path.join(tmp, 'simmod.js'), src.slice(i0, i1) + '\nmodule.exports={Bi,vT,Td,sv};\n');
const { Bi, vT, Td, sv } = require(path.join(tmp, 'simmod.js'));
let passes = 0, fails = 0;
const ok = (c, m) => { if (c) passes++; else { fails++; console.error('FAIL ' + m); } };
const eq = (a, b, m) => ok(a === b, m + ' (got ' + JSON.stringify(a) + ', want ' + JSON.stringify(b) + ')');

const map = Td(JSON.parse(fs.readFileSync(path.join(path.dirname(game), 'maps/range/map.json'), 'utf8')));
const sim = vT({ data: Bi, map, seed: 1, players: sv(Bi, { spectate: true, botName: 'B' }), options: { firstAttackTeam: 0, gameMode: 'classic' } });
const p = sim.state.players[0], q = sim.state.players[1];
const cmd = (pl, buy) => ({ yaw: pl.yaw, pitch: pl.pitch, buttons: 0, move: [0, 0], buy });
const step = (buy0) => sim.step({ 0: cmd(p, buy0), 1: cmd(q) });
const ev = []; sim.events.on('eco:refund', (e) => ev.push(e));
const failed = []; sim.events.on('eco:buyFailed', (e) => failed.push(e));
step(); step();
eq(sim.state.match.phase, 'buy', 'round starts in buy time');
sim.refundable = sim.state._foRf;
ok(typeof sim.refundable === 'function', 'refund check exposed as state._foRf');
p.money = 16000;
const pistol = p.inv.secondary;
step(['!refund']);
eq(p.money, 16000, 'nothing to refund at the start');
ok(failed.length === 1 && failed[0].reason === 'nothing', 'refund refused with reason nothing');
const ak = Bi.economy.items.find((it) => it.id === 'ak47');
step(['ak47']);
eq(p.inv.primary, 'ak47', 'AK bought');
eq(p.money, 16000 - ak.price, 'AK paid');
const r = sim.refundable(p);
ok(r.ok && r.item === 'ak47' && r.refund === ak.price, 'refund offered for the AK ' + JSON.stringify(r));
eq(Object.keys(p).indexOf('_fr'), -1, 'ledger is not an enumerable state key');
step(['!refund']);
eq(p.inv.primary, null, 'AK taken back');
eq(p.money, 16000, 'full price back');
ok(ev.length === 1 && ev[0].item === 'ak47', 'eco:refund event');
step(['!refund']);
eq(p.money, 16000, 'second refund does nothing');
// replace the pistol: the old one comes back
const dg = Bi.economy.items.find((it) => it.kind === 'secondary' && it.id !== pistol);
step([dg.id]);
eq(p.inv.secondary, dg.id, 'pistol replaced by ' + dg.id);
ok(sim.state.drops.some((d) => d.weapon === pistol), 'old pistol on the ground');
step(['!refund']);
eq(p.inv.secondary, pistol, 'old pistol back in hand after the refund');
ok(!sim.state.drops.some((d) => d.weapon === pistol), 'old pistol no longer on the ground');
eq(p.money, 16000, 'pistol refunded');
// a fired gun cannot be refunded
step(['ak47']);
p.ammo.ak47.mag -= 1;
ok(!sim.refundable(p).ok, 'fired gun is not refundable');
p.ammo.ak47.mag += 1;
ok(sim.refundable(p).ok, 'full gun refundable again');
// outside buy time
sim.state.match.phase = 'combat';
eq(sim.refundable(p).reason, 'phase', 'no refund after buy time');
console.log('refund: ' + passes + ' passed, ' + fails + ' failed');
process.exit(fails ? 1 : 0);
