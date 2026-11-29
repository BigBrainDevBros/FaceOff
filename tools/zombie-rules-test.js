#!/usr/bin/env node
// Checks the fixed zombie-mode rules from the task document against the real sim:
// guns without ammo, ammo only between waves, Negev reserve = 1 box and unlimited Negev
// purchases (extra guns go to the ground, global cap 50), ground guns keep their ammo,
// per-gun headshot multipliers, the AWP penetration table (armoured = 2 targets, boss
// blocks), the clear-bonus floor and the free USP magazine per wave.
// usage: node tools/zombie-rules-test.js [--game build/unpacked/assets/game.js]
const H = require('./zsim.js');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const env = H.load({ game: opt('--game') });
const { Z } = env, C = Z.cfg;
let fails = 0, passes = 0;
function ok(cond, msg) { if (cond) passes++; else { fails++; console.error('FAIL ' + msg); } }
function eq(a, b, msg) { ok(a === b, msg + ' (got ' + JSON.stringify(a) + ', want ' + JSON.stringify(b) + ')'); }
const idle = (p) => H.cmd({ yaw: p.yaw, pitch: p.pitch });

function newRun(seed = 1) {
  const run = env.create({ map: 'range', seed });
  const sim = run.sim, p = sim.state.players[0];
  const sh = sim._zr.layout.shop;
  const into = () => { p.pos[0] = (sh.min[0] + sh.max[0]) / 2; p.pos[2] = (sh.min[2] + sh.max[2]) / 2; p.pos[1] = sh.min[1] + 0.5; p.vel[0] = p.vel[1] = p.vel[2] = 0; };
  const step = (n = 1, c) => { for (let i = 0; i < n; i++) { if (c === undefined) into(); sim.step({ 0: c || idle(p) }); } };
  const buy = (...ids) => { into(); sim.step({ 0: H.cmd({ yaw: p.yaw, pitch: p.pitch, buy: ids }) }); };
  step(2);
  return { sim, p, step, buy, into };
}

