/*
 * src/zombie/coop.js - player damage, downed state, revives, self-revive.
 *
 * A player who would die is "downed" instead: alive=false (the sim stops
 * driving them, zombies ignore them), zm.pl[id].down holds the timer. A living
 * teammate within revive.radius holding USE for revive.time brings them back.
 * Solo players with a self-revive charge get up automatically after a delay.
 * Nobody loses money for going down.
 */
(function (Z) {
  "use strict";
  var USE = 32;

  function damagePlayer(sim, p, amount, from, weapon) {
    var st = sim.state;
    if (!p.alive || st.match.phase !== "combat") return;
    var ps = st.zm.pl[p.id];
    amount = Math.round(amount);
    if (amount <= 0) return;
    if (ps) ps.taken += Math.min(amount, p.hp);
    if (amount >= p.hp) {
      var keep = p.hp - 1;
      if (keep > 0) sim._fo.dmg(p, null, { health: keep, armorLoss: 0, absorbed: 0 }, weapon, "body", from, {});
      down(sim, p, weapon);
    } else sim._fo.dmg(p, null, { health: amount, armorLoss: 0, absorbed: 0 }, weapon, "body", from, {});
  }

  function down(sim, p, why) {
    var st = sim.state, ps = st.zm.pl[p.id];
    p.alive = false; p.hp = 0; p.vel = [0, 0, 0];
    p.fs.reloadEndsAt = 0;
    ps.down = { at: st.time, prog: 0, by: -1 };
    ps.downs++;
    sim._fo.emit("zombie:down", { playerId: p.id, pos: p.pos.slice(), why: why || null, selfRevive: ps.charges > 0 });
  }

  function revive(sim, p, hp, how) {
    var st = sim.state, ps = st.zm.pl[p.id];
    ps.down = null;
    p.alive = true; p.hp = hp; p.vel = [0, 0, 0];
    p.slot = p.inv.primary ? "primary" : "secondary";
    sim._fo.emit("player:spawn", { playerId: p.id, pos: p.pos.slice(), yaw: p.yaw, side: "attack" });
    sim._fo.emit("zombie:revive", { playerId: p.id, how: how, hp: hp });
  }

  function update(sim, cmds) {
    var st = sim.state, zm = st.zm, dt = sim.dt, rc = Z.cfg.revive;
    // AI teammate: ammo is free (reserve kept full for the guns it carries)
    if (Z.cfg.players.botFreeAmmo) for (var b = 0; b < st.players.length; b++) {
      var bp = st.players[b];
      if (!bp.isBot || !bp.alive) continue;
      [bp.inv.primary, bp.inv.secondary].forEach(function (w) { var a = w && bp.ammo[w], wc = w && Z.cfg.weapons[w]; if (a && wc && a.reserve < wc.reserveMax) a.reserve = wc.reserveMax; });
    }
    for (var i = 0; i < st.players.length; i++) {
      var p = st.players[i], ps = zm.pl[p.id];
      if (!ps || !ps.down) continue;
      // self-revive
      if (ps.charges > 0 && st.time - ps.down.at >= Z.cfg.selfRevive.delay) {
        ps.charges--;
        revive(sim, p, Z.cfg.selfRevive.reviveHp, "self");
        // knock back / stun nearby zombies
        for (var k = 0; k < st.enemies.length; k++) {
          var z = st.enemies[k];
          if (z.st === "dead" || z.type === "boss") continue;
          if (Math.hypot(z.pos[0] - p.pos[0], z.pos[2] - p.pos[2]) < Z.cfg.selfRevive.stunRadius) { z.st = "stun"; z.su = st.time + 2; z.t = st.time; }
        }
        continue;
      }
      // teammate revive
      var helper = null;
      for (var j = 0; j < st.players.length; j++) {
        var q = st.players[j];
        if (q === p || !q.alive) continue;
        var c = cmds && cmds[q.id];
        var holding = c && (c.buttons & USE);
        if (holding && Math.hypot(q.pos[0] - p.pos[0], q.pos[2] - p.pos[2]) < rc.radius && Math.abs(q.pos[1] - p.pos[1]) < 1.5) { helper = q; break; }
      }
      if (helper) {
        var hs = zm.pl[helper.id], speed = hs && hs.perks.indexOf("medic") >= 0 ? 2 : 1;
        if (ps.down.by !== helper.id) { ps.down.by = helper.id; sim._fo.emit("zombie:reviveStart", { playerId: p.id, by: helper.id }); }
        ps.down.prog += dt * speed;
        if (ps.down.prog >= rc.time) { if (hs) hs.revives++; revive(sim, p, rc.hp, "team"); }
      } else if (ps.down.prog > 0) { ps.down.prog = Math.max(0, ps.down.prog - dt * 2); ps.down.by = -1; }
    }
  }

  // everybody down with no self-revive coming -> run over
  function allDown(st) {
    for (var i = 0; i < st.players.length; i++) {
      var p = st.players[i], ps = st.zm.pl[p.id];
      if (p.alive) return false;
      if (ps && ps.down && ps.charges > 0) return false;
    }
    return true;
  }

  // between waves: everybody downed gets up
  function reviveAll(sim) {
    var st = sim.state;
    for (var i = 0; i < st.players.length; i++) {
      var p = st.players[i], ps = st.zm.pl[p.id];
      if (ps && ps.down) revive(sim, p, Z.cfg.revive.hp, "wave");
    }
  }

  Z.coop = { damagePlayer: damagePlayer, down: down, revive: revive, update: update, allDown: allDown, reviveAll: reviveAll };
})(typeof globalThis !== "undefined" ? (globalThis._foZ = globalThis._foZ || {}) : {});
