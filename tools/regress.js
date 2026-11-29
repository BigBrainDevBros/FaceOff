#!/usr/bin/env node
// Deterministic regression harness for the FaceOff sim + bots.
// usage: node tools/regress.js [--game PATH] [--maps DIR] [--check] [--write-baseline] [--with-zombie] [--ticks N]
//   --game  game.js path (default build/unpacked/assets/game.js)
//   --maps  dir holding maps/<id>/map.json (default: dirname of --game)
// The sim section of game.js (from "var Nr={" to "var av={") is sliced into a temp module.
// Math.random and Date.now are stubbed (seeded LCG / fixed clock) while the sim runs, so leaks
// cannot cause nondeterminism. Each case steps up to 60000 ticks (a full match; stops at matchEnd)
// and hashes sim.state.
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const game = path.resolve(opt('--game', 'build/unpacked/assets/game.js'));
const maps = path.resolve(opt('--maps', path.dirname(game)));
const baselinePath = path.join(__dirname, 'regress-baseline.json');
const TICKS = +opt("--ticks", 60000);
if (args.includes('--write-baseline') && (args.includes('--only') || TICKS !== 60000 ||
    args.includes('--no-determinism') || args.includes('--with-zombie'))) {
  console.error('Write the baseline with the full standard suite and repeat-run checks enabled.');
  process.exit(2);
}
const CASES = [];
for (const mode of ['classic', 'mirror', 'escalation'])
  for (const [map, a, b, seed] of [['range', 'easy', 'hard', 1], ['range', 'hard', 'hard', 7], ['depot', 'normal', 'hard', 3]])
    CASES.push({ id: `${mode}/${map}/${a}-${b}/s${seed}`, mode, map, a, b, seed });

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'regress-'));
const src = fs.readFileSync(game, 'utf8');
const i0 = src.indexOf('var Nr={'), i1 = src.indexOf('var av={');
if (i0 < 0 || i1 < 0) { console.error('sim section markers not found in ' + game); process.exit(2); }
fs.writeFileSync(path.join(tmp, 'simmod.js'), src.slice(i0, i1) + '\nmodule.exports={Bi,vT,IT,Td,sv};\n');
const { Bi, vT, IT, Td, sv } = require(path.join(tmp, 'simmod.js'));
// --with-zombie: register the zombie mode hooks first; 1v1 hashes must not change.
if (args.includes('--with-zombie')) require(path.join(__dirname, '..', 'src', 'zombie', 'index.js'));

function stable(v, seen) {
  if (typeof v === 'function' || v === undefined) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : String(v);
  if (v === null || typeof v !== 'object') return v;
  if (seen.has(v)) return '[cyc]';
  seen.add(v);
  let r;
  if (Array.isArray(v)) r = v.map(x => stable(x, seen));
  else if (v instanceof Map) r = [...v].map(([k, x]) => [k, stable(x, seen)]);
  else if (v instanceof Set) r = [...v].map(x => stable(x, seen));
  else { r = {}; for (const k of Object.keys(v).sort()) { const s = stable(v[k], seen); r[k] = s; } }
  seen.delete(v);
  return r;
}
function hashState(state) {
  return crypto.createHash('sha256').update(JSON.stringify(state)).digest('hex');
}
function run(c) {
  const rM = Math.random, rD = Date.now;
  let s = 12345; Math.random = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  Date.now = () => 1700000000000;
  try {
    const mj = JSON.parse(fs.readFileSync(`${maps}/maps/${c.map}/map.json`, 'utf8'));
    const map = Td(mj);
    const players = sv(Bi, { spectate: true, botName: 'B' });
    const sim = vT({ data: Bi, map, seed: c.seed, players, options: { firstAttackTeam: 0, gameMode: c.mode } });
    const bots = IT(sim, { botIds: [0, 1], difficulty: [c.a, c.b], seed: c.seed });
    let t = 0;
    while (t++ < TICKS && sim.state.match.phase !== 'matchEnd') sim.step(bots.commands({}));
    const state = stable(sim.state, new Set());
    const exactHash = hashState(state);
    // ARM64 and x64 can differ in the final bits of a player's pitch.
    // Keep the exact hash for repeat runs and normalize only the portable baseline.
    for (const player of state.players) {
      if (Number.isFinite(player.pitch)) player.pitch = Number(player.pitch.toFixed(12));
    }
    return { hash: hashState(state), exactHash, ticks: t - 1, phase: sim.state.match.phase };
  } finally { Math.random = rM; Date.now = rD; }
}
const t0 = Date.now(), out = {};
const only = opt('--only');
for (const c of CASES) {
  if (only && !c.id.startsWith(only)) continue;
  if (!fs.existsSync(`${maps}/maps/${c.map}/map.json`)) { console.error('missing map ' + c.map); process.exit(2); }
  const r1 = run(c);
  if (!args.includes('--no-determinism')) { const r2 = run(c); if (r1.exactHash !== r2.exactHash) { console.error('NONDETERMINISTIC: ' + c.id); process.exit(3); } }
  out[c.id] = r1.hash; console.log(c.id.padEnd(34), r1.hash.slice(0, 16), r1.ticks + 't', r1.phase);
}
const combined = crypto.createHash('sha256').update(JSON.stringify(out)).digest('hex');
console.log('combined', combined, ((Date.now() - t0) / 1000).toFixed(1) + 's');
fs.rmSync(tmp, { recursive: true, force: true });
if (args.includes('--write-baseline')) {
  fs.writeFileSync(baselinePath, JSON.stringify({ combined, cases: out }, null, 2) + '\n');
  console.log('baseline written: ' + baselinePath);
} else if (args.includes('--check')) {
  const b = JSON.parse(fs.readFileSync(baselinePath, 'utf8'));
  const bad = Object.keys(b.cases).filter(k => b.cases[k] !== out[k]);
  if (bad.length || b.combined !== combined) { console.error('REGRESSION: mismatch in ' + (bad.join(', ') || 'combined')); process.exit(1); }
  console.log('OK: matches baseline');
}
