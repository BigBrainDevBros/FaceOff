#!/usr/bin/env node
// Runs src/meta/account.js and src/meta/cloudsave.js against the base game's real rank
// account code (cut out of the bundle) and a small in-memory stand-in for Supabase:
// several "devices" share one server, play matches, sign in and out, and the test checks
// which rank ends up where, and that nothing is overwritten without the player's pick.
// usage: node tools/cloudsave-test.js [--game build/unpacked/assets/game.js]
const fs = require('fs'), os = require('os'), path = require('path');
const args = process.argv.slice(2);
const gi = args.indexOf('--game'), game = path.resolve(gi >= 0 ? args[gi + 1] : 'build/unpacked/assets/game.js');
const src = fs.readFileSync(game, 'utf8');
const i0 = src.indexOf('function Kr(n,e=0){let t=3735928559'), i1 = src.indexOf('var jg="toy-sdk-rpc"');
if (i0 < 0 || i1 < i0) { console.error('cloudsave-test: the rank account code was not found in ' + game); process.exit(1); }
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cloudsave-'));
fs.writeFileSync(path.join(tmp, 'acct.js'), 'var ac=(t,a)=>{for(var k in a)Object.defineProperty(t,k,{get:a[k],enumerable:!0})};\n' + src.slice(i0, i1) + '\nmodule.exports={ew,rn};\n');
const { ew, rn } = require(path.join(tmp, 'acct.js'));

let fails = 0, passes = 0, section = '';
const ok = (c, m) => { if (c) passes++; else { fails++; console.error('FAIL [' + section + '] ' + m); } };
// the database stores JSON objects with their keys in its own order, so compare without regard to key order
const canon = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.keys(x).sort().reduce((o, q) => { o[q] = x[q]; return o; }, {}) : x));
const eq = (a, b, m) => ok(canon(a) === canon(b), m + ' (got ' + JSON.stringify(a) + ', want ' + JSON.stringify(b) + ')');
const LINKS = 'faceoff.cloud.v1', ZREC = 'fo.zombie.records.v1', ZGUEST = 'fo.zombie.records.guest', ZUSER = 'fo.zombie.records.u.', SESSION = 'faceoff.auth.v1';
let unhandled = 0;
process.on('unhandledRejection', (e) => { unhandled++; console.error('UNHANDLED REJECTION', e && e.stack || e); });

// ---- fake server: Supabase auth and the profiles table, as far as the client uses them ------
// noCond: the server refuses filters on the data column. condBroken: such filters never match.
const srv = { users: {}, rows: {}, tokens: {}, n: 0, down: false, log: [], revoked: {}, gate: null, noCond: false, condBroken: false, refuse: 0 };
function res(status, body) { return Promise.resolve({ ok: status >= 200 && status < 300, status, text: () => Promise.resolve(body == null ? '' : JSON.stringify(body)) }); }
function grant(u) { const a = 'acc' + (++srv.n), r = 'ref' + srv.n; srv.tokens[a] = u.id; srv.tokens[r] = u.id; return { access_token: a, refresh_token: r, expires_in: 3600, user: { id: u.id } }; }
// what Postgres jsonb does to object keys: shorter keys first, then bytewise
function jsonb(v) {
  if (Array.isArray(v)) return v.map(jsonb);
  if (v && typeof v === 'object') { const o = {}; Object.keys(v).sort((a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0)).forEach((k) => { o[k] = jsonb(v[k]); }); return o; }
  return v;
}
function handle(url, opt) {
  const u = new URL(url), body = opt.body ? JSON.parse(opt.body) : null, h = opt.headers;
  if (u.pathname === '/auth/v1/signup') {
    if (srv.users[body.email]) return res(422, { error_code: 'user_already_exists' });
    const user = { id: 'uid' + (++srv.n), email: body.email, password: body.password };
    srv.users[body.email] = user;
    srv.rows[user.id] = { id: user.id, username: body.data.username, is_dev: false, data: {} };
    return res(200, grant(user));
  }
  if (u.pathname === '/auth/v1/token' && u.searchParams.get('grant_type') === 'password') {
    const user = srv.users[body.email];
    if (!user || user.password !== body.password) return res(400, { error_code: 'invalid_credentials' });
    return res(200, grant(user));
  }
  if (u.pathname === '/auth/v1/token' && u.searchParams.get('grant_type') === 'refresh_token') {
    const uid = srv.tokens[body.refresh_token];
    if (!uid || srv.revoked[uid]) return res(400, { error_code: 'refresh_token_not_found' });
    return res(200, grant({ id: uid }));
  }
  if (u.pathname === '/auth/v1/logout') return res(204, null);
  if (u.pathname === '/rest/v1/profiles') {
    const uid = srv.tokens[(h.Authorization || '').replace('Bearer ', '')];
    if (!uid) return res(401, { message: 'JWT missing' });
    const want = (u.searchParams.get('id') || '').replace('eq.', ''), row = want === uid ? srv.rows[uid] : null;
    if (opt.method === 'GET') {
      if (!row) return res(200, []);
      const cols = (u.searchParams.get('select') || '').split(',');
      if (cols.some((c) => !/^(id|username|is_dev|data|updated_at)$/.test(c))) return res(400, { code: 'PGRST100', message: 'bad select' });
      const out = {}; cols.forEach((c) => { out[c] = row[c] === undefined ? null : JSON.parse(JSON.stringify(row[c])); });
      return res(200, [out]);
    }
    if (opt.method === 'PATCH') {
      if (srv.refuse) return res(srv.refuse, { message: 'refused' });
      if (Object.keys(body).some((k) => k !== 'data' && k !== 'updated_at')) return res(403, { message: 'permission denied for column' });
      if (JSON.stringify(body.data).length >= 65536) return res(400, { code: '23514', message: 'check constraint' });
      let match = !!row;
      for (const [k, v] of u.searchParams) { // filters: data->core->>rev=eq.x, data->zrec->>rev=is.null
        if (k === 'id' || k === 'select') continue;
        const m = /^data->(\w+)->>(\w+)$/.exec(k);
        if (!m || srv.noCond) return res(400, { code: 'PGRST100', message: 'failed to parse filter' });
        const obj = row && row.data[m[1]], val = obj && typeof obj === 'object' && !Array.isArray(obj) ? obj[m[2]] : null;
        const cur = val == null ? null : typeof val === 'string' ? val : JSON.stringify(val);
        if (v === 'is.null') { if (cur !== null) match = false; } else if (v.indexOf('eq.') === 0) { if (cur !== v.slice(3)) match = false; } else return res(400, { code: 'PGRST100', message: 'bad operator' });
        if (srv.condBroken) match = false;
      }
      if (match) row.data = jsonb(JSON.parse(JSON.stringify(body.data)));
      if (!/return=representation/.test(h.Prefer || '')) return res(204, null);
      if (u.searchParams.get('select') !== 'id') return res(403, { code: '42501', message: 'permission denied for table profiles' }); // only some columns may be read
      return res(200, match ? [{ id: row.id }] : []);
    }
  }
  return res(404, { message: 'not found' });
}
function fakeFetch(url, opt) {
  const u = new URL(url), tag = opt.method + ' ' + u.pathname + (opt.keepalive ? ' [keepalive]' : '');
  srv.log.push(tag);
  if (srv.down) return Promise.reject(new Error('network down'));
  // gate(tag, url) may return a rejected promise (the request is lost) or { after: promise } (the server handles
  // the request now and the answer is held back)
  const g = srv.gate && srv.gate(opt.method + ' ' + u.pathname + u.search, opt);
  if (g && g.after) { const r = handle(url, opt); return g.after.then(() => r); }
  if (g && g.then) return g.then(() => handle(url, opt));
  return handle(url, opt);
}
const rowOf = (name) => Object.values(srv.rows).find((r) => r.username === name);
const patches = () => srv.log.filter((l) => /^PATCH/.test(l)).length;

