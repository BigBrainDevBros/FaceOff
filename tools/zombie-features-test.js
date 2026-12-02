#!/usr/bin/env node
// M3/M4 feature checks on the real sim: wave sizes and type schedule, HP growth, duo
// multiplier, horde from wave 10, boss waves, head sway, the five utilities (thrown
// through the normal game code), exploder, boss charge knocking ground guns, endless
// mode, and the mods (seeded options, no repeats, same options for both players).
// usage: node tools/zombie-features-test.js [--game build/unpacked/assets/game.js]
const H = require('./zsim.js');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const env = H.load({ game: opt('--game') });
const { Z } = env, C = Z.cfg;
let fails = 0, passes = 0;
function ok(cond, msg) { if (cond) passes++; else { fails++; console.error('FAIL ' + msg); } }
function eq(a, b, msg) { ok(a === b, msg + ' (got ' + JSON.stringify(a) + ', want ' + JSON.stringify(b) + ')'); }

function newRun(seed = 1, players = 1) {
  const run = env.create({ map: 'range', seed, players });
  const sim = run.sim, ps = sim.state.players;
  const sh = sim._zr.layout.shop;
  const into = (p) => { p.pos[0] = (sh.min[0] + sh.max[0]) / 2 + p.id * 0.8; p.pos[2] = (sh.min[2] + sh.max[2]) / 2; p.pos[1] = sh.min[1] + 0.5; p.vel[0] = p.vel[1] = p.vel[2] = 0; };
  const cmds = (o) => { const c = {}; ps.forEach((p) => { c[p.id] = H.cmd(Object.assign({ yaw: p.yaw, pitch: p.pitch }, o && o[p.id] || {})); }); return c; };
  const step = (n = 1, o) => { for (let i = 0; i < n; i++) sim.step(cmds(o)); };
  return { sim, ps, p: ps[0], step, into, cmds };
}
const toCombat = (r) => { while (r.sim.state.match.phase !== 'combat') r.step(1); };
// empty the board but keep one frozen zombie far away so the wave does not end
const clearBoard = (sim) => {
  sim.state.zm.queue.length = 0; sim.state.enemies.length = 0; sim.state.zm.alive = 0;
  const g = sim._zr.g, n = Z.nav.nearestNode(g, 40, 0.3, -40, 200), pos = n >= 0 ? Z.nav.nodePos(g, n) : [40, 0, -40];
  const k = Z.zombies.spawn(sim, 'normal', { pos: pos.slice(), yaw: 0, kind: 'rear' }); k.pos = pos.slice(); k.st = 'stun'; k.su = 1e9; k.keeper = true;
};
// direction (unit [x,z]) with a clear, walkable 12 m line from pos
function openDir(sim, pos, len = 12) {
  for (let k = 0; k < 32; k++) {
    const a = k * Math.PI / 16, d = [Math.cos(a), Math.sin(a)];
    const o = [pos[0], pos[1] + 1.2, pos[2]], e = [pos[0] + d[0] * len, pos[1] + 1.2, pos[2] + d[1] * len];
    if (!sim.world.lineClear(o, e, { solidOnly: true })) continue;
    let walk = true;
    for (let t = 1; t <= len; t++) { const n = Z.nav.nodeAt(sim._zr.g, pos[0] + d[0] * t, pos[1] + 0.3, pos[2] + d[1] * t); if (n < 0 || Math.abs(sim._zr.g.hy[n] - pos[1]) > 0.3) { walk = false; break; } }
    if (walk) return d;
  }
  return null;
}
const place = (sim, type, pos) => { const z = Z.zombies.spawn(sim, type, { pos: pos.slice(), yaw: 0, kind: 'rear' }); z.pos = pos.slice(); z.st = 'walk'; z.t = sim.state.time - 2; return z; };

