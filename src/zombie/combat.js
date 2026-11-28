/*
 * src/zombie/combat.js - hit detection and damage against zombies.
 *
 * trace(): hitscan hook (patch P15), called per ray segment of every shot.
 * melee(): knife hook (patch P16).
 * damageZombie() / kill rewards / ammo drops.
 *
 * Damage = weapon damage x range falloff (CS rangeMod per 500 u) x wall-penetration
 * multiplier x part multiplier (zombie head table) x zombie type body multiplier.
 * AWP: zombie penetration by slots relative to the current wave's normal zombie
 * max HP (config awpPenetration), armoured zombies use two slots, bosses stop it.
 */
(function (Z) {
  "use strict";
  var lib = Z.lib, RANGE_STEP = 9.525;
  var shot = { key: -1, slot: 0, hits: null };
  var AIM = [0, 0, 0];

  function hasPerk(st, pid, id) { var ps = st.zm.pl[pid]; return !!(ps && ps.perks.indexOf(id) >= 0); }

  function normalMaxHp(st) { return Z.cfg.zombieTypes.normal.hp * Z.zombies.waveHpMul(st.zm.wave) * (st.zm.hpMul || 1); }

  function aimDir(p, out) {
    var ma = Math.PI / 180, fs = p.fs;
    var yaw = p.yaw + ((fs.recoilY || 0) + (p.punchY || 0)) * ma, pitch = p.pitch + ((fs.recoilP || 0) + (p.punchP || 0)) * ma;
    var c = Math.cos(pitch);
    out[0] = -Math.sin(yaw) * c; out[1] = Math.sin(pitch); out[2] = -Math.cos(yaw) * c;
    return out;
  }
  function pull(d, a, k) {
    d[0] += (a[0] - d[0]) * k; d[1] += (a[1] - d[1]) * k; d[2] += (a[2] - d[2]) * k;
    var l = Math.hypot(d[0], d[1], d[2]) || 1; d[0] /= l; d[1] /= l; d[2] /= l;
  }
  function jitter(d, deg, u1, u2) {
    // rotate d by up to `deg` degrees in a random direction
    var a = deg * Math.PI / 180 * Math.sqrt(u1), th = u2 * Math.PI * 2;
    var ux = -d[2], uz = d[0], ul = Math.hypot(ux, uz) || 1; ux /= ul; uz /= ul; // horizontal right
    var vx = d[1] * uz, vy = d[2] * ux - d[0] * uz, vz = -d[1] * ux; // up-ish
    var vl = Math.hypot(vx, vy, vz) || 1; vx /= vl; vy /= vl; vz /= vl;
    var s = Math.sin(a), c = Math.cos(a), cs = Math.cos(th), sn = Math.sin(th);
    d[0] = d[0] * c + (ux * cs + vx * sn) * s; d[1] = d[1] * c + (vy * sn) * s; d[2] = d[2] * c + (uz * cs + vz * sn) * s;
    var l = Math.hypot(d[0], d[1], d[2]) || 1; d[0] /= l; d[1] /= l; d[2] /= l;
  }

  // first segment of a shot: adjust the spread direction (negev settle, run & gun perk)
  function shapeShot(sim, p, def, wid, dir) {
    var st = sim.state, ns = Z.cfg.negevSettle, i = p.fs.shotIndex | 0;
    if (wid === "negev") {
      if (i < ns.wildShots) {
        var k = 1 - i / ns.wildShots;
        jitter(dir, ns.wildExtraDeg * k, lib.hash32(st.seed + p.id, st.tick * 3 + 1) / 4294967296, lib.hash32(st.seed + p.id, st.tick * 3 + 2) / 4294967296);
      } else pull(dir, aimDir(p, AIM), ns.settledAimPull);
    }
    if (hasPerk(st, p.id, "rungun") && p.speed > 1.2 && !def.scope) pull(dir, aimDir(p, AIM), 0.55);
  }

  function partMul(def, wid, part, z) {
    var c = Z.zombies.tcfg(z.type), m;
    if (part === "head") {
      m = Z.cfg.headshotMultipliers[wid] != null ? Z.cfg.headshotMultipliers[wid] : def.headMul || 4;
      if (c.headMul) m = Math.min(m, c.headMul);
      return m;
    }
    m = part === "legs" ? Z.cfg.legMultiplier : 1;
    if (wid === "p90" && c.p90BodyMul != null) return m * c.p90BodyMul;
    return m * c.bodyMul;
  }

  function bulletDamage(st, p, def, wid, part, z, dist, wallMul) {
    var base = def.damage * (def.zDamageMul || 1) * wallMul;
    if (def.rangeMod != null) base *= Math.pow(def.rangeMod, Math.max(0, dist) / RANGE_STEP);
    if (def.class === "pistol" && hasPerk(st, p.id, "pistol")) base *= 1.35;
    return base * partMul(def, wid, part, z);
  }

  // patch P15: returns true when the bullet stopped in a zombie
  function trace(sim, p, def, wid, o, d, segLen, travelled, wallMul, traces, rs, sight, ads) {
    var st = sim.state;
    if (!st.zm) return false;
    var key = st.tick * 8 + p.id;
    if (rs === 0) {
      shot.key = key; shot.slot = 0;
      shapeShot(sim, p, def, wid, d);
    }
    var en = st.enemies, hits = [];
    for (var i = 0; i < en.length; i++) {
      var z = en[i];
      if (z.st === "dead") continue;
      var dx = z.pos[0] - o[0], dz = z.pos[2] - o[2];
      var along = dx * d[0] + dz * d[2];
      if (along < -1.5 || along > segLen + 1.5) continue;
      var h = Z.zombies.rayHit(z, o, d, segLen);
      if (h) hits.push({ z: z, t: h.t, part: h.part });
    }
    if (!hits.length) return false;
    hits.sort(function (a, b) { return a.t - b.t || a.z.id - b.z.id; });
    var awp = wid === "awp", pen = Z.cfg.awpPenetration, pred = sim._fo.pred();
    for (var k = 0; k < hits.length; k++) {
      var hh = hits[k], zz = hh.z, dist = travelled + hh.t, dmg;
      var to = [o[0] + d[0] * hh.t, o[1] + d[1] * hh.t, o[2] + d[2] * hh.t];
      if (awp) {
        var slot = shot.slot, extra = hasPerk(st, p.id, "awp") ? 1 : 0;
        var table = hh.part === "head" ? pen.head : pen.body;
        var idx = Math.max(0, slot - extra); // the AWP perk prepends one extra full-damage slot
        if (idx >= table.length) { return true; }
        var frac = table[idx];
        dmg = frac * normalMaxHp(st) * wallMul;
        if (hh.part !== "head") dmg *= Z.zombies.tcfg(zz.type).bodyMul;
        shot.slot += zz.type === "armored" ? pen.armoredThickness : 1;
      } else dmg = bulletDamage(st, p, def, wid, hh.part, zz, dist, wallMul);
      var dealt = pred ? 0 : damageZombie(sim, zz, dmg, p, wid, hh.part, { dist: dist });
      traces.push({ to: to, hit: "player", victim: -1, zombie: zz.id, part: hh.part, damage: Math.round(dealt), penetrated: false, distance: +dist.toFixed(2) });
      if (!pred) p.stats.hits++;
      if (!awp) return true;
      if (zz.type === "boss" && pen.bossStops) return true;
      if (shot.slot >= (pen.body.length + (hasPerk(st, p.id, "awp") ? 1 : 0))) return true;
    }
    return false;
  }

  // patch P16: knife
  function melee(sim, p, def, wid, V, mc, o, d) {
    var st = sim.state;
    if (!st.zm) return false;
    var best = null, en = st.enemies;
    for (var i = 0; i < en.length; i++) {
      var z = en[i];
      if (z.st === "dead") continue;
      var h = Z.zombies.rayHit(z, o, d, V.range + 0.25);
      if (h && (!best || h.t < best.t)) best = { z: z, t: h.t, part: h.part };
      if (!h) {
        var dx = z.pos[0] - p.pos[0], dz = z.pos[2] - p.pos[2], l = Math.hypot(dx, dz), rr = Z.zombies.tcfg(z.type).radius;
        if (l < V.range + rr + 0.15 && l > 0.001 && Math.abs(z.pos[1] - p.pos[1]) < 1.4 && (dx * d[0] + dz * d[2]) / l > 0.75) {
          var t = Math.max(0, l - rr);
          if (!best || t < best.t) best = { z: z, t: t, part: "body" };
        }
      }
    }
    if (!best) return false;
    var fs = p.fs, heavy = V === mc.heavy;
    var first = !heavy && V.first != null && st.time - fs.lastShotAt > 0.8;
    var dmg = (heavy ? V.damage : first ? V.first : V.damage) * (1 + 0.06 * Math.max(0, st.zm.wave - 1));
    if (best.part === "head") dmg *= 1.5;
    var pred = sim._fo.pred();
    var dealt = pred ? 0 : damageZombie(sim, best.z, dmg, p, "knife", best.part, { dist: best.t });
    fs.lastShotAt = st.time; fs.nextFireAt = st.time + V.rate;
    sim._fo.emit("weapon:fire", { playerId: p.id, weapon: "knife", origin: o.slice(), dir: d.slice(), shotIndex: 0, kick: [0, 0], recoil: [0, 0],
      scoped: false, zoom: 0, ads: 0, sight: null, melee: true, heavy: heavy, silenced: true, spread: 0,
      traces: [{ to: [o[0] + d[0] * best.t, o[1] + d[1] * best.t, o[2] + d[2] * best.t], hit: "player", victim: -1, zombie: best.z.id, part: best.part, damage: Math.round(dealt), backstab: false }] });
    return true;
  }

  // apply damage; returns damage dealt (clamped to remaining hp)
  function damageZombie(sim, z, amount, by, weapon, part, info) {
    var st = sim.state;
    if (z.st === "dead" || amount <= 0) return 0;
    var dealt = Math.min(z.hp, amount);
    z.hp -= amount;
    if (by) { var ps = st.zm.pl[by.id]; if (ps) ps.dmg += dealt; by.stats.damage += dealt; }
    sim._fo.emit("zombie:damage", { id: z.id, type: z.type, amount: Math.round(dealt), hp: Math.max(0, Math.round(z.hp)), part: part,
      headshot: part === "head", by: by ? by.id : null, weapon: weapon, pos: z.pos.slice() });
    if (z.st === "stun" || z.st === "walk") z.ht = st.time; // hit flinch for the renderer
    if (z.hp <= 0) kill(sim, z, by, weapon, part, info || {});
    return dealt;
  }

  function addMoney(sim, p, amount, reason, extra) {
    var eco = sim.data.economy, ps = sim.state.zm.pl[p.id];
    amount = Math.round(amount);
    if (amount <= 0) return;
    p.money = Math.max(0, Math.min(eco.maxMoney, p.money + amount));
    if (ps) ps.earned += amount;
    var e = { playerId: p.id, amount: amount, reason: reason, money: p.money };
    if (extra) for (var k in extra) e[k] = extra[k];
    sim._fo.emit("eco:reward", e);
  }

  function kill(sim, z, by, weapon, part, info) {
    info = info || {};
    var st = sim.state, zm = st.zm, c = Z.zombies.tcfg(z.type);
    z.st = "dead"; z.t = st.time; z.hp = 0;
    zm.alive--; zm.kills++;
    var hs = part === "head";
    if (by) {
      var ps = zm.pl[by.id];
      if (ps) { ps.kills++; if (hs) ps.hs++; if (weapon === "knife") ps.knife++; ps.byType[z.type] = (ps.byType[z.type] || 0) + 1; ps.byWeapon[weapon] = (ps.byWeapon[weapon] || 0) + 1; }
      by.stats.kills++; if (hs) by.stats.headshots++;
      var r = Z.cfg.rewards.kill[z.type] || 30;
      if (weapon === "knife") r *= Z.cfg.rewards.knifeKillMultiplier;
      if (zm.rewardMul && zm.rewardMul !== 1) r = Math.round(r * zm.rewardMul);
      if (hs && hasPerk(st, by.id, "bounty")) r += 20;
      addMoney(sim, by, r, "zkill", { zombie: z.id, type: z.type, weapon: weapon, headshot: hs });
      if (weapon === "knife" && hasPerk(st, by.id, "vamp") && by.alive) by.hp = Math.min(100, by.hp + 20);
    }
    sim._fo.emit("zombie:death", { id: z.id, type: z.type, by: by ? by.id : null, weapon: weapon, headshot: hs, pos: z.pos.slice(), blast: !!info.blast });
    if (z.type === "exploder" && !info.noBlast) Z.zombies.explode(sim, z, c.deathBlast, "death");
    // ammo drop
    var ad = Z.cfg.rewards.ammoDrop;
    if (z.type !== "boss" && lib.rnd(zm.rng) < ad.chance * (zm.dropMul || 1)) {
      var pk = { id: zm.nextId++, kind: "ammo", pos: [lib.r3(z.pos[0]), lib.r3(z.pos[1]), lib.r3(z.pos[2])], until: st.time + ad.life };
      zm.pickups.push(pk);
      sim._fo.emit("zombie:pickupSpawn", { id: pk.id, kind: pk.kind, pos: pk.pos.slice() });
    }
    onRemoved(sim, z);
  }
  function onRemoved() { /* hook point for stats; nothing yet */ }

  // ammo pickups: walk over -> half a magazine for the held gun (primary first)
  function updatePickups(sim) {
    var st = sim.state, zm = st.zm, ad = Z.cfg.rewards.ammoDrop;
    for (var i = zm.pickups.length - 1; i >= 0; i--) {
      var pk = zm.pickups[i], taken = null;
      if (st.time > pk.until) { zm.pickups.splice(i, 1); sim._fo.emit("zombie:pickupRemove", { id: pk.id }); continue; }
      for (var k = 0; k < st.players.length && !taken; k++) {
        var p = st.players[k];
        if (!p.alive) continue;
        if (Math.hypot(p.pos[0] - pk.pos[0], p.pos[2] - pk.pos[2]) < 1.0 && Math.abs(p.pos[1] - pk.pos[1]) < 1.5) {
          var w = p.inv.primary || p.inv.secondary, def = sim.data.weapons[w], am = p.ammo[w], wc = Z.cfg.weapons[w];
          if (!def || !am || !wc) continue;
          if (am.reserve >= wc.reserveMax) {
            w = p.inv.secondary; def = sim.data.weapons[w]; am = p.ammo[w]; wc = Z.cfg.weapons[w];
            if (!def || !am || !wc || am.reserve >= wc.reserveMax) continue;
          }
          var add = Math.max(1, Math.round(wc.magazineRounds * ad.magFraction));
          am.reserve = Math.min(wc.reserveMax, am.reserve + add);
          taken = p;
          sim._fo.emit("zombie:pickup", { id: pk.id, playerId: p.id, weapon: w, rounds: add, reserve: am.reserve });
        }
      }
      if (taken) { zm.pickups.splice(i, 1); sim._fo.emit("zombie:pickupRemove", { id: pk.id }); }
    }
  }

  Z.combat = { trace: trace, melee: melee, damageZombie: damageZombie, kill: kill, addMoney: addMoney, onRemoved: onRemoved,
    updatePickups: updatePickups, hasPerk: hasPerk, normalMaxHp: normalMaxHp, bulletDamage: bulletDamage, partMul: partMul };
})(typeof globalThis !== "undefined" ? (globalThis._foZ = globalThis._foZ || {}) : {});
