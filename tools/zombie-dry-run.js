#!/usr/bin/env node
// Headless zombie-mode smoke test: a scripted player fights on `range` for a few waves.
// Checks: no exceptions, zombies spawn and die, the run is reproducible (same seed -> same state hash).
// usage: node tools/zombie-dry-run.js [--game build/unpacked/assets/game.js] [--map range] [--ticks 9000]
const crypto = require('crypto');
const H = require('./zsim.js'), { makeBot } = require('./zbot.js');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const env = H.load({ game: opt('--game') });
const ticks = +opt('--ticks', 9000), map = opt('--map', 'range');
function run(seed) {
  const { sim } = env.create({ map, seed });
  const bot = makeBot({ id: 0, seed, skill: 'high' });
  while (sim.state.tick < ticks && sim.state.match.phase !== 'matchEnd') sim.step({ 0: bot.command(sim) });
  const st = sim.state;
  return { hash: crypto.createHash('sha256').update(JSON.stringify(st)).digest('hex'), wave: st.zm.wave, kills: st.zm.kills, tick: st.tick, phase: st.match.phase };
}
const a = run(5), b = run(5);
console.log('zombie dry run', JSON.stringify(a));
if (a.hash !== b.hash) { console.error('NONDETERMINISTIC zombie run'); process.exit(3); }
if (a.kills < 1) { console.error('no zombie was killed'); process.exit(1); }
console.log('OK');