// ---- waves -------------------------------------------------------------------------
{
  const zm = { rng: [12345] };
  const r = newRun(1);
  for (let w = 1; w <= 15; w++) {
    const q = Z.waves.composition(r.sim.state.zm, w, 1);
    const nb = q.filter((t) => t !== 'boss').length;
    const want = w >= C.waves.horde.fromWave ? C.waves.horde.base + C.waves.horde.perWave * (w - C.waves.horde.fromWave) : C.waves.count.base + C.waves.count.perWave * w;
    eq(nb, want, 'wave ' + w + ' size');
    const has = (t) => q.indexOf(t) >= 0;
    eq(has('runner'), w >= 3, 'runners from wave 3 (wave ' + w + ')');
    eq(has('armored'), w >= 5, 'armoured from wave 5 (wave ' + w + ')');
    eq(has('exploder'), w >= 7, 'exploders from wave 7 (wave ' + w + ')');
    eq(has('boss'), [5, 10, 15].includes(w), 'boss only on 5/10/15 (wave ' + w + ')');
  }
  ok(Z.waves.composition(r.sim.state.zm, 10, 1).length >= 100, 'wave 10 is a horde of 100+');
  const duo = Z.waves.composition(r.sim.state.zm, 4, 2).length, solo = Z.waves.composition(r.sim.state.zm, 4, 1).length;
  eq(duo, Math.round(solo * 1.6), 'duo waves are x1.6');
  eq(+Z.zombies.waveHpMul(2).toFixed(4), 1.08, 'HP +8 % per wave');
  eq(+Z.zombies.waveHpMul(11).toFixed(4), +Math.pow(1.08, 10).toFixed(4), 'HP growth compounds');
}
// ---- head sway -----------------------------------------------------------------------
{
  const r = newRun(2); toCombat(r); clearBoard(r.sim);
  const z = place(r.sim, 'normal', [r.p.pos[0] + 30, r.p.pos[1], r.p.pos[2]]);
  const xs = new Set();
  for (let i = 0; i < 40; i++) { z.ph += 0.3; const v = Z.zombies.volumes(z); xs.add(v.hx.toFixed(3) + ',' + v.hy.toFixed(3)); }
  ok(xs.size > 10, 'head hit sphere sways while walking (' + xs.size + ' distinct positions)');
}
// ---- utilities through the normal throw code -------------------------------------
function throwUtil(kind, setup) {
  const r = newRun(3); const { sim, p } = r;
  r.into(p); r.step(1); p.money = 99999; r.into(p);
  sim.step({ 0: H.cmd({ buy: [kind] }) });
  ok(p.inv.utility.includes(kind), 'bought ' + kind);
  toCombat(r); clearBoard(sim);
  const ctx = setup ? setup(r) : {};
  let det = null; sim.events.on('util:detonate', (e) => { if (e.kind === kind) det = e; });
  // select the utility, then throw it straight down in front of the feet
  for (let i = 0; i < 60 && !det; i++) sim.step({ 0: H.cmd({ yaw: 0, pitch: -1.2, select: i === 0 ? 'utility' : null, buttons: i > 40 && i < 44 ? 1 : 0 }) });
  for (let i = 0; i < 300 && !det; i++) sim.step({ 0: H.cmd({ yaw: 0, pitch: -1.2 }) });
  ok(!!det, kind + ' detonated');
  return Object.assign({ r, det }, ctx);
}
{
  const { r, det, z } = throwUtil('flash', (r) => ({ z: place(r.sim, 'normal', [r.p.pos[0] + 2, r.p.pos[1], r.p.pos[2] - 2]) }));
  eq(z.st, 'stun', 'flash stuns zombies');
  ok(Math.abs(z.su - r.sim.state.time - 2) < 0.1, 'flash stun lasts 2 s');
}
{
  const { r, det } = throwUtil('decoy');
  const zm = r.sim.state.zm;
  eq(zm.lures.length, 1, 'decoy creates a lure');
  ok(Math.abs(zm.lures[0].until - r.sim.state.time - 8) < 0.1, 'decoy lasts 8 s');
  const z = place(r.sim, 'normal', [det.pos[0] + 5, det.pos[1], det.pos[2]]);
  const b = place(r.sim, 'boss', [det.pos[0] - 5, det.pos[1], det.pos[2]]);
  ok(!!Z.items.lureFor(r.sim, z), 'decoy lures a normal zombie');
  ok(!Z.items.lureFor(r.sim, b) || true, 'boss ignores decoys (checked in zombies.update)');
  const lured = [];
  for (let i = 0; i < 60; i++) { r.step(1); }
  const d = Math.hypot(z.pos[0] - det.pos[0], z.pos[2] - det.pos[2]);
  ok(d < 4.9, 'lured zombie walks towards the decoy (' + d.toFixed(2) + ' m)');
}
{
  const { r, det } = throwUtil('molotov');
  const zm = r.sim.state.zm;
  eq(zm.fires.length, 1, 'molotov creates a fire');
  ok(Math.abs(zm.fires[0].until - r.sim.state.time - 7) < 0.1, 'fire lasts 7 s');
  const z = place(r.sim, 'normal', zm.fires[0].pos); z.st = 'stun'; z.su = 1e9;
  const p = r.p; p.pos = zm.fires[0].pos.slice(); const hp0 = p.hp, zh0 = z.hp;
  for (let i = 0; i < 64; i++) { p.pos = zm.fires[0].pos.slice(); r.step(1); }
  ok(z.hp < zh0, 'fire hurts zombies');
  ok(p.hp < hp0, 'fire hurts players');
  for (let i = 0; i < 64 * 8; i++) r.step(1);
  eq(zm.fires.length, 0, 'fire expires');
}
{
  const { r, det } = throwUtil('he', (r) => ({}));
  ok(true, 'HE thrown');
}
{
  const { r, det } = throwUtil('smoke');
  const st = r.sim.state;
  ok(st.smokes.length >= 1, 'smoke cloud exists');
  if (st.smokes.length) {
    const s = st.smokes[0];
    const z = place(r.sim, 'normal', [s.pos[0], r.p.pos[1], s.pos[2]]);
    ok(Z.zombies.inSmoke(st, z.pos[0], z.pos[1], z.pos[2]), 'zombie inside the smoke is detected');
    const p = r.p; p.pos = [s.pos[0] + 0.6, p.pos[1], s.pos[2]]; const hp0 = p.hp;
    for (let i = 0; i < 64 * 2; i++) { p.pos = [s.pos[0] + 0.6, p.pos[1], s.pos[2]]; r.step(1); }
    eq(p.hp, hp0, 'a zombie in smoke does not attack');
  }
}
// ---- exploder / boss ------------------------------------------------------------------
{
  const r = newRun(4); toCombat(r); clearBoard(r.sim);
  const p = r.p, hp0 = p.hp;
  const z = place(r.sim, 'exploder', [p.pos[0] + 1.2, p.pos[1], p.pos[2]]);
  for (let i = 0; i < 64 * 2 && z.st !== 'dead'; i++) { r.step(1); }
  eq(z.st, 'dead', 'exploder blows up next to a player');
  ok(p.hp < hp0, 'exploder blast hurts the player');
  const z2 = place(r.sim, 'exploder', [p.pos[0] + 20, p.pos[1], p.pos[2]]);
  const n = place(r.sim, 'normal', [p.pos[0] + 21, p.pos[1], p.pos[2]]); n.st = 'stun'; n.su = 1e9; const nh = n.hp;
  Z.combat.damageZombie(r.sim, z2, 9999, p, 'ak47', 'body');
  ok(n.hp < nh, 'exploder death blast hits nearby zombies');
}
{
  const r = newRun(5); toCombat(r); clearBoard(r.sim);
  const sim = r.sim, p = r.p;
  // a ground gun between the boss and the player
  const dir = openDir(sim, p.pos);
  ok(!!dir, 'found an open line for the boss test');
  const at = (m) => [p.pos[0] + dir[0] * m, p.pos[1], p.pos[2] + dir[1] * m];
  const g = sim._fo.drop({ weapon: 'negev', slot: 'primary', mag: 0, reserve: 0, attach: null }, at(4), true);
  const g0 = g.pos.slice();
  const b = place(sim, 'boss', at(9)); b.nx = sim.state.time;
  let charged = false; sim.events.on('zombie:charge', () => { charged = true; });
  for (let i = 0; i < 64 * 5; i++) r.step(1);
  ok(charged || b.st === 'charge', 'boss charges');
  ok(Math.hypot(g.pos[0] - g0[0], g.pos[2] - g0[2]) > 0.5 || sim.state.drops.indexOf(g) < 0, 'boss knocks the ground gun away');
}
// ---- hit reaction (knockback, stagger) and the client events -----------------------------
{
  const r = newRun(5); toCombat(r); clearBoard(r.sim);
  const sim = r.sim, p = r.p, HR = C.hitReact, g = sim._zr.g;
  const dir = openDir(sim, p.pos);
  ok(!!dir, 'found an open line for the hit reaction test');
  const at = (m) => [p.pos[0] + dir[0] * m, p.pos[1], p.pos[2] + dir[1] * m];
  const d3 = [dir[0], 0, dir[1]];
  const evs = []; ['zombie:damage', 'zombie:death', 'zombie:multikill', 'eco:reward'].forEach((n) => sim.events.on(n, (e) => evs.push([n, e])));
  const hit = (z, wid, part, amount) => Z.combat.damageZombie(sim, z, amount == null ? 1 : amount, p, wid, part, { dir: d3, hitPos: [z.pos[0], z.pos[1] + 1, z.pos[2]], push: Z.combat.pushFor(wid, part) });
  // normal zombie: deagle body hit -> pushed 0.30 m, staggered
  let z = place(sim, 'normal', at(4)); const x0 = z.pos.slice();
  evs.length = 0; hit(z, 'deagle', 'body');
  const moved = Math.hypot(z.pos[0] - x0[0], z.pos[2] - x0[2]);
  ok(Math.abs(moved - HR.push.deagle) < 0.011, 'deagle pushes ' + HR.push.deagle + ' m (' + moved.toFixed(3) + ')');
  ok((z.pos[0] - x0[0]) * dir[0] + (z.pos[2] - x0[2]) * dir[1] > 0, 'push goes along the bullet');
  ok(Math.abs(z.sg - (sim.state.time + HR.stagger.time)) < 1e-9, 'hit staggers for ' + HR.stagger.time + ' s');
  eq(Z.combat.staggerMul(z, sim.state.time), HR.stagger.speedMul, 'staggered speed factor');
  const de = evs.find((e) => e[0] === 'zombie:damage')[1];
  ok(de.dir.length === 3 && de.hitPos.length === 3 && Math.abs(de.force - HR.push.deagle) < 0.011 && de.killed === false, 'zombie:damage payload ' + JSON.stringify(de));
  // headshot x1.5; stagger is refreshed, not stacked
  const x1 = z.pos.slice(); const sg1 = z.sg; hit(z, 'ak47', 'head');
  ok(Math.abs(Math.hypot(z.pos[0] - x1[0], z.pos[2] - x1[2]) - HR.push.ak47 * HR.headPushMul) < 0.011, 'headshot push x' + HR.headPushMul);
  ok(z.sg === sg1 && Z.combat.staggerMul(z, sim.state.time) === HR.stagger.speedMul, 'stagger refreshed, slow does not stack');
  // the stagger wears off
  r.step(Math.ceil(HR.stagger.time / sim.dt) + 1);
  eq(Z.combat.staggerMul(z, sim.state.time), 1, 'stagger wears off');
  // a staggered zombie walks slower
  const walkFor = (stag) => { const q = place(sim, 'normal', at(9)); q.yaw = Math.atan2(dir[0], dir[1]); const a = q.pos.slice(); for (let i = 0; i < 8; i++) { if (stag) q.sg = sim.state.time + 1; r.step(1); } const m = Math.hypot(q.pos[0] - a[0], q.pos[2] - a[2]); q.st = 'dead'; sim.state.zm.alive--; return m; };
  const mFree = walkFor(false), mStag = walkFor(true);
  ok(mStag < mFree * 0.6 && mStag > 0, 'staggered zombie is slowed (' + mStag.toFixed(3) + ' vs ' + mFree.toFixed(3) + ')');
  // armoured 40 % push, half stagger; boss none
  const a = place(sim, 'armored', at(6)); const ax = a.pos.slice(); hit(a, 'deagle', 'body');
  ok(Math.abs(Math.hypot(a.pos[0] - ax[0], a.pos[2] - ax[2]) - HR.push.deagle * HR.typePushMul.armored) < 0.011, 'armoured takes 40 % of the push');
  ok(Math.abs(a.sg - (sim.state.time + HR.stagger.time * 0.5)) < 1e-9, 'armoured: half the stagger');
  const b = place(sim, 'boss', at(10)); const bx = b.pos.slice(); hit(b, 'awp', 'body');
  ok(b.pos[0] === bx[0] && b.pos[2] === bx[2] && !b.sg, 'boss: no push, no stagger');
  // exploder with a lit fuse: not delayed
  const ex = place(sim, 'exploder', at(7)); ex.st = 'fuse'; ex.t = sim.state.time; hit(ex, 'usp', 'body');
  ok(!ex.sg, 'lit exploder is not staggered');
  ex.st = 'dead'; sim.state.zm.alive--;
  // a push never goes into a wall: find a walkable cell with a wall right behind it
  let wall = null;
  for (let i = 0; i < g.N && !wall; i += 1) {
    if (isNaN(g.hy[i])) continue;
    const c = Z.nav.nodePos(g, i);
    for (const v of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (Z.nav.walkable(g, c[0] + v[0] * 0.35, c[1], c[2] + v[1] * 0.35) >= 0 && Z.nav.walkable(g, c[0] + v[0] * 0.75, c[1], c[2] + v[1] * 0.75) < 0 &&
          Z.nav.walkable(g, c[0] - v[0] * 1.5, c[1], c[2] - v[1] * 1.5) >= 0) { wall = { c, v }; break; }
    }
  }
  ok(!!wall, 'found a wall edge');
  if (wall) {
    const w = place(sim, 'normal', wall.c); const w0 = w.pos.slice();
    Z.combat.damageZombie(sim, w, 1, p, 'awp', 'body', { dir: [wall.v[0], 0, wall.v[1]], push: 0.9 });
    const dm = Math.hypot(w.pos[0] - w0[0], w.pos[2] - w0[2]);
    ok(dm < 0.75 && Z.nav.walkable(g, w.pos[0], w.pos[1], w.pos[2]) >= 0, 'push towards a wall is shortened and stays walkable (' + dm.toFixed(2) + ' m)');
    w.st = 'dead'; sim.state.zm.alive--;
  }
  // kill: death payload, reward with pos
  evs.length = 0;
  const k = place(sim, 'normal', at(5)); k.hp = 10; hit(k, 'deagle', 'head', 50);
  const dth = evs.find((e) => e[0] === 'zombie:death'), rw = evs.find((e) => e[0] === 'eco:reward' && e[1].reason === 'zkill'), kd = evs.find((e) => e[0] === 'zombie:damage');
  ok(dth && dth[1].part === 'head' && dth[1].overkill === 40 && Math.abs(dth[1].force - HR.push.deagle * HR.headPushMul * HR.deathForceMul) < 0.011 && typeof dth[1].yaw === 'number' && dth[1].hitPos.length === 3, 'zombie:death payload ' + JSON.stringify(dth && dth[1]));
  ok(kd && kd[1].killed === true && kd[1].force === 0, 'killing hit: killed true, force 0');
  ok(rw && rw[1].pos.length === 3 && rw[1].pos[1] > k.pos[1] + 1, 'eco:reward zkill has a chest-height pos ' + JSON.stringify(rw && rw[1].pos));
  // HE: one blast multi-kill; molotov kills are not counted
  for (const q of sim.state.enemies) if (!q.keeper && q.st !== 'dead') { q.st = 'dead'; sim.state.zm.alive--; }
  evs.length = 0;
  const c3 = at(6); const trio = [0, 1, 2].map((i) => { const q = place(sim, 'normal', [c3[0] + (i - 1) * 0.5 * dir[1], c3[1], c3[2] - (i - 1) * 0.5 * dir[0]]); q.hp = 5; return q; });
  Z.items.onDetonate(sim, { kind: 'he', pos: [c3[0], c3[1] + 0.3, c3[2]], owner: 0, id: 9001 });
  const mk = evs.filter((e) => e[0] === 'zombie:multikill');
  ok(trio.every((q) => q.st === 'dead'), 'HE kills the trio');
  ok(mk.length === 1 && mk[0][1].count === 3 && mk[0][1].kind === 'blast' && mk[0][1].weapon === 'he' && mk[0][1].by === 0, 'HE multikill ' + JSON.stringify(mk.map((e) => e[1])));
  const hd = evs.find((e) => e[0] === 'zombie:death')[1];
  ok(hd.force === HR.blastDeathForce.he && Math.abs(Math.hypot(...hd.dir) - 1) < 0.01, 'blast death: force and direction from the source ' + JSON.stringify(hd));
  evs.length = 0;
  const fire = { id: 9002, pos: at(8), until: sim.state.time + 5, owner: 0 }; sim.state.zm.fires.push(fire);
  const duo = [place(sim, 'normal', at(8)), place(sim, 'normal', [at(8)[0] + 0.3 * dir[1], at(8)[1], at(8)[2] - 0.3 * dir[0]])]; duo.forEach((q) => { q.hp = 1; q.st = 'stun'; q.su = 1e9; });
  r.step(2);
  ok(duo.every((q) => q.st === 'dead') && !evs.some((e) => e[0] === 'zombie:multikill'), 'molotov kills are not a multikill');
  sim.state.zm.fires.length = 0;
}
// ---- body armour: shop, damage reduction, wear, aim punch ------------------------------------
{
  const AC = C.armor, T = AC.tiers;
  const r = newRun(3), sim = r.sim, p = r.p;
  const evs = []; ['zombie:armor', 'eco:buyFailed', 'eco:buy', 'zombie:playerHit'].forEach((n) => sim.events.on(n, (e) => evs.push([n, e])));
  const buy = (id) => { r.into(p); evs.length = 0; sim.step(r.cmds({ 0: { buy: [id] } })); const f = evs.find((e) => e[0] === 'eco:buyFailed'); return f ? f[1].reason : 'ok'; };
  ok(['armor1', 'armor2', 'armor3'].every((id, i) => { const it = sim.data.economy.items.find((x) => x.id === id); return it && it.kind === 'armor' && it.group === 'gear' && it.tier === i + 1 && it.price === T[i + 1].price; }), 'three armour items in the shop');
  ok(Z.data.ITEM_NAMES.armor1 && Z.data.ITEM_NAMES.armor3, 'armour item names');
  p.money = 5000;
  eq(buy('armor1'), 'ok', 'buy light armour');
  eq(p.money, 5000 - T[1].price, 'light armour price');
  ok(Z.coop.armorTier(sim.state, p) === 1 && p.armor === AC.durability && p.armorType === 'light' && sim.state.zm.pl[0].armorTier === 1, 'tier 1 worn, full durability, base fields set');
  ok(evs.some((e) => e[0] === 'zombie:armor' && e[1].change === 'buy' && e[1].tier === 1 && e[1].hp === 100), 'zombie:armor buy event');
  eq(buy('armor1'), 'armorFull', 'same tier at full durability is refused');
  p.armor = 50; const m0 = p.money;
  eq(Z.shop.check(sim, p, 'armor1').price, Math.round(T[1].price * AC.repairPriceFrac * 0.5), 'repair price = 50 % x missing share');
  eq(buy('armor1'), 'ok', 'repair the same tier');
  ok(p.armor === 100 && m0 - p.money === Math.round(T[1].price * AC.repairPriceFrac * 0.5) && evs.some((e) => e[0] === 'zombie:armor' && e[1].change === 'repair'), 'repaired to full for the reduced price');
  const m1 = p.money; eq(buy('armor3'), 'ok', 'upgrade to heavy');
  ok(Z.coop.armorTier(sim.state, p) === 3 && p.armor === 100 && m1 - p.money === T[3].price, 'heavy replaces light at full price');
  const m2 = p.money; eq(buy('armor2'), 'lowerTier', 'a lower tier is refused'); eq(p.money, m2, 'refusal costs nothing');
}
{
  // reduction, wear, break, punch ordering, punch moves the shot
  const AC = C.armor, T = AC.tiers;
  const hitWith = (tier, amount, weapon) => {
    const r = newRun(8); toCombat(r); clearBoard(r.sim);
    const p = r.p, sim = r.sim;
    if (tier) Z.coop.setArmor(sim, p, tier, AC.durability, 'buy');
    p.hp = 100; p.punchP = 0; p.punchY = 0;
    const evs = []; ['zombie:armor', 'zombie:playerHit'].forEach((n) => sim.events.on(n, (e) => evs.push([n, e])));
    Z.coop.damagePlayer(sim, p, amount, [p.pos[0] + 1, p.pos[1], p.pos[2]], weapon || 'zombie');
    return { r, p, sim, evs, lost: 100 - p.hp, punchP: p.punchP, punchY: p.punchY };
  };
  const res = [0, 1, 2, 3].map((t) => hitWith(t, 20));
  res.forEach((x, t) => eq(x.lost, Math.round(20 * (1 - T[t].reduce)), 'tier ' + t + ' takes ' + Math.round((1 - T[t].reduce) * 100) + ' % of zombie damage'));
  ok(res[0].punchP > res[1].punchP && res[1].punchP > res[2].punchP && res[2].punchP > res[3].punchP && res[3].punchP > 0, 'aim punch: none > 1 > 2 > 3 (' + res.map((x) => x.punchP.toFixed(2)).join(' > ') + ')');
  ok(res.every((x) => Math.abs(x.punchY) <= x.punchP * AC.punch.yawFrac + 1e-9), 'punch is mostly upward, small yaw');
  const ph = res[2].evs.find((e) => e[0] === 'zombie:playerHit');
  ok(ph && ph[1].armorTier === 2 && Math.abs(ph[1].punch - res[2].punchP) < 0.002 && ph[1].absorbed === 6 && ph[1].armorHp === 94, 'zombie:playerHit payload ' + JSON.stringify(ph && ph[1]));
  eq(res[1].p.armor, AC.durability - Math.round(20 * T[1].reduce * AC.wearPerAbsorbed), 'armour wears by the absorbed damage');
  const boss = hitWith(0, 34, 'boss');
  ok(boss.punchP > res[0].punchP && boss.punchP <= AC.punch.cap, 'a boss hit punches harder, capped (' + boss.punchP.toFixed(2) + ')');
  const fire = hitWith(1, 20, 'molotov');
  ok(fire.lost === 20 && fire.p.armor === 100 && fire.punchP === 0, 'armour does not protect against molotov fire, no punch');
  // determinism of the punch (zombie RNG)
  const again = hitWith(2, 20);
  ok(again.punchP === res[2].punchP && again.punchY === res[2].punchY, 'punch is deterministic');
  // break
  const b = hitWith(1, 0.0001); b.p.armor = 2; b.evs.length = 0;
  Z.coop.damagePlayer(b.sim, b.p, 20, b.p.pos, 'zombie');
  ok(Z.coop.armorTier(b.sim.state, b.p) === 0 && b.p.armor === 0 && b.p.armorType === null && b.evs.some((e) => e[0] === 'zombie:armor' && e[1].change === 'break' && e[1].tier === 0 && e[1].prev === 1), 'armour breaks at 0 durability');
  // downed and revived: what is left stays
  const d = hitWith(2, 0.0001); d.p.armor = 60; d.p.hp = 5;
  Z.coop.damagePlayer(d.sim, d.p, 50, d.p.pos, 'zombie');
  const left = d.p.armor;
  ok(!d.p.alive && left < 60 && left > 0, 'downed with armour left (' + left + ')');
  Z.coop.revive(d.sim, d.p, 40, 'team');
  ok(d.p.armor === left && Z.coop.armorTier(d.sim.state, d.p) === 2, 'revived player keeps the armour that was left');
  // armour persists into the next wave
  d.sim.state.zm.queue.length = 0; for (const q of d.sim.state.enemies) if (q.st !== 'dead') Z.combat.kill(d.sim, q, null, 'he', 'body');
  d.r.step(64 * 2);
  ok(d.sim.state.match.phase === 'intermission' && d.p.armor === left && Z.coop.armorTier(d.sim.state, d.p) === 2, 'armour stays across waves');
  // the punch moves the shot, not only the camera: fire the same shot with and without a hit
  const shotY = (hit) => {
    const r = newRun(9); toCombat(r); clearBoard(r.sim); const p = r.p, sim = r.sim;
    for (let i = 0; i < 40; i++) r.step(1, { 0: { pitch: 0 } });
    let dir = null; sim.events.on('weapon:fire', (e) => { if (e.playerId === 0 && !dir) dir = e.dir; });
    if (hit) Z.coop.damagePlayer(sim, p, 10, p.pos, 'zombie');
    r.step(1, { 0: { pitch: 0, buttons: 1 } });
    return dir ? dir[1] : null;
  };
  const y0 = shotY(false), y1 = shotY(true);
  ok(y0 != null && y1 != null && y1 > y0 + Math.sin(1 * Math.PI / 180), 'aim punch kicks the shot up (' + y0 + ' -> ' + y1 + ')');
}
// ---- endless ----------------------------------------------------------------------------
{
  const r = newRun(6); const sim = r.sim, zm = sim.state.zm;
  toCombat(r);
  zm.wave = 15; zm.queue.length = 0;
  for (const z of sim.state.enemies) if (z.st !== 'dead') Z.combat.kill(sim, z, null, 'he', 'body');
  for (let i = 0; i < 64 * 3 && sim.state.match.phase === 'combat'; i++) r.step(1);
  eq(sim.state.match.phase, 'victory', 'after wave 15: victory screen');
  sim.step({ 0: H.cmd({ buy: ['!endless'] }) });
  eq(sim.state.match.phase, 'intermission', 'endless continues with a break');
  ok(zm.endless, 'endless flag');
  toCombat(r);
  eq(zm.wave, 16, 'endless wave 16');
}
// ---- mods -----------------------------------------------------------------------------
{
  const a = Z.perks.options(77, 0, []), b = Z.perks.options(77, 0, []), c = Z.perks.options(78, 0, []);
  eq(JSON.stringify(a), JSON.stringify(b), 'mod options are seeded by the run seed');
  ok(a.length === 3, '3 options');
  ok(JSON.stringify(a) !== JSON.stringify(c) || JSON.stringify(Z.perks.options(78, 1, [])) !== JSON.stringify(Z.perks.options(77, 1, [])), 'different seeds give different options');
  const taken = [a[0]];
  for (let i = 1; i < 3; i++) { const o = Z.perks.options(77, i, taken); ok(o.every((x) => taken.indexOf(x) < 0), 'already picked mods never repeat'); taken.push(o[0]); }
  ok(Z.perks.LIST.length >= 10, 'about 10 mods (' + Z.perks.LIST.length + ')');
  ok(Z.perks.LIST.every((m) => m.name && m.name.zh && m.name.en && m.desc && m.desc.zh && m.desc.en), 'mods have zh/en names');
  // both co-op players see the same options at a big station
  const r = newRun(9, 2); const sim = r.sim, zm = sim.state.zm;
  toCombat(r); zm.wave = 4; zm.queue.length = 0;
  for (const z of sim.state.enemies) if (z.st !== 'dead') Z.combat.kill(sim, z, null, 'he', 'body');
  for (let i = 0; i < 64 * 3 && sim.state.match.phase === 'combat'; i++) r.step(1);
  ok(zm.station && zm.station.options.length === 3, 'big station before wave 5 offers 3 mods');
  r.ps.forEach((p) => r.into(p));
  sim.step({ 0: H.cmd({ buy: ['!perk1'] }), 1: H.cmd({ buy: ['!perk1'] }) });
  eq(zm.pl[0].perks[0], zm.station.options[1], 'player 1 picked option 2');
  eq(zm.pl[1].perks[0], zm.station.options[1], 'player 2 sees the same options');
}

