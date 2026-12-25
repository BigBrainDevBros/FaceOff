// Contracts from architecture.md: module exports, sim data shapes, purity, naming, translation, wording.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path';
import { build } from 'esbuild';
import { root } from '../tools/lib.mjs'; import { eventProblems, playerProblems, ruleStateProblems, jsonProblem } from '../tools/validate.mjs';
import { listFiles, untranslated, impureUses, strings } from '../tools/scan.mjs';
import { createSim } from '../src/sim/sim.js'; import { createRng } from '../src/sim/rng.js'; import { MAPS, DEFAULT_MAP } from '../src/maps/index.js';
import { createBot } from '../src/bot/bot.js'; import { WEAPONS, GRENADES } from '../src/sim/weapons.js'; import { MATERIALS, BTN, TICK } from '../src/shared.js';

const rel = (f) => path.relative(root, f).split(path.sep).join('/');
const srcFiles = listFiles(path.join(root, 'src')).filter((f) => f.endsWith('.js'));
const read = (f) => fs.readFileSync(f, 'utf8');
// a file that still says "Baseline" at its head is a placeholder: missing exports there are not failures yet
const isBaseline = (f) => /^\s*\/\/\s*Baseline/.test(read(f));

const TABLE = {
  'sim/weapons.js': ['WEAPONS', 'GRENADES', 'statsFor'], 'sim/combat.js': ['initCombat', 'combatStep', 'spreadOf', 'hitGroups'], 'sim/hitboxes.js': ['hitboxesFor'], 'sim/grenades.js': ['grenadeStep', 'throwGrenade'],
  'sim/world.js': ['createWorld'], 'sim/movement.js': ['moveStep'], 'sim/sim.js': ['createSim'], 'sim/rng.js': ['createRng'], 'sim/rules.js': ['createRules'], 'sim/economy.js': [],
  'fx/fx.js': ['createFx'], 'view/camera.js': ['createCameraFeel'], 'net/session.js': ['createHostSession', 'createGuestSession', 'createLocalSession'], 'client/input.js': ['createInput'],
  'viewmodel/viewmodel.js': ['createViewmodel'], 'viewmodel/character.js': ['createCharacter'], 'viewmodel/weapons.js': ['buildWeapon'],
  'maps/index.js': ['MAPS', 'DEFAULT_MAP'], 'render/renderer.js': ['createRenderer'], 'render/mapview.js': ['buildMapView'],
  'hud/hud.js': ['createHud'], 'audio/audio.js': ['createAudio'], 'ui/theme.css.js': [], 'ui/icons.js': [],
  'menu/menu.js': ['createMenu'], 'menu/buymenu.js': ['createBuyMenu'], 'settings.js': ['createSettings'], 'account/account.js': ['createAccount', 'createProgress'], 'bot/bot.js': ['createBot'],
};

test('every module of the architecture table exports what the table says', async (t) => {
  const present = Object.keys(TABLE).filter((f) => fs.existsSync(path.join(root, 'src', f)));
  const r = await build({ absWorkingDir: root, entryPoints: present.map((f) => 'src/' + f), outbase: 'src', outdir: 'out', bundle: true, format: 'esm', write: false, metafile: true, external: ['three', 'three/*', 'peerjs'], loader: { '.webp': 'dataurl', '.jpg': 'dataurl', '.png': 'dataurl', '.svg': 'text' }, logLevel: 'silent' });
  const exportsOf = new Map(Object.values(r.metafile.outputs).filter((o) => o.entryPoint).map((o) => [o.entryPoint, o.exports]));
  const missing = [];
  for (const [file, names] of Object.entries(TABLE)) {
    const full = path.join(root, 'src', file);
    if (!fs.existsSync(full)) { if (names.length) missing.push(`src/${file}: file missing`); else t.diagnostic(`not written yet: src/${file}`); continue; }
    const got = exportsOf.get('src/' + file) || [];
    if (!names.length && !got.length) missing.push(`src/${file}: exports nothing`);
    for (const n of names) if (!got.includes(n)) { if (isBaseline(full)) t.diagnostic(`placeholder src/${file} lacks ${n}`); else missing.push(`src/${file}: no export ${n}`); }
  }
  assert.deepEqual(missing, []);
});

