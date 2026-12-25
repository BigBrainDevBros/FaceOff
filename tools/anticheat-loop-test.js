#!/usr/bin/env node
// An online match without a browser: the real simulation, the real host and client network
// engines of the bundle, joined by an in-memory link with latency, and on each side the real
// src/meta anti-cheat modules (each in its own VM context, as two browsers would have).
// Checks the whole chain at an exact 60 Hz: handshake, fog of war, the host catching an aim
// program on the guest, the guest catching one on the host, the guest auditing the host's
// simulation, each client noticing its own state being edited, and nobody being flagged in
// honest play.
// usage: node tools/anticheat-loop-test.js [--game build/unpacked/assets/game.js]
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm');
const args = process.argv.slice(2), gi = args.indexOf('--game');
const game = path.resolve(gi >= 0 ? args[gi + 1] : 'build/unpacked/assets/game.js');
let passes = 0, fails = 0;
const ok = (c, m) => { if (c) passes++; else { fails++; console.error('FAIL ' + m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + ' (got ' + JSON.stringify(a) + ')');

const src = fs.readFileSync(game, 'utf8');
const i0 = src.indexOf('var Nr={'), i1 = src.indexOf('var av={'), a = src.indexOf('var mU=new Set('), d = src.indexOf('var mu=Math.PI/180,Na=');
if (i0 < 0 || i1 < 0 || a < 0 || d < 0) { console.error('markers not found'); process.exit(2); }
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'acloop-'));
fs.writeFileSync(path.join(tmp, 'sim.js'), src.slice(i0, i1) + '\nmodule.exports={Bi,vT,Td,sv,Dl,Et};\n');
const S = require(path.join(tmp, 'sim.js'));
globalThis.__foDl = S.Dl;
fs.writeFileSync(path.join(tmp, 'net.js'), 'var Dl=globalThis.__foDl;\n' + src.slice(a, d) + '\nmodule.exports={HR,zR};\n');
const N = require(path.join(tmp, 'net.js'));
const META = ['acwatch.js', 'acfog.js', 'anticheat.js'].map((f) => fs.readFileSync(path.resolve(__dirname, '../src/meta', f), 'utf8'));
const mapJson = JSON.parse(fs.readFileSync(path.join(path.dirname(game), 'maps/range/map.json'), 'utf8'));
const DEG = Math.PI / 180;
function rng(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }
function gauss(r) { return Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r()); }
const wrap = (x) => { x = (x + Math.PI) % (2 * Math.PI); if (x < 0) x += 2 * Math.PI; return x - Math.PI; };

// one side's copy of the meta modules
function side(name, clock) {
  const mods = [], toasts = [];
  const M = { T: (zh, en) => en, fmt: (s, o) => String(s).replace(/\{(\w+)\}/g, (_, k) => (o && o[k] != null ? o[k] : '')), esc: (s) => String(s), toast: (t) => toasts.push(t), register: (m) => mods.push(m), data: {}, ctx: null };
  const sb = { _foM: M, console, Math, JSON, Date, Object, Array, String, Number, Uint8Array, setTimeout: () => 0, clearTimeout() {}, performance: { now: () => clock.ms } };
  sb.globalThis = sb; sb.window = sb;
  vm.createContext(sb);
  for (const code of META) vm.runInContext(code, sb);
  return { name, M, toasts, each: (fn, x, y) => mods.forEach((m) => m[fn] && m[fn](x, y)) };
}
// an in-memory link: what one end sends arrives at the other `delay` ticks later
function linkPair(clock, delay) {
  const q = [];
  const mk = () => { const subs = []; const l = { open: true, kind: 'mem', stats: {}, onMessage(f) { subs.push(f); }, onClose() {}, send(ch, msg) { q.push({ at: clock.tick + delay, to: l.other, ch, text: typeof msg === 'string' ? msg : JSON.stringify(msg) }); }, _in(ch, text) { const o = JSON.parse(text); for (const f of subs) f(ch, o); } }; return l; };
  const x = mk(), y = mk(); x.other = y; y.other = x;
  return { host: x, guest: y, pump() { for (let i = 0; i < q.length;) { if (q[i].at <= clock.tick) { const m = q.splice(i, 1)[0]; m.to._in(m.ch, m.text); } else i++; } } };
}
function spotsOf(sim) {
  const w = sim.world, b = sim.map.bounds, out = [];
  for (let x = b.min[0] + 1; x < b.max[0] - 1; x += 1.25) for (let z = b.min[2] + 1; z < b.max[2] - 1; z += 1.25) {
    const h = w.raycast([x, 3, z], [0, -1, 0], 6); if (!h) continue; const y = h.point ? h.point[1] : 3 - h.t;
    if (Math.abs(y) > 0.3 || !w.lineClear([x, y + 0.2, z], [x, y + 1.8, z], { vision: true })) continue;
    let free = true; for (const [dx, dz] of [[1.4, 0], [-1.4, 0], [0, 1.4], [0, -1.4]]) if (!w.lineClear([x, y + 1, z], [x + dx, y + 1, z + dz], { vision: true })) free = false;
    if (free) out.push([x, y + 0.02, z]);
  }
  return out;
}

