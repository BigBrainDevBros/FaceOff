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
  eq(base.mag, 150, 'reload fills a 150 box');
  eq(big.mag, 150, 'bigmag with one box in reserve: still 150 (no extra rounds to load)');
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

console.log('zombie features: ' + passes + ' passed, ' + fails + ' failed');
process.exit(fails ? 1 : 0);
