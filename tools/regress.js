#!/usr/bin/env node
/** @module tools/regress.js — Regress module. */

// --- Constants & State ---
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const args = process.argv.slice(2);

// --- Internal Helpers ---
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };

// --- Constants & State ---
const game = path.resolve(opt('--game', 'build/unpacked/assets/game.js'));
const maps = path.resolve(opt('--maps', path.dirname(game)));
const baselinePath = path.join(__dirname, 'regress-baseline.json');
const TICKS = +opt("--ticks", 60000);

// --- Module Execution ---
if (args.includes('--write-baseline') && (args.includes('--only') || TICKS !== 60000 ||
    args.includes('--no-determinism') || args.includes('--with-zombie'))) {
  console.error('Write the baseline with the full standard suite and repeat-run checks enabled.');
  process.exit(2);
}

// --- Constants & State ---
const CASES = [];

// --- Module Execution ---
for (const mode of ['classic', 'mirror', 'escalation'])
  for (const [map, a, b, seed] of [['range', 'easy', 'hard', 1], ['range', 'hard', 'hard', 7], ['depot', 'normal', 'hard', 3]])
    CASES.push({ id: `${mode}/${map}/${a}-${b}/s${seed}`, mode, map, a, b, seed });

// --- Constants & State ---
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'regress-'));
const src = fs.readFileSync(game, 'utf8');
const i0 = src.indexOf('var Nr={'), i1 = src.indexOf('var av={');

// --- Module Execution ---
if (i0 < 0 || i1 < 0) { console.error('sim section markers not found in ' + game); process.exit(2); }
fs.writeFileSync(path.join(tmp, 'simmod.js'), src.slice(i0, i1) + '\nmodule.exports={Bi,vT,IT,Td,sv};\n');

// --- Constants & State ---
const { Bi, vT, IT, Td, sv } = require(path.join(tmp, 'simmod.js'));

// --- Module Execution ---
if (args.includes('--with-zombie')) require(path.join(__dirname, '..', 'src', 'zombie', 'index.js'));

// --- Internal Helpers ---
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
    for (const player of state.players) {
      if (Number.isFinite(player.pitch)) player.pitch = Number(player.pitch.toFixed(12));
    }
    return { hash: hashState(state), exactHash, ticks: t - 1, phase: sim.state.match.phase };
  } finally { Math.random = rM; Date.now = rD; }
}

// --- Constants & State ---
const t0 = Date.now(), out = {};
const only = opt('--only');

// --- Module Execution ---
for (const c of CASES) {
  if (only && !c.id.startsWith(only)) continue;
  if (!fs.existsSync(`${maps}/maps/${c.map}/map.json`)) { console.error('missing map ' + c.map); process.exit(2); }
  const r1 = run(c);
  if (!args.includes('--no-determinism')) { const r2 = run(c); if (r1.exactHash !== r2.exactHash) { console.error('NONDETERMINISTIC: ' + c.id); process.exit(3); } }
  out[c.id] = r1.hash; console.log(c.id.padEnd(34), r1.hash.slice(0, 16), r1.ticks + 't', r1.phase);
}

// --- Constants & State ---
const combined = crypto.createHash('sha256').update(JSON.stringify(out)).digest('hex');

// --- Module Execution ---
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
