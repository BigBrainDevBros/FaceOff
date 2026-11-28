#!/usr/bin/env node
// Sim cost of N zombies on the train (no rendering): for each N, a wave with exactly
// N zombies chasing a player who stands in the armory car; reports ms per tick.
// The browser part (render + sim) is ?zbench=N in the game.
//   node tools/zombie-bench.js [--game ...] [--counts 50,100,150,200] [--secs 10]
const H = require('./zsim.js');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const env = H.load({ game: opt('--game') });
const { Z } = env;
const counts = opt('--counts', '50,100,150,200').split(',').map(Number), secs = +opt('--secs', 10);
const out = [];
for (const n of counts) {
  const { sim } = env.create({ map: 'train', seed: 7 });
  Z.benchScene.setup(sim, n);
  const ticks = Math.round(secs / sim.dt), t = [];
  for (let i = 0; i < ticks; i++) {
    const a = process.hrtime.bigint();
    sim.step({ 0: H.cmd({}) });
    Z.benchScene.hold(sim);
    t.push(Number(process.hrtime.bigint() - a) / 1e6);
  }
  t.sort((x, y) => x - y);
  const avg = t.reduce((s, x) => s + x, 0) / t.length, p95 = t[Math.floor(t.length * 0.95)], alive = sim.state.zm.alive;
  out.push({ n, alive, avg: +avg.toFixed(3), p95: +p95.toFixed(3), budget: +(avg / (sim.dt * 1000) * 100).toFixed(1) });
  console.log(`${String(n).padStart(4)} zombies (alive ${alive}): ${avg.toFixed(2)} ms/tick avg, ${p95.toFixed(2)} ms p95 = ${(avg / (sim.dt * 1000) * 100).toFixed(1)} % of a ${(sim.dt * 1000).toFixed(1)} ms tick`);
}
if (opt('--json')) require('fs').writeFileSync(opt('--json'), JSON.stringify(out, null, 1));
