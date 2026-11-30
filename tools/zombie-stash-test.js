#!/usr/bin/env node
// Deterministic CI test suite for Zombie mode combat penetration, knife headshots,
// Armory Stash, Armory Car zone restriction, Pro AI purchasing/tactical orders,
// and voluntary-leave Save & Resume snapshot round-trip.
// usage: node tools/zombie-stash-test.js [--game build/unpacked/assets/game.js]
const fs = require("node:fs");
const path = require("node:path");
const H = require("./zsim.js");

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const env = H.load({ game: opt("--game") });
const { Z } = env;

let passes = 0, fails = 0;
function ok(cond, msg) { if (cond) passes++; else { fails++; console.error("FAIL " + msg); } }
function eq(a, b, msg) { ok(a === b, msg + " (got " + JSON.stringify(a) + ", want " + JSON.stringify(b) + ")"); }

function newRun(map = "range", seed = 42, players = 1) {
  const run = env.create({ map, seed, players });
  const sim = run.sim, p = sim.state.players[0];
  const sh = sim._zr.layout.shop;
  const into = (q = p) => {
    q.pos[0] = (sh.min[0] + sh.max[0]) / 2;
    q.pos[2] = (sh.min[2] + sh.max[2]) / 2;
    q.pos[1] = sh.min[1] + 0.5;
    q.vel[0] = q.vel[1] = q.vel[2] = 0;
  };
  const step = (n = 1, cmds) => {
    for (let i = 0; i < n; i++) {
      if (!cmds) into();
      sim.step(cmds || { 0: H.cmd({ yaw: p.yaw, pitch: p.pitch }) });
    }
  };
  const buy = (...ids) => {
    into();
    sim.step({ 0: H.cmd({ yaw: p.yaw, pitch: p.pitch, buy: ids }) });
  };
  step(2);
  return { sim, p, step, buy, into };
}

// 1. All-firearm bullet penetration (USP=2, P90=2, Deagle=3 (legacy), Dual Berettas=2, AK47=3, Negev=4; boss stops)
for (const [wid, want] of [["usp", 2], ["p90", 2], ["deagle", 3], ["elite", 2], ["ak47", 3], ["negev", 4]]) {
  const { sim, p, step } = newRun("range", 101);
  while (sim.state.match.phase !== "combat") step(1);
  sim.state.zm.queue.length = 0;
  sim.state.enemies.length = 0;
  sim.state.zm.alive = 0;
  const base = p.pos.slice();
  let yaw = 0;
  for (let k = 0; k < 16; k++) {
    const a = k * Math.PI / 8, d = [-Math.sin(a), 0, -Math.cos(a)], o = [base[0], base[1] + 1, base[2]];
    if (sim.world.lineClear(o, [o[0] + d[0] * 10, o[1], o[2] + d[2] * 10], { solidOnly: true })) { yaw = a; break; }
  }
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
  const zs = Array.from({ length: 6 }, (_, i) => {
    const pos = [base[0] + fx * (3 + i * 0.9), base[1], base[2] + fz * (3 + i * 0.9)];
    const z = Z.zombies.spawn(sim, "normal", { pos, yaw: 0, kind: "rear" });
    z.pos = pos; z.st = "stun"; z.su = 1e9; z.hp = 500; z.max = 500;
    return z;
  });
  const v0 = Z.zombies.volumes(zs[0]), cy = (v0.y0 + v0.y1) / 2, traces = [];
  Z.combat.trace(sim, p, sim.data.weapons[wid], wid, [base[0], cy, base[2]], [fx, 0, fz], 30, 0, 1, traces, 0);
  Z.combat.flushShot(sim);
  eq(zs.filter((z) => z.hp < 500).length, want, wid + " penetrates " + want + " normal zombies");
  eq(traces[0].penetrated, false, wid + " first hit not marked penetrated");
  ok(traces[1] && traces[1].penetrated === true && traces[1].damage < traces[0].damage, wid + " second hit penetrated with falloff");
  // Boss stops non-AWP bullets
  sim.state.enemies.length = 0;
  const bPos = [base[0] + fx * 3, base[1], base[2] + fz * 3], nPos = [base[0] + fx * 4.5, base[1], base[2] + fz * 4.5];
  const boss = Z.zombies.spawn(sim, "boss", { pos: bPos, yaw: 0, kind: "rear" });
  boss.pos = bPos; boss.st = "stun"; boss.su = 1e9;
  const behind = Z.zombies.spawn(sim, "normal", { pos: nPos, yaw: 0, kind: "rear" });
  behind.pos = nPos; behind.st = "stun"; behind.su = 1e9; behind.hp = 500;
  Z.combat.trace(sim, p, sim.data.weapons[wid], wid, [base[0], cy, base[2]], [fx, 0, fz], 30, 0, 1, [], 0);
  eq(behind.hp, 500, wid + " stops on boss");
}

