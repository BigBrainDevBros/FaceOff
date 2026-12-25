/*
 * src/zombie/items.js - utility effects on zombies.
 *   flash   stuns zombies in radius with line of sight for `stun` seconds
 *   smoke   zombies inside lose their target (handled in zombies.js)
 *   he      area damage scaled with the wave HP growth
 *   decoy   lure: zombies (not bosses) within radius walk to it for `duration`
 *   molotov fire patch: damage per second to zombies, and to players standing in it
 */
(function (Z) {
  "use strict";

  function onDetonate(sim, e) {
    var st = sim.state, zm = st.zm, uc = Z.cfg.utility;
    if (!zm) return;
    var pos = e.pos, owner = st.players[e.owner] || null;
    if (e.kind === "flash") {
      var eye = [pos[0], pos[1] + 0.1, pos[2]];
      for (var i = 0; i < st.enemies.length; i++) {
        var z = st.enemies[i];
        if (z.st === "dead" || z.type === "boss") continue;
        var d = Math.hypot(z.pos[0] - pos[0], z.pos[1] - pos[1], z.pos[2] - pos[2]);
        if (d > uc.flash.radius) continue;
        if (!sim.world.lineClear(eye, [z.pos[0], z.pos[1] + 1.5, z.pos[2]], { solidOnly: true })) continue;
        if (z.st === "charge" || z.st === "wind") continue;
        z.st = "stun"; z.su = st.time + uc.flash.stun; z.t = st.time;
      }
      sim._fo.emit("zombie:flashed", { pos: pos.slice() });
    } else if (e.kind === "he") {
      var r = uc.he.radius, base = uc.he.zombieDamage * Z.zombies.waveHpMul(zm.wave), grp = Z.combat.openBlast(sim, owner ? owner.id : null, "he");
      for (i = 0; i < st.enemies.length; i++) {
        z = st.enemies[i];
        if (z.st === "dead") continue;
        d = Math.hypot(z.pos[0] - pos[0], z.pos[1] + 0.9 - pos[1], z.pos[2] - pos[2]);
        if (d >= r) continue;
        if (!sim.world.lineClear([pos[0], pos[1] + 0.15, pos[2]], [z.pos[0], z.pos[1] + 0.9, z.pos[2]], { solidOnly: true })) continue;
        var s = 1 - d / r, dmg = base * (0.25 * s + 0.75 * s * s) * (z.type === "armored" ? 0.6 : 1);
        Z.combat.damageZombie(sim, z, dmg, owner, "he", "body", { blast: true, src: pos });
      }
      Z.combat.closeBlast(sim, grp);
    } else if (e.kind === "decoy") {
      var g = sim._zr.g, n = Z.nav.nearestNode(g, pos[0], pos[1] + 0.3, pos[2], 4);
      var lure = { id: e.id, pos: [pos[0], pos[1], pos[2]], until: st.time + uc.decoy.duration };
      zm.lures.push(lure);
      sim._zr.lureFields[e.id] = n >= 0 ? Z.nav.field(g, [n], 60, sim._zr.cutX) : null;
      sim._fo.emit("zombie:decoy", { id: e.id, pos: lure.pos.slice(), duration: uc.decoy.duration, radius: uc.decoy.radius });
    } else if (e.kind === "molotov") {
      // settle on the floor below
      var hit = sim.world.raycast([pos[0], pos[1] + 0.3, pos[2]], [0, -1, 0], 6, { solidOnly: true });
      var fy = hit ? hit.point[1] : pos[1];
      var fire = { id: e.id, pos: [pos[0], fy, pos[2]], until: st.time + uc.molotov.duration, owner: e.owner };
      zm.fires.push(fire);
      sim._fo.emit("zombie:fire", { id: e.id, pos: fire.pos.slice(), radius: uc.molotov.radius, duration: uc.molotov.duration });
    }
  }

  function lureFor(sim, z) {
    var zm = sim.state.zm, uc = Z.cfg.utility.decoy;
    for (var i = 0; i < zm.lures.length; i++) {
      var l = zm.lures[i], d = Math.hypot(z.pos[0] - l.pos[0], z.pos[2] - l.pos[2]);
      if (d < uc.radius) {
        var f = sim._zr.lureFields[l.id];
        if (!f) continue;
        if (d < 0.8) return { field: null, lure: l, at: true };
        return { field: f, lure: l };
      }
    }
    return null;
  }

  function update(sim) {
    var st = sim.state, zm = st.zm, dt = sim.dt, mc = Z.cfg.utility.molotov;
    for (var i = zm.lures.length - 1; i >= 0; i--) {
      if (st.time >= zm.lures[i].until) { delete sim._zr.lureFields[zm.lures[i].id]; sim._fo.emit("zombie:decoyEnd", { id: zm.lures[i].id }); zm.lures.splice(i, 1); }
    }
    for (i = zm.fires.length - 1; i >= 0; i--) {
      var f = zm.fires[i];
      if (st.time >= f.until) { sim._fo.emit("zombie:fireEnd", { id: f.id }); zm.fires.splice(i, 1); continue; }
      var owner = st.players[f.owner] || null;
      for (var k = 0; k < st.enemies.length; k++) {
        var z = st.enemies[k];
        if (z.st === "dead") continue;
        if (Math.hypot(z.pos[0] - f.pos[0], z.pos[2] - f.pos[2]) < mc.radius && Math.abs(z.pos[1] - f.pos[1]) < 1.2)
          Z.combat.damageZombie(sim, z, mc.zombieDps * dt * Z.zombies.waveHpMul(zm.wave), owner, "molotov", "body", { burn: true, src: f.pos });
      }
      // players: damage once every 0.25 s
      if (st.tick % 15 === 0) for (k = 0; k < st.players.length; k++) {
        var p = st.players[k];
        if (p.alive && Math.hypot(p.pos[0] - f.pos[0], p.pos[2] - f.pos[2]) < mc.radius && Math.abs(p.pos[1] - f.pos[1]) < 1.2)
          Z.coop.damagePlayer(sim, p, mc.playerDps * 0.25, f.pos, "molotov");
      }
    }
  }

  Z.items = { onDetonate: onDetonate, lureFor: lureFor, update: update };
})(typeof globalThis !== "undefined" ? (globalThis._foZ = globalThis._foZ || {}) : {});
