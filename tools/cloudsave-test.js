#!/usr/bin/env node
// One account on several devices (src/meta/cloudsave.js, account.js, cloudacct.js): several
// simulated browsers share one small stand-in for the server. No network, no real account.
// usage: node tools/cloudsave-test.js
const fs = require('fs'), path = require('path');
let fails = 0, passes = 0;
const ok = (c, m) => { if (c) passes++; else { fails++; console.error('FAIL ' + m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + ' (got ' + JSON.stringify(a) + ', want ' + JSON.stringify(b) + ')');
const code = ['cloudsave', 'account', 'cloudacct'].map((n) => fs.readFileSync(path.join(__dirname, '../src/meta/' + n + '.js'), 'utf8'));
const clone = (o) => JSON.parse(JSON.stringify(o));
let clock = Date.parse('2026-12-25T08:00:00Z');
class FakeDate extends Date { constructor(...a) { if (a.length) super(...a); else super(clock); } static now() { return clock; } }

// ---- server: the profiles table with the two rules that matter (own row, "only if it still is that copy") ----
const srv = { row: { username: 'luffy', is_dev: false, data: {}, updated_at: '2026-12-01T00:00:00+00:00' }, writes: 0, conflicts: 0, race: null };
const jsonb = (o) => Array.isArray(o) ? o.map(jsonb) : o && typeof o === 'object' ? Object.fromEntries(Object.keys(o).sort((a, b) => a.length - b.length || (a < b ? -1 : 1)).map((k) => [k, jsonb(o[k])])) : o; // the database reorders keys
function serve(dev, url, opt) {
  const u = new URL(url), body = opt.body ? JSON.parse(opt.body) : null;
  const res = (s, b) => Promise.resolve({ ok: s < 300, status: s, text: () => Promise.resolve(b == null ? '' : JSON.stringify(b)) });
  if (dev.offline) return Promise.reject(new Error('offline'));
  const tokens = { access_token: 'a', refresh_token: 'r', expires_in: 3600, user: { id: 'u1' } };
  if (u.pathname === '/auth/v1/token') return dev.revoked && !/password/.test(u.search) ? res(400, { error_code: 'refresh_token_not_found' }) : res(200, tokens);
  if (u.pathname === '/auth/v1/logout') return res(204);
  if (u.pathname !== '/rest/v1/profiles') return res(404, {});
  if (opt.method === 'GET') return res(200, [clone(srv.row)]);
  if (srv.race) { const f = srv.race; srv.race = null; f(); }                       // another device writes in between
  if (u.searchParams.get('updated_at') !== 'eq.' + srv.row.updated_at) { srv.conflicts++; return res(200, []); }
  if (JSON.stringify(body.data).length > 65536) return res(400, { message: 'profiles_data_size' });
  srv.row = Object.assign({}, srv.row, { data: jsonb(body.data), updated_at: body.updated_at.replace('Z', '+00:00') }); srv.writes++;
  if (dev.lose) { dev.lose = false; return Promise.reject(new Error('the answer got lost')); }
  return res(200, [{ updated_at: srv.row.updated_at }]);
}

// ---- the part of the base game that keeps rank saves, with its check for damaged saves ----
const KEY = 'faceoff.acct.v1';
function damaged(s) { let q = -1; for (const e of s.history) { if (!(e.seq > q)) return 'history'; q = e.seq; } if (s.rank.rp !== s.rank.base.rp + s.history.reduce((a, e) => a + e.d, 0)) return 'ledger'; return s.rank.rp < 0 ? 'range' : ''; }
function baseGame(ls) {
  const read = () => JSON.parse(ls.getItem(KEY) || '{"current":null,"list":[]}'), put = (i) => ls.setItem(KEY, JSON.stringify(i));
  const blank = (id, name) => ({ v: 1, id, kind: 'local', name, face: '', sk: 'k', createdAt: 1, updatedAt: clock, rank: { rp: 0, mmr: 1000, peak: 0, placed: 0, shield: 0, floorLosses: 0, games: 0, base: { rp: 0, seq: 0 } }, stats: { matches: 0, wins: 0, losses: 0, draws: 0, kills: 0, weapons: {}, net: { matches: 0, wins: 0, losses: 0, draws: 0 }, bot: { matches: 0, wins: 0, losses: 0, draws: 0 }, streak: 0, bestStreak: 0 }, history: [], curve: [], pending: null });
  const db = {
    index: () => read(), load: (id) => ({ save: JSON.parse(ls.getItem(KEY + '.' + id)) }),
    write(s) { const d = damaged(s); if (d) ok(false, 'the base game would call this save damaged: ' + d); s.updatedAt = clock; ls.setItem(KEY + '.' + s.id, JSON.stringify(s)); const i = read(); if (!i.list.some((x) => x.id === s.id)) i.list.push({ id: s.id }); put(i); return s; },
    create: ({ id, name }) => db.write(blank(id || 'l:x' + Math.random(), name)), markMerged() {}
  };
  let cur = read().current ? db.load(read().current).save : db.create({ id: 'l:guest', name: 'guest' }); const subs = [];
  const A = { store: db, inMatch: false, me: () => cur, save: () => cur, on: (f) => subs.push(f), beginMatch() {}, rename(n) { cur.name = n; db.write(cur); }, switchTo(id) { cur = db.load(id).save; const i = read(); i.current = id; put(i); return true; },
    // a finished match, the way the game books it
    play(mode, won, d, kills) { const r = cur.rank, s = cur.stats, k = won ? 'wins' : 'losses'; r.rp += d; r.peak = Math.max(r.peak, r.rp); r.games++; s.matches++; s[k]++; s[mode].matches++; s[mode][k]++; s.kills += kills; s.weapons.ak = (s.weapons.ak || 0) + kills; const last = cur.history[cur.history.length - 1]; cur.history.push({ seq: (last ? last.seq : r.base.seq) + 1, t: clock, mode, tag: mode === 'net' ? 'ranked' : 'bot', res: won ? 'win' : 'loss', d, dm: 5, map: 'dust' }); db.write(cur); subs.forEach((f) => f()); } };
  return A;
}

// ---- a browser ----
function device(name, mem) {
  const dev = { name, offline: false, lose: false, revoked: false, mem: mem || {} };
  const ls = { getItem: (k) => (k in dev.mem ? dev.mem[k] : null), setItem: (k, v) => { dev.mem[k] = String(v); }, removeItem: (k) => { delete dev.mem[k]; } };
  const reg = [], M = {
    T: (zh) => zh, fmt: (s) => s, esc: (s) => s, css() {}, register: (m) => reg.push(m), sfx() {}, toast() {}, ctx: { game: { inMatch: false }, account: baseGame(ls) },
    data: { shells: 0, earned: 0, sign: { last: '', streak: 0, total: 0 }, paints: ['stock'], equip: {}, tut: {}, knives: [], knife: 'stock', loadouts: { a: 1, b: 1 }, career: { matches: 0, kills: 0, weapons: {} } },
    save() { ls.setItem('faceoff.meta.v1', JSON.stringify(M.data)); }
  };
  if (dev.mem['faceoff.meta.v1']) M.data = JSON.parse(dev.mem['faceoff.meta.v1']);
  const root = { _foM: M, localStorage: ls, fetch: (u, o) => serve(dev, u, o), console: { warn(...a) { console.error(name, ...a); } }, location: { hostname: 'localhost', search: '' } };
  code.forEach((c) => new Function('globalThis', 'window', 'Date', 'AbortController', c)(root, root, FakeDate, undefined));
  Object.assign(dev, { M, A: M.account, ls, C: M.cloudsave, rankOf: () => M.ctx.account.save(), install: () => reg.forEach((m) => m.install()),
    kill(n) { M.data.career.kills += n; M.data.career.weapons.ak = (M.data.career.weapons.ak || 0) + n; M.data.career.matches++; M.save(); },
    zrec(wave, date) { const r = JSON.parse(ls.getItem('fo.zombie.records.v1') || '{"runs":[]}'); r.runs.unshift({ wave, kills: wave * 9, date }); r.best = r.runs.slice().sort((a, b) => b.wave - a.wave)[0]; ls.setItem('fo.zombie.records.v1', JSON.stringify(r)); M.account.touch(); },
    zday(day, wave, tries) { ls.setItem('fo.zombie.daily.v1', JSON.stringify({ [day]: { wave, kills: wave, tries } })); M.account.touch(); },
    zrun(run) { if (run) ls.setItem('fo.zombie.save.v1', JSON.stringify(run)); else ls.removeItem('fo.zombie.save.v1'); M.account.touch(); }, json: (k) => JSON.parse(ls.getItem(k)) });
  return dev;
}
const wait = () => new Promise((r) => setTimeout(r, 3));
async function sync(d) { clock += 1000; if (d.A.state.timer) { clearInterval(d.A.state.timer); } d.A.state.pull = true; const r = await d.A.push(); await wait(); return r; }
async function signIn(d) { clock += 1000; const r = await d.A.signIn('luffy', 'pass-123'); await wait(); await wait(); return r; }

(async () => {
  // ---- two devices, played on at the same time ----
  const a = device('A'), b = device('B');
  ok((await signIn(a)).ok, 'device A signs in'); a.kill(10); a.M.ctx.account.play('net', true, 25, 10); a.zrec(12, '2026-12-25T01:00'); a.zday('2026-12-25', 8, 2);
  await sync(a);
  await signIn(b);
  eq(b.M.data.career.kills, 10, 'device B goes on where A stopped: career'); eq(b.rankOf().rank.rp, 25, '... rank'); eq(b.json('fo.zombie.records.v1').best.wave, 12, '... zombie records'); eq(b.json('fo.zombie.daily.v1')['2026-12-25'].tries, 2, '... daily challenge');
  a.offline = true;
  a.kill(5); clock += 9; a.M.ctx.account.play('net', true, 20, 5); a.zrec(15, '2026-12-25T02:00'); a.zday('2026-12-25', 8, 3); a.M.data.loadouts.a = 7; a.M.save();
  ok(!(await sync(a)) && a.A.state.dirty, 'no connection on A: kept for later');
  b.kill(3); clock += 9; b.M.ctx.account.play('net', false, -10, 3); clock += 9; b.M.ctx.account.play('net', true, 22, 4); b.zrec(11, '2026-12-25T03:00'); b.zday('2026-12-25', 9, 3); b.M.data.loadouts.b = 9; b.M.save();
  ok(await sync(b), 'B sends its progress');
  a.offline = false; ok(await sync(a), 'A is back'); await sync(b);
  for (const d of [a, b]) {
    eq([d.M.data.career.kills, d.M.data.career.weapons.ak, d.M.data.career.matches], [18, 18, 3], d.name + ': kills of both devices add up');
    eq([d.rankOf().rank.rp, d.rankOf().stats.matches, d.rankOf().stats.kills, d.rankOf().history.length], [57, 4, 22, 4], d.name + ': rank and statistics of both');
    eq(damaged(d.rankOf()), '', d.name + ': the rank save is sound');
    eq(d.M.data.loadouts, { a: 7, b: 9 }, d.name + ': a setting changed on each side, both kept');
    eq(d.json('fo.zombie.records.v1').runs.length, 3, d.name + ': all zombie runs'); eq(d.json('fo.zombie.records.v1').best.wave, 15, d.name + ': best run');
    eq(d.json('fo.zombie.daily.v1')['2026-12-25'], { wave: 9, kills: 9, tries: 4 }, d.name + ': daily: best result, all tries');
  }
  let w = srv.writes; await sync(a); await sync(b); await sync(a); await sync(b); eq(srv.writes, w, 'nothing changed: nothing is written, the devices do not answer each other');

  // ---- the other device writes between reading and writing; the answer to a write gets lost ----
  b.kill(2); clock += 1000; a.kill(4);
  srv.race = () => { const d = clone(srv.row.data); d.career.kills += 100; srv.row = Object.assign({}, srv.row, { data: d, updated_at: '2026-12-25T09:00:00.5+00:00' }); };
  let c0 = srv.conflicts; ok(await sync(a), 'overtaken, joined, sent again'); eq([srv.conflicts - c0, srv.row.data.career.kills], [1, 122], 'neither side is lost');
  a.kill(6); a.lose = true; ok(!(await sync(a)), 'the answer got lost'); eq(srv.row.data.career.kills, 128, 'but it had arrived');
  a.kill(1); ok(await sync(a), 'the next one goes through'); eq([srv.row.data.career.kills, a.M.data.career.kills], [129, 129], 'and nothing counts twice');
  a.kill(1); a.lose = true; await sync(a); const a2 = device('A', a.mem); a2.install(); await wait(); await wait(); await wait(); clearInterval(a2.A.state.timer);
  eq([srv.row.data.career.kills, a2.M.data.career.kills], [130, 130], 'also after closing the page in between');
  a.lose = true; a2.kill(1); a2.lose = true; await sync(a2); await sync(b); eq(b.M.data.career.kills, 133, 'B adds its own while A waits'); await sync(a2); eq([a2.M.data.career.kills, srv.row.data.career.kills], [133, 133], 'A: lost answer and another device in between');

  // ---- a match is running: nothing is changed under the player ----
  b.kill(5); await sync(b); a2.M.ctx.game.inMatch = true; a2.kill(2);
  ok(!(await sync(a2)) && a2.M.data.career.kills === 135 && srv.row.data.career.kills === 138, 'another device\'s progress waits until the match is over');
  a2.M.ctx.game.inMatch = false; ok(await sync(a2), 'then it is joined'); eq([a2.M.data.career.kills, srv.row.data.career.kills], [140, 140], 'with both');

  // ---- the zombie run in progress ----
  const run = (wave, at, seed) => ({ v: 1, seed: seed || 5, savedAt: at, zm: { wave } });
  a2.zrun(run(6, 100)); await sync(a2); await sync(b); eq(b.json('fo.zombie.save.v1').zm.wave, 6, 'a run started on A goes on on B');
  b.zrun(run(9, 200)); await sync(b); await sync(a2); eq(a2.json('fo.zombie.save.v1').zm.wave, 9, 'and back');
  b.zrun(null); await sync(b); await sync(a2); eq(a2.json('fo.zombie.save.v1'), null, 'finished on B: gone on A as well');

  // ---- signing out without a connection keeps the unsent part for the next time ----
  a2.offline = true; a2.kill(10); a2.zrec(20, '2026-12-25T05:00'); await a2.A.signOut(); await wait();
  ok(!a2.A.signedIn() && a2.M.data.career.kills === 0 && a2.json('fo.zombie.records.v1') === null, 'signed out: the next person sees nothing of it');
  b.kill(1); await sync(b); a2.offline = false; await signIn(a2);
  eq([a2.M.data.career.kills, srv.row.data.career.kills, a2.json('fo.zombie.records.v1').best.wave], [151, 151, 20], 'signed in again: the unsent part is there, joined with B');
  // the session was ended by the server
  a2.kill(3); a2.revoked = true; a2.A.state.session.exp = 0; await sync(a2); ok(!a2.A.signedIn(), 'the session has ended'); a2.revoked = false; await signIn(a2); eq(srv.row.data.career.kills, 154, 'nothing lost there either');

  // ---- the connection drops right after signing in: a guest's things do not end up in the account ----
  const g = device('G'); g.M.data.career.kills = 9000; g.M.data.shells = 5; g.M.save(); const f0 = g.A.state; let gets = 0;
  g.offline = false; const p = g.A.signIn('luffy', 'pass-123'); g.offline = true; await p; await wait(); ok(f0.entering !== null, 'the account\'s progress could not be read');
  g.offline = false; await sync(g); await wait(); eq([g.M.data.career.kills, srv.row.data.career.kills], [154, 154], 'read later, not mixed with the guest\'s');

  // ---- a browser that last ran the version before this one: no record of what both sides agreed on ----
  const old = device('O', clone(b.mem)); delete old.mem['faceoff.sync.base.v1']; old.M.data.career.kills = 150; old.M.data.loadouts.a = 1; old.M.save(); old.install(); await wait(); await wait(); clearInterval(old.A.state.timer);
  eq([old.M.data.career.kills, old.M.data.loadouts.a], [154, 7], 'the larger numbers and the account\'s settings are used');

  // ---- size, and things this version does not know ----
  srv.row.data.future = { x: 1 }; srv.row.data.next = { v: 1, games: 3 }; srv.row.updated_at = '2026-12-25T10:00:00+00:00';
  b.M.data.telemetry = { history: Array.from({ length: 12 }, (_, i) => ({ at: '2026-12-' + (10 + i), map: 'm', score: '1', kills: i, damage: 1, timeline: 'x'.repeat(5200) })) }; b.zrun(Object.assign(run(3, 900), { big: 'y'.repeat(30000) })); b.M.save();
  ok(await sync(b), 'a save that is too long is shortened, not refused'); ok(b.M.data.telemetry.history[11].timeline && b.json('fo.zombie.save.v1').big, 'but only the copy that is sent');
  eq([srv.row.data.future, srv.row.data.next], [{ x: 1 }, { v: 1, games: 3 }], 'fields of newer versions are carried along');
  w = srv.writes; await sync(b); await sync(b); eq(srv.writes, w, 'and it is not sent again and again');

  // ---- the account was joined with another one and split again: the server's copy is the restored one ----
  srv.row = { username: 'luffy', is_dev: false, data: {}, updated_at: '2026-12-01T00:00:00+00:00' };
  { const p = device('J1'), q = device('J2'); await signIn(p); await signIn(q); p.kill(10); p.M.ctx.account.play('net', true, 25, 5); await sync(p); await sync(q);
    const before = clone(srv.row.data); clock += 1000; p.kill(90); p.M.ctx.account.play('net', true, 20, 5); await sync(p); await sync(q); eq(q.M.data.career.kills, 100, 'J2 has the joined progress');
    clock += 1000; q.kill(3); srv.row = Object.assign({}, srv.row, { data: Object.assign(before, { undo: clock }), updated_at: new Date(clock).toISOString().replace('Z', '+00:00') });
    await sync(q); await sync(p); for (const d of [p, q]) eq([d.M.data.career.kills, d.rankOf().rank.rp, d.rankOf().stats.matches, damaged(d.rankOf())], [10, 25, 1, ''], d.name + ': takes the restored copy whole');
    p.kill(2); await sync(p); q.kill(4); await sync(q); await sync(p); eq([p.M.data.career.kills, q.M.data.career.kills, srv.row.data.undo > 0], [16, 16, true], 'after that both devices add up as before'); }

  // ---- many random steps on three devices: every kill and every rank point is counted exactly once ----
  srv.row = { username: 'luffy', is_dev: false, data: {}, updated_at: '2026-12-01T00:00:00+00:00' };
  let seed = 7; const rnd = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; };
  const ds = [device('R1'), device('R2'), device('R3')]; for (const d of ds) await signIn(d);
  let kills = 0, rp = 0, games = 0;
  for (let i = 0; i < 700; i++) {
    const d = ds[rnd(3)], what = rnd(10); clock += 37;
    if (what < 3) { const n = 1 + rnd(9); kills += n; d.kill(n); } else if (what < 5) { const q = 5 + rnd(20); if (games < 120) { rp += q; games++; d.M.ctx.account.play('net', true, q, 1); } }
    else if (what === 5) d.offline = !d.offline; else if (what === 6) d.lose = true; else if (what === 7) { d.A.state.pull = false; clock += 1000; await d.A.push(); await wait(); } else await sync(d);
  }
  for (const d of ds) { d.offline = false; d.lose = false; } for (let i = 0; i < 2; i++) for (const d of ds) await sync(d);
  for (const d of ds) eq([d.M.data.career.kills, d.rankOf().rank.rp, d.rankOf().stats.matches, damaged(d.rankOf())], [kills, rp, games, ''], d.name + ' after 700 random steps (' + srv.conflicts + ' conflicts so far)');

  console.log('cloudsave: ' + passes + ' passed, ' + fails + ' failed');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