// 2. Knife headshot instant kill on normal, armored, and boss (body slash remains normal)
{
  const { sim, p, step } = newRun("range", 102);
  while (sim.state.match.phase !== "combat") step(1);
  sim.state.zm.queue.length = 0; sim.state.enemies.length = 0; sim.state.zm.alive = 0;
  const mc = sim.data.weapons.knife.melee || sim.data.weapons.knife;
  const swing = (mc && mc.light && mc.light.range != null) ? mc.light : (mc && mc.slash && mc.slash.range != null) ? mc.slash : { range: 1.8, damage: 35, first: 40, rate: 0.4 };
  for (const type of ["normal", "armored", "boss"]) {
    const zPos = [p.pos[0], p.pos[1], p.pos[2] - 1.1];
    const z = Z.zombies.spawn(sim, type, { pos: zPos, yaw: 0, kind: "rear" });
    z.pos = zPos; z.st = "stun"; z.su = 1e9;
    const v = Z.zombies.volumes(z), o = [p.pos[0], v.hy, p.pos[2]];
    const dx = v.hx - o[0], dy = v.hy - o[1], dz = v.hz - o[2], l = Math.hypot(dx, dy, dz) || 1;
    ok(Z.combat.melee(sim, p, sim.data.weapons.knife, "knife", swing, mc, o, [dx / l, dy / l, dz / l]), "knife head hit on " + type);
    eq(z.st, "dead", "knife headshot instant-kills " + type);
  }
  const bPos = [p.pos[0], p.pos[1], p.pos[2] - 1.1];
  const boss = Z.zombies.spawn(sim, "boss", { pos: bPos, yaw: 0, kind: "rear" });
  boss.pos = bPos; boss.st = "stun"; boss.su = 1e9;
  const bv = Z.zombies.volumes(boss);
  Z.combat.melee(sim, p, sim.data.weapons.knife, "knife", swing, mc, [p.pos[0], (bv.y0 + bv.y1) / 2, p.pos[2]], [0, 0, -1]);
  ok(boss.st !== "dead" && boss.hp > 0, "knife body slash on boss is not instant kill");
}