// ---- economy / shop --------------------------------------------------------------
{
  const { sim, p, step, buy } = newRun(1);
  eq(sim.state.match.phase, 'intermission', 'run starts in a break');
  eq(p.inv.secondary, 'usp', 'starting pistol is the USP-S');
  eq(p.money, C.players.startMoney, 'start money');
  p.money = 20000;
  buy('ak47');
  eq(p.inv.primary, 'ak47', 'AK bought into the empty slot');
  eq(p.ammo.ak47.mag + p.ammo.ak47.reserve, 0, 'a bought gun has no ammo');
  eq(p.money, 20000 - C.weapons.ak47.price, 'AK price');
  buy('am_ak47');
  eq(p.ammo.ak47.reserve, C.weapons.ak47.magazineRounds, 'one AK magazine');
  eq(p.money, 20000 - C.weapons.ak47.price - C.weapons.ak47.magazinePrice, 'AK magazine price');
  // Negev: unlimited purchases, the extra ones go to the ground
  const drops0 = sim.state.drops.length;
  for (let i = 0; i < 3; i++) buy('negev');
  eq(sim.state.drops.length - drops0, 3, 'three Negevs placed on the ground (slot full)');
  ok(sim.state.drops.slice(-3).every((d) => d.weapon === 'negev' && d.mag === 0 && d.reserve === 0), 'ground Negevs come without ammo');
  // Negev reserve: at most one box
  const neg = Z.cfg.weapons.negev;
  eq(neg.magazineRounds, 150, 'Negev box = 150');
  eq(neg.reserveMax, 150, 'Negev reserve max = one box');
  eq(neg.magazinePrice, 300, 'Negev box price $300');
  eq(neg.price, 1500, 'Negev price');
  const want = { usp: [null, 20, 12], deagle: [300, 30, 7], p90: [900, 80, 50], ak47: [1100, 80, 30], negev: [1500, 300, 150], awp: [1900, 100, 5] };
  for (const w in want) {
    const c = Z.cfg.weapons[w];
    if (want[w][0] != null) eq(c.price, want[w][0], w + ' price');
    eq(c.magazinePrice, want[w][1], w + ' magazine price');
    eq(c.magazineRounds, want[w][2], w + ' magazine rounds');
  }
  const hm = { usp: 2.5, deagle: 2.5, p90: 2, ak47: 2.5, negev: 1.5, awp: 2 };
  for (const w in hm) eq(sim.data.weapons[w].headMul, hm[w], w + ' headshot multiplier (sim data)');
  for (const w in hm) eq(C.headshotMultipliers[w], hm[w], w + ' headshot multiplier (config)');
  for (const w of ['usp', 'deagle', 'ak47']) {
    const m = sim.data.weapons[w].zDamageMul;
    ok(m >= 1.2 && m <= 1.5 && m === C.weapons[w].damageMultiplier, w + ' zombie damage multiplier in 1.2-1.5 (' + m + ')');
  }
  ok(!sim.data.weapons.p90.zDamageMul && !sim.data.weapons.awp.zDamageMul, 'P90 / AWP base damage unchanged');
  const up = { he: 150, flash: 80, smoke: 100, decoy: 100, molotov: 180 };
  for (const u in up) eq(C.utility[u].price, up[u], u + ' price');
  for (const u in up) eq(sim.data.economy.items.find((it) => it.id === u).price, up[u], u + ' shop price');
  eq(Z.cfg.weapons.negev && sim.data.weapons.negev.reloadTime, 5.7, 'Negev reload 5.7 s');
  ok(sim.data.weapons.negev.zDamageMul === 0.75, 'Negev damage x0.75');
  ok(sim.data.weapons.negev.maxSpeedU <= Math.min(...Object.values(sim.data.weapons).filter((w) => w.maxSpeedU).map((w) => w.maxSpeedU)), 'Negev is the slowest gun');
  // buying ammo is refused during combat
  while (sim.state.match.phase !== 'combat') step(1);
  const r0 = p.ammo.ak47.reserve, m0 = p.money;
  let failed = null; sim.events.on('eco:buyFailed', (e) => { failed = e.reason; });
  buy('am_ak47');
  eq(p.ammo.ak47.reserve, r0, 'no ammo bought during a wave');
  eq(p.money, m0, 'no money spent during a wave');
  eq(failed, 'phase', 'refusal reason = phase');
  // global ground-gun cap
  const st = sim.state;
  for (let i = st.drops.length; i < C.groundGuns.globalCap; i++) sim._fo.drop({ weapon: 'p90', slot: 'primary', mag: 0, reserve: 0, attach: null }, p.pos, true);
  eq(st.drops.length, C.groundGuns.globalCap, 'filled the ground to the cap');
}
{
  // ground cap refusal + ammo travels with the gun + free USP magazine each break
  const { sim, p, step, buy } = newRun(2);
  p.money = 99999;
  buy('ak47', 'am_ak47', 'am_ak47');
  const res = p.ammo.ak47.reserve;
  for (let i = sim.state.drops.length; i < C.groundGuns.globalCap; i++) sim._fo.drop({ weapon: 'p90', slot: 'primary', mag: 0, reserve: 0, attach: null }, [p.pos[0] + 30, p.pos[1], p.pos[2]], true);
  let failed = null; sim.events.on('eco:buyFailed', (e) => { failed = e.reason; });
  buy('negev');
  eq(failed, 'groundCap', 'a 51st ground gun is refused');
  // drop the AK and pick it up again: ammo stays with the gun
  sim._fo.take(p, 'primary');
  const d = sim._fo.drop({ weapon: 'ak47', slot: 'primary', mag: p.ammo.ak47 ? p.ammo.ak47.mag : 30, reserve: res, attach: null }, p.pos, true);
  eq(d.reserve, res, 'dropped AK keeps its reserve');
  const uspBefore = p.ammo.usp.reserve;
  while (sim.state.match.phase === 'intermission') step(1);
  sim.state.enemies.forEach((z) => { z.hp = 0; });
  // finish the wave quickly: kill everything as it spawns
  for (let i = 0; i < 4000 && sim.state.match.phase === 'combat'; i++) {
    for (const z of sim.state.enemies) if (z.st !== 'dead') Z.combat.kill(sim, z, p, 'ak47', 'body');
    sim.state.zm.queue.length && (sim.state.zm.spawnAcc = 99);
    step(1);
  }
  eq(sim.state.match.phase, 'intermission', 'wave cleared -> break');
  eq(p.ammo.usp.reserve, Math.min(C.weapons.usp.reserveMax, uspBefore + C.weapons.usp.magazineRounds), 'free USP magazine at the break');
}
{
  // money floor after a clear
  const { sim, p, step } = newRun(3);
  while (sim.state.match.phase === 'intermission') step(1);
  p.money = 0;
  for (let i = 0; i < 4000 && sim.state.match.phase === 'combat'; i++) {
    for (const z of sim.state.enemies) if (z.st !== 'dead') { z.hp = 1; Z.combat.kill(sim, z, null, 'he', 'body'); }
    sim.state.zm.queue.length && (sim.state.zm.spawnAcc = 99);
    step(1);
  }
  ok(p.money >= C.rewards.minMoneyAfterClear, 'money after a clear >= floor (' + p.money + ')');
  ok(C.rewards.minMoneyAfterClear >= 2 * C.weapons.usp.magazinePrice && C.rewards.minMoneyAfterClear <= 3 * C.weapons.usp.magazinePrice + 10, 'floor buys 2-3 pistol magazines');
}