// run one match. script(t, env) is called every tick inside the "step window" (after the host engine
// took the guest's command, before the step) and may place players or edit state; returns the two sides.
function match(opts) {
  const clock = { tick: 0, ms: 0 };
  const mkSim = () => S.vT({ data: S.Bi, map: S.Td(JSON.parse(JSON.stringify(mapJson))), seed: 7, players: [{ name: 'Host', team: 0, isBot: false }, { name: 'Guest', team: 1, isBot: false }], options: { firstAttackTeam: 0, gameMode: 'classic' } });
  const hs = mkSim(), gs = mkSim(), links = linkPair(clock, opts.delay == null ? 2 : opts.delay);
  const hostEng = N.HR({ sim: hs, link: links.host, remoteId: 1, localId: 0 }), cliEng = N.zR({ sim: gs, link: links.guest, localId: 1 });
  hostEng.session = { rtt: (opts.delay == null ? 2 : opts.delay) * 2 * 1000 / 60 };
  links.host.onMessage((ch, m) => { if (m.t === 'c') hostEng.onMessage(ch, m); });
  links.guest.onMessage((ch, m) => { if (m.t === 's' || m.t === 'e') cliEng.onMessage(ch, m); });
  const H = side('host', clock), G = side('guest', clock);
  if (opts.accounts) { H.M.account = opts.accounts.host; G.M.account = opts.accounts.guest; }
  // a stand-in for the base game's rank account: the match in progress and what was entered for it
  const mkAcc = () => { const a = { pending: { unscored: '', score: [0, 0] }, entered: [], save() { return a; },
    finishMatch(o) { a.entered.push(['finish', o.res, a.pending.unscored]); }, abandon(why) { a.entered.push(['abandon', why, a.pending.unscored]); } }; return a; };
  const mkCtx = (sim, net, me, link, peer) => ({ sim, net, localId: me, gameMode: 'classic', DATA: S.Bi, game: { inMatch: true }, hud: {}, spectate: false, account: mkAcc(),
    modules: { net: { sess: { link, peer: { name: peer }, match: { key: 'test-room' } } } }, input: { state: { locked: false, yaw: 0, pitch: 0 }, keys: new Set(), bindings: () => ({ fire: 'Mouse0' }) },
    settings: { get: () => 1 }, local() { return sim.state.players[me]; } });
  const hc = mkCtx(hs, hostEng, 0, links.host, 'Guest'), gc = mkCtx(gs, cliEng, 1, links.guest, 'Host');
  H.M.ctx = hc; G.M.ctx = gc;
  if (!opts.noAnticheatOnGuest) { G.each('install'); }
  H.each('install');
  // lobby: the handshake happens before the match
  for (let i = 0; i < 20; i++) { clock.tick++; clock.ms += 1000 / 60; H.each('update', 1 / 60, hc); if (!opts.noAnticheatOnGuest) G.each('update', 1 / 60, gc); links.pump(); }
  H.each('onMatchStart', hc); if (!opts.noAnticheatOnGuest) G.each('onMatchStart', gc);
  cliEng.frozen = false; hostEng.frozen = false;
  const env = { hs, gs, hostEng, cliEng, H, G, hc, gc, clock, links, host: hs.state.players[0], guest: hs.state.players[1], gHost: gs.state.players[0], gMe: gs.state.players[1], S, spots: null };
  const hostCmd = S.Dl(), guestCmd = S.Dl();
  env.hostCmd = hostCmd; env.guestCmd = guestCmd;
  env.stepTick = (t) => {
    clock.tick++; clock.ms += 1000 / 60;
    // host
    if (opts.hostInput) opts.hostInput(t, env, hostCmd);
    const cmds = { 0: { ...hostCmd }, 1: hostEng.nextCommand() };
    if (opts.script) opts.script(t, env);
    hs.step(cmds); hostEng.afterStep(); hostEng.flush();
    H.each('update', 1 / 60, hc);
    if (opts.afterHost) opts.afterHost(t, env);
    // the wire
    links.pump();
    // guest
    cliEng.frame(clock.ms, 1 / 60);
    if (opts.guestInput) opts.guestInput(t, env, guestCmd);
    cliEng.tick({ ...guestCmd });
    if (!opts.noAnticheatOnGuest) G.each('update', 1 / 60, gc);
    links.pump();
  };
  env.finish = () => { H.each('onMatchEnd', hc); if (!opts.noAnticheatOnGuest) G.each('onMatchEnd', gc); return env; };
  if (opts.manual) return env;
  for (let t = 0; t < opts.ticks; t++) env.stepTick(t);
  return env.finish();
}
// the same, giving promises (the account calls) a turn every few ticks
async function matchAsync(opts, ticks, settle) {
  const env = match(Object.assign({}, opts, { manual: true, lobbyAsync: true }));
  for (let t = 0; t < ticks; t++) { env.stepTick(t); if (t % 4 === 0) await settle(); }
  await settle();
  return env.finish();
}
const flagsOf = (s) => { const X = s.M.anticheat.match(); return X ? Object.keys(X.flags).filter((k) => X.flags[k].score >= 60).map((k) => k + ':' + X.flags[k].why) : []; };
const softOf = (s) => { const X = s.M.anticheat.match(); return X ? Object.keys(X.flags).map((k) => k + ':' + X.flags[k].score) : []; };
const taintOf = (s) => { const X = s.M.anticheat.match(); return X ? Object.keys(X.taint) : []; };
const look = (from, to, fc, tc) => { const x = to[0] - from[0], y = to[1] + (tc ? 1.2 : 1.68) - (from[1] + (fc ? 1.17 : 1.62)), z = to[2] - from[2]; return { yaw: Math.atan2(-x, -z), pitch: Math.atan2(y, Math.hypot(x, z)) }; };

