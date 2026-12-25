#!/usr/bin/env node
// Anti-cheat unit test for the host-side command sanitizer (P29/P30).
// usage: node tools/anticheat-test.js [--game build/unpacked/assets/game.js]
const fs = require('fs'), os = require('os'), path = require('path');
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const game = path.resolve(opt('--game', 'build/unpacked/assets/game.js'));
const src = fs.readFileSync(game, 'utf8');
if (!src.includes('_foAC(J,se.nextCommand(),se.remoteId)')) {
  console.error('call site missing: the remote command is not sanitized');
  process.exit(2);
}
const i0 = src.indexOf('var Nr={'), i1 = src.indexOf('var av={');
if (i0 < 0 || i1 < 0) { console.error('sim section markers not found'); process.exit(2); }
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ac-'));
fs.writeFileSync(path.join(tmp, 'simmod.js'),
  src.slice(i0, i1) + '\nmodule.exports={Bi,vT,Td,sv,_foAC,_foACReport};\n');
const { Bi, vT, Td, sv, _foAC, _foACReport } = require(path.join(tmp, 'simmod.js'));
const maps = path.dirname(game);
const mj = JSON.parse(fs.readFileSync(path.join(maps, 'maps', 'range', 'map.json'), 'utf8'));
const mkSim = (seed) => vT({ data: Bi, map: Td(mj), seed, players: sv(Bi, { spectate: true, botName: 'B' }), options: { gameMode: 'classic' } });
const sim = mkSim(3);
const id = 1;
let failed = 0;
const eq = (name, got, want) => {
  const ok = Object.is(got, want) || (typeof got === 'number' && typeof want === 'number' && Math.abs(got - want) < 1e-9);
  console.log((ok ? 'ok   ' : 'FAIL ') + name + '  got=' + JSON.stringify(got) + (ok ? '' : ' want=' + JSON.stringify(want)));
  if (!ok) failed++;
};
const cmd = (o) => Object.assign({ yaw: 0, pitch: 0, fwd: 0, strafe: 0, buttons: 0, select: null, buy: null }, o);

// 1. a normal command passes through untouched
let c = cmd({ yaw: 0.5, pitch: 0.2, fwd: 1, buttons: 1 });
_foAC(sim, c, id);
eq('normal command yaw unchanged', c.yaw, 0.5);
eq('normal command fwd unchanged', c.fwd, 1);
const base = 0.5;

// 2. a >172 degree turn in one tick is clamped to 3 rad
c = cmd({ yaw: base + 3.05 });
_foAC(sim, c, id);
eq('single-tick snap clamped to 3 rad', c.yaw, base + 3);

// 3. the next tick can finish the turn (legal delta)
const turned = base + 3.14;
c = cmd({ yaw: turned });
_foAC(sim, c, id);
eq('follow-up turn allowed', c.yaw, turned);

// 4. NaN / Infinity
c = cmd({ yaw: NaN, pitch: Infinity });
_foAC(sim, c, id);
eq('NaN yaw falls back to previous finite value', c.yaw, turned);
eq('Infinity pitch becomes 0', c.pitch, 0);

// 5. out-of-range movement
c = cmd({ yaw: turned, fwd: 5, strafe: -5 });
_foAC(sim, c, id);
eq('fwd clamped to 1', c.fwd, 1);
eq('strafe clamped to -1', c.strafe, -1);

// 6. unknown button bits and non-integer buttons
c = cmd({ yaw: turned, buttons: 0xffff });
_foAC(sim, c, id);
eq('buttons masked to 8 known bits', c.buttons, 255);
c = cmd({ yaw: turned, buttons: 1.5 });
_foAC(sim, c, id);
eq('fractional buttons truncated', c.buttons, 1);

// 7. pitch clamp matches the engine
c = cmd({ yaw: turned, pitch: 3 });
_foAC(sim, c, id);
eq('pitch clamped to 1.55', c.pitch, 1.55);

// 8. bounded buy list and non-string select
c = cmd({ yaw: turned, buy: Array.from({ length: 100 }, (_, i) => 'w' + i), select: { evil: 1 } });
_foAC(sim, c, id);
eq('buy list truncated to 8', c.buy.length, 8);
eq('non-string select dropped', c.select, null);

// 9. telemetry
const rep = _foACReport(sim);
eq('telemetry counts the clamped snap', rep.players[id].turns, 1);
eq('telemetry counts malformed input', rep.players[id].bad >= 5, true);
eq('telemetry tick counter advanced', rep.tick, 9);

// 10. a fast but legal stream must never be clamped or flagged
const sim2 = mkSim(4);
let y = 0;
for (let t = 0; t < 600; t++) {
  y += 0.6; // 36 deg per tick
  const k = cmd({ yaw: y, pitch: 0.1, fwd: 1, strafe: 0, buttons: 1 });
  _foAC(sim2, k, 1);
  if (k.yaw !== y) { failed++; console.log('FAIL legal turn was clamped at tick ' + t); break; }
}
eq('no flags for a legal high-speed turn', _foACReport(sim2).flags, 0);

// 11. wall-track telemetry: aim locked on a hidden opponent for 3 s
const fake = {
  state: { players: [
    { id: 0, team: 0, pos: [0, 0, 0], alive: true },
    { id: 1, team: 1, pos: [0, -1.55, -10], alive: true },
  ] },
  canSee: () => false,
};
for (let t = 0; t < 200; t++) _foAC(fake, cmd({ yaw: 0, pitch: 0 }), 0);
eq('wall tracking flagged after ~3 s', _foACReport(fake).players[0].wallTracks, 1);
eq('visible tracking is not flagged', _foACReport(fake).players[0].onVisible || 0, 0);

fs.rmSync(tmp, { recursive: true, force: true });
console.log(failed ? '\nFAILED ' + failed : '\nall anti-cheat checks passed');
process.exit(failed ? 1 : 0);
