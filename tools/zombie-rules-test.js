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
  // Negev: 180-round box, four boxes of reserve
  const neg = Z.cfg.weapons.negev;
  eq(neg.magazineRounds, 180, 'Negev box = 180');
  eq(sim.data.weapons.negev.mag, 180, 'Negev magazine in the sim = 180');
  eq(neg.reserveMax, 720, 'Negev reserve max = four boxes');
  eq(neg.magazinePrice, 360, 'Negev box price $360 ($2 a round)');
  eq(neg.price, 1500, 'Negev price');
  const want = { usp: [null, 20, 12], elite: [300, 40, 30], p90: [900, 80, 50], ak47: [1100, 80, 30], negev: [1500, 360, 180], awp: [1900, 100, 5] };
  for (const w in want) {
    const c = Z.cfg.weapons[w];
    if (want[w][0] != null) eq(c.price, want[w][0], w + ' price');
    eq(c.magazinePrice, want[w][1], w + ' magazine price');
    eq(c.magazineRounds, want[w][2], w + ' magazine rounds');
  }
  const hm = { usp: 2.5, elite: 2, p90: 2, ak47: 2.5, negev: 1.5, awp: 2 };
  for (const w in hm) eq(sim.data.weapons[w].headMul, hm[w], w + ' headshot multiplier (sim data)');
  for (const w in hm) eq(C.headshotMultipliers[w], hm[w], w + ' headshot multiplier (config)');
  for (const w of ['usp', 'ak47']) {
    const m = sim.data.weapons[w].zDamageMul;
    ok(m >= 1.2 && m <= 1.5 && m === C.weapons[w].damageMultiplier, w + ' zombie damage multiplier in 1.2-1.5 (' + m + ')');
  }
  ok(!sim.data.weapons.p90.zDamageMul && !sim.data.weapons.awp.zDamageMul, 'P90 / AWP base damage unchanged');
  // Dual Berettas replace the Desert Eagle in the shop
  const items = sim.data.economy.items.map((it) => it.id);
  ok(items.indexOf('elite') >= 0 && items.indexOf('am_elite') >= 0, 'Dual Berettas and their ammo are sold');
  ok(items.indexOf('deagle') < 0 && items.indexOf('am_deagle') < 0, 'the Desert Eagle is no longer sold');
  eq(sim.data.economy.items.find((it) => it.id === 'elite').kind, 'secondary', 'Dual Berettas are a pistol');
  eq(sim.data.weapons.elite.mag, 30, 'Dual Berettas hold 30 rounds');
  ok(C.allowedWeapons.indexOf('deagle') < 0 && C.allowedWeapons.indexOf('elite') >= 0, 'allowed weapons list swapped');
  p.money = 5000; const d0 = sim.state.drops.length; buy('elite');
  ok(sim.state.drops.length === d0 + 1 && sim.state.drops[sim.state.drops.length - 1].weapon === 'elite', 'with the USP still in hand, bought Dual Berettas go to the ground like any second gun');
  const up = { he: 150, flash: 80, smoke: 100, decoy: 100, molotov: 180 };
  for (const u in up) eq(C.utility[u].price, up[u], u + ' price');
  for (const u in up) eq(sim.data.economy.items.find((it) => it.id === u).price, up[u], u + ' shop price');
  eq(Z.cfg.weapons.negev && sim.data.weapons.negev.reloadTime, 5.7, 'Negev reload 5.7 s');
  ok(sim.data.weapons.negev.zDamageMul === 0.65, 'Negev damage x0.65 (180-round box since 2026-11-30)');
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
function awpLine(types, part, perk, opt) {
  opt = opt || {};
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
  const pitch = Math.atan2(aimY - eyeY, mid); // a long row needs the flattest line through every head
  // equip the AWP with a full mag, wait for the draw
  p.ammo.awp.mag = 5;
  for (let i = 0; i < 80; i++) { p.pos = base.slice(); sim.step({ 0: H.cmd({ yaw, pitch, select: 'primary' }) }); }
  zs.forEach((z, i) => { z.pos = at(i); z.st = 'stun'; z.su = 1e9; });
  p.pos = base.slice(); p.vel = [0, 0, 0];
  const mk = [], deaths = [], dmg = [];
  sim.events.on('zombie:multikill', (e) => mk.push(e));
  sim.events.on('zombie:death', (e) => deaths.push(e));
  sim.events.on('zombie:damage', (e) => dmg.push(e));
  const traces = [];
  if (opt.exact) {
    // zombies face along the row so every head sits on one line; from `raiseFrom` on they
    // stand 0.4 m higher, which puts their bodies on that line instead
    zs.forEach((z, i) => { z.yaw = yaw; if (opt.raiseFrom != null && i >= opt.raiseFrom) z.pos[1] += 0.4; });
    const hv = Z.zombies.volumes(zs[0]), hx = hv.hx, hy = hv.hy, hz = hv.hz;
    Z.combat.trace(sim, p, sim.data.weapons.awp, 'awp', [hx - fx * 2.5, hy, hz - fz * 2.5], [fx, 0, fz], 40, 0, 1, traces, 0);
    Z.combat.flushShot(sim);
  } else sim.step({ 0: H.cmd({ yaw, pitch, buttons: 1 }) });
  const nm = Z.combat.normalMaxHp(sim.state);
  const out = zs.map((z, i) => ({ type: z.type, frac: +((hp0[i] - Math.max(0, z.hp)) / nm).toFixed(2), dead: z.hp <= 0 || z.st === 'dead' }));
  out.mk = mk; out.deaths = deaths; out.dmg = dmg; out.traces = traces;
  return out;
}
{
  // head-level / body-level lines of normal zombies
  const P = C.awpPenetration;
  eq(P.bodyTargets, 4, 'AWP: four bodies per bullet'); eq(P.maxTargets, 7, 'AWP: seven zombies at most');
  ok(P.bossMul >= 3 && P.armoredMul >= 3, 'AWP: several times the damage on bosses and armoured zombies');
  const N = (n) => Array(n).fill('normal');
  const body = awpLine(N(6), 'body');
  ok(body.slice(0, 4).every((z) => z.dead), 'AWP body: targets 1-4 die ' + JSON.stringify(body));
  eq(body[4].frac, 0, 'AWP body: the fifth body stops the bullet'); eq(body[5].frac, 0, 'AWP body: target 6 untouched');
  eq(body.mk.length, 1, 'AWP multi kill: one zombie:multikill per shot');
  ok(body.mk[0] && body.mk[0].count === 4 && body.mk[0].kind === 'pierce' && body.mk[0].weapon === 'awp' && body.mk[0].by === 0, 'multikill payload ' + JSON.stringify(body.mk[0]));
  const d0 = body.deaths[0] || {};
  ok(d0.force >= C.hitReact.awpDeathForceMin && d0.part === 'body' && typeof d0.yaw === 'number' && d0.overkill >= 0 && d0.dir.length === 3 && d0.hitPos.length === 3, 'AWP death payload ' + JSON.stringify(d0));
  ok(body.dmg.filter((e) => e.killed).length === 4 && body.dmg.filter((e) => e.killed).every((e) => e.force === 0), 'killing hits report killed=true, force 0');
  // head line: an exact horizontal ray through the heads (an unscoped AWP shot drifts too much
  // to thread seven of them), fired straight through the sim's own trace hook
  const head = awpLine(N(9), 'head', false, { exact: true });
  ok(head.traces.length === 7 && head.traces.every((t) => t.part === 'head'), 'AWP head line: seven head hits ' + JSON.stringify(head.traces.map((t) => t.part)));
  ok(head.slice(0, 7).every((z) => z.dead), 'AWP head: heads do not use up the body count, targets 1-7 die ' + JSON.stringify(head));
  eq(head[7].frac, 0, 'AWP head: the bullet stops after seven zombies'); eq(head[8].frac, 0, 'AWP head: target 9 untouched');
  ok(head.mk[0] && head.mk[0].count === 7, 'AWP head line: x7 multikill');
  const mix = awpLine(N(9), 'head', false, { exact: true, raiseFrom: 3 });
  eq(mix.traces.map((t) => t.part[0]).join(''), 'hhhbbbb', 'AWP: 3 heads + 4 bodies in one bullet (7 in all)');
  ok(mix.slice(0, 7).every((z) => z.dead) && mix[7].frac === 0, 'AWP: all seven die, the eighth is untouched');
  const arm = awpLine(['armored', 'normal', 'normal', 'normal'], 'body');
  ok(arm[0].dead, 'AWP: one body shot kills an armoured zombie (x' + P.armoredMul + ', armour ignored) ' + JSON.stringify(arm));
  ok(arm[1].dead && arm[2].dead, 'AWP: an armoured body counts as two, two more bodies die');
  eq(arm[3].frac, 0, 'AWP: then the bullet stops');
  const boss = awpLine(['boss', 'normal'], 'body');
  ok(boss[0].frac > 0 && boss[1].frac === 0, 'AWP: the boss stops the bullet ' + JSON.stringify(boss));
  ok(Math.abs(boss[0].frac - P.bodyFrac * P.bossMul) < 0.03, 'AWP: a boss body hit takes x' + P.bossMul + ' (' + boss[0].frac + ' of a normal zombie)');
  ok(boss.dmg[0] && boss.dmg[0].force === 0, 'the boss is not pushed');
  const bossHead = awpLine(['boss'], 'head');
  ok(bossHead[0].frac > boss[0].frac * 1.5, 'AWP: a boss headshot hurts more than a body shot (' + bossHead[0].frac + ')');
  const perk = awpLine(N(6), 'body', true);
  ok(perk.slice(0, 5).every((z) => z.dead) && perk[5].frac === 0, 'AWP mod pierces one more body ' + JSON.stringify(perk));
}

