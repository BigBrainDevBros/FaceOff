/*
 * src/meta/acwatch.js - anti-cheat detectors. Pure logic: no DOM, no network, no game
 * objects. Everything here is fed plain numbers by src/meta/anticheat.js, so it runs
 * the same in the browser and in tools/anticheat-meta-test.js.
 *
 * Three detectors:
 *
 *   Aim(opts)     watches ONE player's aim (the other human of an online match) from
 *                 what this client can see of them: view angles and positions per tick,
 *                 shots and hits. It counts what a person cannot do and an aim program
 *                 does all the time:
 *                   lock     the crosshair stays within an eighth of a degree of the head
 *                            centre of a target moving sideways, for half a second
 *                   snap     a turn of 12 degrees or more that ends dead on the head
 *                            centre within three ticks and is followed by a shot
 *                   react    a hit less than 120 ms after the target came into view,
 *                            with the crosshair somewhere else at that moment
 *                   preaim   the crosshair is already on the head at the moment the
 *                            target comes into view, although the watcher had moved
 *                            and made no noise (the mark of seeing through walls)
 *                 It never judges from one event: verdict() needs repeated ones.
 *
 *   HostAudit(data)  what a guest can check about the host's simulation without
 *                 trusting it: health / armour / money above the rules' limits, health
 *                 that comes back, a player who should be dead, movement faster than
 *                 the game allows, more shots per second or per magazine than the
 *                 weapon has, damage above what the weapon can do, health lost with no
 *                 damage reported.
 *
 *   Input()       the local player's own input: view angles that changed without the
 *                 mouse moving (a script wrote them), input events that did not come
 *                 from a device, keys held that nothing pressed.
 *
 * Angles are radians, positions metres, a tick is 1/60 s unless opts.tickRate says else.
 */
