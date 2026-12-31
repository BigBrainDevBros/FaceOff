#!/usr/bin/env node
// The rank of a signed-in account is kept by the server (tools/rank.sql). This runs
// src/meta/cloudsave.js, account.js, cloudacct.js and rank.js in simulated browsers against a
// small stand-in for the server and checks the game's side: every ranked match is registered
// and reported, the rank shown is the server's, an edited save changes nothing, practice and
// the developer auto mode never reach the server, results survive a lost connection and a
// closed page, and without the database functions everything works the old way.
// The rules themselves are checked in tools/rank-sql-test.mjs against a real Postgres.
// usage: node tools/rank-test.js
const fs = require('fs'), path = require('path');
let fails = 0, passes = 0;
const ok = (c, m) => { if (c) passes++; else { fails++; console.error('FAIL ' + m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + ' (got ' + JSON.stringify(a) + ', want ' + JSON.stringify(b) + ')');
const code = ['cloudsave', 'account', 'cloudacct', 'rank'].map((n) => fs.readFileSync(path.join(__dirname, '../src/meta/' + n + '.js'), 'utf8'));
const clone = (o) => JSON.parse(JSON.stringify(o));
let clock = Date.parse('2026-12-31T08:00:00Z');
class FakeDate extends Date { constructor(...a) { if (a.length) super(...a); else super(clock); } static now() { return clock; } }

// ---- server: profiles, and the three rank functions with made-up points (+25 / -20 against a bot,
//      +22 / -18 online) so that the browser's own sums (+20 / -15) can be told apart ------------------
const srv = { users: {}, rows: {}, ranks: {}, matches: {}, tickets: {}, tokens: {}, n: 0, hasRank: true, down: false, calls: [], fast: false, needSync: 0, bonus: 0, noSave: false, rankDown: false, broken: false, hold: null };
const res = (s, b) => Promise.resolve({ ok: s < 300, status: s, text: () => Promise.resolve(b == null ? '' : JSON.stringify(b)) });
function user(name) { const id = 'uid-' + name; srv.users[name] = { id }; srv.rows[id] = { username: name, is_dev: false, data: {}, updated_at: '2026-12-01T00:00:00+00:00' }; return id; }
function view(uid) {
  const r = srv.ranks[uid], mine = Object.values(srv.matches).filter((m) => m.user === uid);
  return { rp: r.rp, mmr: r.mmr, peak: r.peak, placed: r.placed, shield: r.shield, floorLosses: 0, games: r.games, waiting: mine.filter((m) => m.state === 'wait').length,
    last: mine.slice(-6).reverse().map((m) => ({ match: m.id, key: m.key, mode: m.mode, state: m.state, res: m.res, d: m.d, rp: m.rp, note: m.note })) };
}
function score(m, d) { const r = srv.ranks[m.user]; d = Math.max(-r.rp, d); r.rp += d; r.peak = Math.max(r.peak, r.rp); r.games++; r.placed = Math.min(5, r.placed + 1); m.state = 'done'; m.d = d; m.rp = r.rp; }
function pair(m) {
  const q = Object.values(srv.matches).find((x) => x.user === m.opp && x.key === m.key);
  if (!q || m.state !== 'wait') return;
  if (m.res === 'loss') return score(m, -18);
  if (m.res === 'win' && q.state === 'done' && q.res === 'loss') return score(m, 22 + srv.bonus);
  if (m.res === 'win' && q.res === 'win' && q.state !== 'open') { m.state = 'void'; m.note = 'dispute'; m.d = 0; if (q.state === 'wait') { q.state = 'void'; q.note = 'dispute'; } }
}
const RPC = {
  fo_rank(uid) {
    if (!srv.ranks[uid]) { const c = ((srv.rows[uid].data.acct || {}).rank) || {}; srv.ranks[uid] = { rp: Math.min(1500, c.rp | 0), mmr: 1000, peak: Math.min(1500, c.rp | 0), placed: Math.min(5, c.placed | 0), shield: 0, games: c.games | 0, carried: clone(c) }; }
    Object.values(srv.matches).forEach((m) => { if (m.user === uid) pair(m); });
    return { ok: true, rank: view(uid) };
  },
  fo_rank_begin(uid, a) {
    if (!srv.ranks[uid]) return { ok: false, error: 'sync' };
    if (srv.needSync > 0) { srv.needSync--; return { ok: false, error: 'sync' }; }
    let opp = null;
    if (a.p_mode === 'net') { opp = srv.tickets[a.p_ticket]; if (!opp || opp === uid) return { ok: false, error: 'ticket' }; if (!/^[A-Za-z0-9:_.-]{4,80}$/.test(a.p_key || '')) return { ok: false, error: 'key' }; }
    else if (!['easy', 'normal', 'hard', 'pro'].includes(a.p_difficulty)) return { ok: false, error: 'difficulty' };
    const had = Object.values(srv.matches).find((m) => m.user === uid && a.p_mode === 'net' && m.key === a.p_key);
    if (had) return { ok: true, match: had.id, paired: true };
    const id = 'm' + (++srv.n); srv.matches[id] = { id, user: uid, mode: a.p_mode, key: a.p_mode === 'net' ? a.p_key : '', opp, state: 'open', res: null, d: 0, rp: null, note: '' };
    return { ok: true, match: id, paired: false };
  },
  fo_rank_finish(uid, a) {
    const m = srv.matches[a.p_match];
    if (!m || m.user !== uid) return { ok: false, error: 'match' };
    if (!['win', 'loss', 'draw', 'void'].includes(a.p_res)) return { ok: false, error: 'res' };
    if (m.state !== 'open') return { ok: true, again: true, state: m.state, d: m.d, note: m.note, rank: view(uid) };
    m.res = a.p_res; m.said = { mine: a.p_mine, theirs: a.p_theirs, why: a.p_why };
    if (a.p_res === 'void') { m.state = 'void'; m.note = 'claimed'; }
    else if (srv.fast && a.p_res !== 'loss') { m.state = 'void'; m.note = 'fast'; }
    else if (m.mode === 'bot') score(m, a.p_res === 'win' ? 25 : a.p_res === 'loss' ? -20 : 0);
    else { m.state = 'wait'; pair(m); Object.values(srv.matches).forEach((x) => { if (x.user === m.opp && x.key === m.key) pair(x); }); }
    return { ok: true, state: m.state, d: m.d, note: m.note, rank: view(uid) };
  }
};
function serve(dev, url, opt) {
  const u = new URL(url), body = opt.body ? JSON.parse(opt.body) : null;
  if (dev.offline || srv.down) return Promise.reject(new Error('offline'));
  if (u.pathname === '/auth/v1/token') {
    const grant = (id) => { const t = 'tok' + (++srv.n); srv.tokens[t] = id; return res(200, { access_token: t, refresh_token: 'ref:' + id, expires_in: 3600, user: { id } }); };
    if (!/password/.test(u.search)) { const id = String(body.refresh_token).slice(4); return srv.rows[id] ? grant(id) : res(400, { error_code: 'refresh_token_not_found' }); }
    const name = String(body.email).split('@')[0].replace(/^p-/, ''), us = srv.users[name]; if (!us) return res(400, { error_code: 'invalid_credentials' });
    return grant(us.id);
  }
  if (u.pathname === '/auth/v1/logout') return res(204);
  const uid = srv.tokens[String((opt.headers || {}).Authorization || '').replace('Bearer ', '')];
  if (u.pathname === '/rest/v1/profiles') {
    const row = srv.rows[uid]; if (!row) return res(401, {});
    if (opt.method === 'GET') return res(200, [clone(row)]);
    if (srv.noSave) return res(500, { message: 'no' });
    if (u.searchParams.get('updated_at') !== 'eq.' + row.updated_at) return res(200, []);
    row.data = clone(body.data); row.updated_at = body.updated_at.replace('Z', '+00:00');
    return res(200, [{ updated_at: row.updated_at }]);
  }
  if (u.pathname.startsWith('/rest/v1/rpc/')) {
    const fn = u.pathname.split('/').pop();
    srv.calls.push(fn + ' ' + JSON.stringify(body));
    if (!RPC[fn] || !srv.hasRank) return res(404, { code: 'PGRST202', message: 'Could not find the function' });
    if (!uid) return res(401, { code: '42501' });
    if (fn === 'fo_rank' && srv.rankDown) return Promise.reject(new Error('offline'));
    if (fn === 'fo_rank_finish' && srv.broken) return res(500, { message: 'boom' });
    if (fn === 'fo_rank' && srv.hold) { const out = RPC[fn](uid, body || {}); return new Promise((done) => srv.hold.push(() => done(res(200, out)))); }   // an answer that is slow on the line
    return res(200, RPC[fn](uid, body || {}));
  }
  return res(404, {});
}

// ---- the part of the base game that keeps rank saves: a pending match, its result, its own sums ----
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
  const emit = (ev, x) => subs.forEach((f) => f(ev, x));
  function book(p, r, why) {
    const k = cur.rank, scored = !p.unscored; let d = 0;
    if (scored) { d = r === 'win' ? 20 : r === 'loss' ? Math.max(-k.rp, -15) : 0; k.rp += d; k.peak = Math.max(k.peak, k.rp); k.games++; k.placed = Math.min(5, k.placed + 1); }
    const last = cur.history[cur.history.length - 1];
    const e = { seq: (last ? last.seq : k.base.seq) + 1, t: ++clock, mode: p.mode, res: r, score: p.score.slice(), map: p.mapId, why: why === 'end' ? 'end' : why === 'drop' ? 'drop' : 'forfeit', d, dm: 0, rp: k.rp, tag: scored ? '' : 'none', key: p.key || '', ack: null };
    cur.history.push(e); if (scored) cur.curve.push([e.t, k.rp]); cur.pending = null; db.write(cur);
    return { entry: e, d, scored, reason: p.unscored || '', mode: p.mode, why };
  }
  const A = { store: db, inMatch: false, startupResult: null, lastResult: null, me: () => cur, save: () => cur, on: (f) => subs.push(f),
    rename(n) { cur.name = n; db.write(cur); emit('change'); }, switchTo(id) { cur = db.load(id).save; const i = read(); i.current = id; put(i); emit('change'); return true; },
    beginMatch({ mode, key = '', difficulty = '', mapId = '', unscored = '' }) { A.inMatch = true; cur.pending = { key, mode, opp: null, difficulty, mapId, startedAt: clock, rounds: 0, score: [0, 0], unscored }; db.write(cur); },
    finishMatch({ res: r, score, why = 'end' } = {}) { const p = cur.pending; if (!p) { A.inMatch = false; return A.lastResult; } if (score) p.score = score; A.lastResult = book(p, r, why); A.inMatch = false; emit('result', A.lastResult); emit('change'); return A.lastResult; },
    abandon(reason = 'forfeit') {
      const p = cur.pending; if (!p) { A.inMatch = false; return null; }
      if (p.rounds < (p.mode === 'net' ? 3 : 1)) { cur.pending = null; db.write(cur); A.inMatch = false; A.lastResult = { scored: false, voided: true, reason: 'short', entry: null }; emit('change'); return A.lastResult; }
      A.lastResult = book(p, reason === 'peer-left' ? 'win' : 'loss', reason); A.inMatch = false; emit('result', A.lastResult); emit('change'); return A.lastResult;
    } };
  if (cur.pending) { const p = cur.pending; if (p.rounds < (p.mode === 'net' ? 3 : 1)) { cur.pending = null; db.write(cur); } else A.startupResult = book(p, 'loss', 'forfeit'); }   // the page was closed during a match
  return A;
}

// ---- a browser ----
function device(name, mem) {
  const dev = { name, offline: false, mem: mem || {}, toasts: [], timers: [], auto: false, peerTicket: '', tainted: false };
  const ls = { getItem: (k) => (k in dev.mem ? dev.mem[k] : null), setItem: (k, v) => { dev.mem[k] = String(v); }, removeItem: (k) => { delete dev.mem[k]; } };
  const reg = [], M = {
    T: (zh) => zh, fmt: (s, o) => String(s).replace(/\{(\w+)\}/g, (_, k) => (o && o[k] != null ? o[k] : '')), esc: (s) => s, css() {}, register: (m) => reg.push(m), sfx() {}, toast: (t) => dev.toasts.push(t), ctx: { game: { inMatch: false }, account: baseGame(ls) },
    data: { shells: 0, earned: 0, sign: { last: '', streak: 0, total: 0 }, paints: ['stock'], equip: {}, tut: {}, knives: [], knife: 'stock', loadouts: { a: 1, b: 1 }, career: { matches: 0, kills: 0, weapons: {} } },
    save() { ls.setItem('faceoff.meta.v1', JSON.stringify(M.data)); },
    anticheat: { peer: () => ({ peerTicket: dev.peerTicket }), tainted: () => dev.tainted }
  };
  const root = { _foM: M, localStorage: ls, fetch: (u, o) => serve(dev, u, o), console: { warn(...a) { console.error(name, ...a); } }, location: { hostname: 'localhost', search: '' },
    BB: { dev: { isAutoActive: () => dev.auto } },
    setTimeout: (f, ms) => { const t = { f, at: clock + (ms || 0), id: dev.timers.length + 1 }; dev.timers.push(t); return t.id; }, clearTimeout: (id) => { dev.timers = dev.timers.filter((t) => t.id !== id); } };
  code.forEach((c) => new Function('globalThis', 'window', 'Date', 'AbortController', c)(root, root, FakeDate, undefined));
  const a = M.ctx.account;
  Object.assign(dev, { M, A: M.account, R: M.rank, ls, acc: a, save: () => a.save(), rank: () => a.save().rank, install: () => reg.forEach((m) => m.install && m.install()),
    // the anti-cheat wraps the account when a match starts, outside everything else (anticheat.js guardRank)
    guard() { if (dev.guarded) return; dev.guarded = true; const f = a.finishMatch; a.finishMatch = function (o) { const p = a.save().pending; if (p && !p.unscored && o && o.res !== 'loss' && dev.tainted) p.unscored = 'cheat'; return f.apply(a, arguments); }; },
    async bot(r, o = {}) { dev.guard(); a.beginMatch({ mode: 'bot', key: '7:dust:' + (++srv.n).toString(36), difficulty: o.difficulty || 'normal', mapId: 'dust', unscored: o.unscored || '' }); await run(dev, 0); a.save().pending.rounds = 9; clock += 400000; const x = a.finishMatch({ res: r, score: r === 'win' ? [9, 4] : [4, 9] }); await run(dev, 0); return x; },
    start(key, o = {}) { dev.guard(); a.beginMatch({ mode: 'net', key, mapId: 'dust', unscored: o.unscored || '' }); },
    async end(r, score) { a.save().pending.rounds = 9; clock += 400000; const x = a.finishMatch({ res: r, score: score || (r === 'win' ? [9, 5] : [5, 9]) }); await run(dev, 0); return x; },
    calls: (fn) => srv.calls.filter((c) => c.startsWith(fn + ' ')) });
  return dev;
}
const wait = (n = 3) => new Promise((r) => setTimeout(r, n));
// let the time pass in one simulated browser: its timers run, the answers of the server arrive
async function run(dev, ms) {
  const end = clock + ms;
  for (let i = 0; i < 400; i++) {
    await wait(); await wait();
    const due = dev.timers.filter((t) => t.at <= end).sort((x, y) => x.at - y.at)[0];
    if (!due) break;
    dev.timers = dev.timers.filter((t) => t !== due); clock = Math.max(clock, due.at); due.f();
  }
  clock = Math.max(clock, end); await wait(); await wait();
}
async function signIn(d, name) { clock += 1000; const r = await d.A.signIn(name, 'pass-123'); await run(d, 0); await run(d, 0); return r; }
async function sync(d) { clock += 1000; if (d.A.state.timer) clearInterval(d.A.state.timer); d.A.state.pull = true; const r = await d.A.push(); await run(d, 0); return r; }
const ledger = (d) => { const s = d.save(); return s.rank.rp === s.rank.base.rp + s.history.reduce((n, e) => n + e.d, 0); };
const last = (d) => d.save().history[d.save().history.length - 1];
const lastCall = (fn) => { const c = srv.calls.filter((x) => x.startsWith(fn + ' ')).pop(); return c ? JSON.parse(c.slice(fn.length + 1)) : null; };

(async () => {
  const u1 = user('luffy'), u2 = user('even');

  // ---- a database without the rank functions: the old way ----
  srv.hasRank = false;
  let a = device('A'); a.install();
  ok((await signIn(a, 'luffy')).ok, 'device A signs in');
  await a.bot('win');
  eq([a.rank().rp, a.R.server()], [20, false], 'without the functions the browser keeps the rank as before');
  eq(a.calls('fo_rank_begin').length, 0, '... and no match is sent to a server that cannot take it');
  await sync(a);
  eq(srv.rows[u1].data.acct.rank.rp, 20, '... the save is uploaded as before');
  ok(!a.mem['faceoff.rank.on'], '... nothing is remembered about a server rank');

  // ---- the functions arrive: the rank is carried over once, then the server keeps it ----
  srv.hasRank = true; srv.calls = [];
  await a.bot('win'); await sync(a);                                      // still the old page state: 40 locally, the server has not been asked yet
  a = device('A', a.mem); a.install(); await run(a, 0); await run(a, 0);  // the page is loaded again
  ok(a.R.server(), 'after a reload the server keeps the rank');
  eq(srv.ranks[u1].carried.rp, 40, 'the rank it starts from is the one the player had (the save was sent first)');
  eq([a.rank().rp, a.mem['faceoff.rank.on']], [40, JSON.stringify(u1)], 'the player sees the same rank as before');

  // ---- a ranked match against a bot ----
  srv.calls = [];
  let r = await a.bot('win', { difficulty: 'hard' });
  eq(lastCall('fo_rank_begin'), { p_mode: 'bot', p_difficulty: 'hard' }, 'the match is registered when it starts');
  eq(lastCall('fo_rank_finish'), { p_match: 'm' + srv.n, p_res: 'win', p_mine: 9, p_theirs: 4, p_why: 'end' }, 'and reported when it ends');
  eq([a.rank().rp, last(a).d, last(a).rp, ledger(a)], [65, 25, 65, true], 'the rank and the history line are the server\'s (+25), not the browser\'s (+20)');
  ok(a.toasts.some((t) => /服务器结算/.test(t)), 'the player is told when the server counted differently');
  await sync(a);
  eq(srv.rows[u1].data.acct.rank.rp, 65, 'the uploaded save mirrors it, for pages of the old version');
  r = await a.bot('loss');
  eq([a.rank().rp, last(a).d, srv.ranks[u1].rp, ledger(a)], [45, -20, 45, true], 'a loss the same way');

  // ---- an edited save changes nothing ----
  const s = a.save(); s.rank.rp = 2100; s.rank.peak = 2100; s.rank.base.rp += 2055; s.rank.mmr = 2900; a.acc.store.write(s);
  eq(a.rank().rp, 2100, '(a player edits the save in the browser)');
  await sync(a); await a.R.sync(true); await run(a, 0);
  eq([a.rank().rp, a.rank().peak, a.rank().mmr, ledger(a)], [45, 65, 1000, true], 'the next answer of the server puts its own rank back');
  await sync(a);
  eq([srv.ranks[u1].rp, srv.rows[u1].data.acct.rank.rp], [45, 45], 'the server never took the edited number');
  s.rank.rp = 1800; s.rank.base.rp += 1755; a.acc.store.write(a.save());
  r = await a.bot('win');
  eq([a.rank().rp, srv.ranks[u1].rp], [70, 70], 'nor does a match played on an edited save add to it');

  // ---- what never reaches the server ----
  srv.calls = []; a.toasts.length = 0;
  r = await a.bot('win', { unscored: 'practice' });
  eq([a.calls('fo_rank_begin').length, a.rank().rp, r.scored], [0, 70, false], 'a practice match is not registered and changes nothing');
  a.auto = true; a.acc.beginMatch({ mode: 'bot', key: 'k:dust:1', difficulty: 'normal', mapId: 'dust', unscored: '' });
  eq(a.save().pending.unscored, 'auto', 'the developer auto mode marks its match as not ranked, even if it asked for a ranked one');
  await run(a, 0); a.save().pending.rounds = 9; r = a.acc.finishMatch({ res: 'win', score: [9, 0] }); await run(a, 0); a.auto = false;
  eq([a.calls('fo_rank_begin').length, a.calls('fo_rank_finish').length, a.rank().rp, r.scored, srv.ranks[u1].rp], [0, 0, 70, false, 70], '... nothing of it reaches the server or the rank');
  a.start('9:dust:same', { unscored: 'room' }); r = await a.end('win');
  eq([a.calls('fo_rank_begin').length, a.rank().rp], [0, 70], 'a room match is not registered');

  // ---- online: both sides register, the win is paid when the loser confirms ----
  let b = device('B'); b.install(); await signIn(b, 'even'); await run(b, 0);
  ok(b.R.server(), 'device B (another player) is on the server rank too');
  srv.tickets.tA = u1; srv.tickets.tB = u2; srv.calls = [];
  a.peerTicket = ''; b.peerTicket = 'tA';
  a.start('11:dust:k1'); b.start('11:dust:k1');
  await run(b, 0);
  eq(lastCall('fo_rank_begin'), { p_mode: 'net', p_ticket: 'tA', p_key: '11:dust:k1' }, 'an online match is registered with the other player\'s ticket and the shared key');
  eq(a.calls('fo_rank_begin').length, 1, '(A is still waiting for the other player\'s ticket)');
  a.peerTicket = 'tB'; await run(a, 600);
  eq(a.calls('fo_rank_begin').length, 2, 'A registers as soon as the ticket is there');
  a.toasts.length = 0;
  r = await a.end('win');
  eq([a.rank().rp, last(a).d, ledger(a), srv.matches['m' + srv.n].state], [70, 0, true, 'wait'], 'the winner reports first: no points yet, the history line shows 0');
  ok(a.toasts.some((t) => /确认/.test(t)), '... and is told that the points wait for the other side');
  await b.end('loss');
  eq([b.rank().rp, last(b).d, ledger(b)], [0, 0, true], 'the loser reports: scored at once (already at the bottom, so 0)');
  a.toasts.length = 0; await run(a, 4000);
  eq([a.rank().rp, last(a).d, last(a).rp, ledger(a)], [92, 22, 92, true], 'a few seconds later the winner has the points, without doing anything');
  ok(a.toasts.some((t) => /已确认/.test(t)), '... and is told');
  eq(a.timers.length, 0, '... and stops asking');

  // the loser first
  a.peerTicket = 'tB'; b.peerTicket = 'tA'; a.start('12:dust:k2'); b.start('12:dust:k2'); await run(a, 0); await run(b, 0);
  await a.end('loss'); eq([a.rank().rp, last(a).d], [74, -18], 'the loser first: -18 at once');
  await b.end('win'); eq([b.rank().rp, last(b).d, ledger(b)], [22, 22, true], 'then the winner: +22 at once');

  // the other player is on an old page or not signed in: no ticket ever comes
  srv.calls = []; a.peerTicket = ''; a.toasts.length = 0;
  a.start('13:dust:k3'); await run(a, 9000);
  eq(a.calls('fo_rank_begin').length, 0, 'without a ticket of the other player the match is not registered');
  r = await a.end('win');
  eq([a.rank().rp, last(a).d, last(a).tag, ledger(a), srv.ranks[u1].rp], [74, 0, 'none', true, 74], '... and counts for nothing, whatever the browser worked out');
  ok(a.toasts.some((t) => /没有登录|没通过验证/.test(t)), '... the player is told why');
  a.acc.finishMatch({ res: 'win', score: [9, 0] }); await run(a, 0); eq(a.rank().rp, 74, 'a result without a match changes nothing');

  // both say they won
  a.peerTicket = 'tB'; b.peerTicket = 'tA'; a.start('14:dust:k4'); b.start('14:dust:k4'); await run(a, 0); await run(b, 0);
  await b.end('win'); a.toasts.length = 0; await a.end('win');
  eq([a.rank().rp, last(a).d, last(a).tag, ledger(a)], [74, 0, 'none', true], 'two winners: thrown out, no points');
  ok(a.toasts.some((t) => /对不上/.test(t)), '... and said so');

  // ---- the anti-cheat throws a match out ----
  srv.calls = []; a.tainted = true;
  r = await a.bot('win'); a.tainted = false;
  eq([lastCall('fo_rank_finish').p_res, r.reason, a.rank().rp, srv.ranks[u1].rp], ['void', 'cheat', 74, 74], 'a match the anti-cheat does not trust is reported as void');

  // ---- a win the server finds too quick ----
  srv.fast = true; a.toasts.length = 0;
  r = await a.bot('win'); srv.fast = false;
  eq([r.d, a.rank().rp, last(a).d, last(a).tag, ledger(a)], [20, 74, 0, 'none', true], 'a win the server throws out is taken back in the browser too');
  ok(a.toasts.some((t) => /太快/.test(t)), '... with the reason');

  // ---- the server asks for the rank first ----
  srv.needSync = 1; srv.calls = [];
  r = await a.bot('win');
  eq([a.calls('fo_rank_begin').length, a.calls('fo_rank').length >= 1, a.rank().rp], [2, true, 99], 'told to fetch the rank first, the game does and registers again');

  // ---- no connection when the match ends ----
  srv.calls = [];
  a.acc.beginMatch({ mode: 'bot', key: '7:dust:off', difficulty: 'normal', mapId: 'dust', unscored: '' }); await run(a, 0);
  a.save().pending.rounds = 9; clock += 400000; a.offline = true; a.acc.finishMatch({ res: 'win', score: [9, 2] }); await run(a, 0);
  eq(JSON.parse(a.mem['faceoff.rank.queue']).length, 1, 'a result that cannot be sent is kept');
  a.offline = false; await run(a, 5000);
  eq([a.rank().rp, srv.ranks[u1].rp, a.mem['faceoff.rank.queue'] || null, ledger(a)], [124, 124, null, true], 'and sent when the connection is back');
  // ... or the page is closed before it could be sent
  a.acc.beginMatch({ mode: 'bot', key: '7:dust:off2', difficulty: 'normal', mapId: 'dust', unscored: '' }); await run(a, 0);
  a.save().pending.rounds = 9; clock += 400000; a.offline = true; a.acc.finishMatch({ res: 'loss', score: [3, 9] }); await run(a, 0); a.timers = [];
  a = device('A', a.mem); a.install(); await run(a, 0); await run(a, 0);
  eq([a.rank().rp, srv.ranks[u1].rp, a.mem['faceoff.rank.queue'] || null], [104, 104, null], 'a result kept over a closed page is sent on the next visit');

  // ---- the page is closed in the middle of a match ----
  a.acc.beginMatch({ mode: 'bot', key: '7:dust:mid', difficulty: 'normal', mapId: 'dust', unscored: '' }); await run(a, 0);
  ok(/"match"/.test(a.mem['faceoff.rank.open'] || ''), 'the match in progress is remembered');
  a.save().pending.rounds = 4; a.save().pending.score = [1, 3]; a.acc.store.write(a.save());
  srv.calls = []; a = device('A', a.mem); a.install(); await run(a, 0); await run(a, 0);
  eq([lastCall('fo_rank_finish').p_res, lastCall('fo_rank_finish').p_why, lastCall('fo_rank_finish').p_theirs], ['loss', 'forfeit', 3], 'closing the page in a match is reported as a forfeit, like the base game books it');
  eq([a.rank().rp, srv.ranks[u1].rp, a.mem['faceoff.rank.open'] || null, ledger(a)], [84, 84, null, true], '... and costs the server\'s points');
  a.acc.beginMatch({ mode: 'bot', key: '7:dust:mid2', difficulty: 'normal', mapId: 'dust', unscored: '' }); await run(a, 0);
  srv.calls = []; a = device('A', a.mem); a.install(); await run(a, 0); await run(a, 0);
  eq([lastCall('fo_rank_finish').p_res, a.rank().rp], ['void', 84], 'closed before a round was played: reported as void, nothing lost');
  // left by the button
  a.acc.beginMatch({ mode: 'bot', key: '7:dust:ab', difficulty: 'normal', mapId: 'dust', unscored: '' }); await run(a, 0);
  a.save().pending.rounds = 2; srv.calls = []; a.acc.abandon('forfeit'); await run(a, 0);
  eq([lastCall('fo_rank_finish').p_res, lastCall('fo_rank_finish').p_why, a.rank().rp], ['loss', 'forfeit', 64], 'leaving a match is a forfeit on the server too');
  // a server that answers with an error is asked a few times, then the result is let go
  a.acc.beginMatch({ mode: 'bot', key: '7:dust:ab2', difficulty: 'normal', mapId: 'dust', unscored: '' }); await run(a, 0);
  a.save().pending.rounds = 9; clock += 400000; srv.broken = true; srv.calls = []; a.acc.finishMatch({ res: 'win', score: [9, 2] }); await run(a, 90000); srv.broken = false;
  eq([a.calls('fo_rank_finish').length, a.mem['faceoff.rank.queue'] || null], [5, null], 'a result the server answers with an error is sent five times and then dropped');
  eq([a.rank().rp, last(a).d, last(a).tag, ledger(a)], [64, 0, 'none', true], '... and the points the browser gave itself for it are taken back');

  // ---- two answers that cross ----
  srv.hold = []; a.R.sync(true); await run(a, 0);                         // asked for the rank: the answer (64) is slow
  r = await a.bot('win');                                                 // meanwhile a match is played and answered: 89
  const held = srv.hold; srv.hold = null; held.forEach((f) => f()); await run(a, 0);
  eq([a.rank().rp, srv.ranks[u1].rp, ledger(a)], [89, 89, true], 'an older answer that arrives late does not put the rank back');

  // ---- the rank cannot be fetched when the page opens ----
  srv.rankDown = true; srv.calls = [];
  a = device('A', a.mem); a.install(); await run(a, 0); await run(a, 0);
  eq([a.R.state.rank, a.calls('fo_rank').length], [null, 1], 'no answer to the first question');
  srv.rankDown = false; await run(a, 16000);
  eq([a.R.state.rank && a.R.state.rank.rp, a.calls('fo_rank').length, a.rank().rp], [89, 2, 89], 'it is asked again a little later');

  // ---- another account in the same browser ----
  await a.A.signOut(); await run(a, 0);
  eq([a.R.server(), a.save().id], [false, 'l:signedout'], 'signed out: no server rank, the empty save');
  srv.calls = []; r = await a.bot('win');
  eq(a.calls('fo_rank_begin').length, 0, '... and nothing is registered');
  await signIn(a, 'even'); await run(a, 0);
  eq([a.rank().rp, a.R.state.uid], [22, u2], 'the next player signs in and sees their own rank from the server');
  await a.A.signOut(); await run(a, 0); await signIn(a, 'luffy'); await run(a, 0);
  eq(a.rank().rp, 89, 'and the first player theirs');

  // ---- the functions are taken out again ----
  srv.hasRank = false; srv.calls = [];
  r = await a.bot('win');
  eq([a.R.server(), a.rank().rp, a.mem['faceoff.rank.on'] || null], [false, 109, null], 'without the functions again the game goes back to the old way by itself');
  srv.calls = []; r = await a.bot('win');
  eq([srv.calls.length, a.rank().rp], [0, 129], '... and stops asking');

  // ---- the very first time: the save has to be on the server before the rank is taken from it ----
  const u3 = user('kid');
  let c = device('C'); c.install(); await signIn(c, 'kid');
  await c.bot('win'); await c.bot('win');                                 // 40, worked out in the browser, not uploaded yet
  srv.hasRank = true; srv.noSave = true; srv.calls = [];
  c = device('C', c.mem); c.install(); await run(c, 0); await run(c, 0);
  eq([c.calls('fo_rank').length, !!srv.ranks[u3]], [0, false], 'while the save cannot be uploaded the server is not asked to start a rank from it');
  srv.noSave = false; await run(c, 21000); await run(c, 0);
  eq([srv.ranks[u3] && srv.ranks[u3].carried.rp, c.rank().rp, c.R.server()], [40, 40, true], 'once it is uploaded the rank comes along whole');

  console.log(fails ? 'rank: ' + fails + ' FAILED, ' + passes + ' passed' : 'rank: all ' + passes + ' checks passed');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