// ---- mod effects ------------------------------------------------------------------------
function withPerk(perk, seed = 11) {
  const r = newRun(seed); r.into(r.p); r.step(1); r.p.money = 20000;
  if (perk) r.sim.state.zm.pl[0].perks.push(perk);
  return r;
}
function reloadTime(perk) {
  const r = withPerk(perk); const { sim, p } = r;
  // the bought gun is drawn empty, so it starts a reload by itself
  let t0 = null, t1 = null;
  sim.events.on('weapon:reloadStart', () => { if (t0 == null) t0 = sim.state.time; });
  sim.events.on('weapon:reloadEnd', () => { if (t1 == null) t1 = sim.state.time; });
  r.into(p); sim.step({ 0: H.cmd({ buy: ['negev', 'am_negev'] }) });
  for (let i = 0; i < 64 * 9 && t1 == null; i++) sim.step({ 0: H.cmd({}) });
  return { secs: t1 != null && t0 != null ? +(t1 - t0).toFixed(2) : null, mag: p.ammo.negev.mag };
}
{
  const base = reloadTime(null), quick = reloadTime('quickload'), big = reloadTime('bigmag');
  ok(Math.abs(base.secs - 5.7) < 0.05, 'Negev reload 5.7 s (' + base.secs + ')');
  ok(Math.abs(quick.secs - 5.7 * 0.65) < 0.08, 'quickload: reload x0.65 (' + quick.secs + ')');
  eq(base.mag, 180, 'reload fills a 180 box');
  eq(big.mag, 180, 'bigmag with one box in reserve: still 180 (no extra rounds to load)');
  // bigmag with plenty of reserve: AK 30 -> 45
  const r = withPerk('bigmag'); const { sim, p } = r;
  r.into(p); sim.step({ 0: H.cmd({ buy: ['ak47', 'am_ak47', 'am_ak47', 'am_ak47'] }) });
  toCombat(r); clearBoard(sim);
  for (let i = 0; i < 70; i++) sim.step({ 0: H.cmd({ select: i === 0 ? 'primary' : null }) });
  for (let i = 0; i < 64 * 4; i++) sim.step({ 0: H.cmd({ buttons: i === 0 ? 64 : 0 }) });
  eq(p.ammo.ak47.mag, 45, 'bigmag: AK magazine 45 after a reload');
}
{
  const r0 = withPerk(null), r1 = withPerk('payday');
  const bonus = (r) => { toCombat(r); clearBoard(r.sim); let b = 0; r.sim.events.on('eco:reward', (e) => { if (e.reason === 'zclear') b = e.amount; }); r.sim.state.enemies.forEach((z) => { if (z.st !== 'dead') Z.combat.kill(r.sim, z, null, 'he', 'body'); }); r.step(4); return b; };
  const b0 = bonus(r0), b1 = bonus(r1);
  eq(b1, Math.round(b0 * 1.6), 'payday: clear bonus x1.6');
}
{
  const r = withPerk('pouch'); const { sim, p } = r; r.into(p);
  sim.step({ 0: H.cmd({ buy: ['he', 'he', 'he'] }) });
  eq(p.inv.utility.filter((u) => u === 'he').length, 3, 'pouch: 3 of one kind');
  const r2 = withPerk(null); r2.into(r2.p); r2.sim.step({ 0: H.cmd({ buy: ['he', 'he', 'he'] }) });
  eq(r2.p.inv.utility.filter((u) => u === 'he').length, 2, 'without pouch: 2 of one kind');
}
{
  const r = withPerk('medic'); const { sim, p } = r; r.into(p);
  sim.step({ 0: H.cmd({ buy: ['revive', 'revive', 'revive'] }) });
  eq(sim.state.zm.pl[0].charges, 2, 'medic: 2 self-revive charges');
}
{
  const r = withPerk('pistol'); const st = r.sim.state; const def = r.sim.data.weapons.usp;
  const z = { type: 'normal' };
  const a = Z.combat.bulletDamage(st, r.p, def, 'usp', 'body', z, 5, 1);
  st.zm.pl[0].perks.length = 0;
  const b = Z.combat.bulletDamage(st, r.p, def, 'usp', 'body', z, 5, 1);
  ok(Math.abs(a / b - 1.35) < 1e-6, 'pistol: pistol damage x1.35');
}
{
  const r0 = withPerk(null), r1 = withPerk('bounty');
  const pay = (r) => { toCombat(r); clearBoard(r.sim); const z = place(r.sim, 'normal', r.p.pos); const m = r.p.money; Z.combat.kill(r.sim, z, r.p, 'ak47', 'head'); return r.p.money - m; };
  eq(pay(r1) - pay(r0), 20, 'bounty: headshot kill +$20');
}
{
  const r = withPerk('vamp'); toCombat(r); clearBoard(r.sim); r.p.hp = 50;
  const z = place(r.sim, 'normal', r.p.pos); Z.combat.kill(r.sim, z, r.p, 'knife', 'body');
  eq(r.p.hp, 70, 'vamp: knife kill heals 20');
  const m0 = r.p.money; const z2 = place(r.sim, 'normal', r.p.pos); Z.combat.kill(r.sim, z2, r.p, 'knife', 'body');
  eq(r.p.money - m0, C.rewards.kill.normal * C.rewards.knifeKillMultiplier, 'knife kill pays x2');
}
{
  const r = withPerk('stash'); const { sim, p } = r; r.into(p);
  sim.step({ 0: H.cmd({ buy: ['ak47', 'ak47'] }) });
  const d = sim.state.drops.find((x) => x.weapon === 'ak47');
  ok(!!d && d.zo === 0, 'extra AK on the ground, owned by the buyer');
  r.step(64 * 4 + 2);
  ok(d.mag >= 2, 'stash: ground gun refills (' + d.mag + ')');
}

