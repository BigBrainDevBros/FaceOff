#!/usr/bin/env node
// The anti-cheat layer in src/meta: the detectors (acwatch.js) against human-like and
// program-like input, and the fog of war (acfog.js) against the real simulation on a real map.
// usage: node tools/anticheat-meta-test.js [--game build/unpacked/assets/game.js]
const fs = require('fs'), os = require('os'), path = require('path');
const args = process.argv.slice(2), gi = args.indexOf('--game');
const game = path.resolve(gi >= 0 ? args[gi + 1] : 'build/unpacked/assets/game.js');
let passes = 0, fails = 0;
const ok = (c, m) => { if (c) passes++; else { fails++; console.error('FAIL ' + m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + ' (got ' + JSON.stringify(a) + ', want ' + JSON.stringify(b) + ')');

globalThis._foM = {};
require(path.resolve(__dirname, '../src/meta/acwatch.js'));
require(path.resolve(__dirname, '../src/meta/acfog.js'));
const W = globalThis._foM.acwatch, FOG = globalThis._foM.acfog, U = W.util, DEG = Math.PI / 180;

// a small deterministic random source
function rng(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }
function gauss(r) { return Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r()); }

// ---- Aim ------------------------------------------------------------------------------------
// a target that strafes left and right 15 m away; `aimer(tick, want, state)` returns {yaw, pitch}
function duel(seed, ticks, aimer, opts = {}) {
  const r = rng(seed), aim = W.Aim(), S = { pos: [0, 0, 0], crouched: false, alive: true, yaw: 0, pitch: 0 }, st = {};
  let dir = 1, x = 0, nextTurn = 60;
  for (let t = 0; t < ticks; t++) {
    if (t >= nextTurn) { dir = -dir; nextTurn = t + 40 + Math.floor(r() * 90); }
    x += dir * 4.2 / 60; if (Math.abs(x) > 5) dir = -Math.sign(x);
    const T = { id: 1, pos: [x, 0, -(opts.dist || 15)], crouched: false, alive: true, visible: true, moved: 0 };
    const want = U.lookAt(U.eyeOf(S, [0, 0, 0]), U.headOf(T, [0, 0, 0]));
    const a = aimer(t, want, st, r);
    S.yaw = a.yaw; S.pitch = a.pitch;
    aim.sample(t, S, [T]);
    if (a.fire) { aim.fire(t); if (a.hit) aim.hit(t, 1, !!a.head, opts.dist || 15); }
  }
  return aim;
}
// a person: follows the target's motion (the eye predicts steady movement), reacts to a change of
// direction about 0.2 s late, wobbles, sometimes looks away and flicks back, misses a lot
function human(skill) {
  return (t, want, s, r) => {
    s.h = s.h || []; s.h.push(want); if (s.h.length > 24) s.h.shift();
    const lag = 13, a = s.h[Math.max(0, s.h.length - 1 - lag)], b = s.h[Math.max(0, s.h.length - 1 - lag - 5)];
    const pred = { yaw: a.yaw + U.wrap(a.yaw - b.yaw) / 5 * Math.min(lag, s.h.length - 1), pitch: a.pitch };
    s.ny = (s.ny || 0) * 0.92 + gauss(r) * 0.2 * DEG / skill; s.np = (s.np || 0) * 0.92 + gauss(r) * 0.14 * DEG / skill;
    if (s.yaw == null) { s.yaw = pred.yaw; s.pitch = pred.pitch; }
    if (t % 150 === 149) { s.yaw += (r() - 0.5) * 50 * DEG; }                 // looks away, then flicks back with an error
    const gain = Math.min(0.9, 0.3 * skill);
    s.yaw += U.wrap(pred.yaw + s.ny - s.yaw) * gain; s.pitch += (pred.pitch + s.np - s.pitch) * gain;
    const off = Math.hypot(U.wrap(want.yaw - s.yaw), want.pitch - s.pitch);
    s.err = (s.err || 0) + off; s.n = (s.n || 0) + 1;
    const fire = t % 9 === 0, hit = fire && off < 1.6 * DEG && r() < 0.6;
    return { yaw: s.yaw, pitch: s.pitch, fire, hit, head: hit && off < 0.45 * DEG };
  };
}
let worst = 0;
for (let seed = 1; seed <= 24; seed++) { const v = duel(seed, 60 * 150, human(1 + (seed % 4) * 0.35)).verdict(); worst = Math.max(worst, v.score); }
ok(worst < 30, 'two and a half minutes of human-like tracking and flicking, 24 players of different skill: nobody is flagged (worst score ' + worst + ')');
// a very good player at close range, where the head is large on screen
worst = 0;
for (let seed = 1; seed <= 8; seed++) worst = Math.max(worst, duel(100 + seed, 60 * 120, human(2.4), { dist: 6 }).verdict().score);
ok(worst < 30, 'a very good player at 6 m is not flagged (worst score ' + worst + ')');
// aim lock: on the head every tick
let v = duel(7, 60 * 30, (t, want, s, r) => ({ yaw: want.yaw + gauss(r) * 0.04 * DEG, pitch: want.pitch + gauss(r) * 0.04 * DEG, fire: t % 6 === 0, hit: t % 6 === 0, head: true })).verdict();
ok(v.level === 'strong' && /lock/.test(v.why.join()), 'an aim lock is flagged within 30 s: ' + v.why.join(', '));
// a smoothed aim program: eases onto the head, never quite still, still glued to it
v = duel(8, 60 * 40, (t, want, s, r) => { if (s.yaw == null) { s.yaw = want.yaw; s.pitch = want.pitch; } s.yaw += U.wrap(want.yaw - s.yaw) * 0.85 + gauss(r) * 0.03 * DEG; s.pitch += (want.pitch - s.pitch) * 0.85; return { yaw: s.yaw, pitch: s.pitch, fire: t % 8 === 0, hit: t % 8 === 0, head: true }; }).verdict();
ok(v.level === 'strong', 'a smoothed aim program is flagged: ' + v.why.join(', '));
// snap: looks elsewhere, then is on the head within a tick and fires
v = duel(9, 60 * 40, (t, want, s, r) => { const ph = t % 90; if (ph < 80) return { yaw: want.yaw + 35 * DEG + Math.sin(t / 9) * 3 * DEG, pitch: 0.1 }; return { yaw: want.yaw, pitch: want.pitch, fire: ph === 81, hit: ph === 81, head: true }; }).verdict();
ok(v.level === 'strong' && /snap/.test(v.why.join()), 'snapping onto the head and firing is flagged: ' + v.why.join(', '));
// a person flicks too, but lands near, not on, the centre
v = duel(10, 60 * 120, (t, want, s, r) => { const ph = t % 90; if (ph === 0) { s.e = [gauss(r) * 1.1 * DEG, gauss(r) * 0.9 * DEG]; } if (ph < 78) return { yaw: want.yaw + 30 * DEG, pitch: 0.05 }; const k = Math.min(1, (ph - 77) / 3); return { yaw: want.yaw + 30 * DEG * (1 - k) + s.e[0] * k, pitch: 0.05 * (1 - k) + (want.pitch + s.e[1]) * k, fire: ph === 82, hit: ph === 82 && r() < 0.5, head: false }; }).verdict();
ok(v.level === 'clean', 'human flicks (3 ticks, about a degree off) are not flagged: ' + JSON.stringify(v));
// reaction: target appears, hit 3 ticks later from 20 degrees away
(() => {
  const aim = W.Aim(), S = { pos: [0, 0, 0], crouched: false, alive: true, yaw: 0, pitch: 0 };
  for (let k = 0, t = 0; k < 6; k++) {
    const T = { id: 1, pos: [3 - k, 0, -14], crouched: false, alive: true, visible: false, moved: 0 }, want = U.lookAt(U.eyeOf(S, [0, 0, 0]), U.headOf(T, [0, 0, 0]));
    for (let i = 0; i < 120; i++, t++) { S.yaw = want.yaw + 20 * DEG; aim.sample(t, S, [T]); }
    T.visible = true; aim.sample(t++, S, [T]);
    S.yaw = want.yaw; S.pitch = want.pitch; aim.sample(t++, S, [T]); aim.sample(t++, S, [T]); aim.fire(t); aim.hit(t, 1, true, 14);
  }
  const r = aim.verdict();
  ok(r.level !== 'clean' && /react/.test(r.why.join()), 'hits 50 ms after the target appears, six times: ' + r.why.join(', '));
})();
// pre-aim (what the guest measures about a host who sees through walls)
function reveals(n, offDeg, moved) {
  const aim = W.Aim(), S = { pos: [0, 0, 0], crouched: false, alive: true, yaw: 0, pitch: 0 }, r = rng(5);
  for (let k = 0, t = 0; k < n; k++) {
    const T = { id: 1, pos: [(r() - 0.5) * 12, 0, -12 - r() * 6], crouched: false, alive: true, visible: true, moved }, want = U.lookAt(U.eyeOf(S, [0, 0, 0]), U.headOf(T, [0, 0, 0]));
    for (let i = 0; i < 100; i++, t++) aim.hidden(t);
    const off = typeof offDeg === 'function' ? offDeg(r) : offDeg;
    S.yaw = want.yaw + off * DEG; S.pitch = want.pitch;
    for (let i = 0; i < 30; i++, t++) aim.sample(t, S, [T]);
  }
  return aim;
}
v = reveals(10, 0.2, 7).verdict();
ok(v.level === 'strong' && /pre-aim/.test(v.why.join()), 'already on the head at every appearance although the target had moved unheard: ' + v.why.join(', '));
v = reveals(10, (r) => 3 + r() * 20, 7).verdict();
ok(v.level === 'clean', 'looking roughly the right way at appearances is not pre-aim');
ok(reveals(10, 0.2, 1).state.reveals === 0, 'a target that stayed where it was last seen does not count (holding an angle is fair)');

// ---- HostAudit ------------------------------------------------------------------------------
const DATA = { economy: { maxMoney: 16000 }, weapons: { ak47: { damage: 36, headMul: 4, rpm: 600, mag: 30 }, awp: { damage: 115, headMul: 4, rpm: 41, mag: 5 }, knife: { damage: 30, melee: true, rpm: 150, mag: 0 } }, utility: { he: { damage: 98 } } };
function fair(mut) {
  const a = W.HostAudit(DATA), host = { id: 0, hp: 100, armor: 100, money: 3000, alive: true, pos: [0, 0, 0] }, me = { id: 1, hp: 100, armor: 0, money: 800, alive: true, pos: [9, 0, 0] };
  const m = { round: 1, phase: 'combat' };
  for (let t = 0; t < 60 * 20; t++) {
    host.pos = [Math.sin(t / 80) * 6, 0, Math.cos(t / 110) * 3];                      // runs about at up to 4.5 m/s
    if (t % 6 === 0 && t % 240 < 170) a.event(t, 'weapon:fire', { playerId: 0, weapon: 'ak47' });  // 10 shots a second, 29 a magazine
    if (t % 240 === 200) a.event(t, 'weapon:reloadEnd', { playerId: 0, weapon: 'ak47' });
    if (t === 300) { a.event(t, 'player:damage', { victim: 1, attacker: 0, weapon: 'ak47', amount: 27 }); me.hp -= 27; }
    if (t === 420) { a.event(t, 'player:damage', { victim: 0, attacker: 1, weapon: 'awp', amount: 84 }); host.hp -= 84; }
    if (t === 700) { a.event(t, 'player:damage', { victim: 1, attacker: 0, weapon: 'ak47', amount: 110 }); me.hp = 0; me.alive = false; }
    if (mut) mut(t, a, host, me, m);
    a.snapshot(t, [Object.assign({}, host, { pos: host.pos.slice() }), Object.assign({}, me)], m, 0);
  }
  return a.verdict();
}
eq(fair().level, 'clean', 'a fair round (spraying, reloading, taking an AWP hit, a headshot kill) raises nothing');
ok(/limits/.test(fair((t, a, h) => { if (t === 100) h.hp = 100000; }).why.join()), 'health above 100 is found');
ok(/money/.test(fair((t, a, h) => { if (t === 100) h.money = 99999; }).why.join()), 'money above the cap is found');
ok(/heal/.test(fair((t, a, h) => { if (t === 500 || t === 800) h.hp = 100; if (t === 600) { a.event(t, 'player:damage', { victim: 0, attacker: 1, weapon: 'ak47', amount: 30 }); h.hp -= 30; } }).why.join()), 'health that comes back is found');
ok(/undead/.test(fair((t, a, h) => { if (t === 430) { a.event(t, 'player:damage', { victim: 0, attacker: 1, weapon: 'awp', amount: 115 }); } }).why.join()), 'a host who took 199 damage and walks on is found');
ok(/speed/.test(fair((t, a, h) => { h.pos = [t * 0.2, 0, 0]; }).why.join()), 'running at 12 m/s is found');
ok(/teleport/.test(fair((t, a, h) => { if (t % 300 > 150) h.pos = [40, 0, 40]; }).why.join()), 'teleporting is found');
ok(/rapid_fire/.test(fair((t, a) => { if (t > 900 && t < 1100 && t % 2 === 0) a.event(t, 'weapon:fire', { playerId: 0, weapon: 'awp' }); }).why.join()), 'an AWP fired 30 times a second is found');
ok(/ammo/.test(fair((t, a) => { if (t % 240 === 200) a.event(t, 'weapon:fire', { playerId: 0, weapon: 'ak47' }); if (t % 240 > 170 && t % 240 < 200 && t % 6 === 0) a.event(t, 'weapon:fire', { playerId: 0, weapon: 'ak47' }); }, 1) .why.join()) || /ammo/.test(fair((t, a) => { if (t % 3 === 0 && t % 6 !== 0 && t < 600) a.event(t, 'weapon:fire', { playerId: 0, weapon: 'awp' }); }).why.join()), 'more shots than the magazine holds is found');
ok(/damage/.test(fair((t, a) => { if (t === 310 || t === 320) a.event(t, 'player:damage', { victim: 1, attacker: 0, weapon: 'ak47', amount: 500 }); }).why.join()), 'an AK doing 500 damage is found');
ok(/ghost_damage/.test(fair((t, a, h, me) => { if ((t === 200 || t === 500) && me.alive) me.hp -= 30; }).why.join()), 'health lost with no damage reported is found');
{ const nr = fair((t, a, h, me, m) => { if (t >= 880 && t < 900) m.phase = 'end'; if (t >= 900 && t < 960) { m.phase = 'buy'; m.round = 2; } if (t === 960) m.phase = 'combat'; if (t === 900) { h.hp = 100; me.hp = 100; me.alive = true; } if (t >= 900 && t < 960) h.pos = [20, 0, 20]; });
  eq(nr.level, 'clean', 'a new round (full health again, moved to the spawn) is not a finding ' + JSON.stringify(nr.why)); }

// ---- Input ----------------------------------------------------------------------------------
(() => {
  const F = 0.022 * DEG * 1.2; let inp = W.Input(), yaw = 0, pitch = 0; const r = rng(3);
  for (let f = 0; f < 4000; f++) {                       // a person: the view turns exactly as the mouse moved
    const n = Math.floor(r() * 3);
    for (let i = 0; i < n; i++) { const dx = Math.round(gauss(r) * 40), dy = Math.round(gauss(r) * 12); inp.mouse(dx, dy, F, false); yaw -= dx * F; pitch = Math.max(-1.55, Math.min(1.55, pitch - dy * F)); }
    inp.frame(yaw, pitch, true, 0);
  }
  eq(inp.verdict().level, 'clean', 'a view that turns exactly with the mouse is clean, also against the pitch stop');
  inp = W.Input(); yaw = 0;
  for (let f = 0; f < 600; f++) { yaw += 1.3 * DEG * (f % 2 ? 1 : -1); inp.frame(yaw, 0, true, 1.4 * DEG * 1.15); }
  eq(inp.verdict().level, 'clean', 'the built-in aim assist (up to 1.4 degrees a frame) is allowed for');
  inp = W.Input(); yaw = 0;
  for (let f = 0; f < 600; f++) { if (f % 100 === 50) yaw += 14 * DEG; inp.mouse(3, 0, F, false); yaw -= 3 * F; inp.frame(yaw, 0, true, 1.4 * DEG * 1.15); }
  ok(inp.verdict().level === 'strong', 'a script that turns the view 14 degrees without the mouse, six times: ' + inp.verdict().why.join(', '));
  inp = W.Input(); yaw = 0;
  for (let f = 0; f < 600; f++) { if (f % 100 === 50) yaw += 14 * DEG; inp.frame(yaw, 0, f % 100 !== 50, 0); }
  eq(inp.verdict().level, 'clean', 'turns while the check is off (spawn, menu, dead) do not count');
  inp = W.Input(); for (let i = 0; i < 6; i++) inp.untrusted('mousedown');
  ok(inp.verdict().level === 'strong', 'input events that no device made are found');
})();

// ---- fog of war on the real simulation ----------------------------------------------------------
const src = fs.readFileSync(game, 'utf8');
const i0 = src.indexOf('var Nr={'), i1 = src.indexOf('var av={');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'acfog-'));
fs.writeFileSync(path.join(tmp, 'simmod.js'), src.slice(i0, i1) + '\nmodule.exports={Bi,vT,Td,sv};\n');
const { Bi, vT, Td, sv } = require(path.join(tmp, 'simmod.js'));
for (const mapId of ['range', 'depot']) {
  const map = Td(JSON.parse(fs.readFileSync(path.join(path.dirname(game), 'maps/' + mapId + '/map.json'), 'utf8')));
  const sim = vT({ data: Bi, map, seed: 1, players: sv(Bi, { spectate: true, botName: 'B' }), options: { firstAttackTeam: 0, gameMode: 'classic' } });
  const st = sim.state, host = st.players[0], guest = st.players[1], w = sim.world;
  for (let i = 0; i < 3; i++) sim.step({ 0: { yaw: 0, pitch: 0, buttons: 0, move: [0, 0] }, 1: { yaw: 0, pitch: 0, buttons: 0, move: [0, 0] } });
  // standing spots all over the map (ground under them, head room above)
  const b = map.bounds, spots = [];
  for (let x = b.min[0] + 1; x < b.max[0] - 1; x += 1.5) for (let z = b.min[2] + 1; z < b.max[2] - 1; z += 1.5) {
    const h = w.raycast([x, b.max[1] + 2, z], [0, -1, 0], b.max[1] - b.min[1] + 6);
    if (!h) continue; const y = h.point ? h.point[1] : b.max[1] + 2 - h.t;
    if (y > 1 || !w.lineClear([x, y + 0.2, z], [x, y + 1.8, z], { vision: true })) continue;   // ground level, standing room
    let free = true; for (const [dx, dz] of [[0.45, 0], [-0.45, 0], [0, 0.45], [0, -0.45]]) if (!w.lineClear([x, y + 1, z], [x + dx, y + 1, z + dz], { vision: true })) free = false;
    if (free) spots.push([x, y, z]);
  }
  const put = (p, s, vel) => { p.pos = s.slice(); p.vel = vel || [0, 0, 0]; p.crouched = false; p.alive = true; p.revealUntil = 0; };
  const sees = (a, c) => w.lineClear([a[0], a[1] + 1.62, a[2]], [c[0], c[1] + 1.68, c[2]], { vision: true }) || w.lineClear([a[0], a[1] + 1.62, a[2]], [c[0], c[1] + 1.1, c[2]], { vision: true });
  const D = (a, c) => Math.hypot(a[0] - c[0], a[1] - c[1], a[2] - c[2]);
  let F = FOG.newState(), tick = 100;
  const run = (phase) => { st.match.phase = phase || 'combat'; st.tick = ++tick; st.time = tick / 60; return FOG.decide(sim, 1, F, { rtt: 60 }); };
  const snap = () => FOG.maskSnapshot({ t: 's', p: st.players.map((p) => JSON.parse(JSON.stringify(p))) }, st, 1, F);

  // 1. far apart with walls between: hidden; in plain sight: shown
  let hiddenPair = null, seenPair = null, n = 0, wrongHide = 0, wrongShow = 0, hiddenCount = 0, rays0 = 0, calcs = 0;
  const r = rng(11);
  for (let k = 0; k < 1500; k++) {
    const a = spots[Math.floor(r() * spots.length)], c = spots[Math.floor(r() * spots.length)]; if (D(a, c) < 7) continue;
    put(guest, a); put(host, c); F = FOG.newState(); run(); n++; rays0 += F.stats.rays; calcs++;
    const truth = sees(a, c);
    if (truth && F.hidden[0]) wrongHide++;                       // an enemy in plain sight must never be hidden
    if (F.hidden[0]) { hiddenCount++; if (!hiddenPair && D(a, c) > 12) hiddenPair = [a, c]; } else if (truth && !seenPair) seenPair = [a, c];
    if (!truth && !F.hidden[0]) wrongShow++;                      // generous by design (lead and side points): counted, not failed
  }
  ok(n > 500 && wrongHide === 0, mapId + ': ' + n + ' random placements, an enemy with a clear line of sight was never hidden (' + wrongHide + ')');
  ok(hiddenCount > n * 0.2, mapId + ': enemies behind walls are hidden (' + hiddenCount + ' of ' + n + '; ' + wrongShow + ' shown early by the generous test)');
  ok(rays0 / calcs < 60, mapId + ': at most a few dozen rays per decision (average ' + (rays0 / calcs).toFixed(1) + ')');
  ok(hiddenPair && seenPair, mapId + ': found a hidden and a visible placement');
  // 2. what the guest receives about a hidden enemy
  put(guest, hiddenPair[0]); put(host, seenPair ? hiddenPair[1] : hiddenPair[1]); F = FOG.newState();
  run('buy'); let s1 = snap();
  ok(!F.hidden[0] && s1.p[0].hid === 0 && D(s1.p[0].pos, host.pos) === 0, mapId + ': outside the combat phase nothing is hidden');
  const known = host.pos.slice();
  // the host walks on, unseen: the guest keeps getting the last known spot
  let other = spots.find((s) => D(s, known) > 6 && D(s, guest.pos) > 9 && !sees(guest.pos, s) && (() => { put(host, s); const f = FOG.newState(); st.match.phase = 'combat'; st.tick = ++tick; st.time = tick / 60; FOG.decide(sim, 1, f, {}); return f.hidden[0]; })());
  put(host, known); F = FOG.newState(); run('buy');
  put(host, other, [1, 0, 0]); host.yaw = 2.5; host.pitch = -0.3; host.crouched = true;
  for (let i = 0; i < 40; i++) run();                              // past the 0.35 s hold
  s1 = snap();
  ok(F.hidden[0] && s1.p[0].hid === 1, mapId + ': an unseen enemy is marked hid');
  ok(D(s1.p[0].pos, known) < 1e-9 && D(s1.p[0].pos, other) > 6, mapId + ': and the snapshot carries the last known spot, ' + D(s1.p[0].pos, other).toFixed(1) + ' m from the real one');
  eq([s1.p[0].vel, s1.p[0].crouched, s1.p[0].yaw === 2.5, s1.p[0].pitch === -0.3, D(s1.p[0].lastGround, known) < 1e-9], [[0, 0, 0], false, false, false, true], mapId + ': velocity, stance, view and lastGround are not the real ones either');
  ok(D(host.pos, other) === 0 && host.crouched === true && host.yaw === 2.5, mapId + ': the host\'s own state is untouched');
  ok(s1.p[1].hid === undefined && D(s1.p[1].pos, guest.pos) === 0, mapId + ': the guest\'s own player is sent as it is');
  // two different real positions give the same bytes
  const bytes1 = JSON.stringify(s1.p[0]);
  const other2 = spots.find((s) => D(s, other) > 4 && D(s, guest.pos) > 9 && !sees(guest.pos, s) && s !== other);
  host.pos = other2.slice(); for (let i = 0; i < 3; i++) run();
  if (F.hidden[0]) eq(JSON.stringify(snap().p[0]), bytes1, mapId + ': wherever the hidden enemy really is, the guest gets the same bytes');
  // 3. sounds
  host.pos = other.slice(); run();
  const ev = (list) => JSON.stringify({ t: 'e', b: [[tick, list]] });
  const dHost = D(other, guest.pos);
  let out = JSON.parse(FOG.filterEvents(ev([['player:step', { playerId: 0, pos: other, loud: false, surface: 'concrete' }], ['player:step', { playerId: 1, pos: guest.pos, loud: false }], ['eco:buy', { playerId: 0, item: 'ak47' }]]), st, 1, F));
  eq(out.b[0][1].map((e) => e[0] + ':' + e[1].playerId), ['player:step:1', 'eco:buy:0'], mapId + ': a quiet step of a hidden enemy is not sent (it carried the position); other events pass');
  ok(D(snap().p[0].pos, known) < 1e-9, mapId + ': and the last known spot stays');
  out = JSON.parse(FOG.filterEvents(ev([['player:step', { playerId: 0, pos: other, loud: true, surface: 'concrete' }]]), st, 1, F));
  if (dHost <= 28) { ok(out.b[0][1].length === 1 && D(snap().p[0].pos, other) < 1e-9, mapId + ': a loud step ' + dHost.toFixed(0) + ' m away is heard: the event passes and the known spot moves there'); }
  else ok(out.b[0][1].length === 0, mapId + ': a loud step ' + dHost.toFixed(0) + ' m away is out of earshot');
  F.known[0].pos = known.slice();
  out = JSON.parse(FOG.filterEvents(ev([['weapon:reloadStart', { playerId: 0, weapon: 'ak47' }], ['weapon:fire', { playerId: 0, weapon: 'ak47', origin: [other[0], other[1] + 1.6, other[2]], dir: [0, 0, 1], melee: false, silenced: false }]]), st, 1, F));
  eq(out.b[0][1].map((e) => e[0]), dHost <= 12 ? ['weapon:reloadStart', 'weapon:fire'] : ['weapon:fire'], mapId + ': a shot is heard across the map, a reload only close by');
  ok(D(snap().p[0].pos, other) < 1e-9 && snap().p[0].hid === 1, mapId + ': after the shot the known spot is where it was fired, the enemy stays undrawn');
  // 4. things that reveal
  host.revealUntil = st.time + 5; run();
  ok(!F.hidden[0] && D(snap().p[0].pos, other) === 0, mapId + ': the game\'s own position exposure shows the enemy');
  host.revealUntil = 0; for (let i = 0; i < 40; i++) run(); ok(F.hidden[0], mapId + ': and hides again after it');
  host.alive = false; run(); ok(!F.hidden[0], mapId + ': a dead enemy is not hidden'); host.alive = true;
  // close by, even with a wall between
  let close = null;
  for (const a of spots) { for (const c of spots) { const d = D(a, c); if (d > 2.5 && d < 4.5 && !sees(a, c) && !sees(c, a)) { close = [a, c]; break; } } if (close) break; }
  if (close) { put(guest, close[0]); put(host, close[1]); F = FOG.newState(); run(); ok(!F.hidden[0], mapId + ': an enemy within 5 m is sent even through a wall (footsteps, bumping into them)'); }
  // 5. coming round a corner: shown before the first real line of sight, never after
  let peeks = 0, early = 0, late = 0;
  for (let k = 0; k < 4000 && peeks < 40; k++) {
    const a = spots[Math.floor(r() * spots.length)], c = spots[Math.floor(r() * spots.length)]; if (D(a, c) < 8 || sees(a, c)) continue;
    const ang = r() * Math.PI * 2, vel = [Math.cos(ang) * 4.5, 0, Math.sin(ang) * 4.5];
    // walk the enemy 1.2 m along vel; does a line of sight open on the way?
    let opens = -1; for (let i = 1; i <= 16; i++) { const q = [c[0] + vel[0] * i / 60, c[1], c[2] + vel[2] * i / 60]; if (!w.lineClear([c[0], c[1] + 1, c[2]], [q[0], q[1] + 1, q[2]], { vision: true })) break; if (sees(a, q)) { opens = i; break; } }
    if (opens < 3) continue;
    peeks++; put(guest, a); F = FOG.newState(); let shownAt = -1;
    for (let i = 0; i <= opens; i++) { put(host, [c[0] + vel[0] * i / 60, c[1], c[2] + vel[2] * i / 60], vel); run(); if (!F.hidden[0] && shownAt < 0) shownAt = i; }
    if (shownAt < 0) late++; else if (shownAt < opens) early++;
  }
  ok(peeks >= 20 && late === 0, mapId + ': ' + peeks + ' enemies walking into view were all sent by the tick they became visible (' + early + ' of them earlier, none late)');
  // 6. cost
  put(guest, hiddenPair[0]); put(host, hiddenPair[1], [3, 0, 2]); F = FOG.newState();
  const t0 = process.hrtime.bigint(); for (let i = 0; i < 2000; i++) run(); const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  ok(ms / 2000 < 0.5, mapId + ': deciding costs ' + (ms / 2000 * 1000).toFixed(0) + ' microseconds a tick for a hidden enemy (' + (F.stats.rays / 2000).toFixed(0) + ' rays)');
}