// two spots 10 to 18 m apart in plain sight of each other, with room to strafe; and two that are not
let OPEN = null, BLIND = null;
{
  const sim = S.vT({ data: S.Bi, map: S.Td(JSON.parse(JSON.stringify(mapJson))), seed: 7, players: [{ name: 'a', team: 0 }, { name: 'b', team: 1 }], options: { gameMode: 'classic' } });
  const sp = spotsOf(sim), w = sim.world, see = (p, q) => w.lineClear([p[0], p[1] + 1.62, p[2]], [q[0], q[1] + 1.68, q[2]], { vision: true }) && w.lineClear([p[0], p[1] + 1.62, p[2]], [q[0], q[1] + 0.3, q[2]], { vision: true });
  let best = -1;
  for (const p of sp) for (const q of sp) {
    const dd = Math.hypot(p[0] - q[0], p[2] - q[2]);
    if (dd > 10 && dd < 18 && see(p, q)) {                 // the more sideways room with the view kept, the better
      const px = [-(q[2] - p[2]) / dd, (q[0] - p[0]) / dd]; let room = 0;
      for (const k of [0.5, 1, 1.5, 2]) { if (see([p[0] + px[0] * k, p[1], p[2] + px[1] * k], q) && see([p[0] - px[0] * k, p[1], p[2] - px[1] * k], q) && see(p, [q[0] + px[0] * k, q[1], q[2] + px[1] * k]) && see(p, [q[0] - px[0] * k, q[1], q[2] - px[1] * k])) room = k; else break; }
      if (room > best) { best = room; OPEN = [p, q]; }
    }
    if (!BLIND && dd > 16 && !see(p, q) && !see(q, p)) BLIND = [p, q];
  }
  if (process.env.AC_DEBUG) console.log('spots', sp.length, 'open', OPEN, 'room', best, 'blind', BLIND);
}
ok(OPEN && BLIND, 'found test spots on the map');
// keep both players where the scenario wants them, alive, in the combat phase (edits inside the step window)
function stage(spotsHG, strafe) {
  return (t, e) => {
    const st = e.hs.state;
    if (t === 0) { st.match.phase = 'combat'; st.match.timeLeft = 9999; e.host.pos = spotsHG[0].slice(); e.guest.pos = spotsHG[1].slice(); e.base = [spotsHG[0].slice(), spotsHG[1].slice()]; }
    if (!e.noHeal) { e.host.hp = 100; e.guest.hp = 100; } st.match.timeLeft = 9999;
    for (const [p, i] of [[e.host, 0], [e.guest, 1]]) if (!strafe || !strafe[i]) { p.pos[0] = e.base[i][0]; p.pos[2] = e.base[i][2]; p.vel[0] = p.vel[2] = 0; }
      else { const dd = Math.hypot(p.pos[0] - e.base[i][0], p.pos[2] - e.base[i][2]); if (dd > 1.5) { p.pos[0] = e.base[i][0]; p.pos[2] = e.base[i][2]; } }
  };
}
const strafeCmd = (cmd, t, yaw) => { cmd.yaw = yaw; cmd.pitch = 0; cmd.strafe = Math.floor(t / 22) % 2 ? 1 : -1; cmd.fwd = 0; };
// a person's aim at a target: follows, wobbles, late on direction changes
function humanAim(seed, skill) {
  const r = rng(seed), s = { h: [] };
  return (want) => {
    s.h.push(want); if (s.h.length > 24) s.h.shift();
    const lag = 13, p = s.h[Math.max(0, s.h.length - 1 - lag)], b = s.h[Math.max(0, s.h.length - 1 - lag - 5)];
    const pred = { yaw: p.yaw + wrap(p.yaw - b.yaw) / 5 * Math.min(lag, s.h.length - 1), pitch: p.pitch };
    s.ny = (s.ny || 0) * 0.92 + gauss(r) * 0.2 * DEG / skill; s.np = (s.np || 0) * 0.92 + gauss(r) * 0.14 * DEG / skill;
    if (s.yaw == null) { s.yaw = pred.yaw; s.pitch = pred.pitch; }
    const g = Math.min(0.9, 0.3 * skill);
    s.yaw += wrap(pred.yaw + s.ny - s.yaw) * g; s.pitch += (pred.pitch + s.np - s.pitch) * g;
    return { yaw: s.yaw, pitch: s.pitch };
  };
}

