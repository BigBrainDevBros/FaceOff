/*
 * src/zombie/perks.js - big-station mods ("三选一").
 *
 * Before waves 5, 10 and 15 every player picks one of three mods; they last the
 * whole run. The three options come only from (run seed, station index) and the
 * mods already taken in this run (by anyone), so co-op partners see the same
 * three and the same seed always offers the same mods for the same picks.
 * Each mod favours one way of playing rather than adding flat stats.
 */
(function (Z) {
  "use strict";
  var L = Z.lib.L;
  var LIST = [
    { id: "bigmag", name: L("扩容弹匣", "Extended mags"), desc: L("换弹后弹匣多装 50%（压枪扫射流）", "Reloads fill magazines to 150% (spray build)") },
    { id: "vamp", name: L("嗜血刀锋", "Blood knife"), desc: L("刀杀回复 20 生命", "Knife kills heal 20 HP") },
    { id: "stash", name: L("军火囤积", "Arms cache"), desc: L("你丢在地上的枪每 2 秒自动补 1 发", "Guns you leave on the ground refill 1 round every 2 s") },
    { id: "quickload", name: L("快速换弹", "Speed loader"), desc: L("换弹时间缩短 35%（内格夫 5.7 秒 → 3.7 秒）", "Reloads take 35% less time (Negev 5.7 s -> 3.7 s)") },
    { id: "awp", name: L("贯穿弹头", "Overpenetration"), desc: L("AWP 多穿透一只僵尸", "AWP pierces one more zombie") },
    { id: "bounty", name: L("爆头赏金", "Headhunter"), desc: L("爆头击杀额外 +$20", "Headshot kills pay +$20") },
    { id: "rungun", name: L("跑打专家", "Run and gun"), desc: L("移动射击精度大幅提高（不含 AWP 开镜）", "Much better accuracy while moving (not scoped AWP)") },
    { id: "pouch", name: L("道具袋", "Utility pouch"), desc: L("每种道具和道具总数上限 +1", "+1 carry limit per utility and in total") },
    { id: "payday", name: L("清场奖金", "Payday"), desc: L("每波清场奖金 +60%", "Wave-clear bonus +60%") },
    { id: "medic", name: L("急救专家", "Field medic"), desc: L("拉起队友快一倍；单人时自救针上限 +1", "Revive teammates twice as fast; solo: +1 self-revive charge") },
    { id: "pistol", name: L("手枪专精", "Pistolero"), desc: L("手枪伤害 +35%", "Pistol damage +35%") }
  ];
  var BY = {};
  LIST.forEach(function (p) { BY[p.id] = p; });

  function taken(st) {
    var out = [];
    for (var k in st.zm.pl) out = out.concat(st.zm.pl[k].perks);
    return out;
  }

  function options(seed, stationIdx, excluded) {
    var pool = LIST.map(function (p) { return p.id; }).filter(function (id) { return excluded.indexOf(id) < 0; });
    var r = { s: Z.lib.hash32(seed | 0, 7001 + stationIdx * 31) };
    for (var i = pool.length - 1; i > 0; i--) { var j = Z.lib.rndInt(r, i + 1), t = pool[i]; pool[i] = pool[j]; pool[j] = t; }
    return pool.slice(0, Z.cfg.perks.offered);
  }

  var REROLL_PRICE = 400;

  function openStation(sim, stationIdx) {
    var st = sim.state, zm = st.zm;
    var opts = options(zm.seed, stationIdx, taken(st));
    zm.station = { idx: stationIdx, options: opts, picks: {}, rerolled: false };
    sim._fo.emit("zombie:station", { idx: stationIdx, options: opts.slice() });
  }

  function reroll(sim, p) {
    var st = sim.state, zm = st.zm, s = zm.station;
    if (!s || st.match.phase !== "intermission") return false;
    if (s.rerolled || s.picks[p.id] != null) return false;
    if (p.money < REROLL_PRICE) { sim._fo.emit("eco:buyFailed", { playerId: p.id, item: "!perk_reroll", reason: "money" }); return false; }
    var excl = taken(st).concat(s.options);
    var fresh = options(zm.seed, s.idx + 97, excl);
    if (fresh.length < Z.cfg.perks.offered) fresh = options(zm.seed, s.idx + 97, taken(st));
    if (!fresh.length) return false;
    p.money -= REROLL_PRICE;
    if (zm.pl[p.id]) zm.pl[p.id].spent += REROLL_PRICE;
    s.options = fresh;
    s.rerolled = true;
    sim._fo.emit("zombie:station", { idx: s.idx, options: fresh.slice(), reroll: true, by: p.id, cost: REROLL_PRICE });
    return true;
  }

  function pick(sim, p, k) {
    var st = sim.state, zm = st.zm, s = zm.station;
    if (!s || s.picks[p.id] != null || st.match.phase !== "intermission") return;
    var id = s.options[k];
    if (!id) return;
    s.picks[p.id] = id;
    zm.pl[p.id].perks.push(id);
    sim._fo.emit("zombie:perk", { playerId: p.id, perk: id, station: s.idx });
  }

  // close the station: players who did not choose get the first option
  function closeStation(sim) {
    var st = sim.state, zm = st.zm, s = zm.station;
    if (!s) return;
    for (var i = 0; i < st.players.length; i++) {
      var p = st.players[i];
      if (s.picks[p.id] == null && s.options.length) { s.picks[p.id] = s.options[0]; zm.pl[p.id].perks.push(s.options[0]); sim._fo.emit("zombie:perk", { playerId: p.id, perk: s.options[0], station: s.idx, auto: true }); }
    }
    zm.station = null;
  }

  function bind(sim) {
    var ev = sim.events;
    ev.on("weapon:reloadStart", function (e) {
      var st = sim.state, p = st.players[e.playerId];
      if (!st.zm || !p || !Z.combat.hasPerk(st, p.id, "quickload")) return;
      var fs = p.fs;
      if (fs.reloadEndsAt > 0) fs.reloadEndsAt = fs.reloadStartAt + (fs.reloadEndsAt - fs.reloadStartAt) * 0.65;
    });
    ev.on("weapon:reloadEnd", function (e) {
      var st = sim.state, p = st.players[e.playerId];
      if (!st.zm || !p || !Z.combat.hasPerk(st, p.id, "bigmag")) return;
      var def = sim.data.weapons[e.weapon], am = p.ammo[e.weapon];
      if (!def || !am || def.melee) return;
      var cap = Math.floor(def.mag * 1.5), add = Math.min(cap - am.mag, am.reserve);
      if (add > 0) { am.mag += add; am.reserve -= add; }
    });
  }

  Z.perks = { LIST: LIST, BY: BY, REROLL_PRICE: REROLL_PRICE, options: options, openStation: openStation, reroll: reroll, pick: pick, closeStation: closeStation, bind: bind, taken: taken };
})(typeof globalThis !== "undefined" ? (globalThis._foZ = globalThis._foZ || {}) : {});
