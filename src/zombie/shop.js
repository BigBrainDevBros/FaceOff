/*
 * src/zombie/shop.js - zombie shop (patch P17 buy hook), ground guns, actions.
 *
 * Buy strings (the existing command `buy` list):
 *   <weapon id>   gun without ammo; equips if the slot is empty, else it is placed on the ground
 *   am_<weapon>   one magazine for a gun you carry (reserve capped per gun)
 *   he|flash|smoke|decoy|molotov   utilities (per-kind and total caps)
 *   revive        self-revive charge (solo only)
 *   armor1..3     body armour (light / medium / heavy): a higher tier replaces the one
 *                 worn, the same tier repairs it (repairPriceFrac x price x missing share),
 *                 a lower tier is refused
 *   !perk0..2     pick a mod at a big station
 *   !endless / !finish   after wave 15
 *   !ready        skip the rest of the break (solo, or both players ready)
 *   !car / !decouple     train map actions (M6)
 *   !refund       undo the last gun bought this break (full price back, plus the
 *                 magazines bought for it that are still unfired); the gun has to be
 *                 where the purchase put it: in the hand slot, on the ground or in the stash
 */
(function (Z) {
  "use strict";

  function inShop(sim, p) {
    var sh = sim._zr.layout.shop;
    if (!sh) return true;
    return p.pos[0] >= sh.min[0] - 0.3 && p.pos[0] <= sh.max[0] + 0.3 && p.pos[2] >= sh.min[2] - 0.3 && p.pos[2] <= sh.max[2] + 0.3 &&
      p.pos[1] >= sh.min[1] - 0.5 && p.pos[1] <= sh.max[1] + 0.5;
  }

  function inArmory(sim, p) {
    if (!sim || !p || !p.pos) return false;
    var lay = sim._zr && sim._zr.layout;
    if (lay && lay.train && Array.isArray(lay.cars)) {
      var arm = null;
      for (var i = 0; i < lay.cars.length; i++) if (lay.cars[i].id === "armory") { arm = lay.cars[i]; break; }
      if (arm) {
        return p.pos[0] >= arm.x0 - 0.15 && p.pos[0] <= arm.x1 + 0.15 &&
          p.pos[1] >= -0.5 && p.pos[1] < 2.35 && Math.abs(p.pos[2]) <= 1.85;
      }
    }
    return inShop(sim, p);
  }

  function shopOpen(st) { return st.match.phase === "intermission"; }

  // returns {ok, reason, price}
  function check(sim, p, id) {
    var st = sim.state, c = Z.cfg, zm = st.zm, item = null, items = sim.data.economy.items;
    for (var i = 0; i < items.length; i++) if (items[i].id === id) { item = items[i]; break; }
    if (!item) return { ok: false, reason: "unknown" };
    if (!p.alive) return { ok: false, reason: "dead", item: item };
    if (!shopOpen(st)) return { ok: false, reason: "phase", item: item };
    if (!inShop(sim, p)) return { ok: false, reason: "zone", item: item };
    var price = item.price;
    if (item.kind === "primary" || item.kind === "secondary") {
      var slotFull = !!p.inv[item.kind];
      if (slotFull && st.drops.length >= c.groundGuns.globalCap) return { ok: false, reason: "groundCap", item: item, price: price };
    } else if (item.kind === "ammo") {
      var am = p.ammo[item.weapon];
      if (!am || (p.inv.primary !== item.weapon && p.inv.secondary !== item.weapon)) return { ok: false, reason: "noGun", item: item, price: price };
      if (am.reserve >= c.weapons[item.weapon].reserveMax) return { ok: false, reason: "full", item: item, price: price };
    } else if (item.kind === "utility") {
      var ps = zm.pl[p.id], bonus = ps && ps.perks.indexOf("pouch") >= 0 ? 1 : 0;
      var have = p.inv.utility.filter(function (u) { return u === id; }).length;
      if (have >= c.utility[id].maxPerKind + bonus) return { ok: false, reason: "utilDup", item: item, price: price };
      if (p.inv.utility.length >= c.utility.maxTotal + bonus) return { ok: false, reason: "utilCap", item: item, price: price };
    } else if (item.kind === "armor") {
      var cur = Z.coop.armorTier(st, p);
      if (item.tier < cur) return { ok: false, reason: "lowerTier", item: item, price: price };
      if (item.tier === cur) {
        if (p.armor >= c.armor.durability) return { ok: false, reason: "armorFull", item: item, price: price };
        price = repairPrice(p, item);
      }
    } else if (item.kind === "revive") {
      if (st.players.length > 1) return { ok: false, reason: "solo", item: item, price: price };
      var ps2 = zm.pl[p.id], cap = c.selfRevive.maxCharges + (ps2.perks.indexOf("medic") >= 0 ? 1 : 0);
      if (ps2.charges >= cap) return { ok: false, reason: "owned", item: item, price: price };
    }
    if (p.money < price) return { ok: false, reason: "money", item: item, price: price };
    return { ok: true, item: item, price: price };
  }

  // repair: a share of the tier price, scaled by the missing durability
  function repairPrice(p, item) {
    var ac = Z.cfg.armor, miss = Math.max(0, ac.durability - (p.armor || 0)) / ac.durability;
    return Math.max(ac.minRepairPrice || 0, Math.round(item.price * ac.repairPriceFrac * miss));
  }

  function placeOnGround(sim, p, weapon, slot, mag, reserve) {
    var d = sim._fo.drop({ weapon: weapon, slot: slot, mag: mag, reserve: reserve, attach: null }, p.pos, true);
    d.zo = p.id;
    return d;
  }

  function buy(sim, p, id) {
    var st = sim.state;
    if (!st.zm) return;
    if (id.charAt(0) === "!") return action(sim, p, id.slice(1));
    var r = check(sim, p, id);
    if (!r.ok) { sim._fo.emit("eco:buyFailed", { playerId: p.id, item: id, reason: r.reason }); return; }
    var item = r.item, ps = st.zm.pl[p.id];
    p.money -= r.price;
    if (ps) ps.spent += r.price;
    var where = "hand", placed = null;
    if (item.kind === "primary" || item.kind === "secondary") {
      if (p.inv[item.kind]) { placed = placeOnGround(sim, p, item.weapon, item.kind, 0, 0); where = "ground"; }
      else {
        sim._fo.give(p, item.weapon, { mag: 0, reserve: 0 });
        sim._fo.sw(p, item.kind, true);
      }
    } else if (item.kind === "ammo") {
      var am = p.ammo[item.weapon], wc = Z.cfg.weapons[item.weapon];
      am.reserve = Math.min(wc.reserveMax, am.reserve + item.rounds);
    } else if (item.kind === "utility") p.inv.utility.push(item.id);
    else if (item.kind === "revive") ps.charges++;
    else if (item.kind === "armor") Z.coop.setArmor(sim, p, item.tier, Z.cfg.armor.durability, item.tier === Z.coop.armorTier(st, p) ? "repair" : "buy");
    if (item.kind === "primary" || item.kind === "secondary") {
      remember(st, p, { weapon: item.weapon, slot: item.kind, price: r.price, where: where, drop: placed ? placed.id : null });
    } else if (item.kind === "ammo") countMag(st, p, item.weapon, 1);
    sim._fo.emit("eco:buy", { playerId: p.id, item: id, cost: r.price, money: p.money, where: where });
  }

  // ---- refunds: the guns bought this break, newest last --------------------------
  function breakKey(st) { return (st.zm && st.zm.wave) | 0; }
  function refunds(st, p) {
    var ps = st.zm && st.zm.pl[p.id];
    if (!ps) return null;
    if (!ps.refunds || ps.refundsAt !== breakKey(st)) { ps.refunds = []; ps.refundsAt = breakKey(st); }
    return ps.refunds;
  }
  function remember(st, p, e) {
    var list = refunds(st, p);
    if (!list) return;
    e.mags = 0;
    list.push(e);
    if (list.length > 8) list.shift();
  }
  function countMag(st, p, weapon, n) {
    var list = refunds(st, p);
    if (!list) return;
    for (var i = list.length - 1; i >= 0; i--) if (list[i].weapon === weapon && list[i].where === "hand") { list[i].mags += n; return; }
  }
  // where the newest refundable gun is now: {ok, entry, amount, reason}
  function refundable(sim, p) {
    var st = sim.state;
    if (!st.zm || !p || !p.alive) return { ok: false, reason: "dead" };
    if (!shopOpen(st)) return { ok: false, reason: "phase" };
    if (!inShop(sim, p)) return { ok: false, reason: "zone" };
    var list = refunds(st, p) || [];
    while (list.length) {
      var e = list[list.length - 1], wc = Z.cfg.weapons[e.weapon], rounds = -1, at = null;
      if (e.where === "hand" && p.inv[e.slot] === e.weapon) { var am = p.ammo[e.weapon] || { mag: 0, reserve: 0 }; rounds = (am.mag | 0) + (am.reserve | 0); }
      else if (e.where === "ground") { for (var i = 0; i < st.drops.length; i++) if (st.drops[i].id === e.drop) { at = i; rounds = (st.drops[i].mag | 0) + (st.drops[i].reserve | 0); break; } }
      else if (e.where === "stash") {
        var sh = ensureStash(st, p);
        for (var k = 0; sh && k < sh.weapons.length; k++) if (sh.weapons[k].id === e.stash) { at = k; rounds = (sh.weapons[k].mag | 0) + (sh.weapons[k].reserve | 0); break; }
      }
      if (rounds < 0) { list.pop(); continue; } // sold, dropped, picked up by someone: no longer refundable
      var mags = wc && wc.magazineRounds ? Math.min(e.mags | 0, Math.floor(rounds / wc.magazineRounds)) : 0;
      return { ok: true, entry: e, at: at, mags: mags, amount: e.price + mags * (wc ? wc.magazinePrice : 0) };
    }
    return { ok: false, reason: "nothing" };
  }
  function refund(sim, p) {
    var st = sim.state, r = refundable(sim, p);
    if (!r.ok) { sim._fo.emit("eco:buyFailed", { playerId: p.id, item: "!refund", reason: r.reason }); return; }
    var e = r.entry;
    if (e.where === "hand") {
      sim._fo.take(p, e.slot);
      if (p.slot === e.slot) sim._fo.sw(p, p.inv.primary ? "primary" : p.inv.secondary ? "secondary" : "knife", true);
    } else if (e.where === "ground") {
      var d = st.drops.splice(r.at, 1)[0];
      sim._fo.emit("drop:remove", { id: d.id });
    } else ensureStash(st, p).weapons.splice(r.at, 1);
    refunds(st, p).pop();
    p.money = Math.min(sim.data.economy.maxMoney, p.money + r.amount);
    var ps = st.zm.pl[p.id];
    if (ps) ps.spent = Math.max(0, ps.spent - r.amount);
    sim._fo.emit("eco:refund", { playerId: p.id, item: e.weapon, refund: r.amount, mags: r.mags, money: p.money, where: e.where });
  }

  var STASH_MAX_WEAPONS = 12, STASH_AMMO_MULT = 3;

  function ensureStash(st, p) {
    var ps = st.zm && st.zm.pl[p.id];
    if (!ps) return null;
    if (!ps.stash) ps.stash = { weapons: [], ammo: {}, nextId: 1 };
    if (!Array.isArray(ps.stash.weapons)) ps.stash.weapons = [];
    if (!ps.stash.ammo || typeof ps.stash.ammo !== "object") ps.stash.ammo = {};
    if (!ps.stash.nextId) ps.stash.nextId = 1;
    return ps.stash;
  }

  function stashAmmoCap(wid) {
    var wc = Z.cfg.weapons[wid];
    return wc ? wc.reserveMax * STASH_AMMO_MULT : 0;
  }

  function pullStashAmmo(p, stash, wid) {
    var wc = Z.cfg.weapons[wid], am = p.ammo[wid];
    if (!wc || !am) return 0;
    var banked = stash.ammo[wid] | 0;
    if (banked <= 0 || am.reserve >= wc.reserveMax) return 0;
    var take = Math.min(banked, wc.reserveMax - am.reserve);
    am.reserve += take;
    stash.ammo[wid] = banked - take;
    if (stash.ammo[wid] <= 0) delete stash.ammo[wid];
    return take;
  }

  function stashAction(sim, p, cmd) {
    var st = sim.state, stash = ensureStash(st, p);
    if (!stash || !p.alive) return;
    var fail = function (r) { sim._fo.emit("eco:buyFailed", { playerId: p.id, item: "!stash_" + cmd, reason: r }); };
    if (!inArmory(sim, p)) return fail("armoryOnly");

    if (cmd === "cycle") {
      var slot = (p.slot === "secondary" || p.slot === "primary") ? p.slot : (p.inv.primary ? "primary" : "secondary");
      var idx = -1;
      for (var i = 0; i < stash.weapons.length; i++) if (stash.weapons[i].slot === slot) { idx = i; break; }
      if (idx < 0) {
        // Fallback to any stashed weapon if active slot has none
        if (!stash.weapons.length) return fail("stashEmpty");
        idx = 0;
        slot = stash.weapons[0].slot;
      }
      var next = stash.weapons.splice(idx, 1)[0];
      var curW = p.inv[slot];
      if (curW) {
        var curAm = p.ammo[curW] || { mag: 0, reserve: 0 };
        stash.weapons.push({ id: stash.nextId++, weapon: curW, slot: slot, mag: curAm.mag | 0, reserve: curAm.reserve | 0 });
        sim._fo.take(p, slot);
      }
      sim._fo.give(p, next.weapon, { mag: next.mag, reserve: next.reserve });
      pullStashAmmo(p, stash, next.weapon);
      sim._fo.sw(p, slot, true);
      sim._fo.emit("zombie:stash", { playerId: p.id, action: "cycle", weapon: next.weapon, slot: slot, mag: p.ammo[next.weapon].mag, reserve: p.ammo[next.weapon].reserve });
      return;
    }

    if (cmd.slice(0, 4) === "put_") {
      var slot2 = cmd.slice(4);
      if (slot2 !== "primary" && slot2 !== "secondary") return fail("unknown");
      var w2 = p.inv[slot2];
      if (!w2) return fail("noGun");
      if (stash.weapons.length >= STASH_MAX_WEAPONS) return fail("stashFull");
      var am2 = p.ammo[w2] || { mag: 0, reserve: 0 };
      stash.weapons.push({ id: stash.nextId++, weapon: w2, slot: slot2, mag: am2.mag | 0, reserve: am2.reserve | 0 });
      sim._fo.take(p, slot2);
      if (p.slot === slot2) sim._fo.sw(p, p.inv.primary ? "primary" : p.inv.secondary ? "secondary" : "knife", true);
      sim._fo.emit("zombie:stash", { playerId: p.id, action: "put", weapon: w2, slot: slot2 });
      return;
    }

    if (cmd.slice(0, 6) === "equip_") {
      var targetId = +cmd.slice(6), eIdx = -1;
      for (var j = 0; j < stash.weapons.length; j++) if (stash.weapons[j].id === targetId) { eIdx = j; break; }
      if (eIdx < 0) return fail("unknown");
      var ent = stash.weapons.splice(eIdx, 1)[0];
      var prevW = p.inv[ent.slot];
      if (prevW) {
        var prevAm = p.ammo[prevW] || { mag: 0, reserve: 0 };
        stash.weapons.push({ id: stash.nextId++, weapon: prevW, slot: ent.slot, mag: prevAm.mag | 0, reserve: prevAm.reserve | 0 });
        sim._fo.take(p, ent.slot);
      }
      sim._fo.give(p, ent.weapon, { mag: ent.mag, reserve: ent.reserve });
      pullStashAmmo(p, stash, ent.weapon);
      sim._fo.sw(p, ent.slot, true);
      sim._fo.emit("zombie:stash", { playerId: p.id, action: "equip", weapon: ent.weapon, slot: ent.slot, mag: p.ammo[ent.weapon].mag, reserve: p.ammo[ent.weapon].reserve });
      return;
    }

    if (cmd.slice(0, 4) === "buy_") {
      var widB = cmd.slice(4), wcB = Z.cfg.weapons[widB];
      if (!wcB || widB === "usp") return fail("unknown");
      if (!shopOpen(st)) return fail("phase");
      if (!inShop(sim, p)) return fail("zone");
      if (stash.weapons.length >= STASH_MAX_WEAPONS) return fail("stashFull");
      if (p.money < wcB.price) return fail("money");
      p.money -= wcB.price;
      if (st.zm.pl[p.id]) st.zm.pl[p.id].spent += wcB.price;
      var slB = widB === "elite" || widB === "deagle" ? "secondary" : "primary";
      stash.weapons.push({ id: stash.nextId++, weapon: widB, slot: slB, mag: 0, reserve: 0 });
      remember(st, p, { weapon: widB, slot: slB, price: wcB.price, where: "stash", stash: stash.nextId - 1 });
      sim._fo.emit("eco:buy", { playerId: p.id, item: widB, cost: wcB.price, money: p.money, where: "stash" });
      sim._fo.emit("zombie:stash", { playerId: p.id, action: "buy", weapon: widB, slot: slB });
      return;
    }

    if (cmd.slice(0, 9) === "ammo_buy_") {
      var widA = cmd.slice(9), wcA = Z.cfg.weapons[widA];
      if (!wcA) return fail("unknown");
      if (!shopOpen(st)) return fail("phase");
      if (!inShop(sim, p)) return fail("zone");
      var capA = stashAmmoCap(widA), curA = stash.ammo[widA] | 0;
      if (curA >= capA) return fail("full");
      if (p.money < wcA.magazinePrice) return fail("money");
      p.money -= wcA.magazinePrice;
      if (st.zm.pl[p.id]) st.zm.pl[p.id].spent += wcA.magazinePrice;
      stash.ammo[widA] = Math.min(capA, curA + wcA.magazineRounds);
      sim._fo.emit("eco:buy", { playerId: p.id, item: "am_" + widA, cost: wcA.magazinePrice, money: p.money, where: "stash" });
      sim._fo.emit("zombie:stash", { playerId: p.id, action: "ammoBuy", weapon: widA, banked: stash.ammo[widA] });
      return;
    }

    if (cmd.slice(0, 10) === "ammo_take_") {
      var widT = cmd.slice(10);
      var took = pullStashAmmo(p, stash, widT);
      if (took <= 0) return fail("full");
      sim._fo.emit("zombie:stash", { playerId: p.id, action: "ammoTake", weapon: widT, rounds: took, banked: stash.ammo[widT] || 0 });
      return;
    }

    if (cmd.slice(0, 9) === "ammo_put_") {
      var widP = cmd.slice(9), wcP = Z.cfg.weapons[widP], amP = p.ammo[widP];
      if (!wcP || !amP || amP.reserve <= 0) return fail("noGun");
      var capP = stashAmmoCap(widP), curP = stash.ammo[widP] | 0;
      var move = Math.min(amP.reserve, capP - curP);
      if (move <= 0) return fail("full");
      amP.reserve -= move;
      stash.ammo[widP] = curP + move;
      sim._fo.emit("zombie:stash", { playerId: p.id, action: "ammoPut", weapon: widP, rounds: move, banked: stash.ammo[widP] });
      return;
    }

    if (cmd === "sweep") {
      if (!shopOpen(st)) return fail("phase");
      if (!inShop(sim, p)) return fail("zone");
      var swept = 0;
      for (var dIdx = st.drops.length - 1; dIdx >= 0 && stash.weapons.length < STASH_MAX_WEAPONS; dIdx--) {
        var dr = st.drops[dIdx];
        if (dr.zo != null && dr.zo >= 0 && dr.zo !== p.id) continue;
        if (Math.hypot(dr.pos[0] - p.pos[0], dr.pos[2] - p.pos[2]) > 4.5 || Math.abs(dr.pos[1] - p.pos[1]) > 1.8) continue;
        stash.weapons.push({ id: stash.nextId++, weapon: dr.weapon, slot: dr.slot, mag: dr.mag | 0, reserve: dr.reserve | 0 });
        st.drops.splice(dIdx, 1);
        sim._fo.emit("drop:remove", { id: dr.id });
        swept++;
      }
      if (swept > 0) sim._fo.emit("zombie:stash", { playerId: p.id, action: "sweep", count: swept });
      return;
    }

    if (cmd.slice(0, 5) === "sell_") {
      if (!shopOpen(st)) return fail("phase");
      var sId = +cmd.slice(5), sIdx = -1;
      for (var si = 0; si < stash.weapons.length; si++) if (stash.weapons[si].id === sId) { sIdx = si; break; }
      if (sIdx < 0) return fail("unknown");
      var sEnt = stash.weapons.splice(sIdx, 1)[0], sWc = Z.cfg.weapons[sEnt.weapon];
      var refund = sWc ? Math.round((sWc.price || 0) * 0.5) : 0;
      if (refund > 0) Z.combat.addMoney(sim, p, refund, "zsell", { weapon: sEnt.weapon });
      sim._fo.emit("zombie:stash", { playerId: p.id, action: "sell", weapon: sEnt.weapon, refund: refund });
      return;
    }

    if (cmd.slice(0, 5) === "drop_") {
      var dId = +cmd.slice(5), dI = -1;
      for (var di = 0; di < stash.weapons.length; di++) if (stash.weapons[di].id === dId) { dI = di; break; }
      if (dI < 0) return fail("unknown");
      var dEnt = stash.weapons.splice(dI, 1)[0];
      sim._fo.emit("zombie:stash", { playerId: p.id, action: "discard", weapon: dEnt.weapon });
      return;
    }

    if (cmd === "ammo_topup") {
      if (!shopOpen(st)) return fail("phase");
      var mags = 0, cost = 0, list = [p.inv.primary, p.inv.secondary];
      for (var li = 0; li < list.length; li++) {
        var lw = list[li], lwc = lw && Z.cfg.weapons[lw], lam = lw && p.ammo[lw];
        if (!lwc || !lam) continue;
        while (lam.reserve < lwc.reserveMax && p.money >= lwc.magazinePrice) {
          p.money -= lwc.magazinePrice;
          if (st.zm.pl[p.id]) st.zm.pl[p.id].spent += lwc.magazinePrice;
          lam.reserve = Math.min(lwc.reserveMax, lam.reserve + lwc.magazineRounds);
          mags++; cost += lwc.magazinePrice;
          countMag(st, p, lw, 1);
        }
      }
      if (mags === 0) return fail("full");
      sim._fo.emit("zombie:stash", { playerId: p.id, action: "topup", mags: mags, cost: cost });
      return;
    }
  }

  function orderAction(sim, p, cmd) {
    var st = sim.state, zm = st.zm;
    if (!zm || !p.alive) return;
    if (cmd === "follow") zm.order = { type: "follow", by: p.id, at: st.time };
    else if (cmd === "hold") zm.order = { type: "hold", by: p.id, pos: p.pos.slice(), at: st.time };
    else if (cmd === "clear") zm.order = null;
    else return;
    sim._fo.emit("zombie:order", { playerId: p.id, order: zm.order ? zm.order.type : "clear" });
  }

  function action(sim, p, a) {
    var st = sim.state, zm = st.zm;
    if (a.slice(0, 6) === "stash_") return stashAction(sim, p, a.slice(6));
    if (a.slice(0, 6) === "order_") return orderAction(sim, p, a.slice(6));
    if (a === "refund") return refund(sim, p);
    if (a === "perk_reroll") return Z.perks.reroll(sim, p);
    if (a.slice(0, 4) === "perk") return Z.perks.pick(sim, p, +a.slice(4));
    if (a === "endless" && st.match.phase === "victory") return Z.waves.goEndless(sim);
    if (a === "finish" && st.match.phase === "victory") return Z.waves.finish(sim, "win");
    if (a === "ready" && st.match.phase === "intermission") {
      zm.pl[p.id].ready = true;
      var all = st.players.every(function (q) { return !q.isBot && zm.pl[q.id] ? zm.pl[q.id].ready || !q.alive : true; });
      if (all && st.match.timeLeft > Z.cfg.waves.warnSeconds + 0.5) st.match.timeLeft = Z.cfg.waves.warnSeconds + 0.5;
      sim._fo.emit("zombie:ready", { playerId: p.id });
      return;
    }
    if (Z.train && (a === "car" || a === "decouple")) return Z.train.action(sim, p, a);
  }

  // boss charge: shove ground guns aside
  function knockDrops(sim, z, dist) {
    var st = sim.state, moved = [];
    for (var i = st.drops.length - 1; i >= 0; i--) {
      var d = st.drops[i];
      if (Math.hypot(d.pos[0] - z.pos[0], d.pos[2] - z.pos[2]) > 1.3 || Math.abs(d.pos[1] - z.pos[1]) > 1.5) continue;
      st.drops.splice(i, 1);
      sim._fo.emit("drop:remove", { id: d.id });
      moved.push(d);
    }
    for (i = 0; i < moved.length; i++) {
      d = moved[i];
      var side = (d.id & 1) ? 1 : -1, px = -z.cd[1] * side, pz = z.cd[0] * side;
      var tx = d.pos[0] + (px * 0.7 + z.cd[0] * 0.7) * dist * 0.5, tz = d.pos[2] + (pz * 0.7 + z.cd[1] * 0.7) * dist * 0.5;
      var g = sim._zr.g, n = Z.nav.nearestNode(g, tx, d.pos[1] + 0.3, tz, 6);
      var np = n >= 0 ? Z.nav.nodePos(g, n) : d.pos;
      var nd = sim._fo.drop({ weapon: d.weapon, slot: d.slot, mag: d.mag, reserve: d.reserve, attach: d.attach }, [np[0], np[1], np[2]], false);
      nd.zo = d.zo;
      sim._fo.emit("zombie:gunKnocked", { from: d.id, to: nd.id });
    }
  }

  // tag new ground guns with the nearest player (for the refill perk) and run the refill perk
  function updateDrops(sim) {
    var st = sim.state, zm = st.zm;
    for (var i = 0; i < st.drops.length; i++) {
      var d = st.drops[i];
      if (d.zo == null) {
        var best = -1, bd = 3;
        for (var k = 0; k < st.players.length; k++) {
          var p = st.players[k], dd = Math.hypot(p.pos[0] - d.pos[0], p.pos[2] - d.pos[2]);
          if (dd < bd) { bd = dd; best = p.id; }
        }
        d.zo = best;
      }
    }
    if (st.tick % 120 !== 0) return; // every 2 s
    for (i = 0; i < st.drops.length; i++) {
      d = st.drops[i];
      if (d.zo < 0 || !zm.pl[d.zo] || zm.pl[d.zo].perks.indexOf("stash") < 0) continue;
      var wc = Z.cfg.weapons[d.weapon], def = sim.data.weapons[d.weapon];
      if (!wc || !def) continue;
      if (d.mag < def.mag) d.mag++;
      else if (d.reserve < wc.reserveMax) d.reserve++;
    }
    // Arms cache perk also refills weapons stored in the dedicated stash
    for (var pid in zm.pl) {
      var ps = zm.pl[pid];
      if (!ps || ps.perks.indexOf("stash") < 0 || !ps.stash || !ps.stash.weapons) continue;
      for (var s = 0; s < ps.stash.weapons.length; s++) {
        var sw = ps.stash.weapons[s], swc = Z.cfg.weapons[sw.weapon], sdef = sim.data.weapons[sw.weapon];
        if (!swc || !sdef) continue;
        if (sw.mag < sdef.mag) sw.mag++;
        else if (sw.reserve < swc.reserveMax) sw.reserve++;
      }
    }
  }

  Z.shop = { buy: buy, check: check, refundable: refundable, repairPrice: repairPrice, inShop: inShop, inArmory: inArmory, knockDrops: knockDrops, updateDrops: updateDrops, placeOnGround: placeOnGround,
    ensureStash: ensureStash, stashAmmoCap: stashAmmoCap, STASH_MAX_WEAPONS: STASH_MAX_WEAPONS };
})(typeof globalThis !== "undefined" ? (globalThis._foZ = globalThis._foZ || {}) : {});
