/*
 * src/zombie/combat.js - hit detection and damage against zombies.
 *
 * trace(): hitscan hook (patch P15), called per ray segment of every shot.
 * melee(): knife hook (patch P16).
 * damageZombie() / kill rewards / ammo drops.
 *
 * Damage = weapon damage x range falloff (CS rangeMod per 500 u) x wall-penetration
 * multiplier x part multiplier (zombie head table) x zombie type body multiplier.
 * AWP (config awpPenetration): one bullet goes through up to `bodyTargets` bodies
 * (an armoured body counts as `armoredThickness`) and any number of heads, `maxTargets`
 * zombies in all; every one takes a kill-sized share of this wave's normal-zombie HP,
 * armoured zombies and bosses several times that. A boss stops the bullet.
 *
 * Hit reaction (config hitReact): a bullet / knife hit pushes the zombie along the
 * horizontal shot direction (only onto walkable cells, never through walls) and
 * slows it for a moment (z.sg = stagger end time). Bosses take neither, armoured
 * zombies 40 % of the push and half the stagger.
 * Multi-kills: kills of one shot or one blast are counted in a kill group kept in
 * sim._zr (not state); `zombie:multikill` is emitted when the group closes.
 */
(function (Z) {
  "use strict";
  var lib = Z.lib, RANGE_STEP = 9.525;
  var shot = { key: -1, slot: 0, n: 0, hits: null };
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
      shot.key = key; shot.slot = 0; shot.n = 0;
      shapeShot(sim, p, def, wid, d);
      openShot(sim, p, wid);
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
    var awp = wid === "awp", pen = Z.cfg.awpPenetration, wpen = !awp && Z.cfg.weaponPenetration && Z.cfg.weaponPenetration[wid], pred = sim._fo.pred();
    if (rs === 0) shot.mul = 1;
    for (var k = 0; k < hits.length; k++) {
      var hh = hits[k], zz = hh.z, dist = travelled + hh.t, dmg;
      var to = [o[0] + d[0] * hh.t, o[1] + d[1] * hh.t, o[2] + d[2] * hh.t];
      var pierced = shot.n > 0;
      if (awp) {
        // AWP: the bullet goes through bodies and heads. A body costs one of `bodyTargets`
        // (an armoured one costs `armoredThickness`); a head costs nothing, so a line taken
        // at head height reaches `maxTargets`. Damage is a share of this wave's normal-zombie
        // HP, so the rule holds on every wave; armoured zombies and bosses take several times that.
        var extra = hasPerk(st, p.id, "awp") ? 1 : 0, head = hh.part === "head";
        if (shot.n >= pen.maxTargets + extra) return true;
        if (!head && shot.slot >= pen.bodyTargets + extra) return true;
        dmg = (head ? pen.headFrac : pen.bodyFrac) * normalMaxHp(st) * wallMul;
        if (zz.type === "boss") dmg *= pen.bossMul * (head ? (Z.zombies.tcfg(zz.type).headMul || 1) : 1);
        else if (zz.type === "armored") dmg *= pen.armoredMul * (head || pen.armoredIgnoresArmor ? 1 : Z.zombies.tcfg(zz.type).bodyMul);
        else if (!head) dmg *= Z.zombies.tcfg(zz.type).bodyMul;
        shot.n++;
        if (!head) shot.slot += zz.type === "armored" ? pen.armoredThickness : 1;
      } else {
        if (wpen && (shot.n >= wpen.maxTargets || shot.slot >= wpen.maxTargets)) return true;
        dmg = bulletDamage(st, p, def, wid, hh.part, zz, dist, wallMul) * (shot.mul || 1);
        shot.n++;
        if (wpen) {
          shot.slot += zz.type === "armored" ? (wpen.armoredCost || 2) : 1;
          shot.mul = (shot.mul || 1) * (hh.part === "head" ? (wpen.headFalloff || 0.75) : (wpen.bodyFalloff || 0.6));
        }
      }
      var dealt = pred ? 0 : damageZombie(sim, zz, dmg, p, wid, hh.part, { dist: dist, dir: d, hitPos: to, push: pushFor(wid, hh.part) });
      traces.push({ to: to, hit: "player", victim: -1, zombie: zz.id, part: hh.part, damage: Math.round(dealt), penetrated: pierced, distance: +dist.toFixed(2) });
      if (!pred) p.stats.hits++;
      if (!awp) {
        if (!wpen) return true;
        if (zz.type === "boss" && wpen.bossStops) return true;
        if (shot.n >= wpen.maxTargets || shot.slot >= wpen.maxTargets) return true;
        continue;
      }
      if (zz.type === "boss" && pen.bossStops) return true;
      if (shot.n >= pen.maxTargets + (hasPerk(st, p.id, "awp") ? 1 : 0)) return true;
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
          var vol = Z.zombies.volumes(z), rx = o[0] + d[0] * t - vol.hx, ry = o[1] + d[1] * t - vol.hy, rz = o[2] + d[2] * t - vol.hz;
          var part = Math.hypot(rx, ry, rz) <= vol.hr + 0.12 ? "head" : "body";
          if (!best || t < best.t) best = { z: z, t: t, part: part };
        }
      }
    }
    if (!best) return false;
    var fs = p.fs, heavy = V === mc.heavy;
    var first = !heavy && V.first != null && st.time - fs.lastShotAt > 0.8;
    var dmg = (heavy ? V.damage : first ? V.first : V.damage) * (1 + 0.06 * Math.max(0, st.zm.wave - 1));
    if (best.part === "head") dmg = Z.cfg.knifeHeadshotInstantKill ? Math.max(dmg, best.z.hp + 1) : dmg * 1.5;
    var pred = sim._fo.pred();
    flushShot(sim);
    var hp0 = [o[0] + d[0] * best.t, o[1] + d[1] * best.t, o[2] + d[2] * best.t];
    var dealt = pred ? 0 : damageZombie(sim, best.z, dmg, p, "knife", best.part, { dist: best.t, dir: d, hitPos: hp0, push: pushFor("knife", best.part) });
    fs.lastShotAt = st.time; fs.nextFireAt = st.time + V.rate;
    sim._fo.emit("weapon:fire", { playerId: p.id, weapon: "knife", origin: o.slice(), dir: d.slice(), shotIndex: 0, kick: [0, 0], recoil: [0, 0],
      scoped: false, zoom: 0, ads: 0, sight: null, melee: true, heavy: heavy, silenced: true, spread: 0,
      traces: [{ to: [o[0] + d[0] * best.t, o[1] + d[1] * best.t, o[2] + d[2] * best.t], hit: "player", victim: -1, zombie: best.z.id, part: best.part, damage: Math.round(dealt), backstab: false }] });
    return true;
  }

  function HR() { return Z.cfg.hitReact; }
  function r3(v) { return Math.round(v * 1000) / 1000; }
  function chest(z) { return [r3(z.pos[0]), r3(z.pos[1] + Z.zombies.tcfg(z.type).height * 0.72), r3(z.pos[2])]; }
  // base push distance of a hit (before the zombie type factor)
  function pushFor(wid, part) {
    var hr = HR(), b = hr && hr.push[wid] || 0;
    return part === "head" ? b * hr.headPushMul : b;
  }
  function typePush(z) { var m = HR().typePushMul[z.type]; return m == null ? 1 : m; }
  // unit direction of a hit: the shot direction, or from the blast source to the zombie
  function hitDir(z, info) {
    if (info.dir) { var l = Math.hypot(info.dir[0], info.dir[1], info.dir[2]) || 1; return [r3(info.dir[0] / l), r3(info.dir[1] / l), r3(info.dir[2] / l)]; }
    if (info.src) {
      var c = chest(z), dx = c[0] - info.src[0], dy = c[1] - info.src[1], dz = c[2] - info.src[2], d = Math.hypot(dx, dy, dz);
      if (d > 1e-3) return [r3(dx / d), r3(dy / d), r3(dz / d)];
    }
    return [0, 1, 0];
  }

  // push z up to `dist` m along the horizontal of dir; walkable cells only, stops short of
  // walls, ledges and the decoupled end of the train. Returns the distance moved.
  function knock(sim, z, dir, dist) {
    var hx = dir[0], hz = dir[2], hl = Math.hypot(hx, hz);
    if (dist <= 0 || hl < 1e-4) return 0;
    if (z.st !== "walk" && z.st !== "atk" && z.st !== "stun" && z.st !== "fuse") return 0;
    hx /= hl; hz /= hl;
    var g = sim._zr.g, cut = sim._zr.cutX, stepL = HR().pushStep || 0.1, moved = 0, x = z.pos[0], y = z.pos[1], zz = z.pos[2];
    while (moved < dist - 1e-6) {
      var s = Math.min(stepL, dist - moved), nx = x + hx * s, nz = zz + hz * s;
      var n = Z.nav.walkable(g, nx, y, nz);
      if (n < 0 || (cut != null && nx < cut)) break;
      x = nx; zz = nz; y = g.hy[n]; moved += s;
    }
    if (moved < 1e-3) return 0;
    if (!sim.world.lineClear([z.pos[0], z.pos[1] + 0.4, z.pos[2]], [x, y + 0.4, zz], { solidOnly: true })) return 0;
    z.pos[0] = x; z.pos[1] = y; z.pos[2] = zz;
    return r3(moved);
  }
  function stagger(sim, z) {
    var sc = HR().stagger, m = sc.typeTimeMul[z.type], t = sc.time * (m == null ? 1 : m);
    if (t <= 0 || z.st === "fuse") return;
    z.sg = Math.max(z.sg || 0, sim.state.time + t); // refreshed, never stacked
  }
  // speed factor of a staggered zombie (used by zombies.js movement)
  function staggerMul(z, time) { return z.sg && time < z.sg ? HR().stagger.speedMul : 1; }

  // kill groups (multi-kills): one per shot (kind "pierce") and per blast (kind "blast")
  function openShot(sim, p, wid) {
    if (!sim._zr) return;
    flushShot(sim);
    sim._zr.mk = { tick: sim.state.tick, by: p.id, weapon: wid, kind: "pierce", n: 0 };
  }
  function flushShot(sim) {
    var g = sim._zr && sim._zr.mk;
    if (!g) return;
    sim._zr.mk = null;
    if (g.n >= 2) sim._fo.emit("zombie:multikill", { by: g.by, count: g.n, weapon: g.weapon, kind: g.kind });
  }
  // nested blasts (exploder chains) count into the outermost blast
  function openBlast(sim, by, weapon) {
    var R = sim._zr, prev = R.bk || null;
    if (prev) return null;
    R.bk = { by: by, weapon: weapon, kind: "blast", n: 0 };
    return R.bk;
  }
  function closeBlast(sim, g) {
    if (!g) return;
    sim._zr.bk = null;
    if (g.n >= 2) sim._fo.emit("zombie:multikill", { by: g.by, count: g.n, weapon: g.weapon, kind: g.kind });
  }
  function countKill(sim, info) {
    var R = sim._zr;
    if (info.blast && R.bk) R.bk.n++;
    else if (!info.blast && !info.burn && R.mk && R.mk.tick === sim.state.tick) R.mk.n++;
  }

  // apply damage; returns damage dealt (clamped to remaining hp)
  // info: { dist, dir, hitPos, push (base push m), src (blast source), blast, burn }
  function damageZombie(sim, z, amount, by, weapon, part, info) {
    var st = sim.state;
    if (z.st === "dead" || amount <= 0) return 0;
    info = info || {};
    var hp0 = z.hp, dealt = Math.min(z.hp, amount), killed = z.hp - amount <= 0;
    z.hp -= amount;
    if (by) { var ps = st.zm.pl[by.id]; if (ps) ps.dmg += dealt; by.stats.damage += dealt; }
    var dir = hitDir(z, info), hitPos = info.hitPos ? [r3(info.hitPos[0]), r3(info.hitPos[1]), r3(info.hitPos[2])] : chest(z), force = 0;
    if (!killed && info.push) {
      force = knock(sim, z, dir, info.push * typePush(z));
      stagger(sim, z);
    }
    sim._fo.emit("zombie:damage", { id: z.id, type: z.type, amount: Math.round(dealt), hp: Math.max(0, Math.round(z.hp)), part: part,
      headshot: part === "head", by: by ? by.id : null, weapon: weapon, pos: z.pos.slice(), dir: dir, hitPos: hitPos, force: force, killed: killed });
    if (z.st === "stun" || z.st === "walk") z.ht = st.time; // hit flinch for the renderer
    if (killed) {
      info.dirOut = dir; info.hitPosOut = hitPos; info.overkill = Math.round(amount - hp0);
      kill(sim, z, by, weapon, part, info);
    }
    return dealt;
  }

  // ragdoll push of a kill for the client (not applied to the sim)
  function deathForce(z, weapon, part, info) {
    var hr = HR(), tm = typePush(z);
    if (tm <= 0) return 0;
    if (info.blast || info.burn) return hr.blastDeathForce[weapon] || 0;
    var f = pushFor(weapon, part) * hr.deathForceMul * tm;
    if (weapon === "awp") f = Math.max(f, hr.awpDeathForceMin);
    return r3(f);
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
      addMoney(sim, by, r, "zkill", { zombie: z.id, type: z.type, weapon: weapon, headshot: hs, pos: chest(z) });
      if (weapon === "knife" && hasPerk(st, by.id, "vamp") && by.alive) by.hp = Math.min(100, by.hp + 20);
    }
    countKill(sim, info);
    sim._fo.emit("zombie:death", { id: z.id, type: z.type, by: by ? by.id : null, weapon: weapon, headshot: hs, pos: z.pos.slice(), blast: !!info.blast,
      dir: info.dirOut || hitDir(z, info), hitPos: info.hitPosOut || chest(z), force: deathForce(z, weapon, part, info), part: part || "body", yaw: r3(z.yaw),
      overkill: info.overkill || 0 });
    if (z.type === "exploder" && !info.noBlast) Z.zombies.explode(sim, z, c.deathBlast, "death", by ? by.id : (sim._zr.mk && sim._zr.mk.tick === st.tick ? sim._zr.mk.by : null));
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
    updatePickups: updatePickups, hasPerk: hasPerk, normalMaxHp: normalMaxHp, bulletDamage: bulletDamage, partMul: partMul,
    knock: knock, pushFor: pushFor, staggerMul: staggerMul, flushShot: flushShot, openBlast: openBlast, closeBlast: closeBlast, chest: chest };
})(typeof globalThis !== "undefined" ? (globalThis._foZ = globalThis._foZ || {}) : {});