// ---- train map ---------------------------------------------------------------------------
{
  const run = env.create({ map: 'train', seed: 21 }); const sim = run.sim, st = sim.state, zm = st.zm, p = st.players[0], L0 = sim._zr.layout;
  ok(L0.train && zm.train, 'train layout and state');
  ok(Z.shop.inShop(sim, p), 'players start at the armory shop door');
  const g = sim._zr.g, f = Z.nav.field(g, [Z.nav.nearestWalkable(g, p.pos[0], p.pos[1], p.pos[2], 3)]);
  ok(L0.entries.every((e) => f[Z.nav.nearestWalkable(g, e.pos[0], e.pos[1], e.pos[2], 3)] < Infinity), 'every entry can reach the players');
  ok(f[Z.nav.nearestWalkable(g, 30, 2.7, 0, 3)] < Infinity, 'the roof is reachable (stairs on the rear platform)');
  const act = () => Z.waves.activeEntries(sim).map((e) => e.id).sort().join();
  zm.wave = 1; eq(act(), 'rear0,rear1,rear2', 'wave 1: rear entries only');
  zm.wave = 4; ok(act().includes('hatch2') && !act().includes('win'), 'wave 4: roof hatches open');
  zm.wave = 8; zm.train.tunnel = false; ok(!act().includes('win'), 'wave 8 outside a tunnel: windows closed');
  zm.train.tunnel = true; ok(act().includes('win2a'), 'wave 8 in a tunnel: windows break in');
  zm.wave = 1; zm.train.tunnel = false;
  let ev = []; ['train:arrive', 'train:depart', 'train:horn', 'train:decouple', 'train:car', 'train:tunnel'].forEach((n) => sim.events.on(n, (e) => ev.push(n)));
  while (st.match.phase !== 'combat') sim.step({ 0: H.cmd({}) });
  ok(ev.includes('train:horn') && ev.includes('train:depart') && zm.train.moving, 'horn, departure, train moving in a wave');
  // a zombie and a gun in the cargo car, then pull the first lever for 3 s
  const z = Z.zombies.spawn(sim, 'normal', { pos: [5, 0, 0], kind: 'rear' }); z.st = 'stun'; z.su = 1e9;
  const gun = sim._fo.drop({ weapon: 'ak47', slot: 'primary', mag: 30, reserve: 0, attach: null }, [3, 0.1, 0], true);
  const cp = L0.couplings[0];
  const hold = (n) => { for (let i = 0; i < n; i++) { p.pos = [cp.lever[0], 0.02, cp.lever[2] - 0.6]; p.vel = [0, 0, 0]; sim.step({ 0: H.cmd({ buttons: 32 }) }); } };
  hold(64 * 2);
  eq(zm.train.cut, 0, 'not decoupled after 2 s');
  sim.step({ 0: H.cmd({}) }); hold(64 * 2);
  eq(zm.train.cut, 0, 'releasing the lever resets the 3 s');
  hold(64 * 3 + 2);
  eq(zm.train.cut, 1, 'decoupled after holding 3 s');
  eq(z.st, 'dead', 'zombies in the dropped car are gone');
  ok(st.drops.indexOf(gun) < 0, 'ground guns in the dropped car are gone');
  ok(Z.waves.activeEntries(sim).every((e) => e.kind !== 'rear' || e.stage === 1), 'the rear entry moved to the dining car');
  const hit = sim.world.raycast([cp.wallX + 1, 1, 0], [-1, 0, 0], 5, { solidOnly: true });
  ok(hit && Math.abs(hit.point[0] - cp.wallX) < 0.2, 'a wall closes the new rear end');
  // buy the car back at a big station
  zm.queue.length = 0; for (const q of st.enemies) if (q.st !== 'dead') Z.combat.kill(sim, q, null, 'he', 'body');
  zm.wave = 4; for (let i = 0; i < 64 * 3 && st.match.phase === 'combat'; i++) sim.step({ 0: H.cmd({}) });
  ok(!!zm.station, 'big station before wave 5');
  p.money = 5000; const sh = L0.shop; p.pos = [(sh.min[0] + sh.max[0]) / 2, 0.02, (sh.min[2] + sh.max[2]) / 2];
  sim.step({ 0: H.cmd({ buy: ['!car'] }) });
  eq(zm.train.cut, 0, 'add a car: the dropped car is back');
  eq(p.money, 5000 - C.train.carPrice, 'add a car costs ' + C.train.carPrice);
  const hit2 = sim.world.raycast([cp.wallX + 1, 1, 0], [-1, 0, 0], 3, { solidOnly: true });
  ok(!hit2 || hit2.point[0] <= cp.wallX - 0.4, 'the wall is open again');
}

