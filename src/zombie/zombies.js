/*
 * src/zombie/zombies.js - zombie bodies: spawning, movement on the shared flow
 * field, separation, attacks, exploders, boss charge, hit volumes.
 *
 * Zombie record (sim.state.enemies[i], plain JSON for snapshots / net):
 *   id, type, pos[3], yaw, hp, max, st ('in'|'walk'|'atk'|'stun'|'fuse'|'wind'|'charge'|'dead'),
 *   t (state timer start), ph (walk phase, drives head bob), ent (entry kind), lure (decoy id or 0),
 *   nx (next attack/charge time), cd (charge dir [x,z]), hit (charge already hit player ids)
 */
(function (Z) {
  "use strict";
  var lib = Z.lib;
  var DIR = [0, 0];

  function tcfg(type) { return Z.cfg.zombieTypes[type]; }

  // hit volumes in world space for zombie z at time `time`; shared with the renderer
  // returns {hx,hy,hz,hr, y0,y1 (body), r (body radius), ly0, ly1 (legs), lr}
  var VOL = { hx: 0, hy: 0, hz: 0, hr: 0, y0: 0, y1: 0, r: 0, l0: 0, l1: 0, lr: 0 };
  function bobAmp(type) { return type === "runner" ? 0.16 : type === "boss" ? 0.12 : type === "armored" ? 0.08 : 0.12; }
  function headOffset(z, out) {
    // lateral head sway along the zombie's right vector, driven by the walk phase
    var a = bobAmp(z.type) * Math.sin(z.ph || 0), moving = z.st === "walk" || z.st === "charge" ? 1 : 0.35;
    var rx = Math.cos(z.yaw), rz = -Math.sin(z.yaw);
    out = out || [0, 0, 0];
    out[0] = rx * a * moving; out[1] = Math.abs(Math.cos(z.ph || 0)) * 0.04 * moving; out[2] = rz * a * moving;
    return out;
  }
  var HO = [0, 0, 0];
  function volumes(z) {
    var c = tcfg(z.type), h = c.height, crawl = z.st === "in" ? 0.55 : 1;
    headOffset(z, HO);
    var fx = -Math.sin(z.yaw) * 0.12, fz = -Math.cos(z.yaw) * 0.12; // hunched forward
    VOL.hr = c.headR;
    VOL.hx = z.pos[0] + HO[0] + fx; VOL.hz = z.pos[2] + HO[2] + fz;
    VOL.hy = z.pos[1] + (h - c.headR - 0.02) * crawl + HO[1];
    VOL.r = c.radius; VOL.y0 = z.pos[1] + h * 0.44 * crawl; VOL.y1 = z.pos[1] + (h - c.headR * 2 - 0.04) * crawl;
    VOL.lr = c.radius * 0.8; VOL.l0 = z.pos[1]; VOL.l1 = VOL.y0;
    return VOL;
  }
  // ray vs zombie -> {t, part} or null
  function rayHit(z, o, d, maxT) {
    var v = volumes(z), best = null;
    var th = lib.raySphere(o, d, v.hx, v.hy, v.hz, v.hr);
    if (th >= 0 && th <= maxT) best = { t: th, part: "head" };
    var tb = lib.rayCyl(o, d, z.pos[0], z.pos[2], v.y0, v.y1, v.r);
    if (tb >= 0 && tb <= maxT && (!best || tb < best.t)) best = { t: tb, part: "body" };
    var tl = lib.rayCyl(o, d, z.pos[0], z.pos[2], v.l0, v.l1, v.lr);
    if (tl >= 0 && tl <= maxT && (!best || tl < best.t)) best = { t: tl, part: "legs" };
    return best;
  }

  function waveHpMul(wave) { return Math.pow(1 + Z.cfg.waves.hpGrowthPerWave, Math.max(0, wave - 1)); }
  function waveDmgMul(wave) { return 1 + Z.cfg.waves.damageGrowthPerWave * Math.max(0, wave - 1); }

  function spawn(sim, type, entry) {
    var st = sim.state, zm = st.zm, c = tcfg(type), R = sim._zr;
    var a = lib.rnd(zm.rng) * Math.PI * 2, rr = lib.rnd(zm.rng) * 0.9;
    var p = [entry.pos[0] + Math.cos(a) * rr, entry.pos[1], entry.pos[2] + Math.sin(a) * rr];
    var n = Z.nav.nearestNode(R.g, p[0], p[1] + 0.3, p[2], 4);
    if (n >= 0) { var np = Z.nav.nodePos(R.g, n); p[1] = np[1]; } else { p[0] = entry.pos[0]; p[2] = entry.pos[2]; }
    var hp = Math.round(c.hp * (type === "boss" ? Math.sqrt(waveHpMul(zm.wave)) : waveHpMul(zm.wave)) * (zm.hpMul || 1) * (type === "boss" && st.players.length > 1 ? 1.5 : 1) * (type !== "boss" && zm.wave >= Z.cfg.waves.horde.fromWave ? (Z.cfg.waves.horde.hpMul || 1) : 1));
    var z = { id: zm.nextId++, type: type, pos: [lib.r3(p[0]), lib.r3(p[1]), lib.r3(p[2])], yaw: entry.yaw != null ? entry.yaw : 0,
      hp: hp, max: hp, st: "in", t: st.time, ph: lib.rnd(zm.rng) * 6.28, ent: entry.kind || "rear", lure: 0,
      nx: st.time + (type === "boss" ? 4 : 0) };
    if (entry.kind === "roof") z.pos[1] = entry.pos[1];
    st.enemies.push(z);
    zm.alive++;
    sim._fo.emit("zombie:spawn", { id: z.id, type: type, pos: z.pos.slice(), entry: entry.id, kind: entry.kind || "rear" });
    return z;
  }

  function alivePlayers(st) {
    var out = [];
    for (var i = 0; i < st.players.length; i++) { var p = st.players[i]; if (p.alive) out.push(p); }
    return out;
  }

  // flow field towards the living players, refreshed when their cells change
  function updateField(sim) {
    var R = sim._zr, st = sim.state, src = [], key = "";
    for (var i = 0; i < st.players.length; i++) {
      var p = st.players[i];
      if (!p.alive) continue;
      var n = Z.nav.nearestNode(R.g, p.pos[0], p.pos[1] + 0.2, p.pos[2], 3);
      if (n >= 0) { src.push(n); key += n + ","; }
    }
    if (key !== R.fieldKey || st.tick - R.fieldTick > 120) {
      R.fieldKey = key; R.fieldTick = st.tick;
      R.field = src.length ? Z.nav.field(R.g, src, undefined, R.cutX, R.field) : null;
      R.fieldBuilds = (R.fieldBuilds || 0) + 1;
    }
  }

  function inSmoke(st, x, y, z) {
    for (var i = 0; i < st.smokes.length; i++) {
      var s = st.smokes[i], dx = x - s.pos[0], dy = (y + 1) - s.pos[1], dz = z - s.pos[2];
      if (dx * dx + dy * dy + dz * dz < s.radius * s.radius) return true;
    }
    return false;
  }

  // no attacks through walls, railings or floors
  function canReach(sim, z, p) {
    return sim.world.lineClear([z.pos[0], z.pos[1] + 1.1, z.pos[2]], [p.pos[0], p.pos[1] + 1.1, p.pos[2]], { solidOnly: true });
  }

  function dmgPlayer(sim, p, amount, from, weapon) {
    if (!p.alive || amount <= 0) return;
    var dm = (sim.state.zm && sim.state.zm.dmgMul) || 1;
    if (dm !== 1) amount = Math.max(1, Math.round(amount * dm));
    Z.coop.damagePlayer(sim, p, amount, from, weapon || "zombie");
  }

  // byId: player whose shot set off a death blast (multi-kill credit only; the kills stay unowned)
  function explode(sim, z, cfgB, why, byId) {
    var st = sim.state, c = cfgB, wm = waveDmgMul(st.zm.wave), grp = Z.combat.openBlast(sim, byId == null ? null : byId, "exploder");
    sim._fo.emit("zombie:explode", { id: z.id, pos: z.pos.slice(), radius: c.radius, why: why });
    for (var i = 0; i < st.players.length; i++) {
      var p = st.players[i];
      if (!p.alive) continue;
      var d = Math.hypot(p.pos[0] - z.pos[0], p.pos[1] - z.pos[1], p.pos[2] - z.pos[2]);
      if (d < c.radius) dmgPlayer(sim, p, Math.round(c.player * wm * (1 - 0.5 * d / c.radius)), z.pos, "exploder");
    }
    for (var k = 0; k < st.enemies.length; k++) {
      var o = st.enemies[k];
      if (o === z || o.st === "dead") continue;
      var dd = Math.hypot(o.pos[0] - z.pos[0], o.pos[2] - z.pos[2]);
      if (dd < c.radius && Math.abs(o.pos[1] - z.pos[1]) < 2) Z.combat.damageZombie(sim, o, c.zombie * waveHpMul(st.zm.wave) * (1 - 0.5 * dd / c.radius), null, "exploder", "body", { blast: true, src: [z.pos[0], z.pos[1] + 0.9, z.pos[2]] });
    }
    Z.combat.closeBlast(sim, grp);
  }

  // per-tick update of all zombies
  function update(sim) {
    var st = sim.state, zm = st.zm, R = sim._zr, dt = sim.dt, time = st.time, en = st.enemies;
    updateField(sim);
    var players = alivePlayers(st);
    var g = R.g;
    for (var i = 0; i < en.length; i++) {
      var z = en[i];
      if (z.st === "dead") continue;
      var c = tcfg(z.type), age = time - z.t;
      if (z.st === "in") { if (age >= (z.ent === "roof" ? 0.9 : z.ent === "side" ? 0.7 : 0.8)) { z.st = "walk"; z.t = time; } else continue; }
      if (z.st === "stun") { if (time >= z.su) { z.st = "walk"; z.t = time; } else continue; }
      // training dummies (course.js): 1 stands still, 2 paces left and right; neither attacks
      if (z.hold) {
        if (z.hold === 2) { var hx = z.bx + Math.sin((time - z.t0) * 0.9) * 2.4; z.ph += Math.abs(hx - z.pos[0]) * 2.2; z.pos[0] = lib.r3(hx); }
        continue;
      }
      // nearest living player
      var tgt = null, td = 1e9;
      for (var k = 0; k < players.length; k++) {
        var p = players[k], d = Math.hypot(p.pos[0] - z.pos[0], p.pos[2] - z.pos[2]);
        if (d < td && Math.abs(p.pos[1] - z.pos[1]) < 2.2) { td = d; tgt = p; }
      }
      var reach = c.radius + 0.75;
      // exploder: arm when close
      if (z.type === "exploder") {
        if (z.st === "fuse") { if (age >= c.fuse) { z.st = "dead"; z.t = time; z.hp = 0; zm.alive--; explode(sim, z, c.blast, "fuse"); Z.combat.onRemoved(sim, z); } continue; }
        if (tgt && td < c.triggerRange) { z.st = "fuse"; z.t = time; sim._fo.emit("zombie:fuse", { id: z.id, pos: z.pos.slice() }); continue; }
      }
      // boss charge
      if (z.type === "boss" && c.charge) {
        var ch = c.charge;
        if (z.st === "wind") {
          if (age >= ch.windup) { z.st = "charge"; z.t = time; z.hit = []; sim._fo.emit("zombie:charge", { id: z.id, pos: z.pos.slice(), dir: z.cd.slice() }); }
          continue;
        }
        if (z.st === "charge") {
          var sp = ch.speed * dt, nxp = z.pos[0] + z.cd[0] * sp, nzp = z.pos[2] + z.cd[1] * sp;
          var nn = Z.nav.nodeAt(g, nxp, z.pos[1] + 0.3, nzp);
          var blocked = nn < 0 || Math.abs(g.hy[nn] - z.pos[1]) > 0.6;
          if (blocked || age > ch.max) { z.st = "walk"; z.t = time; z.nx = time + ch.every; sim._fo.emit("zombie:chargeEnd", { id: z.id, pos: z.pos.slice(), wall: blocked }); continue; }
          z.pos[0] = nxp; z.pos[2] = nzp; z.pos[1] = g.hy[nn]; z.ph += sp * 2.2;
          for (k = 0; k < players.length; k++) {
            p = players[k];
            if (z.hit.indexOf(p.id) >= 0) continue;
            if (Math.hypot(p.pos[0] - z.pos[0], p.pos[2] - z.pos[2]) < c.radius + 0.6 && Math.abs(p.pos[1] - z.pos[1]) < 1.5) {
              z.hit.push(p.id); dmgPlayer(sim, p, Math.round(ch.damage * waveDmgMul(zm.wave)), z.pos, "boss");
              p.vel[0] += z.cd[0] * 9; p.vel[2] += z.cd[1] * 9; p.vel[1] = 4;
            }
          }
          Z.shop.knockDrops(sim, z, ch.gunKnock);
          continue;
        }
        if (tgt && time >= z.nx && td > 4 && td < 28) {
          var dx = tgt.pos[0] - z.pos[0], dz = tgt.pos[2] - z.pos[2], dl = Math.hypot(dx, dz) || 1;
          if (sim.world.lineClear([z.pos[0], z.pos[1] + 1.2, z.pos[2]], [tgt.pos[0], tgt.pos[1] + 1.2, tgt.pos[2]], { solidOnly: true })) {
            z.st = "wind"; z.t = time; z.cd = [dx / dl, dz / dl]; z.yaw = Math.atan2(-dx, -dz);
            sim._fo.emit("zombie:windup", { id: z.id, pos: z.pos.slice() });
            continue;
          }
          z.nx = time + 1;
        }
      }
      // attack
      if (z.st === "atk") {
        if (age >= 0.45 && !z.hd) {
          z.hd = 1;
          if (tgt && td < reach + 0.35 && canReach(sim, z, tgt)) dmgPlayer(sim, tgt, Math.round(c.damage * waveDmgMul(zm.wave)), z.pos, "zombie");
        }
        if (age >= c.attackRate) { z.st = "walk"; z.t = time; z.hd = 0; }
        continue;
      }
      if (tgt && td < reach && c.damage > 0 && !inSmoke(st, z.pos[0], z.pos[1], z.pos[2]) && canReach(sim, z, tgt)) {
        z.st = "atk"; z.t = time; z.hd = 0; z.yaw = Math.atan2(-(tgt.pos[0] - z.pos[0]), -(tgt.pos[2] - z.pos[2]));
        sim._fo.emit("zombie:attack", { id: z.id, target: tgt.id });
        continue;
      }
      // movement
      var speed = c.speed * (zm.speedMul || 1) * Z.combat.staggerMul(z, time), mx = 0, mz = 0;
      var node = Z.nav.nearestWalkable(g, z.pos[0], z.pos[1], z.pos[2], 2);
      var lure = z.type !== "boss" ? Z.items.lureFor(sim, z) : null;
      var f = lure ? lure.field : R.field;
      if (lure && lure.at) {
        // standing at the decoy, staring at it
        mx = 0; mz = 0;
      } else if (inSmoke(st, z.pos[0], z.pos[1], z.pos[2])) {
        // lost target: shamble in a slowly changing direction
        var wa = lib.hash32(z.id, (time * 0.7) | 0) / 4294967296 * Math.PI * 2;
        mx = Math.cos(wa) * 0.4; mz = Math.sin(wa) * 0.4;
      } else if (f && node >= 0 && Z.nav.downhill(g, f, node, DIR)) {
        mx = DIR[0]; mz = DIR[1];
        // close to the target: head straight for it (smooth final approach)
        if (!lure && tgt && td < 2.2) { var ddx = tgt.pos[0] - z.pos[0], ddz = tgt.pos[2] - z.pos[2], l2 = Math.hypot(ddx, ddz) || 1; mx = ddx / l2; mz = ddz / l2; }
      } else if (tgt) {
        var ex = tgt.pos[0] - z.pos[0], ez = tgt.pos[2] - z.pos[2], el = Math.hypot(ex, ez) || 1;
        mx = ex / el; mz = ez / el;
      }
      if (mx || mz) {
        var want = Math.atan2(-mx, -mz), dy = lib.wrapAngle(want - z.yaw);
        z.yaw = lib.wrapAngle(z.yaw + lib.clamp(dy, -8 * dt, 8 * dt));
        var nx2 = z.pos[0] + mx * speed * dt, nz2 = z.pos[2] + mz * speed * dt;
        var n2 = Z.nav.nodeAt(g, nx2, z.pos[1] + 0.3, nz2);
        if (n2 >= 0 && Math.abs(g.hy[n2] - z.pos[1]) < 0.6) {
          z.pos[0] = nx2; z.pos[2] = nz2;
          z.pos[1] += (g.hy[n2] - z.pos[1]) * Math.min(1, dt * 12);
        } else if (node >= 0) {
          // pull back towards the current cell centre
          var cp = Z.nav.nodePos(g, node);
          z.pos[0] += (cp[0] - z.pos[0]) * 0.2; z.pos[2] += (cp[2] - z.pos[2]) * 0.2;
        }
        z.ph = (z.ph + speed * dt * (z.type === "runner" ? 3.2 : 2.4)) % 62.83;
      }
      unstick(sim, z, f, mx || mz);
    }
    separate(sim);
  }

  // Failsafe against zombies wedged on geometry the nav grid does not describe well
  // (crate edges, door frames). Progress is measured every second; after 4 s without
  // getting closer along the flow field the zombie is snapped to the best walkable node
  // nearby, after 12 s it climbs back in through the nearest active entry.
  function unstick(sim, z, f, moving) {
    var st = sim.state, g = sim._zr.g;
    if (z.st !== "walk") { z.sk = 0; return; }
    if (!moving) z.sk = 0;
    if (st.tick % 64 !== z.id % 64) return;
    // cut off: no path from here to any player (player on a roof or ledge only some
    // entries lead to). Such a zombie stood still out of sight and the wave never ended.
    // After 5 s it climbs back in somewhere that does lead to a player.
    if (f) {
      var here = Z.nav.nearestWalkable(g, z.pos[0], z.pos[1], z.pos[2], 2);
      if (here < 0 || !(f[here] < Infinity)) {
        z.ur = (z.ur || 0) + 1;
        if (z.ur >= 5) { z.ur = 0; z.sk = 0; z.lp = null; reroute(sim, z, f); }
        return;
      }
      if (z.ur) z.ur = 0;
    }
    if (!moving) return;
    if (z.lp && Math.hypot(z.pos[0] - z.lp[0], z.pos[2] - z.lp[1]) > 0.35) { z.sk = 0; z.lp = [z.pos[0], z.pos[2]]; return; }
    z.lp = [z.pos[0], z.pos[2]]; z.sk = (z.sk || 0) + 1;
    if (z.sk === 4 && f) {
      var best = -1, bd = Infinity;
      for (var dz = -6; dz <= 6; dz++) for (var dx = -6; dx <= 6; dx++) {
        var n = Z.nav.walkable(g, z.pos[0] + dx * g.cell, z.pos[1], z.pos[2] + dz * g.cell);
        if (n >= 0 && f[n] < bd) { bd = f[n]; best = n; }
      }
      if (best >= 0) { var np = Z.nav.nodePos(g, best); z.pos[0] = np[0]; z.pos[1] = np[1]; z.pos[2] = np[2]; }
    } else if (z.sk >= 12) {
      var ent = Z.waves.activeEntries(sim), pick = null, pd = Infinity, pl = alivePlayers(st)[0];
      for (var i = 0; i < ent.length; i++) {
        var e = ent[i], d = pl ? Math.hypot(e.pos[0] - pl.pos[0], e.pos[2] - pl.pos[2]) : i;
        if (d < pd) { pd = d; pick = e; }
      }
      if (pick) {
        z.pos = [pick.pos[0], pick.pos[1], pick.pos[2]]; z.st = "in"; z.t = st.time; z.ent = pick.kind || "rear"; z.sk = 0; z.lp = null;
        sim._fo.emit("zombie:respawn", { id: z.id, entry: pick.id });
      }
    }
  }

  // put a cut-off zombie where it can reach a player: the active entry with the shortest
  // path, else a walkable cell about 12 m of path away from the nearest player
  function reroute(sim, z, f) {
    var st = sim.state, g = sim._zr.g, ent = Z.waves.activeEntries(sim), pick = null, pf = Infinity, i, n;
    for (i = 0; i < ent.length; i++) {
      n = Z.nav.nearestWalkable(g, ent[i].pos[0], ent[i].pos[1], ent[i].pos[2], 2);
      if (n >= 0 && f[n] < pf) { pf = f[n]; pick = ent[i]; }
    }
    if (pick) {
      z.pos = [pick.pos[0], pick.pos[1], pick.pos[2]]; z.st = "in"; z.t = st.time; z.ent = pick.kind || "rear";
      sim._fo.emit("zombie:respawn", { id: z.id, entry: pick.id });
      return;
    }
    var best = -1, bd = Infinity;
    for (n = 0; n < f.length; n++) { var v = f[n]; if (v < Infinity && Math.abs(v - 12) < bd) { bd = Math.abs(v - 12); best = n; } }
    if (best < 0) return;
    var np = Z.nav.nodePos(g, best);
    z.pos = [np[0], np[1], np[2]]; z.st = "in"; z.t = st.time; z.ent = "rear";
    sim._fo.emit("zombie:respawn", { id: z.id, entry: null });
  }

  // push overlapping zombies apart and push players out of zombies (spatial hash, 1 m cells)
  var HASH = new Map();
  function separate(sim) {
    var st = sim.state, en = st.enemies, G = sim._zr.g;
    HASH.clear();
    for (var i = 0; i < en.length; i++) {
      var z = en[i];
      if (z.st === "dead") continue;
      var key = (Math.floor(z.pos[0]) + 512) * 1024 + (Math.floor(z.pos[2]) + 512);
      var b = HASH.get(key);
      if (!b) HASH.set(key, (b = []));
      b.push(z);
    }
    for (i = 0; i < en.length; i++) {
      z = en[i];
      if (z.st === "dead" || z.st === "charge") continue;
      var r0 = tcfg(z.type).radius, cx = Math.floor(z.pos[0]), cz = Math.floor(z.pos[2]);
      for (var ox = -1; ox <= 1; ox++) for (var oz = -1; oz <= 1; oz++) {
        var bb = HASH.get((cx + ox + 512) * 1024 + (cz + oz + 512));
        if (!bb) continue;
        for (var k = 0; k < bb.length; k++) {
          var o = bb[k];
          if (o.id <= z.id) continue;
          var dx = o.pos[0] - z.pos[0], dz = o.pos[2] - z.pos[2], rr = r0 + tcfg(o.type).radius;
          if (Math.abs(o.pos[1] - z.pos[1]) > 1.2) continue;
          var d2 = dx * dx + dz * dz;
          if (d2 >= rr * rr) continue;
          var d = Math.sqrt(d2) || 0.001, push = (rr - d) * 0.5;
          if (d < 0.002) { dx = ((z.id * 7) % 3) - 1 || 0.5; dz = ((o.id * 5) % 3) - 1 || -0.5; d = Math.hypot(dx, dz); }
          var wz = z.type === "boss" ? 0.1 : o.type === "boss" ? 0.9 : 0.5;
          var ax = z.pos[0] - dx / d * push * 2 * wz, az = z.pos[2] - dz / d * push * 2 * wz;
          var bx = o.pos[0] + dx / d * push * 2 * (1 - wz), bz = o.pos[2] + dz / d * push * 2 * (1 - wz);
          if (Z.nav.walkable(G, ax, z.pos[1], az) >= 0) { z.pos[0] = ax; z.pos[2] = az; }
          if (Z.nav.walkable(G, bx, o.pos[1], bz) >= 0) { o.pos[0] = bx; o.pos[2] = bz; }
        }
      }
    }
    // players can't walk through zombies
    for (var p = 0; p < st.players.length; p++) {
      var pl = st.players[p];
      if (!pl.alive) continue;
      var pcx = Math.floor(pl.pos[0]), pcz = Math.floor(pl.pos[2]);
      for (ox = -1; ox <= 1; ox++) for (oz = -1; oz <= 1; oz++) {
        bb = HASH.get((pcx + ox + 512) * 1024 + (pcz + oz + 512));
        if (!bb) continue;
        for (k = 0; k < bb.length; k++) {
          o = bb[k];
          if (o.st === "dead" || o.st === "in") continue;
          if (pl.pos[1] > o.pos[1] + tcfg(o.type).height - 0.2 || pl.pos[1] + 1.6 < o.pos[1]) continue;
          dx = pl.pos[0] - o.pos[0]; dz = pl.pos[2] - o.pos[2]; rr = tcfg(o.type).radius + 0.3;
          d2 = dx * dx + dz * dz;
          if (d2 >= rr * rr || d2 < 1e-6) continue;
          d = Math.sqrt(d2);
          var nx = pl.pos[0] + dx / d * (rr - d), nz = pl.pos[2] + dz / d * (rr - d);
          // only move the player where the world is clear
          if (sim.world.lineClear([pl.pos[0], pl.pos[1] + 0.5, pl.pos[2]], [nx, pl.pos[1] + 0.5, nz], { solidOnly: true })) { pl.pos[0] = nx; pl.pos[2] = nz; }
        }
      }
    }
  }

  // purge corpses after a while
  function cleanup(sim) {
    var st = sim.state, en = st.enemies, t = st.time, w = 0;
    for (var i = 0; i < en.length; i++) {
      var z = en[i];
      if (z.st === "dead" && t - z.t > 2.5) continue;
      en[w++] = z;
    }
    en.length = w;
  }

  Z.zombies = { spawn: spawn, update: update, cleanup: cleanup, volumes: volumes, rayHit: rayHit, headOffset: headOffset,
    waveHpMul: waveHpMul, waveDmgMul: waveDmgMul, alivePlayers: alivePlayers, explode: explode, tcfg: tcfg, inSmoke: inSmoke };
})(typeof globalThis !== "undefined" ? (globalThis._foZ = globalThis._foZ || {}) : {});