test('maps follow MapDef', () => {
  const bad = [], v3 = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
  assert.ok(MAPS[DEFAULT_MAP], 'DEFAULT_MAP exists');
  for (const [key, m] of Object.entries(MAPS)) {
    const say = (s) => bad.push(`map ${key}: ${s}`);
    if (m.id !== key) say('id differs from its key');
    if (!m.name?.zh || !m.name?.en) say('name needs zh and en');
    for (const k of ['brushes', 'props', 'lights', 'callouts', 'cover']) if (!Array.isArray(m[k])) say(`${k} is not a list`);
    if (!m.sun?.dir || !m.sky) say('sky/sun');
    if (!v3(m.bounds?.min) || !v3(m.bounds?.max)) say('bounds');
    for (const [i, b] of (m.brushes || []).entries()) {
      if (!['box', 'ramp', 'convex'].includes(b.type)) say(`brush ${i}: type ${b.type}`);
      if (!b.clip && !(b.mat in MATERIALS)) say(`brush ${i}: unknown mat ${b.mat}`);
      if (b.type !== 'convex' && !(v3(b.min) && v3(b.max) && b.min.every((v, k) => v < b.max[k]))) say(`brush ${i}: min/max`);
      if (b.type === 'ramp' && !['+x', '-x', '+z', '-z'].includes(b.dir)) say(`brush ${i}: ramp dir ${b.dir}`);
      if (b.type === 'convex' && !(b.planes?.length >= 4 && b.verts?.length >= 4)) say(`brush ${i}: planes/verts`);
    }
    for (const team of [0, 1]) if (!m.spawns?.[team]?.length || !m.spawns[team].every((s) => v3(s.pos) && Number.isFinite(s.yaw))) say(`spawns of team ${team}`);
    const n = m.nav?.nodes?.length || 0;
    if (!n || !m.nav.nodes.every(v3)) say('nav nodes');
    if (!m.nav?.links?.every(([a, b, k]) => a >= 0 && a < n && b >= 0 && b < n && ['walk', 'jump', 'drop'].includes(k))) say('nav links');
    for (const c of m.callouts || []) if (!c.name?.zh || !c.name?.en || !v3(c.min) || !v3(c.max)) say('callout needs name {zh,en}, min, max');
  }
  assert.deepEqual(bad.slice(0, 30), []);
});

test('sim events, players and rules state have the documented shapes during matches', (t) => {
  const real = [Math.random, Date.now, performance.now];
  const forbid = (what) => () => { throw new Error(`${what} used inside the sim`); };
  const found = new Map(), seen = new Set(), unknown = new Set();
  const note = (list) => { for (const x of list) { const k = x.split(' = ')[0]; if (!found.has(k)) found.set(k, x); } };
  const items = [...Object.keys(WEAPONS), ...Object.keys(GRENADES), 'kevlar', 'helmet'];
  try {
    Math.random = forbid('Math.random'); Date.now = forbid('Date.now'); performance.now = forbid('performance.now');
    const maps = Object.values(MAPS), slots = isBaseline(path.join(root, 'src/sim/combat.js')) ? 3 : 4; // the placeholder knows no grenades
    // two matches of bots, then two of random input (reloads, weapon switches, jumps, grenades, buying)
    for (let m = 0; m < 4; m++) {
      const random = m >= 2, sim = createSim({ map: maps[m % maps.length], profile: m % 2 ? 'competitive' : 'casual', seed: 11 + m }), rng = createRng(99 + m);
      const ps = [0, 1].map((team) => sim.addPlayer({ team, name: 'p' + team, bot: true })), bots = random ? null : ps.map((p) => createBot(sim, p.id, 2)), held = ps.map(() => ({ buttons: 0, yaw: 0, pitch: 0, slot: 0 }));
      for (let i = 0; i < (random ? 64 * 60 : 64 * 100); i++) {
        const cmds = {};
        ps.forEach((p, k) => {
          if (bots) { cmds[p.id] = bots[k].think(); return; }
          const h = held[k], q = ps[1 - k];
          if (i % 16 === 0) { h.buttons = 0; for (const b of Object.values(BTN)) if (rng.next() < (b === BTN.FIRE ? 0.5 : 0.2)) h.buttons |= b; h.slot = rng.next() < 0.1 ? 1 + Math.floor(rng.next() * slots) : 0; h.yaw = Math.atan2(p.pos[0] - q.pos[0], p.pos[2] - q.pos[2]) + (rng.next() - 0.5) * 0.3; h.pitch = (rng.next() - 0.6) * 0.3; }
          cmds[p.id] = { seq: i, buttons: h.buttons, yaw: h.yaw, pitch: h.pitch, slot: i % 16 ? 0 : h.slot, fireFrac: h.buttons & BTN.FIRE ? 0.5 : -1, viewTick: sim.tick };
          if (i % 64 === 0) sim.rules.buy(sim.players.get(p.id), items[Math.floor(rng.next() * items.length)]);
        });
        for (const e of sim.step(cmds)) { seen.add(e.t); note(eventProblems(e).map((x) => `${x}`)); if (!['shot', 'dryfire', 'reload', 'draw', 'scope', 'swing', 'hurt', 'death', 'step', 'jump', 'land', 'throw', 'bounce', 'detonate', 'expire', 'blind', 'phase', 'roundend', 'matchend', 'buy', 'chat'].includes(e.t)) unknown.add(e.t); }
        if (i % 160 === 0) { for (const p of sim.players.values()) note(playerProblems(p)); note(ruleStateProblems(sim.rules.state)); }
      }
      note([jsonProblem(sim.snapshot(), 'snapshot')].filter(Boolean));
    }
  } finally { [Math.random, Date.now, performance.now] = real; }
  t.diagnostic(`event types seen: ${[...seen].sort().join(' ')}`);
  if (unknown.size) t.diagnostic(`undocumented event types: ${[...unknown].join(' ')}`);
  assert.deepEqual([...found.values()], []);
});