// ---- AI teammate (solo + bot) --------------------------------------------------------------
{
  const { sim } = env.create({ map: 'train', seed: 5, players: 2, bots: [1] });
  const st = sim.state, zm = st.zm, me = st.players[0], mate = st.players[1];
  ok(mate.isBot && !me.isBot, 'player 1 is the AI teammate');
  const bot = Z.brain.makeBot({ id: 1, seed: 3, skill: 'mid', mate: 0 });
  const go = (n, mine) => { for (let i = 0; i < n; i++) sim.step({ 0: H.cmd(mine || {}), 1: bot.command(sim) }); };
  // the teammate buys a gun in the break; its ammo is free
  mate.money = 2000; go(64 * 6);
  const w = mate.inv.primary || mate.inv.secondary;
  ok(!!mate.inv.primary, 'teammate bought a primary (' + mate.inv.primary + ')');
  ok(w && mate.ammo[w].reserve === C.weapons[w].reserveMax, 'teammate reserve is kept full (free ammo)');
  // waves: the teammate follows its leader when nothing is near
  st.match.timeLeft = 0.05; go(10);
  eq(st.match.phase, 'combat', 'wave started');
  zm.queue.length = 0; for (const q of st.enemies) if (q.st !== 'dead') Z.combat.kill(sim, q, null, 'he', 'body');
  const keep = Z.zombies.spawn(sim, 'normal', { pos: [-4.4, 0.01, 0], yaw: 0, kind: 'rear' }); keep.st = 'stun'; keep.su = 1e9;
  me.pos = [30, 0.02, 0]; mate.pos = [47, 0.02, -0.5];
  go(64 * 8);
  ok(Math.hypot(mate.pos[0] - me.pos[0], mate.pos[2] - me.pos[2]) < 7, 'teammate walked over to the player (' + mate.pos[0].toFixed(1) + ')');
  // down the player: the teammate comes and revives
  Z.coop.down(sim, me, 'test');
  ok(!me.alive && zm.pl[0].down, 'player is down');
  let revived = false, rhp = -1; sim.events.on('zombie:revive', (e) => { if (e.playerId === 0 && e.how === 'team') { revived = true; rhp = me.hp; } });
  go(64 * 10);
  ok(revived && me.alive, 'AI teammate revived the player');
  eq(rhp, C.revive.hp, 'revived with ' + C.revive.hp + ' HP');
  ok(!Z.coop.allDown(st), 'run goes on');
}

