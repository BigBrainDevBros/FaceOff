/*
 * src/zombie/waves.js - wave state machine (patch P14 match hook).
 *
 * match.phase: "intermission" (shop / station break) -> "combat" (wave) -> ...
 *   after wave 15: "victory" (waiting for !endless / !finish) -> "combat" (endless) ...
 *   end of run: "matchEnd" with zm.result = "win" | "lose".
 * match.round mirrors the wave number so existing HUD bits stay meaningful.
 */
(function (Z) {
  "use strict";
  var lib = Z.lib;

  function W() { return Z.cfg.waves; }

  function isStationBefore(wave) { return W().longBuyTimeBeforeWaves.indexOf(wave) >= 0 || (wave > W().totalWaves && wave % 5 === 0); }

  function waveCount(wave, players) {
    var w = W(), n;
    if (wave >= w.horde.fromWave) n = w.horde.base + w.horde.perWave * (wave - w.horde.fromWave);
    else n = w.count.base + w.count.perWave * wave;
    if (players > 1) n = Math.round(n * w.twoPlayerCountMultiplier);
    return n;
  }

  // composition of a wave as a shuffled queue of type names (boss first-ish)
  function composition(zm, wave, players) {
    var w = W(), n = waveCount(wave, players), q = [], counts = { normal: 0 };
    w.mix.forEach(function (m) {
      if (wave < m.fromWave) return;
      var share = Math.min(m.max, m.share + m.perWave * (wave - m.fromWave));
      counts[m.type] = Math.round(n * share);
    });
    var special = 0;
    for (var k in counts) if (k !== "normal") special += counts[k];
    counts.normal = Math.max(0, n - special);
    for (k in counts) for (var i = 0; i < counts[k]; i++) q.push(k);
    for (i = q.length - 1; i > 0; i--) { var j = lib.rndInt(zm.rng, i + 1), t = q[i]; q[i] = q[j]; q[j] = t; }
    var bosses = 0;
    if (w.bossWaves.indexOf(wave) >= 0) bosses = 1;
    else if (wave > w.totalWaves && wave % w.endlessBossEvery === 0) bosses = 1 + Math.floor((wave - w.totalWaves) / 10);
    for (i = 0; i < bosses; i++) q.splice(Math.min(q.length, Math.floor(q.length * (0.25 + 0.3 * i))), 0, "boss");
    return q;
  }

  function newPlayerStats() {
    return { kills: 0, hs: 0, knife: 0, dmg: 0, taken: 0, earned: 0, spent: 0, downs: 0, revives: 0, perks: [], charges: 0, down: null, ready: false,
      byType: {}, byWeapon: {}, money: [], armorTier: 0, stash: { weapons: [], ammo: {}, nextId: 1 } };
  }

  var DIFFICULTY = {
    casual:    { id: "casual",    hpMul: 0.75, speedMul: 0.90, dmgMul: 0.75, shellMul: 0.75 },
    standard:  { id: "standard",  hpMul: 1.00, speedMul: 1.00, dmgMul: 1.00, shellMul: 1.00 },
    nightmare: { id: "nightmare", hpMul: 1.35, speedMul: 1.12, dmgMul: 1.35, shellMul: 1.50 }
  };

  function setDifficulty(sim, id) {
    var zm = sim && sim.state && sim.state.zm;
    var d = DIFFICULTY[id] || DIFFICULTY.standard;
    if (!zm) return d;
    zm.difficulty = d.id; zm.hpMul = d.hpMul; zm.speedMul = d.speedMul; zm.dmgMul = d.dmgMul; zm.shellMul = d.shellMul;
    return d;
  }

  function init(sim) {
    var st = sim.state;
    st.zm = {
      v: 2, seed: st.seed | 0, rng: { s: lib.hash32(st.seed | 0, 0x5eed) }, wave: 0, alive: 0, kills: 0, nextId: 1,
      queue: [], spawnAcc: 0, warned: false, result: null, endless: false, station: null,
      pl: {}, pickups: [], lures: [], fires: [], waveStartTick: 0, log: [],
      difficulty: "standard", hpMul: 1, speedMul: 1, dmgMul: 1, shellMul: 1, cars: 0
    };
    for (var i = 0; i < st.players.length; i++) st.zm.pl[st.players[i].id] = newPlayerStats();
  }

  function setPhase(st, ev, phase, time) {
    st.match.phase = phase;
    st.match.timeLeft = time;
    ev.push({ type: "round:phase", phase: phase, round: st.match.round, duration: time });
  }

  function startIntermission(sim, ev, first) {
    var st = sim.state, zm = st.zm, next = zm.wave + 1;
    var long = isStationBefore(next);
    var t = first ? W().firstIntermission : long ? W().longBuyTimeSeconds : W().buyTimeSeconds;
    zm.warned = false;
    for (var k in zm.pl) zm.pl[k].ready = false;
    setPhase(st, ev, "intermission", t);
    // starting kit (the round reset in game.js strips non-classic loadouts): USP with one loaded magazine
    if (first) for (var j = 0; j < st.players.length; j++) {
      var pj = st.players[j];
      if (!pj.inv.secondary) { sim._fo.give(pj, "usp", { mag: sim.data.weapons.usp.mag, reserve: 0 }); pj.slot = "secondary"; }
    }
    // free USP magazine every wave
    var uc = Z.cfg.weapons.usp;
    for (var i = 0; i < st.players.length; i++) {
      var p = st.players[i], am = p.ammo.usp;
      if (am && p.inv.secondary === "usp") am.reserve = Math.min(uc.reserveMax, am.reserve + uc.magazineRounds * uc.freeMagazinesPerWave);
    }
    if (long && !first) Z.perks.openStation(sim, Math.max(0, W().longBuyTimeBeforeWaves.indexOf(next)) + (next > W().totalWaves ? Math.floor(next / 5) : 0));
    ev.push({ type: "zombie:break", wave: next, duration: t, station: long && !first });
    if (Z.train) Z.train.onBreak(sim, ev, long && !first);
  }

  function startWave(sim, ev) {
    var st = sim.state, zm = st.zm;
    Z.perks.closeStation(sim);
    zm.wave++;
    st.match.round = zm.wave;
    zm.queue = composition(zm, zm.wave, st.players.length);
    zm.total = zm.queue.length;
    zm.spawnAcc = 0;
    zm.waveStartTick = st.tick;
    st.match.combatStartAt = st.time;
    setPhase(st, ev, "combat", 0);
    ev.push({ type: "zombie:wave", wave: zm.wave, count: zm.total, horde: zm.wave >= W().horde.fromWave, boss: zm.queue.indexOf("boss") >= 0 });
    if (Z.train) Z.train.onWave(sim, ev);
  }

  function clearWave(sim, ev) {
    var st = sim.state, zm = st.zm, rw = Z.cfg.rewards;
    Z.coop.reviveAll(sim);
    var bonus = rw.clearBonus.base + rw.clearBonus.perWave * zm.wave;
    for (var i = 0; i < st.players.length; i++) {
      var p = st.players[i], ps = zm.pl[p.id], b = bonus;
      if (p.alive) p.hp = 100; // full heal at every station (decision log: zombie-decisions.md)
      if (ps.perks.indexOf("payday") >= 0) b = Math.round(b * 1.6);
      Z.combat.addMoney(sim, p, b, "zclear", { wave: zm.wave });
      if (p.money < rw.minMoneyAfterClear) Z.combat.addMoney(sim, p, rw.minMoneyAfterClear - p.money, "zfloor", { wave: zm.wave });
      ps.money.push(p.money);
    }
    var secs = (st.tick - zm.waveStartTick) * sim.dt;
    zm.log.push({ wave: zm.wave, secs: Math.round(secs * 10) / 10, kills: zm.kills });
    ev.push({ type: "zombie:clear", wave: zm.wave, bonus: bonus, secs: secs });
    if (zm.wave === W().totalWaves && !zm.endless) {
      zm.result = "win";
      setPhase(st, ev, "victory", 0);
      ev.push({ type: "zombie:victory", wave: zm.wave });
      return;
    }
    startIntermission(sim, ev, false);
  }

  function finish(sim, result) {
    var st = sim.state, zm = st.zm;
    zm.result = result;
    zm.endTick = st.tick;
    st.match.phase = "matchEnd";
    st.match.timeLeft = 0;
    st.match.winner = result === "win" ? 0 : 1;
    // no "match:end": the 1v1 end screen / account / audio listeners all assume two opponents.
    // The zombie client shows its own end screen on "zombie:end".
    sim._fo.emit("zombie:end", { result: result, wave: zm.wave, kills: zm.kills, ticks: st.tick, difficulty: zm.difficulty || "standard", shellMul: zm.shellMul || 1 });
  }

  function goEndless(sim) {
    var st = sim.state, zm = st.zm, ev = [];
    zm.endless = true;
    zm.result = null;
    sim._fo.emit("zombie:endless", { wave: zm.wave });
    startIntermission(sim, ev, false);
    for (var i = 0; i < ev.length; i++) sim._fo.emit(ev[i].type, ev[i]);
  }

  function spawnTick(sim) {
    var st = sim.state, zm = st.zm, w = W(), horde = zm.wave >= w.horde.fromWave;
    if (!zm.queue.length) return;
    var maxAlive = horde ? w.horde.maxAlive : Math.min(w.maxAlive, (w.maxAliveBase || w.maxAlive) + (w.maxAlivePerWave || 0) * (zm.wave - 1)), rate = horde ? w.horde.spawnPerSecond : w.spawnPerSecond;
    zm.spawnAcc = Math.min(4, zm.spawnAcc + rate * sim.dt);
    var entries = activeEntries(sim);
    if (!entries.length) return;
    while (zm.spawnAcc >= 1 && zm.queue.length && zm.alive < maxAlive) {
      zm.spawnAcc -= 1;
      var type = zm.queue.shift(), pool = entries;
      if (type === "boss") pool = entries.filter(function (e) { return e.kind === "rear"; });
      if (!pool.length) pool = entries;
      var e = pool[lib.rndInt(zm.rng, pool.length)];
      Z.zombies.spawn(sim, type, e);
    }
  }

  function activeEntries(sim) {
    var lay = sim._zr.layout, wave = sim.state.zm.wave, out = [];
    for (var i = 0; i < lay.entries.length; i++) {
      var e = lay.entries[i];
      if (wave < (e.fromWave || 1)) continue;
      if (Z.train && !Z.train.entryActive(sim, e)) continue;
      out.push(e);
    }
    return out;
  }

  // patch P14 - returns the event list for this tick
  function match(sim, D) {
    var st = sim.state, m = st.match, zm = st.zm, ev = [];
    if (!zm) return ev;
    if (m.phase === "matchEnd") return ev;
    if (m.phase === "buy") { startIntermission(sim, ev, true); return ev; }
    if (m.phase === "victory") return ev;
    var dt = sim.dt;
    if (m.phase === "intermission") {
      m.timeLeft -= dt;
      if (!zm.warned && m.timeLeft <= W().warnSeconds) {
        zm.warned = true;
        ev.push({ type: "zombie:warn", wave: zm.wave + 1, entries: activeEntries(sim).map(function (e) { return e.id; }) });
      }
      if (m.timeLeft <= 0) startWave(sim, ev);
      return ev;
    }
    if (m.phase === "combat") {
      m.timeLeft += dt; // counts up: wave time
      if (Z.coop.allDown(st)) { finish(sim, "lose"); return ev; }
      if (!zm.queue.length && zm.alive <= 0) clearWave(sim, ev);
    }
    return ev;
  }

  // per-tick step hook (after players moved)
  function step(sim, cmds) {
    var st = sim.state, zm = st.zm;
    if (!zm) return;
    Z.combat.flushShot(sim); // the shots of this tick are resolved: report multi-kills
    var ph = st.match.phase;
    if (ph === "combat") spawnTick(sim);
    if (ph === "combat" || ph === "intermission") {
      Z.zombies.update(sim);
      Z.items.update(sim);
      Z.combat.updatePickups(sim);
      Z.coop.update(sim, cmds);
    }
    Z.shop.updateDrops(sim);
    if (Z.train) Z.train.step(sim, cmds);
    if (st.tick % 30 === 0) Z.zombies.cleanup(sim);
  }

  Z.waves = { init: init, match: match, step: step, finish: finish, goEndless: goEndless, waveCount: waveCount, composition: composition,
    isStationBefore: isStationBefore, activeEntries: activeEntries, DIFFICULTY: DIFFICULTY, setDifficulty: setDifficulty };
})(typeof globalThis !== "undefined" ? (globalThis._foZ = globalThis._foZ || {}) : {});