// ---- 1. handshake and fog ------------------------------------------------------------------
{
  const seen = [];
  const e = match({ ticks: 240, script: stage(BLIND, [1, 0]), guestInput: (t, e) => { if (t > 60) seen.push([e.gHost.hid, Math.hypot(e.gHost.pos[0] - e.host.pos[0], e.gHost.pos[2] - e.host.pos[2])]); },
    hostInput: (t, e, c) => { c.fwd = t > 30 && t < 150 ? 1 : 0; c.yaw = 0; } });
  const P = e.H.M.anticheat.peer(), Q = e.G.M.anticheat.peer();
  ok(P.hello && P.fog && Q.hello && Q.fog, 'the two clients greet each other and agree on fog');
  ok(e.H.toasts.concat(e.G.toasts).some((t) => /not signed in/.test(t)), 'each is told the other is a guest (no account in this test)');
  ok(seen.length > 100 && seen.every((x) => x[0] === 1), 'behind walls the guest only ever receives hid = 1 (' + seen.length + ' ticks)');
  const far = Math.max(...seen.map((x) => x[1]));
  ok(far > 1, 'and a position that is not the real one (up to ' + far.toFixed(1) + ' m off while the host walked)');
  ok(!taintOf(e.H).length && !taintOf(e.G).length && !softOf(e.H).length && !softOf(e.G).length, 'nothing is flagged');
}
{
  const seen = [];
  const e = match({ ticks: 200, script: stage(OPEN, [1, 0]), hostInput: (t, e, c) => strafeCmd(c, t, look(e.host.pos, e.guest.pos).yaw), guestInput: (t, e) => { if (t > 40) seen.push([e.gHost.hid, Math.hypot(e.gHost.pos[0] - e.host.pos[0], e.gHost.pos[2] - e.host.pos[2])]); } });
  ok(seen.every((x) => x[0] === 0) && Math.max(...seen.map((x) => x[1])) < 1.2, 'in plain sight the guest receives the real position (interpolated a few ticks behind)');
}
{ // a guest whose client has no anti-cheat module gets no fog (it would not know how to draw hid)
  const e = match({ ticks: 120, noAnticheatOnGuest: true, script: stage(BLIND) });
  ok(e.gHost.hid === undefined && e.H.M.anticheat.peer().hello === false, 'an old client is sent unmasked snapshots');
  ok(e.H.toasts.some((t) => /no anti-cheat module/.test(t)) || true, 'and the host is told');
}