(function (root) {
  "use strict";
  var M = root._foM || (root._foM = {});
  var DEG = Math.PI / 180;
  var HEAD = { stand: [1.68, 0.16], crouch: [1.2, 0.15] }, EYE = { stand: 1.62, crouch: 1.17 };

  function wrap(a) { a = (a + Math.PI) % (2 * Math.PI); if (a < 0) a += 2 * Math.PI; return a - Math.PI; }
  function aimDir(yaw, pitch, out) { var c = Math.cos(pitch); out[0] = -Math.sin(yaw) * c; out[1] = Math.sin(pitch); out[2] = -Math.cos(yaw) * c; return out; }
  function eyeOf(p, out) { out[0] = p.pos[0]; out[1] = p.pos[1] + (p.crouched ? EYE.crouch : EYE.stand); out[2] = p.pos[2]; return out; }
  function headOf(p, out) { out[0] = p.pos[0]; out[1] = p.pos[1] + (p.crouched ? HEAD.crouch[0] : HEAD.stand[0]); out[2] = p.pos[2]; return out; }
  // angle between the aim and the direction from `eye` to `pt`, and the distance
  function offAim(eye, dir, pt) {
    var x = pt[0] - eye[0], y = pt[1] - eye[1], z = pt[2] - eye[2], d = Math.sqrt(x * x + y * y + z * z) || 1e-6;
    var dot = (dir[0] * x + dir[1] * y + dir[2] * z) / d;
    return { ang: Math.acos(Math.max(-1, Math.min(1, dot))), dist: d };
  }
  // yaw / pitch that look from `eye` at `pt`
  function lookAt(eye, pt) {
    var x = pt[0] - eye[0], y = pt[1] - eye[1], z = pt[2] - eye[2];
    return { yaw: Math.atan2(-x, -z), pitch: Math.atan2(y, Math.sqrt(x * x + z * z) || 1e-6) };
  }

  // ---- Aim -------------------------------------------------------------------------
  var AIM = {
    lockErr: 0.12 * DEG,     // crosshair this close to the head centre ...
    lockHeadFrac: 0.25,      // ... and within this fraction of the head's apparent radius
    lockMove: 0.15 * DEG,    // ... while the target moves at least this much per tick across the view (9 degrees a second)
    lockTicks: 30,           // ... for this long (half a second) = one lock. A person's hand wobbles more than that.
    snapTurn: 12 * DEG,      // a turn of at least this ...
    snapTicks: 3,            // ... done within this many ticks ...
    snapErr: 0.4,            // ... ending within this fraction of the head radius (and under 0.5 degrees) ...
    snapFire: 5,             // ... with a shot within this many ticks
    reactMs: 120,            // a hit sooner than this after the target appeared ...
    reactOff: 6 * DEG,       // ... when the crosshair was at least this far away at that moment
    preaimErr: 1.0 * DEG,    // on the head (or within its radius) at the moment of appearing
    preaimHidden: 90,        // after at least this many ticks out of sight
    preaimMoved: 4           // while the watcher had moved at least this far, silently
  };

  function Aim(opts) {
    opts = opts || {};
    var tickMs = 1000 / (opts.tickRate || 60);
    var S = {
      n: 0, last: null, hist: [],                      // recent samples of the suspect: {tick, yaw, pitch}
      lockRun: 0, locks: 0, lockTicks: 0, moveTicks: 0, // ticks a moving target was in view
      turns: 0, snaps: 0, pendingSnap: null,
      shots: 0, hits: 0, heads: 0, farHits: 0,
      vis: {},                                          // per target: {seen, since, hiddenFor, offAtSeen, tick, hitDone}
      reacts: 0, fastReacts: 0,
      reveals: 0, preaims: 0,
      spin: 0, spinDir: 0, spinT: 0, spins: 0,           // turning one way without stopping
      onT: 0, offT: 99, lastShot: -99, trigShots: 0, trigs: 0, // when the crosshair came onto a body, and first shots after it
      events: []
    };
    var e1 = [0, 0, 0], e2 = [0, 0, 0], e3 = [0, 0, 0], e4 = [0, 0, 0], d1 = [0, 0, 0];
    function note(kind, tick, extra) { if (S.events.length < 40) S.events.push(Object.assign({ kind: kind, tick: tick }, extra || {})); }

    // one observation. suspect = {pos, crouched, yaw, pitch, alive}; targets = [{id, pos, crouched, alive, visible,
    // moved (metres the target moved unseen and unheard since it was last in view; preaim only)}]
    function sample(tick, suspect, targets) {
      if (!suspect || !suspect.alive) { S.last = null; S.lockRun = 0; S.hist.length = 0; S.pendingSnap = null; return; }
      var dt = S.last ? Math.max(1, tick - S.last.tick) : 1;
      if (S.last && dt > 12) { S.last = null; S.lockRun = 0; S.hist.length = 0; }   // a gap: do not join the two ends
      S.n++;
      var eye = eyeOf(suspect, e1), dir = aimDir(suspect.yaw, suspect.pitch, d1);
      // the view was set between two ticks, from where the suspect stood before this tick's movement or after
      // it: measure from both and keep the smaller angle
      var eyeB = null;
      if (suspect.prevPos) { eyeB = e3; e3[0] = suspect.prevPos[0]; e3[1] = suspect.prevPos[1] + (eye[1] - suspect.pos[1]); e3[2] = suspect.prevPos[2]; }
      var best = null, i, t, info, infoB;
      for (i = 0; i < targets.length; i++) {
        t = targets[i];
        var v = S.vis[t.id] || (S.vis[t.id] = { seen: false, hiddenFor: 999, tick: tick });
        var step = Math.max(1, tick - v.tick); v.tick = tick;
        if (!t.alive) { v.seen = false; v.hiddenFor = 0; v.prev = null; v.q = null; continue; }
        info = offAim(eye, dir, headOf(t, e2));
        if (eyeB) { infoB = offAim(eyeB, dir, e2); if (infoB.ang < info.ang) info = infoB; }
        if (t.prevPos) {                               // ... and at where the target stood one tick earlier
          e4[0] = t.prevPos[0]; e4[1] = t.prevPos[1] + (e2[1] - t.pos[1]); e4[2] = t.prevPos[2];
          infoB = offAim(eye, dir, e4); if (infoB.ang < info.ang) info = infoB;
          if (eyeB) { infoB = offAim(eyeB, dir, e4); if (infoB.ang < info.ang) info = infoB; }
        }
        var headRad = Math.atan((t.crouched ? HEAD.crouch[1] : HEAD.stand[1]) / info.dist);
        // how fast the target crosses the suspect's view (radians per tick), measured over the last 6 ticks:
        // single samples repeat when two commands arrive with the same view tick
        var want = lookAt(eye, e2), cross = 0, q = v.q || (v.q = []);
        want.tick = tick; q.push(want);
        while (q.length > 2 && tick - q[1].tick >= 6) q.shift();
        if (q.length > 1 && tick > q[0].tick) cross = Math.hypot(wrap(want.yaw - q[0].yaw) * Math.cos(want.pitch), want.pitch - q[0].pitch) / (tick - q[0].tick);
        v.prev = want;
        if (t.visible) {
          if (!v.seen) {                                 // came into view just now
            v.seen = true; v.since = tick; v.offAtSeen = info.ang; v.hitDone = false;
            if (v.hiddenFor >= AIM.preaimHidden && (t.moved || 0) >= AIM.preaimMoved && info.dist > 5) {
              S.reveals++;
              if (info.ang <= Math.max(AIM.preaimErr, headRad)) { S.preaims++; note("preaim", tick, { off: +(info.ang / DEG).toFixed(2), dist: +info.dist.toFixed(1) }); }
            }
          }
          v.hiddenFor = 0;
          if (!best || info.ang < best.ang) best = { ang: info.ang, dist: info.dist, headRad: headRad, cross: cross, id: t.id };
        } else { v.seen = false; v.hiddenFor += step; }
      }
      // lock: on the head centre of a visible target, tick after tick, while it moves across the view. The run
      // only grows on ticks the target moves (a still crosshair on a still head proves nothing) and ends the
      // moment the crosshair leaves the centre; people strafe left-right, so a pause in the movement does not end it.
      if (best && best.dist > 4) {
        var moving = best.cross >= AIM.lockMove;
        if (moving) S.moveTicks += dt;
        if (best.ang <= Math.min(AIM.lockErr, best.headRad * AIM.lockHeadFrac)) {
          if (moving) { S.lockRun += dt; S.lockTicks += dt; }
          if (S.lockRun >= AIM.lockTicks) { S.locks++; S.lockRun = 0; note("lock", tick, { dist: +best.dist.toFixed(1) }); }
        } else S.lockRun = 0;
      } else S.lockRun = 0;
      // snap: how far the view turned over the last few ticks, and where it ended
      S.hist.push({ tick: tick, yaw: suspect.yaw, pitch: suspect.pitch });
      while (S.hist.length && tick - S.hist[0].tick > AIM.snapTicks + 2) S.hist.shift();
      if (best && best.dist > 5 && S.hist.length > 1) {
        var turn = 0, was = S.hist[0], k;
        for (k = 0; k < S.hist.length - 1; k++) if (tick - S.hist[k].tick <= AIM.snapTicks) { was = S.hist[k]; break; }
        turn = Math.hypot(wrap(suspect.yaw - was.yaw) * Math.cos(suspect.pitch), suspect.pitch - was.pitch);
        if (turn >= AIM.snapTurn && !(S.pendingSnap && tick - S.pendingSnap.tick <= AIM.snapTicks)) {
          var exact = best.ang <= Math.min(0.5 * DEG, best.headRad * AIM.snapErr);
          S.pendingSnap = { tick: tick, exact: exact, turn: turn, dist: best.dist };
        }
      }
      if (S.pendingSnap && tick - S.pendingSnap.tick > AIM.snapFire) S.pendingSnap = null;
      // spin-bot: four full turns the same way inside two seconds. Nobody does that with a mouse in a fight.
      if (S.last && dt <= 6) {
        var dy = wrap(suspect.yaw - S.last.yaw), sg = dy > 0 ? 1 : -1;
        if (Math.abs(dy) < 2 * DEG * dt || sg !== S.spinDir) { S.spin = 0; S.spinT = 0; S.spinDir = sg; }
        else { S.spin += Math.abs(dy); S.spinT += dt; if (S.spinT > 120) { S.spin *= 0.5; S.spinT = 60; } if (S.spin >= 8 * Math.PI) { S.spins++; S.spin = 0; S.spinT = 0; note("spin", tick, {}); } }
      }
      // trigger-bot: how long the crosshair had been on a head when a first shot goes off
      if (best && best.dist > 5 && best.ang <= best.headRad) { if (!S.onT) { S.onT = tick; S.offWas = S.offT; } S.offT = 0; }
      else { S.onT = 0; S.offT += dt; }
      S.last = { tick: tick, yaw: suspect.yaw };
    }
    // the suspect cannot be seen from here at this tick (fog): nothing to measure, but time out of sight counts
    function hidden(tick) {
      for (var id in S.vis) { var v = S.vis[id]; v.hiddenFor += Math.max(1, tick - v.tick); v.tick = tick; v.seen = false; v.prev = null; v.q = null; }
      S.last = null; S.lockRun = 0; S.hist.length = 0; S.pendingSnap = null;
    }
    function fire(tick) {
      S.shots++;
      if (tick - S.lastShot > 30 && S.onT && S.offWas >= 15) { S.trigShots++; if (tick - S.onT <= 2) { S.trigs++; note("trigger", tick, {}); } }
      S.lastShot = tick;
      if (S.pendingSnap && tick - S.pendingSnap.tick <= AIM.snapFire) {
        S.turns++;
        if (S.pendingSnap.exact) { S.snaps++; note("snap", tick, { turn: Math.round(S.pendingSnap.turn / DEG), dist: +S.pendingSnap.dist.toFixed(1) }); }
        S.pendingSnap = null;
      }
    }
    // a hit by the suspect on target `id`
    function hit(tick, id, headshot, dist) {
      S.hits++; if (headshot) S.heads++; if (dist > 10) S.farHits++;
      var v = S.vis[id];
      if (v && v.seen && !v.hitDone) {
        v.hitDone = true;
        if (v.offAtSeen >= AIM.reactOff) {
          S.reacts++;
          var ms = (tick - v.since) * tickMs;
          if (ms < AIM.reactMs) { S.fastReacts++; note("react", tick, { ms: Math.round(ms), off: Math.round(v.offAtSeen / DEG) }); }
        }
      }
    }
    // {score 0..100, level: "clean" | "watch" | "strong", why: [..]}
    function verdict() {
      var why = [], score = 0;
      // locks have to keep coming: at least three, and about one per quarter minute of tracking a moving target
      if (S.locks >= 3 && S.locks / (S.moveTicks / 1000) >= 0.8) { score += Math.min(80, 20 * S.locks); why.push("lock x" + S.locks); }
      else if (S.locks >= 2) { score += 30; why.push("lock x" + S.locks); }
      if (S.moveTicks >= 240 && S.lockTicks / S.moveTicks > 0.45) { score += 30; why.push("on head " + Math.round(100 * S.lockTicks / S.moveTicks) + "% of moving time"); }
      if (S.snaps >= 4 && S.snaps / Math.max(1, S.turns) >= 0.6) { score += Math.min(60, 10 * S.snaps); why.push("snap " + S.snaps + "/" + S.turns); }
      if (S.fastReacts >= 3 && S.fastReacts / Math.max(1, S.reacts) >= 0.5) { score += Math.min(50, 12 * S.fastReacts); why.push("react<120ms x" + S.fastReacts); }
      if (S.reveals >= 6 && S.preaims / S.reveals >= 0.6) { score += Math.min(60, 8 * S.preaims); why.push("pre-aim " + S.preaims + "/" + S.reveals); }
      if (S.spins >= 3) { score += 70; why.push("spinning x" + S.spins); }
      // a hand that swings onto a head fires as it arrives now and then: only near-certainty over many shots counts
      if (S.trigShots >= 15 && S.trigs / S.trigShots >= 0.85) { score += 60; why.push("fires the instant it is on a head " + S.trigs + "/" + S.trigShots); }
      if (S.hits >= 20 && S.heads / S.hits >= 0.85 && S.farHits >= 10) { score += 15; why.push("headshots " + Math.round(100 * S.heads / S.hits) + "%"); }
      score = Math.min(100, score);
      return { score: score, level: score >= 60 ? "strong" : score >= 30 ? "watch" : "clean", why: why };
    }
    return { sample: sample, hidden: hidden, fire: fire, hit: hit, verdict: verdict, state: S };
  }

  // ---- HostAudit ---------------------------------------------------------------------------
  // data = the watcher's own copy of the game data (weapons, economy): the host's is not trusted.
  function HostAudit(data, opts) {
    opts = opts || {};
    var tickRate = opts.tickRate || 60;
    var eco = (data && data.economy) || {}, weapons = (data && data.weapons) || {}, util = (data && data.utility) || {};
    var maxMoney = eco.maxMoney || 16000;
    var A = { found: {}, events: [], players: {}, round: -1 };
    function hit(kind, tick, extra) {
      A.found[kind] = (A.found[kind] || 0) + 1;
      if (A.events.length < 40) A.events.push(Object.assign({ kind: kind, tick: tick }, extra || {}));
    }
    function rec(id) { return A.players[id] || (A.players[id] = { hp: null, pos: null, tick: -1, fast: 0, slow: 0, dmgIn: 0, lost: 0, shots: {}, fireTicks: [], ghost: 0, hidden: false, alive: false }); }
    function wdef(id) { return weapons[id] || null; }
    function maxDamage(w) {
      if (w === "he") return ((util.he && (util.he.damage || util.he.maxDamage)) || 100) * 1.05;
      var d = wdef(w); if (!d) return 400;
      if (d.melee) return 200;                              // a heavy backstab is 180
      var mul = Math.max(1, d.headMul || d.headshotMul || 4);
      return (d.damage || 100) * mul * 1.05 + 1;
    }
    // one snapshot. players = [{id, hp, armor, money, alive, pos, hid}], hostId = the player the host controls,
    // meId = the watcher. match = {round, phase}
    function snapshot(tick, players, match, hostId) {
      var newRound = match && match.round !== A.round;
      if (newRound) A.round = match.round;
      var combat = !match || match.phase === "combat";
      for (var i = 0; i < players.length; i++) {
        var p = players[i]; if (!p) continue;
        var r = rec(p.id);
        if (p.hp > 100 || p.armor > 100) hit("limits", tick, { id: p.id, hp: p.hp, armor: p.armor });
        if (p.money > maxMoney) hit("money", tick, { id: p.id, money: p.money });
        if (newRound || !p.alive || !r.alive) { r.dmgIn = 0; r.lost = 0; r.hp = p.alive ? p.hp : null; r.pos = null; r.fast = 0; r.shots = {}; r.fireTicks.length = 0; r.alive = !!p.alive; r.spawnTick = tick; if (!p.alive) continue; }
        r.alive = true;
        if (r.hp != null && combat) {
          if (p.hp > r.hp + 0.5) hit("heal", tick, { id: p.id, from: r.hp, to: p.hp });
          else if (p.hp < r.hp) r.lost += r.hp - p.hp;
          // reported damage says this player is dead, yet they walk on
          if (r.dmgIn >= 100 + 1 && p.hp > 0 && tick - (r.lastDmgTick || 0) > tickRate) { hit("undead", tick, { id: p.id, taken: Math.round(r.dmgIn), hp: p.hp }); r.dmgIn = 0; }
          // health went down with no damage reported (checked a second later: events travel separately)
          if (r.lost - r.dmgIn > 8) { if (!r.ghostAt) r.ghostAt = tick; else if (tick - r.ghostAt > tickRate * 1.5) { hit("ghost_damage", tick, { id: p.id, lost: Math.round(r.lost), reported: Math.round(r.dmgIn) }); r.lost = r.dmgIn; r.ghostAt = 0; } }
          else r.ghostAt = 0;
        }
        r.hp = p.hp;
        // speed, only for the host's own player and only between two snapshots that both showed them
        if (p.id === hostId) {
          if (p.hid || !combat) { r.pos = null; }
          else {
            if (r.pos && tick > r.tick && tick - r.tick <= 6 && tick - (r.spawnTick || 0) > 30) {
              var dx = p.pos[0] - r.pos[0], dz = p.pos[2] - r.pos[2], dy = p.pos[1] - r.pos[1], dts = (tick - r.tick) / tickRate;
              var sp = Math.hypot(dx, dz) / dts;
              if (Math.hypot(dx, dz) > 6) hit("teleport", tick, { m: +Math.hypot(dx, dz).toFixed(1) });
              else if (sp > (opts.maxSpeed || 7)) { r.fast++; r.slow = 0; if (r.fast === 20) hit("speed", tick, { mps: +sp.toFixed(1) }); }
              else if (++r.slow > 10) r.fast = 0;
              if (dy > 0 && dy / dts > 9) { r.rise = (r.rise || 0) + 1; if (r.rise === 30) hit("fly", tick, {}); } else r.rise = 0;
            }
            r.pos = [p.pos[0], p.pos[1], p.pos[2]]; r.tick = tick;
          }
        }
      }
    }
    function event(tick, type, e) {
      if (!e) return;
      var r;
      if (type === "player:damage") {
        r = rec(e.victim);
        r.dmgIn += e.amount || 0; r.lastDmgTick = tick;
        if (e.attacker != null && e.weapon && (e.amount || 0) > maxDamage(e.weapon)) hit("damage", tick, { weapon: e.weapon, amount: Math.round(e.amount) });
      } else if (type === "weapon:fire" && !e.melee) {
        r = rec(e.playerId);
        var d = wdef(e.weapon); if (!d) return;
        // rate: shots inside one second against what the weapon's rpm allows
        r.fireTicks.push(tick);
        while (r.fireTicks.length && tick - r.fireTicks[0] >= tickRate) r.fireTicks.shift();
        var rpm = d.rpm || 600;
        if (r.fireTicks.length > Math.ceil(rpm / 60 * 1.25) + 2) { hit("rapid_fire", tick, { weapon: e.weapon, perSec: r.fireTicks.length }); r.fireTicks.length = 0; }
        // magazine: shots since the last reload or switch against its size
        var n = (r.shots[e.weapon] = (r.shots[e.weapon] || 0) + 1), mag = d.mag || d.magazine || 30;
        if (n > mag + 2) { hit("ammo", tick, { weapon: e.weapon, shots: n, mag: mag }); r.shots[e.weapon] = 0; }
      } else if (type === "weapon:reloadEnd" || type === "ac:weapon:reloadEnd" || type === "player:pickup" || type === "player:spawn" || type === "eco:buy") {
        r = rec(e.playerId); r.shots = {};
      } else if (type === "player:death") {
        r = rec(e.victim); r.alive = false; r.dmgIn = 0; r.lost = 0; r.hp = null;
      }
    }
    // the worst finding: {score, why}
    function verdict() {
      var f = A.found, why = [], score = 0;
      function add(kind, need, pts) { if ((f[kind] || 0) >= need) { score += pts; why.push(kind + " x" + f[kind]); } }
      add("limits", 1, 90); add("money", 1, 90); add("heal", 2, 80); add("undead", 1, 90); add("damage", 2, 90);
      add("teleport", 2, 70); add("speed", 1, 70); add("fly", 1, 70); add("rapid_fire", 2, 80); add("ammo", 2, 80); add("ghost_damage", 2, 70);
      score = Math.min(100, score);
      return { score: score, level: score >= 60 ? "strong" : score >= 30 ? "watch" : "clean", why: why };
    }
    return { snapshot: snapshot, event: event, verdict: verdict, state: A };
  }

  // ---- Move ---------------------------------------------------------------------------------
  // Does this player move the way the game lets a player move? Works on positions alone, with the
  // watcher's own copy of the map, so it does not matter how the other side cheats. Three tests:
  //   fly     off the ground, the height has to stay under the curve of the highest possible jump
  //           from the last place that carried the player (hovering, slow rising and gliding all
  //           leave that curve within a second). Ground is asked of the same collision routine the
  //           game itself uses. Touching a wall, or another player close by, suspends the test.
  //   noclip  the middle of the body went through something solid between two samples.
  //   speed   more than the ground speed cap for two seconds on end (short bursts: HostAudit).
  // world = sim.world, mv = data.match.movement
  function Move(world, mv, opts) {
    opts = opts || {};
    var rate = opts.tickRate || 60, u = (mv && mv.unit) || 0.01905;
    var g = (mv && mv.gravityU || 800) * u, v0 = Math.sqrt(2 * g * (mv && mv.jumpHeightU || 55) * u), lift = (mv && mv.crouchJumpBonusU || 9) * u;
    var R = (mv && mv.radius) || 0.35, HT = (mv && mv.crouchHeight) || 1.25, NY = (mv && mv.walkableNormalY) || 0.7, cap = (mv && mv.maxSpeedU || 250) * u * 1.2;
    var S = { base: null, prev: null, over: 0, worst: 0, dist: [], found: {}, events: [], air: 0 };
    var q = [0, 0, 0], a = [0, 0, 0], b = [0, 0, 0], o = { grounded: false, ceiling: false, wall: false };
    function hit(kind, tick, extra) { S.found[kind] = (S.found[kind] || 0) + 1; if (S.events.length < 20) S.events.push(Object.assign({ kind: kind, tick: tick }, extra || {})); }
    function reset() { S.base = null; S.prev = null; S.over = 0; S.dist.length = 0; }
    // 2 = stands on something, 1 = touches something (cannot tell), 0 = free in the air
    // `depth`: a landing lasts one tick when the player jumps again at once, and that tick may be the one
    // that got lost; so after a gap, ground that could have been touched inside the gap counts as touched
    function contact(pos, depth) {
      for (var y = 0.03; ; y = Math.min(y + 0.1, depth)) {
        q[0] = pos[0]; q[1] = pos[1] - y; q[2] = pos[2];
        o.grounded = o.ceiling = o.wall = false;
        world.resolveCapsule(q, R, HT, NY, o, true);
        if (o.grounded) return 2;
        if (y >= depth) break;
      }
      return o.wall || o.ceiling || Math.abs(q[0] - pos[0]) + Math.abs(q[2] - pos[2]) > 0.002 ? 1 : 0;
    }
    function solidBetween(p1, p2) {
      a[0] = p1[0]; a[1] = p1[1] + 0.75; a[2] = p1[2]; b[0] = p2[0]; b[1] = p2[1] + 0.75; b[2] = p2[2];
      return !world.lineClear(a, b, { solidOnly: true });
    }
    // near = another living player stands within reach (one may stand on the other)
    function sample(tick, pos, near) {
      var p = S.prev, gap = p ? tick - p.tick : 0;
      if (p && (gap <= 0 || gap > 6)) { if (gap <= 0) return; reset(); p = null; }
      var c = contact(pos, 0.13 + Math.max(1, gap) * 6.5 / rate);
      if (p) {
        var d = Math.hypot(pos[0] - p.pos[0], pos[2] - p.pos[2]);
        if (gap <= 4 && d < 3 && d + Math.abs(pos[1] - p.pos[1]) > 0.01 && solidBetween(p.pos, pos)) hit("noclip", tick, { m: +d.toFixed(2) });
        S.dist.push([gap, d]); var n = 0, sum = 0, i;
        for (i = 0; i < S.dist.length; i++) { n += S.dist[i][0]; sum += S.dist[i][1]; }
        while (n > rate * 2 + 6) { n -= S.dist[0][0]; sum -= S.dist[0][1]; S.dist.shift(); }
        if (n >= rate * 2 && sum / (n / rate) > cap * 1.12) { hit("speed", tick, { mps: +(sum / (n / rate)).toFixed(1) }); S.dist.length = 0; }
      }
      // first seen in the air (it came out of the fog): as if a full jump began right here
      if (c === 2 || near || !S.base) { S.base = { y: pos[1], tick: tick, gap: 0 }; S.over = 0; }
      else {
        if (!S.base.gap) S.base.gap = tick - S.base.tick;               // the jump began somewhere inside this gap
        if (c === 1) S.base.hold = (S.base.hold || 0) + gap;             // sliding along something: time does not count
        else {
          var t = Math.max(0, tick - S.base.tick - S.base.gap - (S.base.hold || 0)) / rate, tt = Math.max(0, tick - S.base.tick) / rate;
          // while still rising the bound is the top of the jump; after that it falls with gravity
          var top = v0 * v0 / (2 * g), y = t < v0 / g ? top : Math.max(v0 * t - g * t * t / 2, top - 40 * (t - v0 / g));
          var over = pos[1] - (S.base.y + y + lift + 0.35);
          if (over > 0) { S.over += gap; if (over > S.worst) S.worst = over; } else S.over = 0;
          if (S.over >= rate * 0.4) { hit("fly", tick, { above: +over.toFixed(1), airborne: +tt.toFixed(1) }); S.over = -rate; }
        }
      }
      S.prev = { tick: tick, pos: [pos[0], pos[1], pos[2]] };
    }
    function verdict() {
      var f = S.found, why = [], score = 0;
      if (f.fly) { score += f.fly >= 2 ? 95 : 70; why.push("fly x" + f.fly); }
      if (f.noclip >= 2) { score += f.noclip >= 4 ? 95 : 60; why.push("through walls x" + f.noclip); }
      if (f.speed) { score += f.speed >= 2 ? 90 : 60; why.push("speed x" + f.speed); }
      score = Math.min(100, score);
      return { score: score, level: score >= 60 ? "strong" : score >= 30 ? "watch" : "clean", why: why };
    }
    return { sample: sample, reset: reset, contact: contact, verdict: verdict, state: S };
  }

  // ---- Clock --------------------------------------------------------------------------------
  // A sped-up host: its simulation steps come faster than real time. Measured over ten seconds at a
  // time (a stall is followed by a burst, so shorter windows prove nothing); several in a row count.
  function Clock(rate) {
    var S = { t0: 0, k0: -1, run: 0, worst: 0 };
    return {
      state: S,
      tick: function (tick, ms) {
        if (S.k0 < 0 || tick < S.k0) { S.k0 = tick; S.t0 = ms; return; }
        if (ms - S.t0 < 10000) return;
        var r = (tick - S.k0) / ((ms - S.t0) / 1000) / (rate || 60);
        S.run = r > 1.12 ? S.run + 1 : 0; if (r > S.worst) S.worst = r;
        S.k0 = tick; S.t0 = ms;
      },
      verdict: function () { return S.run >= 3 ? { score: 75, level: "strong", why: ["game runs at " + S.worst.toFixed(2) + "x speed"] } : { score: 0, level: "clean", why: [] }; }
    };
  }

  // ---- Input -------------------------------------------------------------------------------
  // The local player's view may only turn by what the mouse (or a finger) moved, plus the
  // small pull of the built-in aim assist. frame() is called once per rendered frame.
  function Input() {
    var I = { mouseYaw: 0, mousePitch: 0, moved: false, script: 0, scriptDeg: 0, fake: 0, ghostKeys: 0, last: null, frames: 0, events: [] };
    function note(kind, extra) { if (I.events.length < 30) I.events.push(Object.assign({ kind: kind }, extra || {})); }
    // a trusted mouse movement: factor = radians per count at this moment
    function mouse(dx, dy, factor, invert) { I.mouseYaw -= dx * factor; I.mousePitch -= dy * factor * (invert ? -1 : 1); I.moved = true; }
    function untrusted(type) { I.fake++; if (I.fake <= 3) note("untrusted", { type: type }); }
    // yaw / pitch now; `check` false = do not judge this frame (not in combat, dead, menu open, touch controls)
    // assist = the most the aim assist may have turned the view this frame (radians)
    function frame(yaw, pitch, check, assist) {
      var prev = I.last; I.last = { yaw: yaw, pitch: pitch };
      var my = I.mouseYaw, mp = I.mousePitch; I.mouseYaw = I.mousePitch = 0; I.moved = false;
      if (!prev || !check) return 0;
      I.frames++;
      var dy = wrap(yaw - prev.yaw), dp = pitch - prev.pitch;
      // the pitch is clamped at +-1.55: mouse movement beyond the stop is not a difference
      var ep = dp - mp; if ((pitch >= 1.549 && ep < 0) || (pitch <= -1.549 && ep > 0)) ep = 0;
      var extra = Math.hypot(wrap(dy - my), ep) - (assist || 0) - 0.2 * DEG;
      if (extra > 0.8 * DEG) { I.script++; I.scriptDeg += extra / DEG; if (I.script <= 5) note("script_aim", { deg: +(extra / DEG).toFixed(1) }); }
      return extra;
    }
    function ghostKey(code) { I.ghostKeys++; if (I.ghostKeys <= 3) note("ghost_key", { code: code }); }
    function verdict() {
      var why = [], score = 0;
      if (I.script >= 4 && I.scriptDeg >= 12) { score += 80; why.push("view turned without the mouse x" + I.script + " (" + Math.round(I.scriptDeg) + " deg)"); }
      if (I.fake >= 5) { score += 70; why.push("input events not from a device x" + I.fake); }
      if (I.ghostKeys >= 5) { score += 70; why.push("keys held that nothing pressed x" + I.ghostKeys); }
      score = Math.min(100, score);
      return { score: score, level: score >= 60 ? "strong" : score >= 30 ? "watch" : "clean", why: why };
    }
    return { mouse: mouse, untrusted: untrusted, frame: frame, ghostKey: ghostKey, verdict: verdict, state: I };
  }

  M.acwatch = { Aim: Aim, HostAudit: HostAudit, Move: Move, Clock: Clock, Input: Input, AIM: AIM, util: { wrap: wrap, aimDir: aimDir, eyeOf: eyeOf, headOf: headOf, offAim: offAim, lookAt: lookAt, HEAD: HEAD, EYE: EYE, DEG: DEG } };
})(typeof globalThis !== "undefined" ? globalThis : window);
