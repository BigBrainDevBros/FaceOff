#!/usr/bin/env node
// Balance simulation: scripted players (tools/zbot.js) of a given skill play full
// zombie runs; prints the wave reached, money curve, guns owned and mods per run and
// a summary per skill / per mod.
//   node tools/zombie-balance.js [--map range] [--skills low,mid,high] [--seeds 12]
//        [--perk random|<mod id>] [--json out.json] [--ci] [--verbose]
// --ci runs a small fixed set and fails when the targets of the design document are
// clearly missed (mid skill median wave outside 6-13, high skill never past wave 10).
const H = require('./zsim.js'), { makeBot } = require('./zbot.js');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; }, has = (n) => args.includes(n);
const env = H.load({ game: opt('--game'), maps: opt('--maps') });
const { Z } = env;
// --set path=json (repeatable) overrides config values for tuning experiments, e.g. --set waves.bossWaves=[]
args.forEach((a, i) => { if (a !== '--set') return; const [k, v] = args[i + 1].split('='); const ks = k.split('.'); let o = Z.cfg; while (ks.length > 1) o = o[ks.shift()]; o[ks[0]] = JSON.parse(v); });
const CI = has('--ci');
const map = opt('--map', CI ? 'train' : 'range');
const skills = opt('--skills', CI ? 'mid,high' : 'low,mid,high').split(',');
const nSeeds = +opt('--seeds', CI ? 4 : 12);
const perkArg = opt('--perk', 'random');
const maxWave = +opt('--max-wave', 15);
const verbose = has('--verbose');

function runOne(skill, seed, perk) {
  const { sim } = env.create({ map, seed });
  const st = sim.state;
  const perkPolicy = perk === 'random' ? 'random' : (opts) => Math.max(0, opts.indexOf(perk));
  const bot = makeBot({ id: 0, seed: seed * 7 + 1, skill, perkPolicy });
  const waves = [];
  let wave = 0, guns = new Set(), negevs = 0;
  sim.events.on('eco:buy', (e) => { if (Z.cfg.weapons[e.item] && e.item !== 'usp') { guns.add(e.item); if (e.item === 'negev') negevs++; } });
  sim.events.on('zombie:clear', (e) => {
    const p = st.players[0];
    waves.push({ w: e.wave, secs: Math.round(e.secs), money: p.money, hp: p.hp, gun: p.inv.primary || p.inv.secondary });
  });
  if (perk !== 'random') {
    // force the tested mod at the first station if it is not offered
    sim.events.on('zombie:station', () => { const s = st.zm.station; if (s && s.options.indexOf(perk) < 0 && st.zm.pl[0].perks.indexOf(perk) < 0) s.options[0] = perk; });
  }
  let lastHit = null; sim.events.on('player:damage', (e) => { lastHit = e.weapon; });
  let downs = []; sim.events.on('zombie:down', (e) => { const b = st.enemies.find((z) => z.type === 'boss' && z.st !== 'dead'); const pp = st.players[0]; downs.push(e.why + '@w' + st.zm.wave + '[' + Object.entries(pp.ammo).map(([k, a]) => k + ':' + (a.mag + a.reserve)).join(',') + ' $' + pp.money + ']' + (b ? '(boss ' + Math.round(b.hp) + '/' + b.max + ')' : '')); });
  const limit = 64 * 60 * 40;
  while (st.match.phase !== 'matchEnd' && st.tick < limit) {
    sim.step({ 0: bot.command(sim) });
    if (st.zm.wave > maxWave && !st.zm.endless) break;
    if (st.match.phase === 'victory') { sim.step({ 0: H.cmd({ buy: ['!finish'] }) }); }
    if (verbose && st.zm.wave !== wave) { wave = st.zm.wave; const p = st.players[0]; console.log('  wave', wave, 't', (st.time | 0) + 's', '$' + p.money, p.inv.primary, JSON.stringify(p.ammo), 'hp', p.hp); }
  }
  const zm = st.zm, p = st.players[0], ps = zm.pl[0];
  const cleared = zm.result === 'win' ? zm.wave : zm.wave - 1;
  return { skill, seed, perk, result: zm.result || 'timeout', wave: zm.wave, cleared, kills: zm.kills, hs: ps.kills ? Math.round(ps.hs / ps.kills * 100) : 0, acc: p.stats.shots ? Math.round(p.stats.hits / p.stats.shots * 100) : 0,
    mins: +(st.time / 60).toFixed(1), downs, perks: ps.perks.slice(), guns: [...guns], negevs, money: ps.money, earned: ps.earned, spent: ps.spent, waves };
}

const median = (a) => { const s = a.slice().sort((x, y) => x - y); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : 0; };
const all = [];
const t0 = Date.now();
for (const skill of skills) {
  const rs = [];
  for (let s = 1; s <= nSeeds; s++) {
    const r = runOne(skill, 1000 + s, perkArg);
    rs.push(r); all.push(r);
    console.log(`${skill.padEnd(5)} seed ${String(r.seed).padEnd(5)} ${r.result.padEnd(4)} wave ${String(r.wave).padStart(2)} kills ${String(r.kills).padStart(4)} hs ${String(r.hs).padStart(2)}% acc ${String(r.acc).padStart(2)}% ${String(r.mins).padStart(5)} min  money curve ${r.waves.map((w) => w.money).join(' ')}  guns ${r.guns.join('+') || '-'}${r.negevs > 1 ? ' (negev x' + r.negevs + ')' : ''}  mods ${r.perks.join(',') || '-'}  downs ${r.downs.join(' ')}`);
  }
  const ws = rs.map((r) => r.wave), wins = rs.filter((r) => r.result === 'win').length;
  console.log(`== ${skill}: median wave ${median(ws)}, range ${Math.min(...ws)}-${Math.max(...ws)}, wins ${wins}/${rs.length}`);
}
console.log('time ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s');
if (opt('--json')) require('fs').writeFileSync(opt('--json'), JSON.stringify(all, null, 1));
if (CI) {
  const m = median(all.filter((r) => r.skill === 'mid').map((r) => r.wave));
  const hiBest = Math.max(...all.filter((r) => r.skill === 'high').map((r) => r.wave));
  const bad = [];
  if (m < 6 || m > 13) bad.push('mid-skill median wave ' + m + ' outside 6-13');
  if (hiBest < 10) bad.push('high skill never reached wave 10');
  if (bad.length) { console.error('BALANCE: ' + bad.join('; ')); process.exit(1); }
  console.log('balance OK');
}