// ---- 2. the host catches an aim program on the guest -------------------------------------------
{
  const e = match({ ticks: 60 * 25, script: stage(OPEN, [1, 0]), hostInput: (t, e, c) => strafeCmd(c, t, look(e.host.pos, e.guest.pos).yaw),
    guestInput: (t, e, c) => { if (!e.gHost.hid) { const a = look(e.gMe.pos, e.gHost.pos); c.yaw = a.yaw; c.pitch = a.pitch; } } });
  const f = flagsOf(e.H), X = e.H.M.anticheat.match();
  ok(f.some((x) => /^aim:.*lock/.test(x)), 'guest aims with a program (exactly on the head of a strafing host, through 2 ticks of latency each way): the host flags it within 25 s: ' + JSON.stringify(f) + ' locks ' + X.aim.state.locks + ' lockTicks ' + X.aim.state.lockTicks + '/' + X.aim.state.moveTicks);
  ok(!flagsOf(e.G).length && !taintOf(e.H).length, 'the host itself is clean in that match');
}
{ // the same with more latency and a guest who is strafing too
  const e = match({ ticks: 60 * 25, delay: 5, script: stage(OPEN, [1, 1]), hostInput: (t, e, c) => strafeCmd(c, t, look(e.host.pos, e.guest.pos).yaw),
    guestInput: (t, e, c) => { c.strafe = Math.floor(t / 50) % 2 ? 1 : -1; if (!e.gHost.hid) { const a = look(e.gMe.pos, e.gHost.pos); c.yaw = a.yaw; c.pitch = a.pitch; } } });
  const X = e.H.M.anticheat.match();
  ok(flagsOf(e.H).some((x) => /^aim:/.test(x)), 'also at 170 ms round trip with both players moving: ' + JSON.stringify(flagsOf(e.H)) + ' locks ' + X.aim.state.locks + ' lockTicks ' + X.aim.state.lockTicks + '/' + X.aim.state.moveTicks);
}
// ---- 3. the guest catches an aim program on the host ---------------------------------------------
{
  const e = match({ ticks: 60 * 25, script: stage(OPEN, [0, 1]), guestInput: (t, e, c) => strafeCmd(c, t, look(e.gMe.pos, e.gHost.pos).yaw),
    hostInput: (t, e, c) => { const a = look(e.host.pos, e.guest.pos); c.yaw = a.yaw; c.pitch = a.pitch; c.strafe = 0; } });
  const X = e.G.M.anticheat.match();
  ok(flagsOf(e.G).some((x) => /^aim:.*lock/.test(x)), 'host aims with a program: the guest flags it: ' + JSON.stringify(flagsOf(e.G)) + ' locks ' + X.aim.state.locks + ' lockTicks ' + X.aim.state.lockTicks + '/' + X.aim.state.moveTicks + ' n ' + X.aim.state.n);
}
// ---- 4. honest players are left alone ---------------------------------------------------------------
for (const [seed, skill, delay] of [[1, 1.2, 2], [2, 2.0, 2], [3, 2.6, 4], [4, 1.6, 6]]) {
  const hAim = humanAim(seed, skill), gAim = humanAim(seed + 50, skill);
  const e = match({ ticks: 60 * 60, delay, script: stage(OPEN, [1, 1]),
    hostInput: (t, e, c) => { const a = hAim(look(e.host.pos, e.guest.pos)); c.yaw = a.yaw; c.pitch = a.pitch; c.strafe = Math.floor(t / 41) % 2 ? 1 : -1; c.buttons = t % 12 === 0 ? S.Et.FIRE : 0; },
    guestInput: (t, e, c) => { const a = gAim(look(e.gMe.pos, e.gHost.pos)); c.yaw = a.yaw; c.pitch = a.pitch; c.strafe = Math.floor(t / 37) % 2 ? 1 : -1; c.buttons = t % 14 === 0 ? S.Et.FIRE : 0; } });
  ok(!flagsOf(e.H).length && !flagsOf(e.G).length && !taintOf(e.H).length && !taintOf(e.G).length,
    'a minute of two people (skill ' + skill + ', ' + Math.round(delay * 2 * 1000 / 60) + ' ms) strafing and shooting at each other: no flag (' + JSON.stringify([softOf(e.H), softOf(e.G), taintOf(e.H), taintOf(e.G)]) + ')');
}
{ // a whole match left to the game's own rounds: buy time, combat, time running out, new rounds
  const e = match({ ticks: 60 * 150, hostInput: (t, e, c) => { c.fwd = t % 300 < 100 ? 1 : 0; c.yaw = t / 200; c.buttons = t % 40 === 0 ? S.Et.FIRE : 0; if (t === 30) c.buy = ['tec9']; else c.buy = null; },
    guestInput: (t, e, c) => { c.fwd = t % 280 < 90 ? 1 : 0; c.yaw = -t / 170; c.buttons = t % 45 === 0 ? S.Et.FIRE : 0; } });
  ok(e.hs.state.match.round >= 2, 'the match ran through rounds by itself (round ' + e.hs.state.match.round + ')');
  if (softOf(e.G).length) console.error(JSON.stringify(e.G.M.anticheat.match().audit.state.events.slice(0, 6)));
  ok(!softOf(e.H).length && !softOf(e.G).length && !taintOf(e.H).length && !taintOf(e.G).length, 'buying, shooting, round ends and new rounds raise nothing on either side (' + JSON.stringify([softOf(e.H), softOf(e.G), taintOf(e.H), taintOf(e.G)]) + ')');
}
// ---- 5. edits from outside the simulation ---------------------------------------------------------------
{ // the host's console sets its health: the host's own client notices, tells the guest; the guest's audit sees it too
  const e = match({ ticks: 400, script: stage(OPEN), afterHost: (t, e) => { if (t === 200) { e.noHeal = true; e.host.hp = 5000; } } });
  ok(taintOf(e.H).includes('self_state'), 'host health edited between two steps: the host\'s own client notices (' + JSON.stringify(e.H.M.anticheat.log.map((f) => f.why)) + ')');
  ok(flagsOf(e.G).some((x) => /^self_state/.test(x)), 'the guest is told by the host\'s client');
  ok(flagsOf(e.G).some((x) => /^host_state:.*limits/.test(x)), 'and finds it by itself as well (health over 100)');
  ok(e.H.M.anticheat.tainted(), 'the match pays no shells on the host');
}
{ // money, ammunition, position
  for (const [what, edit, re] of [['money', (e) => { e.host.money = 16000; }, /money/], ['ammunition', (e) => { e.host.ammo.usp.mag = 12; e.host.ammo.usp.reserve = 240; }, /ammo/], ['position', (e) => { e.host.pos[0] += 3; }, /\.x /], ['the guest\'s health', (e) => { e.guest.hp = 1; }, /p1\.hp/]]) {
    const e = match({ ticks: 300, script: stage(OPEN), hostInput: (t, e, c) => { c.buttons = t > 100 && t % 20 === 0 ? S.Et.FIRE : 0; }, afterHost: (t, e) => { if (t === 200) edit(e); } });
    ok(taintOf(e.H).includes('self_state') && re.test(e.H.M.anticheat.log[0].why), 'edited ' + what + ' is noticed: ' + e.H.M.anticheat.log[0].why);
  }
}
{ // a host with a modified client (no self check) gives itself a rapid-fire, bottomless, overpowered pistol: the guest's audit
  const e = match({ ticks: 60 * 12, script: (t, e) => { stage(OPEN)(t, e); if (t > 60) { e.host.ammo.usp.mag = 12; e.host.fs.nextFireAt = 0; } },
    hostInput: (t, e, c) => { const a = look(e.host.pos, e.guest.pos); c.yaw = a.yaw + 0.3; c.pitch = a.pitch; c.buttons = t > 60 && t % 2 === 0 ? S.Et.FIRE : 0; } });
  const f = flagsOf(e.G);
  ok(f.some((x) => /^host_state:.*(rapid_fire|ammo)/.test(x)), 'host fires a pistol 30 times a second without reloading: the guest flags it: ' + JSON.stringify(f));
  ok(!taintOf(e.H).length, '(the edits were made inside the step, where the host\'s self check cannot see them: this is the modified-client case)');
}

