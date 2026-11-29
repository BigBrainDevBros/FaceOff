#!/usr/bin/env node
// Determinism checks for the daily challenge and online duo:
//  - the daily rules depend only on the Beijing-time date (UTC+8);
//  - a run is a pure function of (seed, daily rules, commands): replaying the recorded
//    commands (sent through JSON, like the online code does) into a fresh sim gives the
//    same state hash every 10 s, and a second run of the scripted player too;
//  - the same holds for a two-player run (what both sides of an online duo compute).
// usage: node tools/zombie-determinism-test.js [--game build/unpacked/assets/game.js] [--secs 240]
const H = require('./zsim.js');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const env = H.load({ game: opt('--game') });
const { Z } = env;
const { makeBot } = require('./zbot.js');
const SECS = +opt('--secs', 240);
let fails = 0, passes = 0;
function ok(c, m) { if (c) passes++; else { fails++; console.error('FAIL ' + m); } }

function fnv(s) { let h = 2166136261 >>> 0; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h.toString(16); }
const hash = (sim) => fnv(JSON.stringify(sim.state));

// ---- daily rules ------------------------------------------------------------------------
const a = Z.daily.forDate('2026-11-28'), b = Z.daily.forDate('2026-11-28'), c = Z.daily.forDate('2026-11-29');
ok(JSON.stringify(a) === JSON.stringify(b), 'same date -> same daily rules');
ok(a.seed !== c.seed, 'next day -> new seed');
ok(a.map === 'train', 'daily map is the train');
const seen = new Set(); for (let d = 1; d <= 28; d++) seen.add(Z.daily.forDate('2026-02-' + String(d).padStart(2, '0')).mod);
ok(seen.size >= 4, 'modifiers rotate (' + [...seen].join(',') + ')');
ok(Z.daily.today(Date.UTC(2026, 10, 28, 15, 59)).date === '2026-11-28' && Z.daily.today(Date.UTC(2026, 10, 28, 16, 1)).date === '2026-11-29', 'the day switches at 00:00 Beijing time (16:00 UTC)');
ok(Z.daily.today(Date.UTC(2026, 10, 28, 23, 59)).date === '2026-11-29' && Z.daily.today(Date.UTC(2026, 10, 28, 0, 1)).date === '2026-11-28', 'UTC midnight does not flip the day');
ok(Z.daily.today(Date.UTC(2026, 11, 31, 16, 0)).date === '2027-01-01', 'year rolls over at Beijing midnight');

// ---- runs ---------------------------------------------------------------------------------
function play(players, daily, source) {
  const { sim } = env.create({ map: 'train', seed: daily.seed, players });
  Z.daily.apply(sim, daily);
  const bots = []; for (let i = 0; i < players; i++) bots.push(makeBot({ id: i, seed: 11 + i, skill: i ? 'mid' : 'high', mate: i ? 0 : -1 }));
  const rec = [], hashes = [];
  const ticks = Math.round(SECS / sim.dt);
  for (let t = 0; t < ticks && sim.state.match.phase !== 'matchEnd'; t++) {
    let cmd;
    if (source) cmd = JSON.parse(source[t]);
    else { cmd = {}; bots.forEach((bt, i) => { cmd[i] = bt.command(sim); }); rec.push(JSON.stringify(cmd)); cmd = JSON.parse(rec[t]); }
    sim.step(cmd);
    if (t % Math.round(10 / sim.dt) === 0) hashes.push(hash(sim));
  }
  hashes.push(hash(sim));
  return { rec, hashes, sim };
}
for (const n of [1, 2]) {
  const r1 = play(n, a), r2 = play(n, a, r1.rec), r3 = play(n, a);
  const st = r1.sim.state;
  ok(st.zm.wave >= 2, n + 'p run got past wave 1 (wave ' + st.zm.wave + ', ' + st.zm.kills + ' kills)');
  ok(r1.hashes.join() === r2.hashes.join(), n + 'p: replaying the recorded commands gives the same states (' + r1.hashes.length + ' checkpoints)');
  ok(r1.hashes.join() === r3.hashes.join(), n + 'p: a second scripted run is identical');
  const other = play(n, Object.assign({}, a, { mod: 'plain' }), r1.rec);
  ok(a.mod === 'plain' || other.hashes.join() !== r1.hashes.join(), n + 'p: the daily modifier changes the run');
}

console.log('zombie determinism: ' + passes + ' passed, ' + fails + ' failed');
process.exit(fails ? 1 : 0);