// ---- refund: undo the last gun bought this break -------------------------------------
{
  const { sim, p, step, buy } = newRun(3);
  const ev = []; sim.events.on('eco:refund', (e) => ev.push(e));
  p.money = 10000;
  buy('!refund');
  eq(p.money, 10000, 'nothing to refund yet');
  buy('ak47'); buy('am_ak47'); buy('am_ak47');
  const spent = C.weapons.ak47.price + 2 * C.weapons.ak47.magazinePrice;
  eq(p.money, 10000 - spent, 'AK + two magazines bought');
  const rf = Z.shop.refundable(sim, p);
  ok(rf.ok && rf.amount === spent && rf.mags === 2, 'refund offer covers the gun and both magazines ' + JSON.stringify(rf.ok && { a: rf.amount, m: rf.mags }));
  buy('!refund');
  eq(p.inv.primary, null, 'refunded AK is taken away');
  eq(p.money, 10000, 'full price back, magazines included');
  ok(ev.length === 1 && ev[0].item === 'ak47' && ev[0].refund === spent, 'eco:refund event');
  buy('!refund');
  eq(p.money, 10000, 'a second refund has nothing left to undo');
  // a gun that went to the ground (slot full) is refunded while it is still lying there
  buy('elite');
  ok(sim.state.drops.some((d) => d.weapon === 'elite'), 'Dual Berettas on the ground (USP in hand)');
  const d0 = sim.state.drops.length;
  buy('!refund');
  eq(sim.state.drops.length, d0 - 1, 'refunded ground gun removed');
  eq(p.money, 10000, 'ground gun refunded at full price');
  // stash purchase
  buy('!stash_buy_p90');
  eq(p.money, 10000 - C.weapons.p90.price, 'P90 bought into the stash');
  buy('!refund');
  eq(p.money, 10000, 'stash gun refunded');
  eq(Z.shop.ensureStash(sim.state, p).weapons.length, 0, 'stash is empty again');
  // a refund only covers magazines that are still unfired, and only during the break
  buy('ak47'); buy('am_ak47');
  p.ammo.ak47.reserve = 5; p.ammo.ak47.mag = 0;
  eq(Z.shop.refundable(sim, p).amount, C.weapons.ak47.price, 'fired magazine is not refunded');
  sim.state.match.phase = 'wave';
  ok(!Z.shop.refundable(sim, p).ok, 'no refund outside the break');
  sim.state.match.phase = 'intermission';
}

console.log('zombie rules: ' + passes + ' passed, ' + fails + ' failed');
process.exit(fails ? 1 : 0);