// 3. Armory Stash, Armory Car zone restriction (train), quick-switch, and banked ammo
{
  const { sim, p, step, buy } = newRun("train", 103);
  p.pos = [45.5, 0, -0.5]; p.money = 15000;
  eq(Z.shop.inArmory(sim, p), true, "inside Armory car -> inArmory true");
  eq(Z.shop.inArmory(sim, { pos: [45.5, 2.7, 0] }), false, "roof above Armory car -> inArmory false");
  eq(Z.shop.inArmory(sim, { pos: [33, 0, 0] }), false, "Passenger car -> inArmory false");
  eq(Z.shop.inArmory(sim, { pos: [54, 0, 0] }), false, "Cab -> inArmory false");

  buy("ak47", "am_ak47", "!stash_buy_awp", "!stash_ammo_buy_awp", "!stash_ammo_buy_ak47");
  p.ammo.ak47.mag = 20; p.ammo.ak47.reserve = 30;
  const stash = Z.shop.ensureStash(sim.state, p);
  eq(stash.weapons.length, 1, "1 weapon in stash");
  eq(stash.ammo.awp, 5, "5 AWP rounds banked");

  // Outside Armory car -> blocked with armoryOnly
  const failsOut = [];
  sim.events.on("eco:buyFailed", (e) => failsOut.push(e.reason));
  p.pos = [33, 0, 0];
  sim.step({ 0: H.cmd({ yaw: p.yaw, pitch: p.pitch, buy: ["!stash_cycle", "!stash_ammo_take_ak47"] }) });
  eq(p.inv.primary, "ak47", "stash cycle blocked outside Armory car");
  eq(failsOut.slice(-2).join(","), "armoryOnly,armoryOnly", "outside Armory car emits armoryOnly");

  // Back inside Armory car -> quick-switch cycles & auto-pulls banked ammo
  p.pos = [45.5, 0, -0.5];
  sim.step({ 0: H.cmd({ yaw: p.yaw, pitch: p.pitch, buy: ["!stash_cycle"] }) });
  eq(p.inv.primary, "awp", "quick-switch cycles to AWP inside Armory car");
  eq(p.ammo.awp.reserve, 5, "auto-pulled banked AWP ammo on equip");
  const akStored = stash.weapons.find((w) => w.weapon === "ak47");
  ok(akStored && akStored.mag === 20 && akStored.reserve === 30, "swapped AK preserved mag/reserve");
}

// 4. Pro AI wave-aware purchasing & smart perk ranking
{
  const { sim } = newRun("range", 104, 2);
  const mate = sim.state.players[1];
  mate.isBot = true;
  const bot = Z.brain.makeBot({ id: 1, seed: 99, skill: "pro", perkPolicy: "smart", mate: 0 });
  const sh = sim._zr.layout.shop;
  mate.pos = [(sh.min[0] + sh.max[0]) / 2, sh.min[1] + 0.5, (sh.min[2] + sh.max[2]) / 2];
  mate.money = 3500;
  sim.state.zm.wave = 4;
  sim.state.zm.station = { idx: 0, options: ["stash", "quickload", "vamp"], picks: {} };
  const cmd = bot.command(sim);
  ok(cmd.buy && cmd.buy.includes("!perk1"), "Pro AI selects quickload over stash/vamp");
  ok(cmd.buy && cmd.buy.includes("ak47"), "Pro AI buys AK-47 ahead of Wave 5 Boss");
  ok(cmd.buy && cmd.buy.includes("armor2"), "Pro AI buys armor2 ahead of Wave 5 Boss");
  ok(cmd.buy && !cmd.buy.includes("!ready"), "Pro AI does not ready up while human shops");
}

// 5. Voluntary-leave Save & Resume full snapshot round-trip
{
  const store = {};
  globalThis.localStorage = {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; }
  };
  Z.ui = { install() {}, setHudVisible() {}, closePanel() {}, openLobby() {}, hud() {}, announce() {}, moneyPop() {}, hitmarker() {}, openEnd() {} };
  Z.render = { start() {}, frame() {}, stop() {} };
  (0, eval)(fs.readFileSync(path.join(__dirname, "..", "src/zombie/client/main.js"), "utf8"));

  const { sim, p, buy } = newRun("train", 105);
  p.pos = [45.5, 0, -0.5]; p.money = 4200;
  buy("ak47", "am_ak47", "armor2", "he", "!stash_buy_awp", "!stash_ammo_buy_awp");
  p.ammo.ak47.mag = 19; p.ammo.ak47.reserve = 27; p.hp = 78; p.armor = 64;
  sim.state.zm.wave = 6; sim.state.match.phase = "combat";
  sim.state.zm.pl[0].perks.push("quickload");
  Z.train.decouple(sim, p);

  const mockCtx = { sim, mapId: "train", local: () => p, localId: 0, modules: { hud: { toast() {} } }, settings: { get: () => "en" } };
  Z.client.state.ctx = mockCtx; Z.client.state.active = true; Z.client.state.run = { mapId: "train", bot: false, seed: 105 };
  eq(Z.client.canSave(mockCtx), true, "canSave true while alive");
  ok(!!Z.client.saveProgress(mockCtx), "saveProgress writes snapshot");

  const fresh = newRun("train", 105);
  ok(Z.client.applySave(fresh.sim, Z.client.loadSave()), "applySave restores snapshot");
  const fp = fresh.sim.state.players[0], fzm = fresh.sim.state.zm, fps = fzm.pl[0];
  eq(fresh.sim.state.match.phase, "intermission", "mid-combat save resumes in prep intermission");
  eq(fzm.wave, 5, "resumes right before Wave 6");
  eq(fp.hp, 78, "HP restored");
  eq(fp.inv.primary, "ak47", "primary restored");
  eq(fp.ammo.ak47.mag, 19, "mag restored");
  eq(fp.ammo.ak47.reserve, 27, "reserve restored");
  eq(fps.stash.weapons.length, 1, "stash weapon restored");
  eq(fps.stash.ammo.awp, 5, "stash ammo restored");
  eq(fzm.train.cut, 1, "decoupled train car restored");
  Z.client.clearSave();
  eq(Z.client.loadSave(), null, "clearSave removes snapshot");
}

