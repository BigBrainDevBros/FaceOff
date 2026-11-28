/*
 * src/zombie/train.js - train map rules (sim side). Active only when the map's
 * zombie layout has `train: true`; on other maps every hook does nothing.
 *
 *  - The train runs during waves (zm.train.moving) and stops at a station in every
 *    break; the shop is the armory car's station-side door.
 *  - Entries: the rear (moves forward after each decoupling), roof hatches from
 *    wave 4, side windows from wave 8 but only while the train is in a tunnel.
 *  - Decoupling: hold USE for 3 s at the lever of the last coupling (no shooting
 *    meanwhile). The last car falls behind with its zombies and ground guns; a
 *    wall closes the new rear end. At most 3 times (cargo, dining, passenger).
 *  - Big stations sell "add a car": the last dropped car comes back, empty.
 * Train events: train:arrive, train:depart, train:horn, train:tunnel, train:lever,
 *               train:decouple, train:car, train:window.
 */
(function (Z) {
  "use strict";
  var USE = 32, FIRE = 1;
  var L = Z.lib.L;

  function lay(sim) { var l = sim._zr && sim._zr.layout; return l && l.train ? l : null; }
  function TC() { return Z.cfg.train; }

  function init(sim) {
    var L0 = lay(sim);
    if (!L0) return;
    var st = sim.state, w = sim.world;
    st.zm.train = { cut: 0, moving: false, tunnel: false, lever: null, horned: false, dropped: [], added: 0 };
    sim._zr.cutX = null;
    // one disabled wall per coupling; the map object may be reused by the next run
    L0.couplings.forEach(function (c, k) {
      var id = "zt_cut" + k;
      if (!w._ztWalls) w._ztWalls = {};
      if (!w._ztWalls[id]) { w.addDynamicBox(id, [c.wallX - 0.12, -0.3, -1.75], [c.wallX, 5, 1.75], "metal"); w._ztWalls[id] = true; }
      w.setDynamicEnabled(id, false);
    });
    if (Z.data && Z.data.ITEM_NAMES) Z.data.ITEM_NAMES["!car"] = L("加挂车厢（找回车厢）", "Add a car (get a car back)");
  }

  function attached(sim, car) { var t = sim.state.zm.train; return car <= 4 - t.cut; }

  function entryActive(sim, e) {
    if (!lay(sim)) return true;
    var zm = sim.state.zm, t = zm.train;
    if (e.kind === "rear") return e.stage === t.cut;
    if (!attached(sim, e.car)) return false;
    if (e.kind === "roof") return zm.wave >= (e.fromWave || 4);
    if (e.kind === "side") return zm.wave >= (e.fromWave || 8) && t.tunnel;
    return true;
  }

  function onWave(sim, ev) {
    if (!lay(sim)) return;
    var t = sim.state.zm.train;
    t.moving = true; t.horned = false;
    ev.push({ type: "train:depart", wave: sim.state.zm.wave });
  }
  function onBreak(sim, ev, big) {
    if (!lay(sim)) return;
    var t = sim.state.zm.train;
    t.moving = false; t.tunnel = false; t.lever = null; t.horned = false;
    ev.push({ type: "train:arrive", big: !!big, wave: sim.state.zm.wave });
  }

  function step(sim, cmds) {
    var L0 = lay(sim);
    if (!L0) return;
    var st = sim.state, zm = st.zm, t = zm.train, m = st.match, tc = TC();
    // horn: signals the next wave (same moment as the red warning light)
    if (m.phase === "intermission" && !t.horned && m.timeLeft <= Z.cfg.waves.warnSeconds) { t.horned = true; sim._fo.emit("train:horn", {}); }
    // tunnels during waves
    if (m.phase === "combat") {
      var tt = (st.tick - zm.waveStartTick) * sim.dt, ph = tt % tc.tunnel.period;
      var inT = zm.wave >= tc.tunnel.fromWave && ph >= tc.tunnel.start && ph < tc.tunnel.start + tc.tunnel.length;
      if (inT !== t.tunnel) { t.tunnel = inT; sim._fo.emit("train:tunnel", { on: inT }); }
    }
    // decoupling lever
    var cp = L0.couplings[t.cut];
    if (!cp || t.cut >= tc.maxDecouples || m.phase === "matchEnd" || m.phase === "victory") { t.lever = null; return; }
    var who = null;
    for (var i = 0; i < st.players.length; i++) {
      var p = st.players[i], c = cmds && cmds[p.id];
      if (!p.alive || !c || !(c.buttons & USE)) continue;
      if (Math.hypot(p.pos[0] - cp.lever[0], p.pos[2] - cp.lever[2]) > tc.leverRadius || Math.abs(p.pos[1] - (cp.lever[1] - 1)) > 1.2) continue;
      who = p; break;
    }
    if (!who) { if (t.lever) { t.lever = null; sim._fo.emit("train:lever", { prog: 0, cancel: true }); } return; }
    if (!t.lever || t.lever.pid !== who.id) { t.lever = { pid: who.id, prog: 0 }; sim._fo.emit("train:lever", { playerId: who.id, prog: 0 }); }
    t.lever.prog += sim.dt;
    who.fs.nextFireAt = Math.max(who.fs.nextFireAt || 0, st.time + 0.15); // no shooting while pulling
    if (t.lever.prog >= tc.leverSeconds) { t.lever = null; decouple(sim, who); }
  }

  function decouple(sim, by) {
    var L0 = lay(sim), st = sim.state, zm = st.zm, t = zm.train, k = t.cut, cp = L0.couplings[k];
    sim.world.setDynamicEnabled("zt_cut" + k, true);
    t.cut = k + 1;
    sim._zr.cutX = cp.wallX;
    sim._zr.fieldKey = ""; // rebuild the flow field without the dropped car
    var lost = 0;
    for (var i = 0; i < st.enemies.length; i++) {
      var z = st.enemies[i];
      if (z.st === "dead" || z.pos[0] >= cp.wallX) continue;
      z.st = "dead"; z.t = st.time - 10; z.hp = 0; zm.alive--; lost++;
    }
    var keep = [], guns = 0;
    for (i = 0; i < st.drops.length; i++) { if (st.drops[i].pos[0] < cp.wallX) guns++; else keep.push(st.drops[i]); }
    st.drops.length = 0; Array.prototype.push.apply(st.drops, keep);
    zm.pickups = zm.pickups.filter(function (pk) { return pk.pos[0] >= cp.wallX; });
    for (i = 0; i < st.players.length; i++) {
      var p = st.players[i];
      if (p.pos[0] < cp.wallX) { p.pos = [cp.wallX + 0.7, 0.02, 0]; p.vel = [0, 0, 0]; }
    }
    t.dropped.push({ car: cp.drop, zombies: lost, guns: guns, wave: zm.wave });
    sim._fo.emit("train:decouple", { k: k, car: cp.drop, by: by ? by.id : null, zombies: lost, guns: guns, wallX: cp.wallX });
  }

  function reattach(sim) {
    var L0 = lay(sim), st = sim.state, t = st.zm.train, k = t.cut - 1, cp = L0.couplings[k];
    sim.world.setDynamicEnabled("zt_cut" + k, false);
    t.cut = k;
    sim._zr.cutX = k > 0 ? L0.couplings[k - 1].wallX : null;
    sim._zr.fieldKey = "";
    t.added++;
    sim._fo.emit("train:car", { car: cp.drop, k: k });
  }

  // shop actions: "!car" (buy back the last dropped car, big stations only)
  function action(sim, p, a) {
    var st = sim.state, zm = st.zm;
    if (!lay(sim) || a !== "car") return;
    var t = zm.train, price = TC().carPrice;
    var fail = function (r) { sim._fo.emit("eco:buyFailed", { playerId: p.id, item: "!car", reason: r }); };
    if (st.match.phase !== "intermission" || !zm.station) return fail("bigStation");
    if (!Z.shop.inShop(sim, p)) return fail("zone");
    if (t.cut <= 0) return fail("allCars");
    if (p.money < price) return fail("money");
    p.money -= price; zm.pl[p.id].spent += price;
    reattach(sim);
    sim._fo.emit("eco:buy", { playerId: p.id, item: "!car", cost: price, money: p.money, where: "train" });
  }

  // client helpers ----------------------------------------------------------------
  function shopRows(sim, me, rows) {
    if (!lay(sim)) return;
    var zm = sim.state.zm;
    if (zm.station && zm.train.cut > 0) rows.gear.push({ id: "!car", price: TC().carPrice, kind: "action", group: "gear" });
  }
  function hint(c) {
    var sim = c.sim, L0 = lay(sim);
    if (!L0) return "";
    var t = sim.state.zm.train, me = c.local && c.local();
    if (!me || !me.alive) return "";
    var cp = L0.couplings[t.cut];
    if (!cp || t.cut >= TC().maxDecouples) return "";
    if (Math.hypot(me.pos[0] - cp.lever[0], me.pos[2] - cp.lever[2]) > TC().leverRadius + 0.4) return "";
    var car = L0.cars[cp.drop];
    if (t.lever && t.lever.pid === me.id) return " · " + Z.lib.T(L("脱钩中 {p}%", "Decoupling {p}%"), { p: Math.round(t.lever.prog / TC().leverSeconds * 100) });
    return " · " + Z.lib.T(L("按住 E 3 秒：甩掉{c}（连同里面的僵尸和枪）", "Hold E for 3 s: drop the {c} (with its zombies and guns)"), { c: Z.lib.T(car.name) });
  }

  Z.train = { init: init, entryActive: entryActive, onWave: onWave, onBreak: onBreak, step: step, action: action, decouple: decouple, reattach: reattach,
    shopRows: shopRows, hint: hint, isTrain: function (sim) { return !!lay(sim); } };
})(typeof globalThis !== "undefined" ? (globalThis._foZ = globalThis._foZ || {}) : {});