test('src/sim, src/maps, src/bot and what they import are pure', async () => {
  const entries = srcFiles.filter((f) => /^src\/(sim|maps|bot)\//.test(rel(f))).map(rel);
  const r = await build({ absWorkingDir: root, entryPoints: entries, outbase: 'src', outdir: 'out', bundle: true, format: 'esm', write: false, metafile: true, external: ['three', 'three/*', 'peerjs', 'node:*'], logLevel: 'silent' });
  const bad = [];
  for (const [file, info] of Object.entries(r.metafile.inputs)) {
    for (const i of info.imports) if (i.external && !(i.path.includes('*') || (i.kind === 'dynamic-import' && i.path.startsWith('node:')))) bad.push(`${file} imports ${i.path}`);
    if (file.startsWith('node_modules/')) { bad.push(`pure code pulls in ${file}`); continue; }
    for (const u of impureUses(read(path.join(root, file)))) bad.push(`${file}:${u.line} uses ${u.what}`);
  }
  assert.deepEqual(bad, []);
});

test('file names are lowercase', () => {
  assert.deepEqual(listFiles(root).map(rel).filter((f) => f !== f.toLowerCase()), []);
});

test('every Chinese string has an English counterpart', () => {
  const bad = [];
  for (const f of srcFiles) if (rel(f) !== 'src/i18n.js') for (const u of untranslated(read(f))) bad.push(`${rel(f)}:${u.line} ${u.text}`);
  assert.deepEqual(bad, []);
});

test('no forbidden words, official asset formats or CDN links', () => {
  const bad = [], disclaimer = /无关|没有任何?关联|无任何关联|隶属|逆向|模仿|affiliat|endorse|disclaimer|inspired|reverse/i;
  const check = (where, text) => {
    if (/\bvalve\b/i.test(text) && /\bValve\b|VALVE/.test(text) && !disclaimer.test(text)) bad.push(`${where}: "Valve" outside a disclaimer`);
    if (/counter[\s-]?strike|反恐精英/i.test(text) && !disclaimer.test(text)) bad.push(`${where}: "Counter-Strike" outside a disclaimer`);
    if (/(cdn\.|unpkg\.com|jsdelivr|cdnjs|fonts\.googleapis)/i.test(text)) bad.push(`${where}: loads from a CDN`);
  };
  for (const f of srcFiles) for (const s of strings(read(f))) check(`${rel(f)}:${s.line}`, s.value);
  for (const line of read(path.join(root, 'tools/template.html')).split('\n')) check('tools/template.html', line);
  for (const f of listFiles(root).map(rel)) if (/\.(vpk|vtf|vmt|mdl|vmdl|vmat|vsnd|vtex|bsp|vmap|vpcf)(_c)?$/.test(f)) bad.push(`${f}: game asset format`);
  assert.deepEqual(bad, []);
});

test('the scanners catch what they should', () => {
  assert.equal(untranslated("const a = t('开始', 'Play'), b = { zh: '刀', en: 'Knife' }, c = ['中', 'mid'], d = t(`第 ${n} 回合`, `Round ${n}`); // 注释").length, 0);
  assert.equal(untranslated("el.textContent = '开始'; f(t('只有中文')); g({ zh: '刀' });").length, 3);
  assert.deepEqual(impureUses("Math.random(); Date.now(); a.document.x; 'Math.random'; // performance.now()").map((u) => u.what), ['Math.random', 'Date.now']);
});
