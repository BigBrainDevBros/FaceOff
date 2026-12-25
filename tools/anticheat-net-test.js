#!/usr/bin/env node
// Host-side lag-compensation test (P34). The guest supplies a view tick (vt) with every
// command; the host rewinds the target pose to it. Before P34 the only limit was
// [tick-15, tick], so a modified client could resolve shots against a 250 ms old pose.
// After P34 the cap is the measured one-way delay plus three ticks.
// usage: node tools/anticheat-net-test.js [--game build/unpacked/assets/game.js]
const fs = require('fs'), os = require('os'), path = require('path');
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const game = path.resolve(opt('--game', 'build/unpacked/assets/game.js'));
const src = fs.readFileSync(game, 'utf8');
const i0 = src.indexOf('var Nr={'), i1 = src.indexOf('var av={');
const a = src.indexOf('var mU=new Set('), b = src.indexOf('function HR('), c = src.indexOf('var vU=new Set(');
if (i0 < 0 || i1 < 0 || a < 0 || b < 0 || c < 0) { console.error('markers not found'); process.exit(2); }
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'acnet-'));
fs.writeFileSync(path.join(tmp, 'sim.js'), src.slice(i0, i1) + '\nmodule.exports={Bi,vT,Td,sv,Dl};\n');
const S = require(path.join(tmp, 'sim.js'));
globalThis.__foDl = S.Dl;
fs.writeFileSync(path.join(tmp, 'net.js'),
  'var Dl=globalThis.__foDl;\n' + src.slice(a, b) + src.slice(b, c) + '\nmodule.exports={HR,OR};\n');
const N = require(path.join(tmp, 'net.js'));
const maps = path.dirname(game);
const mj = JSON.parse(fs.readFileSync(path.join(maps, 'maps', 'range', 'map.json'), 'utf8'));
const sim = S.vT({ data: S.Bi, map: S.Td(mj), seed: 7, players: [{ name: 'P0', team: 0, isBot: false }, { name: 'P1', team: 1, isBot: false }], options: { firstAttackTeam: 0, gameMode: 'classic' } });
const [host, guest] = sim.state.players;
const link = { open: true, send() {} };
const eng = N.HR({ sim, link, remoteId: 1, localId: 0 });
const posAt = {};
const idle = (p) => ({ yaw: p.yaw, pitch: p.pitch, fwd: 0, strafe: 0, buttons: 0, select: null, buy: null });
for (let t = 0; t < 40; t++) {
  host.pos[0] = t * 0.05; host.pos[1] = 0; host.pos[2] = 0; host.vel[0] = 0;
  guest.pos[0] = 0; guest.pos[1] = 0; guest.pos[2] = 5; guest.vel[0] = 0;
  sim.step({ 0: idle(host), 1: idle(guest) });
  eng.afterStep();
  posAt[sim.state.tick] = host.pos[0];
}
let failed = 0;
const near = (name, got, want) => {
  const ok = typeof got === 'number' && Math.abs(got - want) < 1e-6;
  console.log((ok ? 'ok   ' : 'FAIL ') + name + '  got=' + got + (ok ? '' : ' want=' + want));
  if (!ok) failed++;
};
const tick = sim.state.tick;
const cmdAt = (vt) => N.OR(1, { yaw: 0, pitch: 0, fwd: 0, strafe: 0, buttons: 0, select: null, buy: null }, vt);
const poseAt = (vt) => {
  eng.onMessage(link, { t: 'c', c: [cmdAt(vt)] });
  eng.nextCommand();
  const tp = sim.hooks.targetPose(guest, host);
  return tp ? tp.pos[0] : null;
};

// 1. no session/rtt: legacy cap, the guest can still rewind 15 ticks
eng.session = null;
near('no rtt keeps the legacy 15 tick cap', poseAt(tick - 15), posAt[tick - 15]);

// 2. 10 ms RTT: one way 0.3 ticks + 3 = 4 ticks
eng.session = { rtt: 10 };
near('10 ms rtt caps rewind at 4 ticks', poseAt(tick - 15), posAt[tick - 4]);

// 3. 200 ms RTT: one way 6 ticks + 3 = 9 ticks
eng.session = { rtt: 200 };
near('200 ms rtt caps rewind at 9 ticks', poseAt(tick - 15), posAt[tick - 9]);

// 4. honest view tick inside the window is untouched
eng.session = { rtt: 10 };
near('honest view tick is not over-rewound', poseAt(tick - 2), posAt[tick - 2]);

fs.rmSync(tmp, { recursive: true, force: true });
console.log(failed ? '\nFAILED ' + failed : '\nall lag-compensation checks passed');
process.exit(failed ? 1 : 0);