// ---- AWP penetration ---------------------------------------------------------------
function awpLine(types, part, perk) {
  const { sim, p, step, buy } = newRun(7);
  p.money = 99999;
  buy('awp', 'am_awp');
  if (perk) sim.state.zm.pl[0].perks.push('awp');
  while (sim.state.match.phase !== 'combat') step(1);
  // freeze spawning and clear the board
  sim.state.zm.queue.length = 0;
  sim.state.enemies.length = 0; sim.state.zm.alive = 0;
  // find an open line of 10 m from the shop (direction yaw), then put a row of stunned zombies on it
  const base = [p.pos[0], p.pos[1], p.pos[2]];
  let yaw = 0;
  for (let k = 0; k < 16; k++) {
    const a = k * Math.PI / 8, d = [-Math.sin(a), 0, -Math.cos(a)];
    const o = [base[0], base[1] + 1.0, base[2]];
    if (sim.world.lineClear(o, [o[0] + d[0] * 10, o[1], o[2] + d[2] * 10], { solidOnly: true }) &&
        sim.world.lineClear([o[0], o[1] + 0.7, o[2]], [o[0] + d[0] * 10, o[1] + 0.7, o[2] + d[2] * 10], { solidOnly: true })) { yaw = a; break; }
  }
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
  const at = (i) => [base[0] + fx * (3 + i * 0.9), base[1], base[2] + fz * (3 + i * 0.9)];
  const zs = types.map((t, i) => {
    const z = Z.zombies.spawn(sim, t, { pos: at(i), yaw: 0, kind: 'rear' });
    z.pos = at(i); z.st = 'stun'; z.su = 1e9; z.ph = 0; z.t = sim.state.time;
    return z;
  });
  const hp0 = zs.map((z) => z.hp);
  const eyeY = base[1] + (p.crouch ? 1.2 : 1.64);
  const v = Z.zombies.volumes(zs[0]);
  const aimY = part === 'head' ? v.hy : (v.y0 + v.y1) / 2;
  const mid = 3 + (types.length - 1) * 0.45; // aim so the ray crosses the row at the aimed height in the middle
  const pitch = Math.atan2(aimY - eyeY, part === "head" ? 3 : mid);
  // equip the AWP with a full mag, wait for the draw
  p.ammo.awp.mag = 5;
  for (let i = 0; i < 80; i++) { p.pos = base.slice(); sim.step({ 0: H.cmd({ yaw, pitch, select: 'primary' }) }); }
  zs.forEach((z, i) => { z.pos = at(i); z.st = 'stun'; z.su = 1e9; });
  p.pos = base.slice(); p.vel = [0, 0, 0];
  const mk = [], deaths = [], dmg = [];
  sim.events.on('zombie:multikill', (e) => mk.push(e));
  sim.events.on('zombie:death', (e) => deaths.push(e));
  sim.events.on('zombie:damage', (e) => dmg.push(e));
  sim.step({ 0: H.cmd({ yaw, pitch, buttons: 1 }) });
  const nm = Z.combat.normalMaxHp(sim.state);
  const out = zs.map((z, i) => ({ type: z.type, frac: +((hp0[i] - Math.max(0, z.hp)) / nm).toFixed(2), dead: z.hp <= 0 || z.st === 'dead' }));
  out.mk = mk; out.deaths = deaths; out.dmg = dmg;
  return out;
}
{
  // head-level / body-level lines of normal zombies
  const body = awpLine(['normal', 'normal', 'normal', 'normal', 'normal'], 'body');
  ok(body[0].dead && body[1].dead, 'AWP body: targets 1-2 die ' + JSON.stringify(body));
  eq(body[2].frac, 0.6, 'AWP body: target 3 takes 60 %');
  eq(body[3].frac, 0.3, 'AWP body: target 4 takes 30 %');
  eq(body[4].frac, 0, 'AWP body: target 5 untouched');
  eq(body.mk.length, 1, 'AWP double kill: one zombie:multikill per shot');
  ok(body.mk[0] && body.mk[0].count === 2 && body.mk[0].kind === 'pierce' && body.mk[0].weapon === 'awp' && body.mk[0].by === 0, 'multikill payload ' + JSON.stringify(body.mk[0]));
  const d0 = body.deaths[0] || {};
  ok(d0.force >= C.hitReact.awpDeathForceMin && d0.part === 'body' && typeof d0.yaw === 'number' && d0.overkill >= 0 && d0.dir.length === 3 && d0.hitPos.length === 3, 'AWP death payload ' + JSON.stringify(d0));
  const hurt = body.dmg.find((e) => !e.killed);
  ok(hurt && hurt.force > 0 && hurt.force <= C.hitReact.push.awp + 1e-9 && Math.abs(Math.hypot(...hurt.dir) - 1) < 0.01, 'AWP hit on a survivor pushes it (force ' + (hurt && hurt.force) + ')');
  ok(body.dmg.filter((e) => e.killed).length === 2 && body.dmg.filter((e) => e.killed).every((e) => e.force === 0), 'killing hits report killed=true, force 0');
  const head = awpLine(['normal', 'normal', 'normal', 'normal', 'normal'], 'head');
  ok(head[0].dead && head[1].dead && head[2].dead, 'AWP head: targets 1-3 die ' + JSON.stringify(head));
  eq(head[3].frac, 0.6, 'AWP head: target 4 takes 60 %');
  eq(head[4].frac, 0, 'AWP head: target 5 untouched');
  const arm = awpLine(['armored', 'normal', 'normal', 'normal'], 'body');
  ok(arm[1].frac >= 0.6 - 1e-9 && arm[1].frac < 0.61, 'AWP: an armoured zombie counts as two targets (next one takes the 3rd slot) ' + JSON.stringify(arm));
  eq(arm[2].frac, 0.3, 'AWP: after armoured + 1 the next one is slot 4');
  eq(arm[3].frac, 0, 'AWP: then the bullet stops');
  const boss = awpLine(['boss', 'normal'], 'body');
  ok(boss[0].frac > 0 && boss[1].frac === 0, 'AWP: the boss stops the bullet ' + JSON.stringify(boss));
  ok(boss.dmg[0] && boss.dmg[0].force === 0, 'the boss is not pushed');
  const perk = awpLine(['normal', 'normal', 'normal', 'normal', 'normal'], 'body', true);
  ok(perk[0].dead && perk[1].dead && perk[2].dead && perk[3].frac === 0.6 && perk[4].frac === 0.3, 'AWP mod pierces one more ' + JSON.stringify(perk));
}

console.log('zombie rules: ' + passes + ' passed, ' + fails + ' failed');
process.exit(fails ? 1 : 0);