// ---- spinning, trigger, clock-free additions of the aim statistics ----------------------------------------
{
  const mk = () => W.Aim(), sus = (yaw) => ({ pos: [0, 0, 0], crouched: false, yaw, pitch: 0, alive: true });
  let A = mk(); for (let t = 0; t < 1200; t++) A.sample(t, sus(((t * 0.35) % 6.283) - 3.1416), []);
  ok(A.verdict().level === 'strong' && /spinning/.test(A.verdict().why.join()), 'a spin-bot is found: ' + A.verdict().why);
  A = mk(); let y = 0; for (let t = 0; t < 7200; t++) { const k = t % 90; if (k < 14) y += 0.45 * (Math.floor(t / 90) % 2 ? 1 : -1); A.sample(t, sus(((y + 3.1416) % 6.283 + 6.283) % 6.283 - 3.1416), []); }
  ok(A.verdict().level === 'clean', 'a player who whips round a full turn again and again is not');
  const tgt = [{ id: 1, pos: [0, 0, -12], crouched: false, alive: true, visible: true, moved: 0 }];
  const shots = (late) => { const a = mk(); let t = 0; for (let n = 0; n < 30; n++) { for (let i = 0; i < 60; i++) a.sample(t++, sus(0.4), tgt); const d = late(n); for (let i = 0; i < 25; i++) { a.sample(t, sus(0), tgt); if (i === d) a.fire(t); t++; } } return a.verdict(); };
  ok(shots(() => 1).why.join().includes('the instant'), 'a trigger-bot is found');
  { const v = shots((n) => [1, 5, 9, 2, 12, 1, 7, 14][n % 8]); ok(!/instant/.test(v.why.join()), 'quick human shots, some of them instant, are not: ' + JSON.stringify(v)); }
}
console.log('anticheat meta: ' + passes + ' passed, ' + fails + ' failed');
process.exit(fails ? 1 : 0);