// ---- a device: one browser's storage, the real rank account on top of it -------------------
let clock = 1750000000000;
const wait = (ms) => new Promise((r) => setTimeout(r, ms || 5));
function boot(mem, opt) {
  mem = mem || {}; opt = opt || {};
  const reg = [], toasts = [];
  const M = {
    T: (zh, en) => (opt.en ? en : zh), fmt: (s, o) => String(s).replace(/\{(\w+)\}/g, (_, k) => (o && o[k] != null ? o[k] : '')),
    esc: (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])), lang: () => (opt.en ? 'en' : 'zh'),
    register: (m) => reg.push(m), sfx() {}, toast: (t) => toasts.push(t), css() {},
    data: { shells: 5, earned: 5, sign: { last: '', streak: 0, total: 0 }, paints: ['stock'], equip: {}, tut: {}, knives: [], knife: 'stock', career: { matches: 0 } },
    save() { mem['faceoff.meta.v1'] = JSON.stringify(M.data); }
  };
  if (mem['faceoff.meta.v1']) M.data = JSON.parse(mem['faceoff.meta.v1']);
  const storage = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } };
  const acct = ew({ storage, now: () => (clock += 1000), rnd: Math.random });
  M.ctx = { account: opt.noCore ? null : acct, params: new URLSearchParams(opt.query || ''), game: { inMatch: false } };
  globalThis._foM = M; globalThis.localStorage = storage; globalThis.fetch = fakeFetch;
  globalThis.setInterval = undefined; globalThis.addEventListener = undefined;
  for (const f of ['account.js', 'cloudsave.js']) { const p = path.resolve(__dirname, '../src/meta/' + f); delete require.cache[p]; require(p); }
  const d = { M, A: M.account, C: M.cloudsave, acct, mem, toasts };
  d.install = async () => { reg.forEach((m) => m.install && m.install()); await wait(); await d.settle(); };
  // what the timers do in the browser: look again after a change, send what is waiting
  d.settle = async () => {
    for (let i = 0; i < 6; i++) {
      if (d.C.state.check) d.C.state.check = 1;
      d.C.tick(); await wait();
      if (d.A.state.dirty && d.A.signedIn()) { await d.A.push(); await wait(); }
    }
  };
  d.play = (r, n) => { for (let i = 0; i < (n || 1); i++) play(acct, r || 'win'); };
  d.bit = (b) => play(acct, 'win', 1 << b); // a match that can be recognised later: one bit in the kill counter
  d.bits = () => acct.save().stats.kills.toString(2);
  d.me = () => { const s = acct.save(); return { id: s.id, name: s.name, rp: s.rank.rp, games: s.rank.games, matches: s.stats.matches }; };
  d.nums = () => { const m = d.me(); return { rp: m.rp, games: m.games, matches: m.matches }; };
  d.link = () => { const l = JSON.parse(mem[LINKS] || '{"links":{}}').links[d.A.uid()]; return l || null; };
  d.state = () => d.C.state.state;
  // the choice dialog, as the player sees and presses it
  d.ui = () => {
    const ui = { html: '', click: null, opened: 0, closed: 0 };
    d.M.modal = (h, onClose) => { ui.html = h; ui.opened++; ui.up = true; return { box: { addEventListener(n, f) { ui.click = f; } }, close() { ui.closed++; ui.up = false; if (onClose) onClose(); } }; };
    ui.press = (a) => ui.click({ target: { closest: () => ({ dataset: { a } }) } });
    return ui;
  };
  return d;
}
function play(acct, r, kills) {
  acct.beginMatch({ mode: 'bot', difficulty: 'hard', mapId: 'range', opp: { name: 'B' } });
  const score = r === 'win' ? [13, 4] : [4, 13];
  acct.noteRound({ rounds: 17, score });
  acct.finishMatch({ res: r, score, stats: kills ? { kills, deaths: 1 } : { kills: 20, deaths: 9, headshots: 6, shots: 300, hits: 90 } });
  acct.endMatch();
}
const read = (d, core) => { if (!core || typeof core.code !== 'string') return null; const p = d.acct.previewImport(core.code); return p.ok ? p.data : null; };
const preview = (d, core) => { const p = read(d, core); return p ? { rp: p.rank.rp, games: p.rank.games, matches: p.stats.matches } : null; };
const bitsOf = (d, core) => { const p = read(d, core); return p ? p.stats.kills.toString(2) : '-'; };
const localRanks = (mem) => Object.keys(mem).filter((k) => /^faceoff\.acct\.v1\.[a-z]:[A-Za-z0-9_-]+$/.test(k)).map((k) => JSON.parse(mem[k]).stats.kills.toString(2));
const R = (w, day) => ({ wave: w, kills: w * 9, map: 'containment', date: '2026-03-' + day, result: 'dead', mode: 'solo' });
const waves = (z) => ((typeof z === 'string' ? JSON.parse(z) : z || {}).runs || []).map((r) => r.wave);
const addRun = (mem, r) => { const cur = JSON.parse(mem[ZREC] || '{}'); cur.runs = cur.runs || []; cur.runs.unshift(r); if (!cur.best || r.wave > cur.best.wave) cur.best = { wave: r.wave, map: r.map }; mem[ZREC] = JSON.stringify(cur); };