// 6. Stash Sell (+50%), Discard, Top Up All Carried Ammo, and AI Tactical Radio Orders
{
  const { sim, p, buy } = newRun("train", 106, 2);
  p.pos = [45.5, 0, -0.5]; p.money = 12000;
  buy("ak47", "elite", "!stash_buy_awp", "!stash_buy_p90");
  const stash = Z.shop.ensureStash(sim.state, p);
  eq(stash.weapons.length, 2, "2 weapons bought directly to stash");
  const awpEntry = stash.weapons.find((w) => w.weapon === "awp");
  const p90Entry = stash.weapons.find((w) => w.weapon === "p90");
  const moneyBeforeSell = p.money;
  buy("!stash_sell_" + awpEntry.id);
  eq(p.money - moneyBeforeSell, Math.round(Z.cfg.weapons.awp.price * 0.5), "stash sell refunds 50% of AWP price");
  eq(stash.weapons.length, 1, "stash sell removes weapon");
  buy("!stash_drop_" + p90Entry.id);
  eq(stash.weapons.length, 0, "stash discard removes weapon");

  // Top up all carried ammo (primary AK-47 + starting secondary USP)
  p.ammo.ak47.reserve = 0; p.ammo.usp.reserve = 0;
  const moneyBeforeTop = p.money;
  buy("!stash_ammo_topup");
  eq(p.ammo.ak47.reserve, Z.cfg.weapons.ak47.reserveMax, "topup fills primary reserve");
  eq(p.ammo.usp.reserve, Z.cfg.weapons.usp.reserveMax, "topup fills secondary reserve");
  ok(p.money < moneyBeforeTop, "topup deducts magazine cost");

  // Tactical radio orders (!order_hold / !order_follow / !order_clear)
  const orders = [];
  sim.events.on("zombie:order", (e) => orders.push(e.order));
  buy("!order_hold");
  eq(sim.state.zm.order && sim.state.zm.order.type, "hold", "order_hold sets zm.order.type to hold");
  buy("!order_follow");
  eq(sim.state.zm.order && sim.state.zm.order.type, "follow", "order_follow sets zm.order.type to follow");
  buy("!order_clear");
  eq(sim.state.zm.order, null, "order_clear resets zm.order to null");
  eq(orders.join(","), "hold,follow,clear", "zombie:order events emitted cleanly");
}