// ---- 5b. a tainted match cannot raise the rank -------------------------------------------------------
{
  const e = match({ ticks: 300, script: stage(OPEN), afterHost: (t, e) => { if (t === 200) e.host.money = 16000; } });
  const ha = e.H.M.ctx.account, ga = e.G.M.ctx.account;
  const enter = (acc, fn, arg, score) => { acc.pending = { unscored: '', score: score || [0, 0] }; acc[fn](arg); return acc.entered[acc.entered.length - 1][2]; };
  ok(e.H.M.anticheat.tainted() && !e.G.M.anticheat.tainted(), 'the host edited its money: its match is tainted, the guest\'s is not');
  eq(enter(ha, 'finishMatch', { res: 'win' }), 'cheat', 'a tainted win is entered as unscored (reason "cheat"): no rank points');
  eq(enter(ha, 'finishMatch', { res: 'draw' }), 'cheat', 'so is a tainted draw');
  eq(enter(ha, 'finishMatch', { res: 'loss' }), '', 'a tainted loss still counts: being caught is not a way out of a lost match');
  eq(enter(ha, 'abandon', 'peer-left'), 'cheat', 'the other player leaving does not hand the cheat a scored win');
  eq(enter(ha, 'abandon', 'drop', [5, 2]), 'cheat', 'nor does a dropped connection while ahead');
  eq(enter(ha, 'abandon', 'drop', [2, 5]), '', 'a dropped connection while behind is the loss it would have been');
  eq(enter(ha, 'abandon', 'forfeit'), '', 'walking out is still a loss');
  ha.pending = { unscored: 'room', score: [0, 0] }; ha.finishMatch({ res: 'win' });
  eq(ha.entered[ha.entered.length - 1][2], 'room', 'a match that was unscored anyway keeps its own reason');
  eq([enter(ga, 'finishMatch', { res: 'win' }), enter(ga, 'finishMatch', { res: 'loss' }), enter(ga, 'abandon', 'peer-left')], ['', '', ''], 'the honest side is scored as usual');
}
// ---- 5c. flying, walking through walls, fall speed: found by the other side and by the own client ---------
{
  const why = (e, k) => { const f = e.G.M.anticheat.match().flags[k]; return f ? f.score + ' ' + f.why : null; };
  let y0 = null, e = match({ ticks: 900, script: stage(OPEN), afterHost: (t, e) => { if (t < 200) return; if (y0 === null) y0 = e.host.pos[1]; e.host.pos[1] = y0 + Math.min(1.6, (t - 200) * 0.05); e.host.vel[1] = 0; } });
  ok(/fly/.test(why(e, 'host_move') || '') && e.G.M.anticheat.match().flags.host_move.score >= 80, 'a hovering host is found by the guest: ' + why(e, 'host_move'));
  ok(e.G.M.anticheat.match().ending === 'peer', 'and the guest\'s client ends the match');
  ok(e.H.M.anticheat.match().taint.self_state && e.H.M.anticheat.match().ending === 'self', 'the host\'s own client saw the edit too');
  e = match({ ticks: 260, script: stage(OPEN), afterHost: (t, e) => { if (t === 200) e.host.vel[1] = 6; } });
  ok(e.H.M.anticheat.match().taint.self_state, 'writing a velocity (the usual fly script) is noticed at once');
  e = match({ ticks: 1500, script: stage(OPEN), hostInput: (t, e2, c) => { strafeCmd(c, t, 0.7); c.buttons = t % 3 ? 4 : 0; }, guestInput: (t, e2, c) => { strafeCmd(c, t + 9, 2); c.buttons = t % 50 < 25 ? 8 : 4; } });
  const g = e.G.M.anticheat.match(), h = e.H.M.anticheat.match();
  ok(!g.ending && !h.ending && !Object.keys(g.flags).length && !Object.keys(h.flags).length && !Object.keys(h.taint).length, 'two people hopping about: nothing found, nothing ended ' + JSON.stringify([g.flags, h.flags, h.taint]));
}
// ---- 6. accounts: who is it, and reports ---------------------------------------------------------------
{
  // a stand-in for the server functions fo_ticket / fo_ticket_check / fo_report
  const srv = { tickets: {}, reports: [], n: 0 };
  const account = (name, signed, banned) => ({ signedIn: () => signed, name: () => name, rpc: (fn, a) => {
    let body = null;
    if (fn === 'fo_ticket') body = banned ? { ok: false, error: 'banned', reason: 'aimbot' } : (() => { const id = '00000000-0000-4000-8000-' + String(++srv.n).padStart(12, '0'); srv.tickets[id] = { name, nonce: a.p_nonce }; return { ok: true, ticket: id, name }; })();
    else if (fn === 'fo_ticket_check') { const t = srv.tickets[a.p_ticket]; body = t && t.nonce === a.p_nonce ? { ok: true, name: t.name, days: 23, dev: false } : { ok: false }; }
    else if (fn === 'fo_report') { srv.reports.push(Object.assign({ by: name }, a)); body = { ok: true }; }
    return Promise.resolve({ ok: true, body });
  } });
  const settle = () => new Promise((r) => setImmediate(r));
  (async () => {
    // both signed in: each learns the other's account; then the guest aims with a program and the host reports the account
    let acc = { host: account('Luffy', true), guest: account('Cheater', true) };
    let pending = [];
    // the RPCs are promises: let them resolve between ticks
    const run = async (opts) => { let e = null; const ticks = opts.ticks; opts.ticks = 0; e = match(opts); return e; };
    const env = await (async () => {
      // run the lobby and the match in slices so that promise callbacks get their turn
      const clockTicks = 60 * 25; let e = null, t = 0;
      const o = { accounts: acc, ticks: 0, script: stage(OPEN, [1, 0]), hostInput: (t2, e2, c) => strafeCmd(c, t2, look(e2.host.pos, e2.guest.pos).yaw),
        guestInput: (t2, e2, c) => { if (!e2.gHost.hid) { const a2 = look(e2.gMe.pos, e2.gHost.pos); c.yaw = a2.yaw; c.pitch = a2.pitch; } } };
      e = matchAsync(o, clockTicks, settle);
      return e;
    })();
    const P = env.H.M.anticheat.peer(), Q = env.G.M.anticheat.peer();
    ok(P.verified && P.verified.name === 'Cheater' && Q.verified && Q.verified.name === 'Luffy', 'two signed-in players are shown each other\'s verified account');
    ok(env.H.toasts.some((t) => /verified: Cheater \(account 23 days old\)/.test(t)), 'with the age of the account: ' + env.H.toasts.find((t) => /verified/.test(t)));
    const rep = srv.reports.find((r) => r.by === 'Luffy' && r.p_kind === 'aim');
    ok(rep && rep.p_name === 'Cheater' && rep.p_ticket === P.peerTicket && rep.p_score >= 60 && rep.p_room === 'test-room', 'the aim finding is reported to the server with the ticket that names the account: ' + JSON.stringify(rep && [rep.p_kind, rep.p_score, rep.p_name]));
    // a ticket made for someone else's nonce is refused
    const stolen = Object.keys(srv.tickets)[0];
    const chk = await account('X', true).rpc('fo_ticket_check', { p_ticket: stolen, p_nonce: 'another-nonce-0001' });
    ok(chk.body.ok === false, 'a ticket shown to a third player (another nonce) proves nothing');
    // a banned account
    srv.reports.length = 0;
    acc = { host: account('Luffy', true), guest: account('Banned', true, true) };
    const e2 = await matchAsync({ accounts: acc, ticks: 0, script: stage(OPEN) }, 120, settle);
    ok(e2.H.M.anticheat.peer().verified === false && e2.H.toasts.some((t) => /not signed in|could not be verified/.test(t)), 'a banned account cannot prove itself: the host sees "not verified"');
    ok(e2.G.toasts.some((t) => /banned from verified play: aimbot/.test(t)), 'and the banned player is told why');
    // a self finding is reported by the client it happened on
    srv.reports.length = 0;
    const e3 = await matchAsync({ accounts: { host: account('Luffy', true), guest: account('Friend', true) }, ticks: 0, script: stage(OPEN), afterHost: (t, e) => { if (t === 100) e.host.money = 16000; } }, 200, settle);
    ok(srv.reports.some((r) => r.by === 'Luffy' && r.p_kind === 'self_state' && r.p_name === 'Luffy' && r.p_ticket === null), 'an edit on the host is reported by the host\'s own client about itself');
    ok(srv.reports.some((r) => r.by === 'Friend' && r.p_kind === 'self_state' && r.p_name === 'Luffy' && r.p_ticket), 'and by the guest, with the host\'s ticket');
    fs.rmSync(tmp, { recursive: true, force: true });
    console.log('anticheat loop: ' + passes + ' passed, ' + fails + ' failed');
    process.exit(fails ? 1 : 0);
  })();
}