(async () => {
  // ---- a guest: nothing is sent, nothing is noted ------------------------------------------
  section = 'guest';
  let g = boot(); g.play('win', 2); g.mem[ZREC] = JSON.stringify({ runs: [R(3, '01')], best: { wave: 3, map: 'containment' } });
  const guestZ = g.mem[ZREC];
  await g.install(); g.play('win'); await g.settle();
  eq(srv.log, [], 'a guest sends nothing');
  ok(!Object.keys(g.mem).some((k) => k === LINKS || k === ZGUEST || k.indexOf(ZUSER) === 0), 'a guest gets no notes of this module');
  eq(g.mem[ZREC], guestZ, 'the guest\'s zombie records are not touched');
  eq(g.C.status(), null, 'no rank line for a guest');
  ok(g.me().matches === 3, 'the guest keeps the local rank');

  // ---- a player who already has an account and a local rank (the people playing today) ------
  section = 'existing player';
  const memA = {};
  let a = boot(memA); await a.A.register('Alice', 'secret1'); await a.settle();
  delete memA[LINKS]; delete rowOf('Alice').data.core; // as left by the client before this change: an account, no rank in it
  a.play('win', 3); a.M.data.shells = 40; a.M.save();
  a = boot(memA); await a.install();
  let row = rowOf('Alice');
  ok(row.data.core && typeof row.data.core.code === 'string', 'the local rank is uploaded on the next visit');
  eq(preview(a, row.data.core), a.nums(), 'the uploaded copy reads back as the same rank');
  eq(row.data.core.name, a.me().name, 'the copy carries the rank name');
  ok(row.data.paints && row.data.sign && row.data.career, 'the other progress is still in the row');
  ok(a.link() && a.link().id === a.me().id && a.link().rev === row.data.core.rev, 'the local account is linked once the write arrived');
  eq(a.state(), 'ok', 'state ok after the upload');
  const rev1 = row.data.core.rev;
  await a.settle(); a.M.save(); await a.settle();
  eq(rowOf('Alice').data.core.rev, rev1, 'saving other progress does not make a new rank copy');
  a = boot(memA); await a.install(); await a.settle();
  eq(rowOf('Alice').data.core.rev, rev1, 'neither does a reload');
  eq(a.toasts.concat(boot.told || []).filter((t) => /存进账号/.test(t)).length, 0, 'the note about the first upload is not repeated on later visits');

  // ---- a second device: the account's rank is loaded ---------------------------------------
  section = 'second device';
  const memB = {};
  let b = boot(memB); await b.install();
  const guestB = b.me();
  ok(guestB.matches === 0, 'device B starts empty');
  await b.A.signIn('Alice', 'secret1'); await b.settle();
  eq(b.nums(), a.nums(), 'device B has the account rank after signing in');
  eq(b.me().name, a.me().name, 'device B takes the rank name of the account');
  eq(b.me().id, guestB.id, 'it goes into the local account that was empty');
  eq(rowOf('Alice').data.core.rev, rev1, 'loading does not write a new copy');
  eq(b.state(), 'ok', 'B: state ok');

  // ---- one side goes on: the other one follows without a question ---------------------------
  section = 'fast forward';
  b.play('win', 2); await b.settle();
  row = rowOf('Alice');
  ok(row.data.core.rev !== rev1, 'B played: a new copy is uploaded');
  eq(preview(b, row.data.core), b.nums(), 'it holds B\'s rank');
  ok(row.data.core.line.indexOf(rev1) >= 0, 'and names the copy it grew out of');
  a = boot(memA); await a.install();
  eq(a.nums(), b.nums(), 'A reloads and takes the newer rank');
  eq(a.state(), 'ok', 'A: state ok');
  a.play('loss'); await a.settle();
  b = boot(memB); await b.install();
  eq(b.nums(), a.nums(), 'and the other way round');
  eq(rowOf('Alice').data.core.rev, b.link().rev, 'B is linked to the copy it loaded');
  b = boot(memB); await b.install();
  eq(b.state(), 'ok', 'a reload with nothing new changes nothing');

  // ---- both sides played since the last sync: the player is asked ---------------------------
  section = 'both played';
  a = boot(memA); await a.install();               // A and B both hold the same rank now
  a.play('win'); await a.settle();                 // A uploads
  const coreA = JSON.parse(JSON.stringify(rowOf('Alice').data.core)), numsA = a.nums();
  b.play('loss'); b.play('loss');                  // B did not reload in between
  const numsB = b.nums();
  let ui = b.ui();
  await b.settle();
  eq(b.state(), 'choose', 'two different ranks: the player has to choose');
  eq(rowOf('Alice').data.core, coreA, 'nothing was written meanwhile');
  eq(b.nums(), numsB, 'and nothing was loaded');
  b.M.save(); await b.settle();
  eq(rowOf('Alice').data.core, coreA, 'other saves carry the account copy along unchanged');
  ok(b.C.status().action === 'choose', 'the account panel offers the choice');
  eq(ui.opened, 0, 'no dialog while there is no page to show it on');
  // the dialog opens by itself once no other dialog is up
  globalThis.document = { querySelector: () => ({}) }; b.C.tick();
  eq(ui.opened, 0, 'the dialog waits while another dialog is open');
  globalThis.document = { querySelector: () => null }; b.C.tick();
  eq(ui.opened, 1, 'and opens once the way is clear');
  ok(ui.html.indexOf('段位分 ' + numsA.rp) > 0 && ui.html.indexOf('段位分 ' + numsB.rp) > 0 && numsA.rp !== numsB.rp, 'the dialog shows both ranks with their points');
  ok(ui.html.indexOf(b.C.tierName(numsA.rp)) > 0 && ui.html.indexOf(b.C.tierName(numsB.rp)) > 0 && ui.html.indexOf('undefined') < 0 && ui.html.indexOf('NaN') < 0, 'and their names');
  ok(ui.html.indexOf("data-a='cloud'") > 0 && ui.html.indexOf("data-a='local'") > 0 && ui.html.indexOf("data-a='later'") > 0, 'with three ways out');
  ui.press('later');
  eq([ui.closed, b.state()], [1, 'choose'], 'later: the dialog closes and the question stays open');
  b.C.tick(); eq(ui.opened, 1, 'it does not pop up again by itself in the same visit');
  ok(b.C.act('choose') && ui.opened === 2, 'the account panel opens it again');
  ui.press('local');                               // pick: this device's
  delete globalThis.document;
  await b.settle();
  row = rowOf('Alice');
  eq(preview(b, row.data.core), numsB, 'the account now holds B\'s rank');
  eq(row.data.core.prev && row.data.core.prev.code, coreA.code, 'the replaced copy is kept as a backup');
  ok(row.data.core.line.indexOf(coreA.rev) < 0, 'the new copy does not claim to have grown out of the one it replaced');
  eq(b.state(), 'ok', 'B: state ok after the pick');
  ok(b.toasts.some((t) => /这台设备的段位已存进账号/.test(t)), 'the player is told when the write arrived');
  a = boot(memA); await a.install();
  eq(a.state(), 'choose', 'A, whose copy was replaced, is asked and not overwritten');
  eq(a.nums(), numsA, 'its rank is untouched');
  const ownA = a.me();
  ok(a.C.choose('cloud')); await a.settle();
  eq(a.nums(), numsB, 'A can follow the pick');
  ok(a.acct.accounts().some((x) => x.id === ownA.id && x.rp === ownA.rp), 'and its own rank stays in the list of local accounts');

  // pick: the account's. Device C has its own rank and signs in.
  section = 'pick the account';
  const memC = {};
  let c = boot(memC); c.play('win', 4); await c.install();
  const guestC = c.me(), numsC = c.nums(), listC = c.acct.accounts().length;
  await c.A.signIn('Alice', 'secret1'); await c.settle();
  eq(c.state(), 'choose', 'signing in with another rank on the device: asked');
  eq(c.nums(), numsC, 'nothing loaded before the pick');
  eq(preview(c, rowOf('Alice').data.core), numsB, 'nothing uploaded before the pick');
  ok(c.C.choose('cloud'), 'choose: the account');
  await c.settle();
  eq(c.nums(), numsB, 'C now plays on the account rank');
  ok(c.me().id !== guestC.id && c.acct.accounts().length === listC + 1, 'in a new local account');
  ok(c.acct.accounts().some((x) => x.id === guestC.id && x.rp === guestC.rp), 'the device\'s own rank is still in the list');
  eq(c.link().prev, guestC.id, 'and remembered as the one to go back to');
  eq(preview(c, rowOf('Alice').data.core), numsB, 'the account copy is unchanged');
  await c.A.signOut(); await c.settle();
  eq(c.me().id, guestC.id, 'signing out goes back to the device\'s own rank');
  eq(c.nums(), numsC, 'which is intact');
  await c.A.signIn('Alice', 'secret1'); await c.settle();
  eq(c.nums(), numsB, 'signing in again takes the account\'s local copy out again, no question');
  eq(c.state(), 'ok', 'C: state ok');
  c.play('win'); await c.settle();
  eq(preview(c, rowOf('Alice').data.core), c.nums(), 'and what is played there goes to the account');
  await c.A.signOut(); await c.settle();
  eq(c.nums(), numsC, 'the guest rank did not move');
  const logN = srv.log.length; c.play('win'); await c.settle();
  eq(srv.log.length, logN, 'signed out: nothing is sent');

  // ---- a page left open on one device while another one plays ----------------------------------
  section = 'open page';
  a = boot(memA); await a.install(); b = boot(memB); await b.install();
  eq(a.nums(), b.nums(), 'A and B start level');
  const revOld = rowOf('Alice').data.core.rev;
  b.play('win'); await b.settle();                 // B moves on; A's page is still open and knows nothing of it
  const revNew = rowOf('Alice').data.core.rev;
  ok(revNew !== revOld, 'B uploaded');
  a.M.data.shells = 123; a.M.save(); await a.A.push(); await wait();
  eq(rowOf('Alice').data.core.rev, revNew, 'the open page does not put its old rank copy back');
  ok(rowOf('Alice').data.shells !== 123 && a.A.state.dirty, 'its write changed nothing and is still waiting');
  eq(a.nums(), b.nums(), 'it has read again and taken the newer rank');
  await a.settle();
  eq([rowOf('Alice').data.shells, rowOf('Alice').data.core.rev], [123, revNew], 'the next try saves its own change, with the newer rank still there');
  srv.log.length = 0;
  a.M.data.shells = 124; a.M.save(); await a.A.push(); await wait();
  eq(srv.log, ['PATCH /rest/v1/profiles'], 'a write is one request');
  // the page is closing: no time to read again. A page that is behind writes nothing at all.
  b.play('win'); await b.settle();
  const numsB2 = b.nums(), revB2 = rowOf('Alice').data.core.rev, rowB2 = canon(rowOf('Alice').data);
  srv.log.length = 0;
  a.M.data.shells = 125; a.M.save(); a.A.push(true);
  for (let i = 0; i < 3 && !srv.log.length; i++) await wait(1);
  eq(srv.log.slice(0, 1), ['PATCH /rest/v1/profiles [keepalive]'], 'the closing page sends its write at once, with no read before it');
  await wait();
  eq([rowOf('Alice').data.core.rev, canon(rowOf('Alice').data)], [revB2, rowB2], 'which changes nothing when another device has moved on');
  a = boot(memA); await a.install();
  eq(a.nums(), numsB2, 'on the next visit that device follows');
  // a closing page that is up to date does send its last match
  a.play('win'); await a.A.push(true); await wait();
  eq(preview(a, rowOf('Alice').data.core), a.nums(), 'a closing page that is up to date uploads the match that just ended');
  b = boot(memB); await b.install();
  eq(b.nums(), a.nums(), 'and the other device follows');
  // a pick is not undone by a look that happens before its write arrived
  a.play('win'); await a.settle(); b.play('loss');
  await b.settle();
  eq(b.state(), 'choose', 'both played again: asked');
  const pickB = b.nums();
  ok(b.C.choose('local'), 'pick this device'); await b.C.refresh();
  eq(b.state(), 'ok', 'the pick holds while its write is on the way');
  await b.settle();
  eq(preview(b, rowOf('Alice').data.core), pickB, 'and arrives');
  // a write that fails does not count as arrived
  const revHeld = rowOf('Alice').data.core.rev;
  srv.down = true; b.play('win'); await b.settle(); srv.down = false;
  eq([rowOf('Alice').data.core.rev, b.link().rev], [revHeld, revHeld], 'no connection: the account still holds the last copy, and the link says so');
  await b.settle();
  ok(rowOf('Alice').data.core.rev !== revHeld && b.link().rev === rowOf('Alice').data.core.rev, 'it is sent once the connection is back');
  srv.refuse = 403; b.play('win'); await b.settle(); const revRefused = rowOf('Alice').data.core.rev;
  ok(b.link().rev === revRefused && b.A.state.dirty && !b.A.state.pushing, 'a write the server refuses does not count either');
  srv.refuse = 0; await b.settle();
  eq(preview(b, rowOf('Alice').data.core), b.nums(), 'and goes through later');
  a = boot(memA); await a.install();
  if (a.state() === 'choose') { ok(a.C.choose('cloud')); await a.settle(); }
  eq(a.nums(), b.nums(), 'A level again');

  // ---- a copy that did not grow out of this device's rank is never taken silently, whatever its numbers ----
  section = 'lineage';
  const memP = {}, memQ = {};
  let p1 = boot(memP); p1.play('win', 2); await p1.install(); await p1.A.register('Pat', 'secret1'); await p1.settle();
  let p2 = boot(memQ); await p2.install(); await p2.A.signIn('Pat', 'secret1'); await p2.settle();
  p2.play('win'); await p2.settle();               // device 2 is one match ahead
  const numsP2 = p2.nums();
  delete rowOf('Pat').data.core;                   // a cached old page on device 1 writes the row without the rank,
  p1.play('loss');                                 // and device 1 plays a match of its own before it reloads
  const numsP1 = p1.nums();
  p1 = boot(memP); await p1.install();
  eq(preview(p1, rowOf('Pat').data.core), p1.nums(), 'device 1 puts its rank into the empty slot');
  eq(p1.nums().matches, numsP2.matches, 'both devices now count the same number of matches');
  p2 = boot(memQ); await p2.install();
  eq(p2.state(), 'choose', 'device 2 is asked: that copy does not contain its match');
  eq(p2.nums(), numsP2, 'its rank is untouched');
  ok(p2.C.choose('local')); await p2.settle();
  p1 = boot(memP); await p1.install();
  eq([p1.state(), p1.nums()], ['choose', numsP1], 'device 1 is asked in turn: its own match is not in the picked copy');
  ok(p1.C.choose('cloud')); await p1.settle();
  eq(p1.nums(), numsP2, 'and follows when the player says so');
  ok(Array.isArray(rowOf('Pat').data.core.line) && rowOf('Pat').data.core.line.length >= 2, 'every copy lists the copies before it');
  // a long absence: the list is capped, and beyond it the player is asked instead of guessed at
  for (let i = 0; i < 125; i++) { p1.play(i % 2 ? 'win' : 'loss'); await p1.A.push(); }
  await p1.settle();
  eq(preview(p1, rowOf('Pat').data.core), p1.nums(), '125 matches later the account holds the current rank');
  ok(rowOf('Pat').data.core.line.length <= 120, 'the list of earlier copies is capped');
  ok(p1.link().seen.length <= 120, 'and so are this browser\'s notes');
  const coreSize = JSON.stringify(rowOf('Pat').data.core).length;
  ok(coreSize < 12000, 'the copy with its backup stays small (' + coreSize + ' bytes)');
  p2 = boot(memQ); await p2.install();
  eq(p2.state(), 'choose', 'beyond the list the player is asked');
  ok(p2.C.choose('cloud')); await p2.settle();
  eq(p2.nums(), p1.nums(), 'and can take the account\'s rank');

  // ---- registering from a guest with a rank: it goes into the new account --------------------
  section = 'register';
  const memD = {};
  let d = boot(memD); d.play('win', 2); await d.install();
  await d.A.register('Dora', 'secret1'); await d.settle();
  eq(preview(d, rowOf('Dora').data.core), d.nums(), 'a new account starts with the guest\'s rank');
  eq(d.state(), 'ok', 'D: state ok');
  eq(d.toasts.filter((t) => /存进账号/.test(t)).length, 1, 'the player is told once that the rank is in the account');
  ok(!JSON.parse(memD[SESSION]).owed && !JSON.parse(memD[LINKS]).signing, 'the sign-in is noted as finished');

  // ---- a new account with nothing at all ----------------------------------------------------
  let e = boot({}); await e.install(); await e.A.register('Eve', 'secret1'); await e.settle();
  ok(!rowOf('Eve').data.core, 'no rank, no copy');
  eq(e.state(), 'ok', 'E: state ok');
  e.play('win'); await e.settle();
  eq(preview(e, rowOf('Eve').data.core), e.nums(), 'the first match is uploaded');

  // ---- an old client (cached page) writes the row without the rank: it comes back -------------
  section = 'repairs';
  delete rowOf('Dora').data.core;
  d = boot(memD); await d.install();
  eq(preview(d, rowOf('Dora').data.core), d.nums(), 'a dropped copy is uploaded again by a linked device');

  // ---- an earlier state of this very rank is in the account again (a backup was restored): put back --------
  const old = JSON.parse(JSON.stringify(rowOf('Dora').data.core));
  d.play('win', 2); await d.settle();
  const numsD = d.nums();
  rowOf('Dora').data.core = JSON.parse(JSON.stringify(old));
  d = boot(memD); await d.install();
  eq([d.state(), preview(d, rowOf('Dora').data.core)], ['ok', numsD], 'an earlier state of the same rank is replaced by the current one, no question');
  // ---- an unknown copy with fewer matches: asked, not taken ---------------------------------------
  rowOf('Dora').data.core = Object.assign({}, old, { rev: 'restored' });
  d = boot(memD); await d.install();
  eq(d.state(), 'choose', 'an unknown older copy in the account is not loaded silently');
  eq(d.nums(), numsD, 'the local rank is untouched');
  eq(rowOf('Dora').data.core.rev, 'restored', 'and the account copy is untouched');
  ok(d.C.choose('local')); await d.settle();
  eq(preview(d, rowOf('Dora').data.core), numsD, 'after the pick the local rank is in the account');

  // ---- no connection at start: nothing is written until the row was read ----------------------
  section = 'offline start';
  srv.down = true;
  d = boot(memD); await d.install();
  srv.log.length = 0;
  d.M.data.shells = 77; d.M.save(); await d.settle();
  eq(patches(), 0, 'no write while the row could not be read');
  ok(d.A.state.dirty, 'the change is still waiting');
  await d.A.push(true); eq(patches(), 0, 'not even from a closing page');
  srv.down = false;
  await d.settle();
  eq(rowOf('Dora').data.shells, 77, 'once the row is read, the change is sent');
  eq(preview(d, rowOf('Dora').data.core), numsD, 'with the rank still in the row');

  // ---- during a match nothing moves ------------------------------------------------------------
  section = 'in a match';
  let d2 = boot({}); await d2.install(); await d2.A.signIn('Dora', 'secret1'); await d2.settle();
  eq(d2.nums(), numsD, 'device D2 holds Dora\'s rank');
  d.play('win'); await d.settle();
  d2 = boot(d2.mem); d2.M.ctx.game.inMatch = true; await d2.install();
  eq(d2.nums(), numsD, 'the newer rank is not loaded while a match runs');
  d2.M.ctx.game.inMatch = false; await d2.settle();
  eq(d2.nums(), d.nums(), 'it is loaded afterwards');
  // an upload that was waiting when the match began must not go over what another device wrote meanwhile
  d2.play('win'); d2.C.state.check = 1; d2.C.tick();                 // a new copy waits
  ok(d2.C.state.up, 'D2 has an upload waiting');
  srv.down = true; await d2.A.push(); srv.down = false;              // the connection drops
  d.play('win', 2); await d.settle();                                // D cannot know: asked there
  ok(d.state() === 'ok', 'D uploaded two matches meanwhile');
  const coreD = JSON.parse(JSON.stringify(rowOf('Dora').data.core));
  d2.acct.beginMatch({ mode: 'bot', difficulty: 'hard', mapId: 'range', opp: { name: 'B' } });
  ok(d2.acct.inMatch, 'D2 is in its next match');
  const numsD2 = d2.nums();
  await d2.A.push(); await wait(); await d2.settle();                // the connection is back, the timer fires
  eq(rowOf('Dora').data.core, coreD, 'the waiting upload does not replace the other device\'s copy');
  eq(d2.nums(), numsD2, 'and nothing is loaded into the running match');
  d2.acct.finishMatch({ res: 'loss', score: [4, 13], stats: { kills: 5, deaths: 13 } }); d2.acct.endMatch();
  await d2.settle();
  eq(d2.state(), 'choose', 'after the match the player is asked');
  eq(rowOf('Dora').data.core, coreD, 'the account copy is still the other device\'s');
  ok(d2.C.choose('cloud')); await d2.settle();

  // ---- another local account picked on the rank page: not synced, and easy to undo -------------
  section = 'other local account';
  d = boot(memD); await d.install();
  const linked = d.me().id, before = canon(rowOf('Dora').data.core);
  d.acct.createLocal('小号'); d.play('win'); await d.settle();
  eq(d.state(), 'other', 'another local account: state other');
  eq(canon(rowOf('Dora').data.core), before, 'its rank is not uploaded');
  ok(d.C.status().action === 'back', 'the panel offers the way back');
  ok(d.C.act('back'), 'back to the linked account'); await d.settle();
  eq(d.me().id, linked, 'the linked account is in use again');
  eq(d.state(), 'ok', 'state ok again');

  // ---- what cannot be read is never loaded -------------------------------------------------------
  section = 'bad copies';
  rowOf('Dora').data.core = { v: 1, code: 'FO1-AAAA-00000000', rev: 'junk', at: 1 };
  d = boot(memD); await d.install();
  eq(preview(d, rowOf('Dora').data.core), d.nums(), 'a broken copy is replaced by the linked device\'s rank');
  const good = rowOf('Dora').data.core;
  rowOf('Dora').data.core = { v: 2, code: good.code, rev: 'future', at: 1 };
  d = boot(memD); await d.install(); d.play('win'); d.M.data.shells = 78; d.M.save(); await d.settle();
  eq(d.state(), 'newer', 'a copy from a newer version: left alone');
  eq([rowOf('Dora').data.core.rev, rowOf('Dora').data.shells], ['future', 78], 'and carried along unchanged by other saves');
  rowOf('Dora').data.core = { v: 1, code: 'FO1-' + 'A'.repeat(30000), rev: 'huge', at: 1 };
  d = boot(memD); await d.install();
  eq(preview(d, rowOf('Dora').data.core), d.nums(), 'an oversized copy counts as none');
  let f = boot({}); await f.install(); rowOf('Eve').data.core = { v: 1, code: 12, rev: 'x' };
  await f.A.signIn('Eve', 'secret1'); await f.settle();
  eq(f.me().matches, 0, 'a broken copy is not loaded into an empty device');
  eq(f.state(), 'ok', 'which simply stays empty');
  // marks that are not plain strings: nothing throws, nothing gets stuck, the other progress is still saved
  const fine = JSON.stringify(rowOf('Dora').data);
  const poison = [(x) => { x.core.rev = { toString: 1 }; }, (x) => { x.core.prev = { code: 'x', rev: { toString: 1 } }; }, (x) => { x.core.line = 'x'; x.core.at = {}; }, (x) => { x.core.rev = 5; },
    (x) => { x.zrec = { runs: [{ wave: 1 }], rev: { valueOf: 1, toString: 1 } }; }, (x) => { x.zrec = { runs: [{ wave: 1, date: { toString: 1 } }, null, 'x'], best: 7, rev: 9 }; }, (x) => { x.core = 'x'; x.zrec = [1]; }];
  let clean = true;
  for (let i = 0; i < poison.length; i++) {
    rowOf('Dora').data = JSON.parse(fine); poison[i](rowOf('Dora').data);
    const x = boot(Object.assign({}, memD));
    try { await x.install(); x.play('win'); await x.settle(); x.M.data.shells = 500 + i; x.M.save(); await x.settle(); x.C.status(); await x.A.push(true); await x.A.signOut(); } catch (err) { clean = false; console.error('poison ' + i + ' threw', err); }
    if (x.A.state.pushing || rowOf('Dora').data.shells !== 500 + i) { clean = false; console.error('poison ' + i + ': pushing ' + x.A.state.pushing + ', shells ' + rowOf('Dora').data.shells); }
  }
  ok(clean && unhandled === 0, 'odd values in the account never throw or block the other progress');
  rowOf('Dora').data = JSON.parse(fine);

  // ---- identities that are not synced -------------------------------------------------------------
  section = 'not synced';
  let t = boot({}); t.play('win'); t.acct.temp = true; await t.install(); await t.A.register('Tom', 'secret1'); await t.settle();
  eq(t.state(), 'none', 'a temporary account is not synced');
  ok(!rowOf('Tom').data.core, 'nothing uploaded for it');
  let q = boot({}, { query: 'acct=l:abcdefghijkl' }); q.play('win'); await q.install(); await q.A.register('Quinn', 'secret1'); await q.settle();
  eq(q.state(), 'none', 'an account forced by the address is not synced');
  let nc = boot({}, { noCore: true }); await nc.install(); await nc.A.register('Nora', 'secret1'); await nc.settle();
  eq(nc.state(), 'wait', 'without the base game\'s account nothing happens');
  nc.M.data.shells = 9; nc.M.save(); await nc.settle();
  eq(rowOf('Nora').data.shells, 9, 'and the other progress is still saved');

  // ---- size: a long career stays far below the row limit ------------------------------------------
  section = 'size';
  let big = boot({}); await big.install(); await big.A.register('Bob', 'secret1');
  for (let i = 0; i < 70; i++) big.play(i % 3 ? 'win' : 'loss');
  const runs = []; for (let i = 0; i < 80; i++) runs.push({ wave: 10 + i, kills: 100 + i, map: 'containment', date: '2026-01-' + ('0' + (1 + i % 28)).slice(-2), result: 'dead', mode: i % 2 ? 'solo' : 'duo' });
  big.mem[ZREC] = JSON.stringify({ runs, best: { wave: 89, map: 'containment' } });
  await big.settle();
  const size = JSON.stringify(rowOf('Bob').data.core).length + JSON.stringify(rowOf('Bob').data.zrec).length;
  ok(size < 16000, 'rank copy and zombie records together stay small (' + size + ' bytes of 65536)');
  eq(rowOf('Bob').data.zrec.runs.length, 50, 'at most 50 zombie runs are kept');
  eq(preview(big, rowOf('Bob').data.core), big.nums(), 'the long career reads back');

  // ---- zombie records ---------------------------------------------------------------------------
  section = 'zombie';
  // a signed-in player's records are uploaded
  let z1 = boot({}); await z1.install(); await z1.A.register('Zed', 'secret1'); await z1.settle();
  ok(!rowOf('Zed').data.zrec, 'no records, nothing stored');
  z1.mem[ZREC] = JSON.stringify({ runs: [R(12, '02'), R(7, '01')], best: { wave: 12, map: 'containment' } });
  await z1.settle();
  eq(waves(rowOf('Zed').data.zrec), [12, 7], 'new runs are uploaded');
  // a second device with a guest's records: the guest's are put aside, the account's are taken
  let z2 = boot({}); z2.mem[ZREC] = JSON.stringify({ runs: [R(30, '05')], best: { wave: 30, map: 'containment' } });
  const guestRec = z2.mem[ZREC];
  await z2.install(); await z2.A.signIn('Zed', 'secret1'); await z2.settle();
  eq([waves(z2.mem[ZREC]), JSON.parse(z2.mem[ZREC]).best.wave], [[12, 7], 12], 'signed in: the account\'s records');
  eq([waves(rowOf('Zed').data.zrec), rowOf('Zed').data.zrec.best.wave], [[12, 7], 12], 'the guest\'s runs do not leak into the account');
  // both devices add runs: they are merged, nothing is lost
  addRun(z2.mem, R(15, '06')); await z2.settle();
  addRun(z1.mem, R(9, '07'));
  z1 = boot(z1.mem); await z1.install();
  eq(waves(z1.mem[ZREC]), [9, 15, 12, 7], 'runs of both devices, newest first, none twice');
  eq(JSON.parse(z1.mem[ZREC]).best.wave, 15, 'the higher best wave wins');
  eq(waves(rowOf('Zed').data.zrec), [9, 15, 12, 7], 'the merged list is uploaded');
  // z2's page is still open with the old list: its next write must not drop the run from z1
  z2.M.data.shells = 31; z2.M.save(); await z2.A.push(); await wait();
  eq(waves(rowOf('Zed').data.zrec), [9, 15, 12, 7], 'an open page does not drop the other device\'s runs');
  eq(waves(z2.mem[ZREC]), [9, 15, 12, 7], 'it takes them instead');
  await z2.settle();
  eq(rowOf('Zed').data.shells, 31, 'and its own change is saved on the next try');
  const zrev = rowOf('Zed').data.zrec.rev;
  srv.log.length = 0;
  z1 = boot(z1.mem); await z1.install(); z2.M.data.shells = 32; z2.M.save(); await z2.settle();
  eq([rowOf('Zed').data.zrec.rev, patches()], [zrev, 1], 'unchanged records keep their mark, whatever order the database keeps the keys in');
  // the same for a closing page
  addRun(z1.mem, R(40, '08')); await z1.settle();
  z2.M.data.shells = 33; z2.M.save(); await z2.A.push(true); await wait();
  eq(waves(rowOf('Zed').data.zrec), [40, 9, 15, 12, 7], 'a closing page does not drop them either');
  // signing out: the guest's records come back, the account's wait on this browser
  await z2.A.signOut(); await z2.settle();
  eq(z2.mem[ZREC], guestRec, 'signing out gives the guest\'s records back');
  // a run that could not be uploaded before the session ended is not lost
  await z2.A.signIn('Zed', 'secret1'); await z2.settle();
  eq(waves(z2.mem[ZREC]), [40, 9, 15, 12, 7], 'signed in again: the account\'s records');
  srv.down = true; addRun(z2.mem, R(25, '09')); await z2.settle(); await z2.A.signOut(); await z2.settle(); srv.down = false;
  eq([z2.mem[ZREC], waves(rowOf('Zed').data.zrec).indexOf(25)], [guestRec, -1], 'signed out without a connection: the guest\'s records are back, the run is not in the account yet');
  await z2.A.signIn('Zed', 'secret1'); await z2.settle();
  eq([waves(z2.mem[ZREC])[0], waves(rowOf('Zed').data.zrec)[0]], [25, 25], 'at the next sign-in the run is there and reaches the account');
  ok(!Object.keys(z2.mem).some((k) => k.indexOf(ZUSER) === 0), 'and the copy kept meanwhile is cleared');
  // the session runs out while the page is open (the refresh token is refused), a run was just finished
  z2.A.state.session.exp = 0; srv.revoked[z2.A.uid()] = true;
  addRun(z2.mem, R(33, '10')); await z2.settle();
  srv.revoked = {};
  eq([z2.A.signedIn(), z2.mem[ZREC]], [false, guestRec], 'the session ran out: signed out, the guest\'s records are back');
  await z2.A.signIn('Zed', 'secret1'); await z2.settle();
  eq(waves(rowOf('Zed').data.zrec)[0], 33, 'the run finished just before comes back with the next sign-in');
  // signing out right after a run, before any timer saw it
  addRun(z2.mem, R(34, '11')); await z2.A.signOut(); await z2.settle();
  eq(waves(rowOf('Zed').data.zrec)[0], 34, 'a run finished a moment before signing out is uploaded first');
  // a guest with records registers: they go into the new account
  let z3 = boot({}); z3.mem[ZREC] = JSON.stringify({ runs: [R(21, '09')], best: { wave: 21, map: 'containment' } });
  await z3.install(); await z3.A.register('Zoe', 'secret1'); await z3.settle();
  eq(rowOf('Zoe').data.zrec.best.wave, 21, 'registering takes the guest\'s records along');
  // junk in the account is cleaned on the way in
  const junk = { runs: [], best: { wave: 5, map: 'x'.repeat(500), deep: { a: 1 } } };
  for (let i = 0; i < 300; i++) junk.runs.push({ wave: i, kills: 1, map: 'm', date: '2026-04-01', result: 'dead', mode: 'solo', extra: [1, 2, 3] });
  junk.runs.push('not a run', null, { kills: 3 });
  rowOf('Zoe').data.zrec = JSON.parse(JSON.stringify(junk).replace('"best":{', '"best":{"__proto__":{"x":1},'));
  let z4 = boot({}); await z4.install(); await z4.A.signIn('Zoe', 'secret1'); await z4.settle();
  const got = JSON.parse(z4.mem[ZREC]);
  ok(got.runs.length === 50 && got.runs.every((r) => typeof r.wave === 'number' && !('extra' in r)), 'runs from the account are capped and cleaned');
  ok(got.best.map.length <= 40 && !('deep' in got.best) && ({}).x === undefined, 'so is the best wave');
  // a browser that was signed in before this change holds the player's own records: they go up, nothing is put aside
  let z5 = boot({}); await z5.install(); await z5.A.register('Zia', 'secret1'); await z5.settle();
  delete z5.mem[LINKS]; delete z5.mem[ZGUEST]; delete rowOf('Zia').data.zrec;
  z5.mem[ZREC] = JSON.stringify({ runs: [R(8, '03')], best: { wave: 8, map: 'containment' } });
  z5 = boot(z5.mem); await z5.install();
  eq([waves(rowOf('Zia').data.zrec), ZGUEST in z5.mem], [[8], false], 'records of an already signed-in browser are uploaded as the account\'s');

  // ---- two online accounts on one browser never share a local rank ------------------------------------
  section = 'shared computer';
  let own = boot({}); own.bit(0); own.bit(1); await own.install(); await own.A.register('Ann', 'secret1'); await own.settle();   // Ann's own device
  let ben0 = boot({}); await ben0.install(); await ben0.A.register('Ben', 'secret1'); await ben0.settle();                         // Ben: an account without a rank
  const memS = {};
  let s = boot(memS); await s.install();
  await s.A.signIn('Ann', 'secret1'); await s.settle();
  eq(s.bits(), '11', 'Ann signs in on an empty browser: her rank is loaded');
  await s.A.signOut(); await s.settle();
  await s.A.signIn('Ben', 'secret1'); await s.settle();
  eq([s.state(), s.bits(), !!rowOf('Ben').data.core], ['ok', '0', false], 'Ben signs in there: he gets a local account of his own, and Ann\'s rank does not go into his account');
  s.bit(5); await s.settle();
  eq(bitsOf(s, rowOf('Ben').data.core), '100000', 'what Ben plays is Ben\'s');
  eq(bitsOf(s, rowOf('Ann').data.core), '11', 'and Ann\'s account is not touched');
  await s.A.signOut(); await s.settle();
  eq(s.bits(), '11', 'signing out goes back to the local account that was in use before');
  await s.A.signIn('Ann', 'secret1'); await s.settle();
  eq([s.state(), s.bits(), bitsOf(s, rowOf('Ann').data.core)], ['ok', '11', '11'], 'Ann signs in again: her rank, nothing asked, nothing changed');
  await s.A.signOut(); await s.settle();
  await s.A.signIn('Ben', 'secret1'); await s.settle();
  eq([s.state(), s.bits()], ['ok', '100000'], 'Ben signs in again: his local account is taken out again');
  // a third account that already has a rank
  let cy0 = boot({}); cy0.bit(8); await cy0.install(); await cy0.A.register('Cy', 'secret1'); await cy0.settle();
  s = boot(memS); await s.install(); await s.A.signOut(); await s.settle(); await s.A.signIn('Cy', 'secret1'); await s.settle();
  eq([s.state(), s.bits()], ['ok', '100000000'], 'an account with a rank gets it loaded into a local account of its own');
  eq([bitsOf(s, rowOf('Ann').data.core), bitsOf(s, rowOf('Ben').data.core), bitsOf(s, rowOf('Cy').data.core)], ['11', '100000', '100000000'], 'all three accounts hold their own rank');
  eq(localRanks(memS).sort(), ['100000', '100000000', '11'], 'and the browser holds the three side by side');
  own = boot(own.mem); await own.install();
  eq([own.state(), own.bits()], ['ok', '11'], 'Ann\'s own device saw nothing of all that');

  // ---- three devices, two picks: no rank disappears -----------------------------------------------------
  section = 'two picks';
  const mA = {}, mB = {}, mC = {};
  let ta = boot(mA); ta.bit(0); ta.bit(1); ta.bit(2); await ta.install(); await ta.A.register('Tri', 'secret1'); await ta.settle();
  let tb = boot(mB); tb.bit(3); tb.bit(4); await tb.install(); await tb.A.signIn('Tri', 'secret1'); await tb.settle();
  eq(tb.state(), 'choose', 'B has its own rank: asked');
  ok(tb.C.choose('local')); await tb.settle();
  eq([bitsOf(tb, rowOf('Tri').data.core), bitsOf(tb, rowOf('Tri').data.core.prev)], ['11000', '111'], 'pick 1: B\'s rank in the account, A\'s kept as the backup');
  ta = boot(mA); await ta.install();
  eq([ta.state(), ta.bits()], ['choose', '111'], 'A is asked');
  let tc = boot(mC); for (let i = 5; i < 10; i++) tc.bit(i); await tc.install(); await tc.A.signIn('Tri', 'secret1'); await tc.settle();
  ok(tc.C.choose('local')); await tc.settle();
  eq(bitsOf(tc, rowOf('Tri').data.core), '1111100000', 'pick 2: C\'s rank in the account');
  ta.M.save(); await ta.settle();                  // A's page is still open with the question on it
  eq([ta.state(), ta.bits()], ['choose', '111'], 'A still holds its rank and is still asked');
  ui = ta.ui(); globalThis.document = { querySelector: () => null }; ta.C.tick();
  ok(ui.opened === 1 && ui.html.indexOf('段位分 ' + preview(ta, rowOf('Tri').data.core).rp) > 0, 'the dialog shows the copy that is in the account now');
  ui.press('cloud'); delete globalThis.document; await ta.settle();
  eq([ta.state(), ta.bits()], ['ok', '1111100000'], 'A takes the account\'s');
  ok(localRanks(mA).indexOf('111') >= 0, 'and A\'s own rank is still on A, in the list of local accounts');
  tb = boot(mB); await tb.install();
  eq([tb.state(), tb.bits()], ['choose', '11000'], 'B, whose copy was replaced by pick 2, is asked too and keeps its rank');
  // answering a question that is out of date does nothing
  section = 'stale dialog';
  let da = boot({}); da.play('win', 4); await da.install(); await da.A.register('Dee', 'secret1'); await da.settle();
  let dd = boot({}); dd.play('loss', 2); await dd.install();
  ui = dd.ui(); globalThis.document = { querySelector: () => (ui.up ? {} : null) };
  await dd.A.signIn('Dee', 'secret1'); await dd.settle();
  ok(ui.opened === 1 && ui.html.indexOf('段位分 ' + da.nums().rp) > 0, 'signing in with a different rank opens the dialog');
  const localDD = dd.nums();
  da = boot(da.mem); await da.install(); da.play('loss', 5); await da.settle();   // the account moves on while the dialog is open
  const numsDA = da.nums();
  dd.play('win');                                                               // and so does the local rank
  ui.press('cloud');
  eq(dd.nums().matches, localDD.matches + 1, 'a press under old numbers loads nothing');
  ok(dd.toasts.some((x) => /刚刚有变化/.test(x)), 'the player is told to look again');
  dd.M.save(); await dd.settle();
  ok(ui.html.indexOf('段位分 ' + numsDA.rp) > 0 && ui.up, 'and the dialog comes back with the current numbers');
  ui.press('cloud'); await dd.settle();
  eq(dd.nums(), numsDA, 'a press under the current numbers works');
  delete globalThis.document;
  // names are escaped
  let ea = boot({}); ea.play('win', 2); ea.acct.rename('<i>&"x'); await ea.install(); await ea.A.register('Esc', 'secret1'); await ea.settle();
  let eb = boot({}); eb.play('loss'); eb.acct.rename("<b>'y"); await eb.install();
  ui = eb.ui(); globalThis.document = { querySelector: () => null };
  await eb.A.signIn('Esc', 'secret1'); await eb.settle();
  ok(ui.opened === 1 && ui.html.indexOf('&lt;i&gt;&amp;&quot;x') > 0 && ui.html.indexOf('&lt;b&gt;&#39;y') > 0 && ui.html.indexOf('<i>') < 0 && ui.html.indexOf('<b>') < 0, 'rank names are escaped in the dialog');
  delete globalThis.document;

  // ---- a save code imported on the rank page -------------------------------------------------------------
  section = 'import';
  const mI = {}, mJ = {};
  let ia = boot(mI); ia.play('win', 8); await ia.install(); await ia.A.register('Ida', 'secret1'); await ia.settle();
  let ib = boot(mJ); await ib.install(); await ib.A.signIn('Ida', 'secret1'); await ib.settle();
  const ownI = ia.nums(), other = boot({}); other.play('loss', 12); const code = other.acct.exportCode(), numsO = other.nums();
  ia = boot(mI); await ia.install();
  ok(ia.acct.applyImport(code).ok, 'the player imports another rank on device A'); await ia.settle();
  eq([preview(ia, rowOf('Ida').data.core), preview(ia, rowOf('Ida').data.core.prev)], [numsO, ownI], 'it goes to the account, and the rank it replaced is kept as the backup');
  ib = boot(mJ); await ib.install();
  eq([ib.state(), ib.nums()], ['choose', ownI], 'device B is asked and does not follow silently');

  // ---- two tabs of one browser -----------------------------------------------------------------------------
  section = 'two tabs';
  const mT = {};
  let t0 = boot(mT); t0.play('win', 4); await t0.install(); await t0.A.register('Tab', 'secret1'); await t0.settle();
  const t1 = boot(mT); await t1.install();
  const t2 = boot(mT); await t2.install();
  t2.play('win', 3); await t2.settle();            // tab 2 plays and uploads
  const revT = rowOf('Tab').data.core.rev;
  t1.M.data.shells = 9; t1.M.save(); await t1.settle();
  eq([rowOf('Tab').data.core.rev, rowOf('Tab').data.shells], [revT, 9], 'the other tab saves its own change and leaves the newer rank alone');
  eq(t1.state(), 'tab', 'and knows that it is behind');
  ok(/刷新/.test(t1.C.status().text), 'the panel says to reload');
  t1.play('win'); await t1.settle();
  eq(rowOf('Tab').data.core.rev, revT, 'it uploads nothing until it is reloaded');

  // ---- the session ends before the row was read in this visit ------------------------------------------------
  section = 'session ran out';
  let x0 = boot({}); x0.play('win', 6); x0.mem[ZREC] = JSON.stringify({ runs: [R(12, '02')], best: { wave: 12, map: 'containment' } });
  await x0.install(); await x0.A.register('Xan', 'secret1'); await x0.settle();
  const mX = {};
  let x = boot(mX); x.play('loss', 2); mX[ZREC] = JSON.stringify({ runs: [R(30, '05')], best: { wave: 30, map: 'containment' } });
  const guestX = x.me(), guestXrec = mX[ZREC];
  await x.install(); await x.A.signIn('Xan', 'secret1'); await x.settle();
  ok(x.C.choose('cloud')); await x.settle();
  eq([x.nums(), waves(mX[ZREC])], [x0.nums(), [12]], 'signed in: the account\'s rank and records');
  const sess = JSON.parse(mX[SESSION]); sess.exp = 0; mX[SESSION] = JSON.stringify(sess); srv.revoked[sess.uid] = true;
  x = boot(mX); await x.install();                 // the page is reloaded, and the refresh token is refused
  srv.revoked = {};
  eq([x.A.signedIn(), x.me().id, mX[ZREC]], [false, guestX.id, guestXrec], 'signed out at once: back on the guest\'s rank and the guest\'s records');
  eq(JSON.parse(mX[LINKS]).zowner, '', 'and the records are noted as nobody\'s');

  // ---- the password is accepted, but the first read of the row fails ------------------------------------------
  section = 'sign-in without the row';
  x0 = boot(x0.mem); await x0.install(); x0.M.data.shells = 500; x0.M.save(); await x0.settle();
  const mY = {};
  let y = boot(mY); y.play('loss', 2); mY[ZREC] = JSON.stringify({ runs: [R(30, '05')], best: { wave: 30, map: 'containment' } });
  await y.install();
  let lost = 0;
  srv.gate = (tag) => (/^GET \/rest\/v1\/profiles/.test(tag) && lost++ === 0 ? Promise.reject(new Error('dropped')) : null);
  const r1 = await y.A.signIn('Xan', 'secret1');
  srv.gate = null;
  ok(r1.ok && y.A.signedIn() && !y.C.seen() && JSON.parse(mY[SESSION]).owed, 'signed in, the row not read yet, and the session says so');
  srv.log.length = 0; srv.down = true; y.M.save(); await y.settle(); srv.down = false;
  eq(patches(), 0, 'nothing is written meanwhile');
  y = boot(mY); await y.install();                 // even after a reload the sign-in is finished as a sign-in
  eq([rowOf('Xan').data.shells, y.M.data.shells], [500, 500], 'the account\'s progress is taken, and the guest\'s is not written over it');
  eq([waves(rowOf('Xan').data.zrec), waves(mY[ZREC]), mY[ZGUEST] != null], [[12], [12], true], 'the guest\'s zombie records are put aside, not mixed into the account');
  eq(y.state(), 'choose', 'and the guest\'s rank is not uploaded: the player is asked');
  ok(!JSON.parse(mY[SESSION]).owed, 'the session no longer says that the sign-in is unfinished');
  // the same without a reload: the next write finishes the sign-in first
  const mW = {};
  let w = boot(mW); await w.install(); lost = 0;
  srv.gate = (tag) => (/^GET \/rest\/v1\/profiles/.test(tag) && lost++ === 0 ? Promise.reject(new Error('dropped')) : null);
  await w.A.signIn('Xan', 'secret1'); srv.gate = null;
  w.M.data.tut = { a: 1 }; w.M.save(); await w.settle();
  eq([rowOf('Xan').data.shells, w.M.data.shells, w.nums()], [500, 500, x0.nums()], 'the next write reads the row first and takes the account\'s progress and rank');

  // ---- the write of a closing page arrives, but the page never sees the answer ---------------------------------
  section = 'answer never seen';
  const mK = {};
  let k = boot(mK); k.play('win', 3); await k.install(); await k.A.register('Kay', 'secret1'); await k.settle();
  k.play('win');
  srv.gate = (tag) => (/^PATCH/.test(tag) ? { after: new Promise(() => {}) } : null);
  k.A.push(true); await wait(); srv.gate = null;
  ok(preview(k, rowOf('Kay').data.core).matches === 4 && k.link().rev !== rowOf('Kay').data.core.rev, 'the write arrived, the page was gone before the answer');
  srv.down = true; k = boot(mK); await k.install(); k.play('win'); await k.settle(); srv.down = false;   // the next visit starts offline, one more match
  k.M.save(); await k.settle();
  eq([k.state(), preview(k, rowOf('Kay').data.core)], ['ok', k.nums()], 'back online: the account copy is known as this device\'s own, no question');

  // ---- a server that does not take the condition: the client reads before every write instead -------------------
  section = 'no conditions';
  const mN = {}, mO = {};
  let n1 = boot(mN); n1.play('win', 2); await n1.install(); await n1.A.register('Noa', 'secret1'); await n1.settle();
  let n2 = boot(mO); await n2.install(); await n2.A.signIn('Noa', 'secret1'); await n2.settle();
  srv.noCond = true;
  n1.M.data.shells = 61; n1.M.save(); await n1.settle();
  eq([rowOf('Noa').data.shells, n1.C.state.plain], [61, true], 'a refused condition: the write is sent again without one');
  n2 = boot(mO); await n2.install();
  n1.play('win'); await n1.settle();               // n1 moves on
  const revN = rowOf('Noa').data.core.rev;
  n2.M.data.shells = 62; n2.M.save(); await n2.settle();   // n2 first learns that conditions do not work, then reads before it writes
  eq([rowOf('Noa').data.core.rev, rowOf('Noa').data.shells, n2.nums()], [revN, 62, n1.nums()], 'an open page still does not put its old copy back');
  srv.log.length = 0; n2.M.data.shells = 63; n2.M.save(); await n2.A.push(); await wait();
  eq(srv.log, ['GET /rest/v1/profiles', 'PATCH /rest/v1/profiles'], 'in that mode a write costs a read and the write');
  srv.noCond = false;
  // a server on which the condition never matches
  srv.condBroken = true;
  let n3 = boot(mN); await n3.install(); n3.play('win'); await n3.settle(); await n3.settle();
  eq([preview(n3, rowOf('Noa').data.core), n3.C.state.plain], [n3.nums(), true], 'conditions that never match are given up after two tries, and the rank is saved');
  srv.condBroken = false;

  // ---- an expired access token is renewed on the way ---------------------------------------------------------------
  section = 'token';
  n3.A.state.session.exp = 0; n3.play('win'); await n3.settle();
  eq(preview(n3, rowOf('Noa').data.core), n3.nums(), 'the write goes through after the token was renewed');

  // ---- two tabs, and one of them signs out or changes the account ---------------------------------------------
  section = 'tab signs out';
  let v0 = boot({}); v0.mem[ZREC] = JSON.stringify({ runs: [R(9, '04')], best: { wave: 9, map: 'containment' } }); await v0.install(); await v0.A.register('Vic', 'secret1'); await v0.settle();
  let u0 = boot({}); u0.mem[ZREC] = JSON.stringify({ runs: [R(44, '02'), R(40, '01')], best: { wave: 44, map: 'containment' } }); await u0.install(); await u0.A.register('Uma', 'secret1'); await u0.settle();
  const mU = {}; mU[ZREC] = JSON.stringify({ runs: [R(3, '03')], best: { wave: 3, map: 'containment' } });
  let u1 = boot(mU); await u1.install(); await u1.A.signIn('Uma', 'secret1'); await u1.settle();
  const u2 = boot(mU); await u2.install();           // a second tab, signed in as Uma too
  await u1.A.signOut(); await u1.settle();           // tab 1 signs out: the guest's records are back in the browser
  eq(waves(mU[ZREC]), [3], 'tab 1 signed out: the guest\'s records are in the browser again');
  u2.M.data.tut = { z: 1 }; u2.M.save(); await u2.settle();
  eq([waves(rowOf('Uma').data.zrec), rowOf('Uma').data.zrec.best.wave, rowOf('Uma').data.tut], [[44, 40], 44, { z: 1 }], 'the other tab saves its change and does not put the guest\'s records into the account');
  await u1.A.signIn('Vic', 'secret1'); await u1.settle();   // someone else signs in in tab 1
  eq(waves(mU[ZREC]), [9], 'tab 1: another account\'s records are in the browser now');
  u2.M.data.tut = { z: 2 }; u2.M.save(); await u2.settle();
  eq([waves(rowOf('Uma').data.zrec), waves(rowOf('Vic').data.zrec)], [[44, 40], [9]], 'and the other tab does not put those into its own account either');

  // ---- a browser that was signed in before this change, then used by someone else ------------------------------
  section = 'records left behind';
  let w0 = boot({}); await w0.install(); await w0.A.register('Wes', 'secret1'); await w0.settle();
  delete w0.mem[LINKS]; delete w0.mem[ZGUEST];
  w0.mem[ZREC] = JSON.stringify({ runs: [R(44, '02'), R(12, '01')], best: { wave: 44, map: 'containment' } });
  w0 = boot(w0.mem); await w0.install();
  eq(waves(rowOf('Wes').data.zrec), [44, 12], 'the records of the signed-in browser are the account\'s');
  await w0.A.signOut(); await w0.settle();
  eq(waves(w0.mem[ZREC]), [44, 12], 'signing out leaves them in the browser: no guest\'s were set aside');
  await w0.A.register('Xia', 'secret1'); await w0.settle();
  ok(!rowOf('Xia').data.zrec || !waves(rowOf('Xia').data.zrec).length, 'a new account made there does not start with them');
  await w0.A.signOut(); await w0.settle();
  await w0.A.signIn('Wes', 'secret1'); await w0.settle();
  srv.down = true; addRun(w0.mem, R(77, '12')); await w0.settle(); await w0.A.signOut(); await w0.settle(); srv.down = false;
  await w0.A.signIn('Wes', 'secret1'); await w0.settle();
  eq([waves(rowOf('Wes').data.zrec)[0], waves(w0.mem[ZREC])[0]], [77, 77], 'a run that was not uploaded before signing out reaches the account at the next sign-in');

  // ---- a whole-profile save code replaces the local zombie list: the account's runs stay -----------------------
  section = 'records replaced';
  u0 = boot(u0.mem); await u0.install();
  u0.mem[ZREC] = JSON.stringify({ runs: [R(5, '01')], best: { wave: 5, map: 'containment' } });   // what the import does
  await u0.settle();
  eq([waves(rowOf('Uma').data.zrec).slice().sort(), rowOf('Uma').data.zrec.best.wave, waves(u0.mem[ZREC]).slice().sort()], [[40, 44, 5], 44, [40, 44, 5]], 'the imported runs are added, none of the account\'s is dropped');

  // ---- runs of the same day on two devices: the two lists agree and stop writing --------------------------------
  section = 'same day';
  let o1 = boot({}); await o1.install(); await o1.A.register('Oda', 'secret1'); await o1.settle();
  let o2 = boot({}); await o2.install(); await o2.A.signIn('Oda', 'secret1'); await o2.settle();
  addRun(o1.mem, R(10, '15')); addRun(o2.mem, R(20, '15'));
  await o1.settle(); await o2.settle(); o1.M.save(); await o1.settle();   // a device learns of the other one's runs when it next writes or loads
  eq([waves(o1.mem[ZREC]).slice().sort(), waves(o2.mem[ZREC]).slice().sort()], [[10, 20], [10, 20]], 'both devices hold both runs');
  srv.log.length = 0;
  o1.M.data.tut = { o: 1 }; o1.M.save(); await o1.settle(); o2.M.data.tut = { o: 2 }; o2.M.save(); await o2.settle(); o1.M.data.tut = { o: 3 }; o1.M.save(); await o1.settle();
  eq(srv.log, ['PATCH /rest/v1/profiles', 'PATCH /rest/v1/profiles', 'PATCH /rest/v1/profiles'], 'a save on either device is one write, whatever order each keeps the day\'s runs in');
  srv.log.length = 0; o1 = boot(o1.mem); await o1.install(); o2 = boot(o2.mem); await o2.install();
  eq(patches(), 0, 'and a reload writes nothing');
  // more than 50: every device keeps the same 50
  const many = []; for (let i = 0; i < 49; i++) many.push(R(100 + i, '20'));
  o1.mem[ZREC] = JSON.stringify({ runs: many.concat(waves(o1.mem[ZREC]).map((x) => R(x, '15'))), best: { wave: 148, map: 'containment' } });
  await o1.settle(); o2 = boot(o2.mem); await o2.install(); await o1.settle(); await o2.settle();
  eq([waves(o1.mem[ZREC]).slice().sort(), waves(rowOf('Oda').data.zrec).length], [waves(o2.mem[ZREC]).slice().sort(), 50], 'past 50 runs both devices keep the same 50');
  srv.log.length = 0; o1 = boot(o1.mem); await o1.install(); o2 = boot(o2.mem); await o2.install();
  eq(patches(), 0, 'and stop writing');

  // ---- a save code imported on one device, then "this device's" picked there -----------------------------------
  section = 'import and pick';
  const mG = {}, mH = {}, mL = {};
  let ga = boot(mG); ga.bit(0); ga.bit(1); await ga.install(); await ga.A.register('Gus', 'secret1'); await ga.settle();
  let gb = boot(mH); await gb.install(); await gb.A.signIn('Gus', 'secret1'); await gb.settle();
  let gd = boot(mL); await gd.install(); await gd.A.signIn('Gus', 'secret1'); await gd.settle();
  gb.bit(2); await gb.settle();                    // B moves on
  const src2 = boot({}); for (let i = 9; i < 13; i++) src2.bit(i);
  ok(ga.acct.applyImport(src2.acct.exportCode()).ok, 'A imports a code without having seen B\'s match'); await ga.settle();
  eq(ga.state(), 'choose', 'A is asked');
  ok(ga.C.choose('local')); await ga.settle();
  eq([bitsOf(ga, rowOf('Gus').data.core), bitsOf(ga, rowOf('Gus').data.core.prev), rowOf('Gus').data.core.line.length], ['1111000000000', '111', 0], 'the imported rank is in the account, B\'s copy is the backup, and the new copy claims no past');
  gd = boot(mL); await gd.install();
  eq([gd.state(), gd.bits()], ['choose', '11'], 'the third device is asked and keeps its rank');
  gb = boot(mH); await gb.install();
  eq([gb.state(), gb.bits()], ['choose', '111'], 'and so is B');

  // ---- a rank that was once an account's never becomes another account's ----------------------------------------
  section = 'old copy on a shared browser';
  let h0 = boot({}); h0.bit(0); h0.bit(1); await h0.install(); await h0.A.register('Hal', 'secret1'); await h0.settle();   // Hal's own device
  let i0 = boot({}); await i0.install(); await i0.A.register('Ivy', 'secret1'); await i0.settle();                           // Ivy: no rank
  const mSh = {};
  let sh = boot(mSh); await sh.install(); await sh.A.signIn('Hal', 'secret1'); await sh.settle();   // Hal on the shared browser: loaded
  await sh.A.signOut(); await sh.settle();
  sh.bit(5); await sh.settle();                    // a guest plays on it
  h0.bit(2); await h0.settle();                    // Hal plays at home
  await sh.A.signIn('Hal', 'secret1'); await sh.settle();
  eq(sh.state(), 'choose', 'Hal is asked on the shared browser');
  ok(sh.C.choose('cloud')); await sh.settle();
  eq(sh.bits(), '111', 'and takes the account\'s');
  await sh.A.signOut(); await sh.settle();
  eq(sh.bits(), '100011', 'signed out: the browser is back on the old copy, with Hal\'s first two matches in it');
  await sh.A.signIn('Ivy', 'secret1'); await sh.settle();
  eq([sh.state(), sh.bits(), !!rowOf('Ivy').data.core], ['ok', '0', false], 'Ivy signs in: that copy does not become hers');
  await sh.A.signOut(); await sh.settle();
  await sh.A.register('Jon', 'secret1'); await sh.settle();
  eq([sh.bits(), !!rowOf('Jon').data.core], ['0', false], 'nor a newly registered account\'s');
  eq(bitsOf(sh, rowOf('Hal').data.core), '111', 'Hal\'s account is as it was');

  // ---- a tab plays and is closed before it sees the answer; another tab is still open ---------------------------
  section = 'tab closed early';
  const mE = {};
  let e0 = boot(mE); e0.bit(0); await e0.install(); await e0.A.register('Eli', 'secret1'); await e0.settle();
  const e1 = boot(mE); await e1.install();
  const e2 = boot(mE); await e2.install();
  e2.bit(1);
  srv.gate = (tag) => (/^PATCH/.test(tag) ? { after: new Promise(() => {}) } : null);
  e2.A.push(true); await wait(); srv.gate = null;   // tab 2 is closed at once
  eq(bitsOf(e1, rowOf('Eli').data.core), '11', 'tab 2\'s last write arrived');
  e1.M.data.tut = { e: 1 }; e1.M.save(); await e1.settle();
  eq([bitsOf(e1, rowOf('Eli').data.core), e1.state(), rowOf('Eli').data.tut], ['11', 'tab', { e: 1 }], 'the tab that stayed open does not put its older rank back, and still saves its own change');

  // ---- a device closes right after a match, another device goes on from that copy -------------------------------
  section = 'closed, then another device';
  const mM = {}, mN2 = {};
  let ma = boot(mM); ma.bit(0); await ma.install(); await ma.A.register('Mio', 'secret1'); await ma.settle();
  ma.bit(1);
  srv.gate = (tag) => (/^PATCH/.test(tag) ? { after: new Promise(() => {}) } : null);
  ma.A.push(true); await wait(); srv.gate = null;   // A is closed before the answer
  let mb = boot(mN2); await mb.install(); await mb.A.signIn('Mio', 'secret1'); await mb.settle();
  mb.bit(2); await mb.settle();
  ma = boot(mM); await ma.install();
  eq([ma.state(), ma.bits()], ['ok', '111'], 'A opens again and follows without a question: B only went on from what A had sent');
  // but if A played once more after that, it is a real fork
  ma.bit(3);
  srv.gate = (tag) => (/^PATCH/.test(tag) ? { after: new Promise(() => {}) } : null);
  ma.A.push(true); await wait(); srv.gate = null;
  srv.down = true; ma = boot(mM); await ma.install(); ma.bit(4); await ma.settle(); srv.down = false;   // one more match offline
  mb = boot(mN2); await mb.install(); mb.bit(5); await mb.settle();
  ma = boot(mM); await ma.install();
  eq([ma.state(), ma.bits()], ['choose', '11111'], 'with a match of its own on top, A is asked');

  // ---- without conditions, a closing page that may be behind writes nothing --------------------------------------
  section = 'no conditions, closing';
  const mP1 = {}, mP2 = {};
  let pa = boot(mP1); pa.bit(0); await pa.install(); await pa.A.register('Pia', 'secret1'); await pa.settle();
  let pb = boot(mP2); await pb.install(); await pb.A.signIn('Pia', 'secret1'); await pb.settle();
  srv.noCond = true;
  pa.M.save(); await pa.settle(); pb.M.save(); await pb.settle();
  ok(pa.C.state.plain && pb.C.state.plain, 'both pages learned that the server takes no condition');
  pb.bit(1); addRun(pb.mem, R(30, '05')); await pb.settle();
  const rowP = canon(rowOf('Pia').data);
  srv.log.length = 0; pa.M.data.tut = { p: 1 }; pa.M.save(); await pa.A.push(true); await wait();
  eq([patches(), canon(rowOf('Pia').data)], [0, rowP], 'the closing page sends nothing, so it cannot put an old rank or an old record list back');
  srv.noCond = false;

  // ---- a sign-in whose row cannot be read keeps being tried --------------------------------------------------------
  section = 'sign-in retried';
  let ra = boot({}); await ra.install();
  srv.gate = (tag) => (/^GET \/rest\/v1\/profiles/.test(tag) ? Promise.reject(new Error('dropped')) : null);
  await ra.A.signIn('Pia', 'secret1');
  ra.M.data.tut = { r: 1 }; ra.M.save(); await ra.A.push(); await wait();
  ok(ra.A.state.dirty && !ra.A.state.pushing && !ra.C.seen(), 'the read still fails: the change keeps waiting, so the timer tries again');
  srv.gate = null; await ra.settle();
  eq([ra.C.seen(), ra.bits(), !JSON.parse(ra.mem[SESSION]).owed], [true, '11', true], 'once the row can be read the sign-in is finished');

  // ---- rank names: the same words as the base game ---------------------------------------------------
  section = 'names';
  let same = true;
  for (const rp of [0, 1, 99, 100, 199, 200, 250, 299, 300, 650, 899, 1200, 1499, 1799, 1800, 2400, -5]) {
    const x1 = rn(rp), en = x1.en + (x1.label.indexOf(' ') > 0 ? ' ' + x1.label.split(' ')[1] : '');
    if (g.C.tierName(rp) !== x1.label || g.C.tierName(rp, true) !== en) { same = false; console.error('tier mismatch at ' + rp + ': ' + g.C.tierName(rp) + ' / ' + x1.label + ' / ' + g.C.tierName(rp, true) + ' / ' + en); }
  }
  ok(same, 'tier names match the base game, in both languages');

  // ---- random sequences: three devices, one account ---------------------------------------------------------
  // Every match is one bit in the kill counter, so the set of matches inside any copy can be read off. After every
  // step: no local rank account has lost a match, and the account copy has only grown unless the player picked
  // "this device's" just then.
  section = 'random';
  const sup = (p, q) => (p & q) === q;
  const killsOf = (dv, core) => { const p = read(dv, core); return p ? p.stats.kills : null; };
  const localKills = (mem) => { const out = {}; for (const key of Object.keys(mem)) { const m = /^faceoff\.acct\.v1\.([a-z]:[A-Za-z0-9_-]+)$/.exec(key); if (m) out[m[1]] = JSON.parse(mem[key]).stats.kills; } return out; };
  let randomBad = 0;
  for (let seed = 1; seed <= 24; seed++) {
    let sd = seed * 7919 >>> 0; const rnd = () => { sd = (Math.imul(sd, 1664525) + 1013904223) >>> 0; return sd / 4294967296; }, pick = (n) => Math.floor(rnd() * n);
    const name = 'R' + seed, devs = [{ mem: {} }, { mem: {} }, { mem: {} }], trace = [];
    let bit = 0;
    const playOn = (dv) => { if (bit < 28) dv.d.bit(bit++); };
    devs[0].d = boot(devs[0].mem); playOn(devs[0]); await devs[0].d.install(); await devs[0].d.A.register(name, 'secret1'); await devs[0].d.settle();
    for (let i = 1; i < 3; i++) { devs[i].d = boot(devs[i].mem); await devs[i].d.install(); }
    for (let step = 0; step < 40; step++) {
      const dv = devs[pick(3)], op = pick(100), cloud0 = killsOf(dv.d, rowOf(name).data.core), rev0 = (rowOf(name).data.core || {}).rev, loc0 = devs.map((z) => localKills(z.mem)), z0 = waves(rowOf(name).data.zrec);
      let what = '', picked = false;
      srv.down = rnd() < 0.15;
      if (op < 30) { what = 'play'; playOn(dv); if (rnd() < 0.6) await dv.d.settle(); }
      else if (op < 48) { what = 'reload'; dv.d = boot(dv.mem); await dv.d.install(); }
      else if (op < 58) { what = 'save'; dv.d.M.save(); await dv.d.settle(); }
      else if (op < 64) { what = 'close'; dv.d.M.save(); await dv.d.A.push(true); await wait(); dv.d = boot(dv.mem); await dv.d.install(); }
      else if (op < 76) { if (dv.d.A.signedIn()) { what = 'signOut'; await dv.d.A.signOut(); } else { what = 'signIn'; await dv.d.A.signIn(name, 'secret1'); } await dv.d.settle(); }
      else if (op < 92) { if (dv.d.state() === 'choose') { const which = rnd() < 0.5 ? 'local' : 'cloud'; what = 'choose ' + which; picked = dv.d.C.choose(which) === true && which === 'local'; if (picked) dv.picked = true; await dv.d.settle(); } else { what = 'play'; playOn(dv); await dv.d.settle(); } }
      else if (op < 96) { what = 'rename'; dv.d.acct.rename('n' + step); await dv.d.settle(); }
      else { what = 'zombie run'; if (dv.d.A.signedIn() && dv.d.C.seen()) addRun(dv.mem, R(200 + step, '21')); await dv.d.settle(); }
      srv.down = false;
      const cloud1 = killsOf(dv.d, rowOf(name).data.core), rev1 = (rowOf(name).data.core || {}).rev, loc1 = devs.map((z) => localKills(z.mem));
      trace.push(step + ' dev' + devs.indexOf(dv) + ' ' + what + ' -> ' + dv.d.state());
      let bad = '';
      if (rev0 !== rev1 && dv.picked) dv.picked = false; // the write of a pick: the copy it replaced is in prev
      else if (rev0 !== rev1 && cloud0 != null && (cloud1 == null || !sup(cloud1, cloud0))) bad = 'the account copy lost matches without a pick';
      loc1.forEach((l, i) => { for (const id of Object.keys(loc0[i])) if (!(id in l) || !sup(l[id], loc0[i][id])) bad = 'a local rank account on device ' + i + ' lost matches'; });
      if (devs.some((z) => z.d.A.state.pushing)) bad = 'a write got stuck';
      const z1 = waves(rowOf(name).data.zrec); if (z0.some((x) => z1.indexOf(x) < 0)) bad = 'the account lost a zombie run';
      if (bad) { randomBad++; console.error('random seed ' + seed + ': ' + bad + '\n  ' + trace.slice(-8).join('\n  ')); break; }
    }
  }
  srv.down = false;
  eq(randomBad, 0, '24 random sequences: no local rank ever loses a match, the account copy only changes course on a pick, no zombie run leaves the account');

  // ---- nothing secret is written to the row -----------------------------------------------------------
  section = 'secrets';
  const all = JSON.stringify(srv.rows);
  ok(all.indexOf('secret1') < 0 && !/"(access|refresh|access_token|refresh_token|password)"/.test(all) && !/\bacc\d+\b|\bref\d+\b/.test(all), 'no password and no session token in the rows');
  eq(unhandled, 0, 'no promise was left without a handler');

  console.log('cloudsave: ' + passes + ' passed, ' + fails + ' failed');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
