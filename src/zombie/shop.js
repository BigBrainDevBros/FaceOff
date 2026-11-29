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
 */
(function (Z) {
  "use strict";

  function inShop(sim, p) {
    var sh = sim._zr.layout.shop;
    if (!sh) return true;
    return p.pos[0] >= sh.min[0] - 0.3 && p.pos[0] <= sh.max[0] + 0.3 && p.pos[2] >= sh.min[2] - 0.3 && p.pos[2] <= sh.max[2] + 0.3 &&
      p.pos[1] >= sh.min[1] - 0.5 && p.pos[1] <= sh.max[1] + 0.5;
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
    var where = "hand";
    if (item.kind === "primary" || item.kind === "secondary") {
      if (p.inv[item.kind]) { placeOnGround(sim, p, item.weapon, item.kind, 0, 0); where = "ground"; }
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
    sim._fo.emit("eco:buy", { playerId: p.id, item: id, cost: r.price, money: p.money, where: where });
  }

  function action(sim, p, a) {
    var st = sim.state, zm = st.zm;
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
  }

  Z.shop = { buy: buy, check: check, repairPrice: repairPrice, inShop: inShop, knockDrops: knockDrops, updateDrops: updateDrops, placeOnGround: placeOnGround };
})(typeof globalThis !== "undefined" ? (globalThis._foZ = globalThis._foZ || {}) : {});