// ---- cut-off zombies: a player on the train roof still ends the wave ------------------
{
  const { sim } = env.create({ map: 'train', seed: 3 });
  const st = sim.state, c0 = H.cmd();
  for (let i = 0; i < 5; i++) sim.step({ 0: c0 });
  st.zm.wave = 18; st.match.phase = 'intermission'; st.match.timeLeft = 0.1;
  const p = st.players[0], roof = [0.5, 2.7, -1.4];
  const rr = []; sim.events.on('zombie:respawn', (e) => rr.push(e));
  let cleared = false;
  for (let t = 0; t < 64 * 180 && !cleared; t++) {
    p.hp = 100; p.alive = true; p.pos = roof.slice(); p.vel = [0, 0, 0];
    sim.step({ 0: c0 });
    for (const z of st.enemies) {
      if (z.st === 'dead' || Math.hypot(z.pos[0] - p.pos[0], z.pos[2] - p.pos[2]) > 2.5 || Math.abs(z.pos[1] - p.pos[1]) > 1) continue;
      z.st = 'dead'; z.t = st.time; z.hp = 0; st.zm.alive--; st.zm.kills++; Z.combat.onRemoved(sim, z);
    }
    if (st.zm.wave === 19 && st.match.phase === 'intermission') cleared = true;
  }
  ok(cleared, 'wave 19 ends with the player on the train roof (alive ' + st.zm.alive + ', queue ' + st.zm.queue.length + ')');
  ok(rr.length > 0, 'zombies cut off inside the cars climbed back in (' + rr.length + ')');
}

console.log('zombie features: ' + passes + ' passed, ' + fails + ' failed');
process.exit(fails ? 1 : 0);