// 7. Phase 2 P0-P3: Difficulty presets, Station Mod reroll, Pump Shotgun nova, nav pool, net hash, profile save code
{
  // Difficulty presets & Station Mod reroll ($400)
  const { sim, p, buy } = newRun("train", 107);
  p.pos = [45.5, 0, -0.5]; p.money = 5000;
  Z.waves.setDifficulty(sim, "nightmare");
  eq(sim.state.zm.difficulty, "nightmare", "setDifficulty applies nightmare");
  eq(sim.state.zm.hpMul, 1.35, "nightmare hpMul is 1.35");
  eq(sim.state.zm.dmgMul, 1.35, "nightmare dmgMul is 1.35");
  eq(sim.state.zm.shellMul, 1.5, "nightmare shellMul is 1.5");
  const zNight = Z.zombies.spawn(sim, "normal", { pos: [40, 0, 0], yaw: 0, kind: "rear" });
  eq(zNight.max, Math.round(75 * 1.35), "nightmare zombie HP scales by 1.35x");

  Z.perks.openStation(sim, 0);
  const origOpts = sim.state.zm.station.options.slice();
  const moneyBeforeReroll = p.money;
  buy("!perk_reroll");
  eq(moneyBeforeReroll - p.money, 400, "perk reroll costs $400");
  eq(sim.state.zm.station.rerolled, true, "station marked rerolled");
  ok(sim.state.zm.station.options.join(",") !== origOpts.join(","), "reroll produces new station mod options");
  const moneyAfterFirst = p.money;
  buy("!perk_reroll");
  eq(p.money, moneyAfterFirst, "second reroll in same station is blocked");

  // Pump Shotgun (nova): buy, 8 pellets, stash buy & banked ammo
  buy("nova", "am_nova", "!stash_buy_nova", "!stash_ammo_buy_nova");
  eq(p.inv.primary, "nova", "Pump Shotgun nova equips in primary");
  eq(sim.data.weapons.nova.pellets, 8, "nova fires 8 pellets");
  eq(Z.cfg.hitReact.push.nova, 0.55, "nova has heavy 0.55 knockback");
  const st7 = Z.shop.ensureStash(sim.state, p);
  ok(st7.weapons.some((w) => w.weapon === "nova"), "nova can be bought directly into Armory Stash");
  eq(st7.ammo.nova, 8, "nova banked ammo stores 8 shells");

  // nav.js pooled heap + outDist reuse determinism
  const g = sim._zr.g;
  const f1 = Z.nav.field(g, [0]);
  const f2 = new Float64Array(g.N);
  Z.nav.field(g, [0], undefined, undefined, f2);
  let navMatch = true;
  for (let i = 0; i < g.N; i++) if (f1[i] !== f2[i]) { navMatch = false; break; }
  ok(navMatch, "nav.field pooled heap & outDist reuse matches fresh allocation");

  // net.js stateHash determinism
  (0, eval)(fs.readFileSync(path.join(__dirname, "..", "src/zombie/client/net.js"), "utf8"));
  eq(Z.net.stateHash(sim), Z.net.stateHash(sim), "net.stateHash is deterministic");

  // wallet.js Profile Save Code export/import & checksum validation
  const metaStore = {};
  globalThis.localStorage = {
    getItem: (k) => (k in metaStore ? metaStore[k] : null),
    setItem: (k, v) => { metaStore[k] = String(v); },
    removeItem: (k) => { delete metaStore[k]; }
  };
  globalThis._foM = undefined;
  (0, eval)(fs.readFileSync(path.join(__dirname, "..", "src/meta/core.js"), "utf8"));
  (0, eval)(fs.readFileSync(path.join(__dirname, "..", "src/meta/wallet.js"), "utf8"));
  globalThis._foM.data.shells = 777;
  globalThis._foM.data.paints.push("jade");
  const code = globalThis._foM.wallet.exportCode();
  ok(code.startsWith("FO2:"), "profile save code uses FO2 prefix");
  globalThis._foM.data.shells = 0;
  globalThis._foM.data.paints = ["stock"];
  eq(globalThis._foM.wallet.importCode(code).ok, true, "valid profile save code imports cleanly");
  eq(globalThis._foM.data.shells, 777, "profile restore recovers shells");
  ok(globalThis._foM.data.paints.includes("jade"), "profile restore recovers unlocked paints");
  eq(globalThis._foM.wallet.importCode(code.slice(0, -4) + "XXXX").ok, false, "corrupted profile save code is rejected");
}

console.log("zombie stash/combat/save: " + passes + " passed, " + fails + " failed");
process.exit(fails ? 1 : 0);
