// Accounts and progress against an in-memory stand-in for the few Supabase endpoints used. No network.
import test from 'node:test'; import assert from 'node:assert/strict';
import { createAccount, createProgress, emailFor, nameError, SESSION_KEY, CONFIG } from '../src/account/account.js';
import { sanitize, merge, rate, blank } from '../src/account/progress.js';

// jsonb does not keep key order
const jsonb = (o) => (Array.isArray(o) ? o.map(jsonb) : o && typeof o === 'object' ? Object.fromEntries(Object.keys(o).sort((a, b) => a.length - b.length || (a < b ? -1 : 1)).map((k) => [k, jsonb(o[k])])) : o);
const clone = (o) => JSON.parse(JSON.stringify(o));

function fakeServer() {
  const srv = { users: {}, rows: {}, wallets: {}, tokens: {}, refresh: {}, n: 0, down: false, badDomains: [], log: [], tickets: {}, beforePatch: null };
  const grant = (uid) => { const a = 'acc' + ++srv.n, r = 'ref' + srv.n; srv.tokens[a] = uid; srv.refresh[r] = uid; return { access_token: a, refresh_token: r, expires_in: 3600, user: { id: uid } }; };
  const res = (status, body) => ({ ok: status >= 200 && status < 300, status, text: async () => (body == null ? '' : JSON.stringify(body)) });
  const stamp = () => new Date(1700000000000 + ++srv.n).toISOString().replace('Z', '123+00:00');
  srv.fetch = async (url, opt) => {
    const u = new URL(url), body = opt.body ? JSON.parse(opt.body) : null, h = opt.headers;
    srv.log.push(opt.method + ' ' + u.pathname + u.search + (opt.keepalive ? ' keepalive' : ''));
    if (srv.down) throw new Error('network down');
    assert.equal(u.origin, CONFIG.url); assert.equal(h.apikey, CONFIG.key);
    if (JSON.stringify(body || {}).includes('"password"')) assert.ok(u.pathname.startsWith('/auth/v1/'), 'a password left the auth endpoint');
    const uid = srv.tokens[(h.Authorization || '').replace('Bearer ', '')];
    if (u.pathname === '/auth/v1/signup') {
      if (srv.badDomains.some((d) => body.email.endsWith('@' + d))) return res(400, { error_code: 'email_address_invalid' });
      if (srv.users[body.email]) return res(422, { error_code: 'user_already_exists', msg: 'User already registered' });
      const id = 'uid' + ++srv.n; srv.users[body.email] = { id, password: body.password };
      srv.rows[id] = { username: body.data.username, is_dev: false, data: {}, updated_at: stamp() };
      return res(200, grant(id));
    }
    if (u.pathname === '/auth/v1/token' && u.searchParams.get('grant_type') === 'password') {
      const user = srv.users[body.email];
      return user && user.password === body.password ? res(200, grant(user.id)) : res(400, { error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
    }
    if (u.pathname === '/auth/v1/token') {
      const id = srv.refresh[body.refresh_token]; if (!id) return res(400, { error_code: 'refresh_token_not_found' });
      delete srv.refresh[body.refresh_token]; return res(200, grant(id));
    }
    if (u.pathname === '/auth/v1/logout') return res(204);
    if (u.pathname === '/rest/v1/profiles') {
      if (!uid) return res(401, { message: 'JWT missing' });
      const row = (u.searchParams.get('id') || '') === 'eq.' + uid ? srv.rows[uid] : null; // row level security
      if (opt.method === 'GET') return res(200, row ? [clone(row)] : []);
      if (Object.keys(body).some((k) => k !== 'data' && k !== 'updated_at')) return res(403, { message: 'permission denied' });
      if (srv.beforePatch) { const f = srv.beforePatch; srv.beforePatch = null; f(row); }
      const want = u.searchParams.get('updated_at');
      if (!row || (want && want !== 'eq.' + row.updated_at)) return res(200, []);
      if (JSON.stringify(body.data).length >= 65536) return res(400, { code: '23514', message: 'profiles_data_size' });
      row.data = jsonb(body.data); row.updated_at = stamp();
      return res(200, [{ updated_at: row.updated_at }]);
    }
    const fn = u.pathname.replace('/rest/v1/rpc/', '');
    if (fn === 'fo_ticket_check') { const k = srv.tickets[body.p_ticket]; return res(200, k && k.nonce === body.p_nonce ? { ok: true, name: srv.rows[k.uid].username, dev: false, days: 3 } : { ok: false }); }
    if (!uid) return res(401, { message: 'JWT missing' });
    const state = () => ({ shells: srv.wallets[uid].shells, earned: srv.wallets[uid].shells, day_left: 3000 });
    if (fn === 'fo_wallet') { srv.wallets[uid] ||= { shells: 0 }; return res(200, { ok: true, wallet: state() }); }
    if (fn === 'fo_earn') {
      assert.equal(body.p_kind, 'match'); assert.equal(body.p_ref, null);
      if (!srv.wallets[uid]) return res(200, { ok: false, error: 'wallet' });
      const n = Math.min(40, body.p_amount); srv.wallets[uid].shells += n; return res(200, { ok: true, awarded: n, wallet: state() });
    }
    if (fn === 'fo_ticket') { const id = '00000000-0000-4000-8000-' + String(++srv.n).padStart(12, '0'); srv.tickets[id] = { uid, nonce: body.p_nonce }; return res(200, { ok: true, ticket: id, name: srv.rows[uid].username }); }
    return res(404, { code: 'PGRST202' });
  };
  return srv;
}

const memory = (init = {}) => { const m = { ...init }; return { m, getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: (k) => { delete m[k]; } }; };
let clock = 1800000000000;
function device(srv, storage = memory()) {
  const handlers = {}, win = { addEventListener: (k, f) => { (handlers[k] ||= []).push(f); } };
  const env = { fetch: srv.fetch, storage, now: () => clock, window: win, document: null };
  const account = createAccount(null, env), progress = createProgress(account, env);
  return { account, progress, storage, fire: (k) => (handlers[k] || []).forEach((f) => f({})) };
}
const settle = async (d) => { await new Promise((r) => setTimeout(r, 5)); await d.progress.flush(); await new Promise((r) => setTimeout(r, 5)); await d.progress.flush(); };
function match(d, { won = true, bot = false, score = [9, 4], invalid = false, kills = 9 } = {}) {
  const me = { id: 1, team: 0, stats: { kills, deaths: 4, headshots: 3, damage: 900 } }, other = { id: 2, team: 1, bot };
  const ctx = { me, meId: 1, sim: { players: new Map([[1, me], [2, other]]), map: { id: 'yard' } }, session: { mode: bot ? 'bots' : 'host', invalid } };
  d.progress.onEvent({ t: 'phase', phase: 'freeze', round: 1 }, ctx);
  d.progress.onEvent({ t: 'hurt', by: 1, id: 2, weapon: 'ak47', dmg: 100 }, ctx);
  d.progress.onEvent({ t: 'death', by: 1, id: 2, weapon: 'ak47', head: true }, ctx);
  return { ctx, result: d.progress.onMatchEnd(ctx, { t: 'matchend', winner: won ? 0 : 1, score }) };
}
const OLD = { shells: 500, paints: ['stock', 'sand'], acct: { rank: { rp: 1200, games: 30 }, history: [] }, career: { matches: 30 }, tut: { basic: 1 } };
const without = (data) => { const o = { ...data }; delete o.next; return o; };

test('names and addresses are those of the first game', () => {
  assert.equal(emailFor('DEV'), emailFor('dev'));
  assert.equal(emailFor('Ab_1'), 'p-ab_005f1@bigbraindevbros.github.io');
  assert.notEqual(emailFor('张三'), emailFor('张四'));
  assert.equal(nameError('对枪玩家_01'), null);
  assert.equal(nameError('a'), null);
  assert.equal(nameError('Big Brain Bro'), null);
  assert.equal(emailFor('Big  Brain'), emailFor('big brain'));
  const long = '对'.repeat(13), addr = emailFor(long);
  assert.ok(addr.startsWith('q-') && addr.split('@')[0].length <= 64);
  assert.equal(emailFor('对'.repeat(12)).split('@')[0].length, 62);
  for (const bad of ['', '_bad name!', 'a'.repeat(25), 'a..b', '-a']) assert.ok(nameError(bad).zh && nameError(bad).en);
});

test('register, sign in, wrong password, second address domain, sign out', async () => {
  const srv = fakeServer(), A = device(srv);
  assert.equal(A.account.signedIn(), false);
  let r = await A.account.register('', '123456'); assert.equal(r.ok, false); assert.equal(srv.log.length, 0);
  r = await A.account.register('Neo', '12345'); assert.equal(r.ok, false); assert.equal(srv.log.length, 0);
  const seen = []; A.account.on((s, e) => seen.push(e.type));
  r = await A.account.register('Neo', 'secret1'); assert.equal(r.ok, true, r.msg.en);
  assert.ok(A.account.signedIn()); assert.equal(A.account.name(), 'Neo'); assert.ok(seen.includes('signin'));
  assert.ok(!JSON.stringify(A.storage.m).includes('secret1'), 'the password is stored nowhere');
  const s = JSON.parse(A.storage.m[SESSION_KEY]); assert.deepEqual(Object.keys(s).sort(), ['access', 'dom', 'exp', 'name', 'refresh', 'uid']);
  r = await A.account.register('neo', 'another1'); assert.equal(r.msg.en, 'That user name is already taken');
  await A.account.signOut(); assert.equal(A.account.signedIn(), false); assert.ok(!(SESSION_KEY in A.storage.m));
  r = await A.account.signIn('NEO', 'wrong!!'); assert.equal(r.ok, false); assert.equal(r.net, false);
  r = await A.account.signIn('NEO', 'secret1'); assert.equal(r.ok, true); assert.equal(A.account.name(), 'Neo');
  srv.badDomains = [CONFIG.domains[0]];
  const B = device(srv); assert.equal((await B.account.register('Trin', 'secret1')).ok, true);
  await B.account.signOut(); assert.equal((await B.account.signIn('trin', 'secret1')).ok, true);
});

test('a session left by the first game is used here, and refreshed when it runs out', async () => {
  const srv = fakeServer(), A = device(srv);
  await A.account.register('Old', 'secret1'); await settle(A);
  const shared = memory({ [SESSION_KEY]: A.storage.m[SESSION_KEY] });
  const B = device(srv, shared);
  assert.ok(B.account.signedIn()); assert.equal(B.account.name(), 'Old');
  await B.account.ready; await settle(B);
  const before = JSON.parse(shared.m[SESSION_KEY]).refresh;
  clock += 3600e3;
  const tokens = await Promise.all([B.account.token(), B.account.token()]);
  assert.equal(tokens[0], tokens[1]);
  assert.notEqual(JSON.parse(shared.m[SESSION_KEY]).refresh, before);
  // unreachable: stays signed in
  clock += 3600e3; srv.down = true;
  assert.equal(await B.account.token(), null); assert.ok(B.account.signedIn()); assert.equal(B.account.reachable, false);
  // revoked: signed out
  srv.down = false; srv.refresh = {};
  assert.equal(await B.account.token(), null); assert.equal(B.account.signedIn(), false);
});

test('progress goes under `next` only; the keys of the first game stay as they are', async () => {
  const srv = fakeServer(), A = device(srv);
  await A.account.register('Keep', 'secret1'); await settle(A);
  const uid = A.account.uid(); srv.rows[uid].data = clone(OLD);
  match(A, { bot: false }); await settle(A);
  const data = srv.rows[uid].data;
  assert.deepEqual(without(data), jsonb(OLD));
  assert.equal(data.next.games, 1); assert.equal(data.next.wins, 1); assert.equal(data.next.byWeapon.ak47.hs, 1); assert.equal(data.next.history.length, 1);
  assert.ok(data.next.rating.r > 1000);
  // the first game writes in between the read and the write: nothing of it is lost
  srv.beforePatch = (row) => { row.data = { ...row.data, shells: 999 }; row.updated_at = new Date(clock + 5).toISOString(); };
  match(A, { won: false }); await settle(A);
  assert.equal(srv.rows[uid].data.shells, 999); assert.equal(srv.rows[uid].data.next.games, 2);
  assert.ok(srv.log.filter((l) => l.startsWith('PATCH')).every((l) => l.includes('updated_at=eq.')), 'every write is conditional');
  // nothing left to send: another sync writes nothing
  const n = srv.log.filter((l) => l.startsWith('PATCH')).length; await settle(A);
  assert.equal(srv.log.filter((l) => l.startsWith('PATCH')).length, n);
});

test('the first game overwrites the whole column: the copy in this browser puts `next` back', async () => {
  const srv = fakeServer(), A = device(srv);
  await A.account.register('Wipe', 'secret1'); await settle(A);
  const uid = A.account.uid(); match(A); await settle(A);
  srv.rows[uid].data = clone(OLD); srv.rows[uid].updated_at = 'changed';
  await settle(A);
  assert.equal(srv.rows[uid].data.next.games, 1); assert.deepEqual(without(srv.rows[uid].data), jsonb(OLD));
});

test('second device, and the copy with more games wins', async () => {
  const srv = fakeServer(), A = device(srv), B = device(srv);
  await A.account.register('Two', 'secret1'); await settle(A);
  match(A); match2(A); await settle(A);
  await B.account.signIn('Two', 'secret1'); await settle(B);
  assert.equal(B.progress.get().games, 2); assert.equal(B.progress.get().wins, 2);
  B.progress.setTut('aim'); await settle(B);
  // both play offline, B more
  srv.down = true; match(A, { won: false }); match(B); match2(B); await settle(A); await settle(B);
  srv.down = false; await settle(B); await settle(A);
  assert.equal(A.progress.get().games, 4); assert.equal(A.progress.get().wins, 4); assert.equal(A.progress.get().tut.aim, 1);
  assert.equal(srv.rows[A.account.uid()].data.next.games, 4);
});
function match2(d) { return match(d, { score: [9, 7] }); }

test('offline: queued, kept across a reload, sent later, shells paid once', async () => {
  const srv = fakeServer(), A = device(srv);
  await A.account.register('Off', 'secret1'); await settle(A);
  const uid = A.account.uid(); srv.down = true;
  match(A); await settle(A);
  assert.equal(A.progress.get().games, 1); assert.equal(A.progress.get().synced, false); assert.equal(srv.rows[uid].data.next, undefined);
  const reloaded = device(srv, A.storage);
  assert.equal(reloaded.progress.get().games, 1);
  srv.down = false; await settle(reloaded);
  assert.equal(srv.rows[uid].data.next.games, 1); assert.equal(srv.wallets[uid].shells, 40);
  await settle(reloaded); assert.equal(srv.wallets[uid].shells, 40);
  assert.equal(reloaded.progress.wallet().shells, 40);
  match(reloaded, { won: false }); await settle(reloaded); assert.equal(srv.wallets[uid].shells, 55);
  // a reward older than 15 minutes is dropped, as in the first game
  srv.down = true; match(reloaded); await settle(reloaded); clock += 16 * 60e3; srv.down = false; await settle(reloaded);
  assert.equal(srv.wallets[uid].shells, 55);
});

test('page hide sends one conditional keepalive write, and never over a newer row', async () => {
  const srv = fakeServer(), A = device(srv);
  await A.account.register('Hide', 'secret1'); await settle(A);
  const uid = A.account.uid(); match(A); await settle(A);
  srv.down = true; A.progress.setTut('move'); await settle(A); srv.down = false;
  srv.log.length = 0; A.fire('pagehide'); await new Promise((r) => setTimeout(r, 5));
  assert.equal(srv.log.length, 1); assert.match(srv.log[0], /^PATCH .*updated_at=eq\..* keepalive$/);
  assert.equal(srv.rows[uid].data.next.tut.move, 1);
  srv.down = true; A.progress.setTut('buy'); await settle(A); srv.down = false;
  srv.rows[uid].data = { shells: 7 }; srv.rows[uid].updated_at = 'elsewhere';
  A.fire('pagehide'); await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(srv.rows[uid].data, { shells: 7 });
});

test('bots do not move the rating, invalid matches do not count, one match counts once', async () => {
  const srv = fakeServer(), A = device(srv);
  const bot = match(A, { bot: true });
  assert.equal(A.progress.get().games, 1); assert.equal(A.progress.get().rating.r, 1000); assert.equal(A.progress.get().rating.n, 0);
  assert.equal(A.progress.onMatchEnd(bot.ctx, { t: 'matchend', winner: 0, score: [9, 0] }), null);
  assert.equal(match(A, { invalid: true }).result.counted, false); assert.equal(A.progress.get().games, 1);
  assert.equal(srv.log.length, 0, 'a guest sends nothing');
  for (let i = 0; i < 5; i++) match(A);
  assert.equal(A.progress.get().provisional, false); assert.ok(A.progress.get().rating.r > 1200);
  // a new account starts with what the guest played
  await A.account.register('Guest', 'secret1'); await settle(A);
  assert.equal(srv.rows[A.account.uid()].data.next.games, 6);
  await A.account.signOut(); assert.equal(A.progress.get().games, 0);
  // an existing account does not get guest games
  const B = device(srv); match(B, { bot: true }); await B.account.signIn('Guest', 'secret1'); await settle(B);
  assert.equal(B.progress.get().games, 6);
});

test('broken data does no harm', async () => {
  const srv = fakeServer(), A = device(srv, memory({ [SESSION_KEY]: '{oops', 'faceoff.next.progress.guest': '[1,' }));
  assert.equal(A.account.signedIn(), false); assert.equal(A.progress.get().games, 0);
  await A.account.register('Bad', 'secret1'); await settle(A);
  const uid = A.account.uid();
  for (const junk of ['text', [1, 2], 5]) { // not ours to repair: left alone
    srv.rows[uid].data = junk; match(A); await settle(A); assert.deepEqual(srv.rows[uid].data, junk);
  }
  srv.rows[uid].data = { career: 1, next: { games: 'lots', rating: null, history: 'no', byWeapon: { '<x>': 1 } } };
  await settle(A);
  assert.equal(srv.rows[uid].data.career, 1); assert.equal(srv.rows[uid].data.next.games, 3);
  // written by a newer version of the game: read, not overwritten
  srv.rows[uid].data = { next: { v: 2, games: 1, extra: true } }; match(A); await settle(A);
  assert.deepEqual(srv.rows[uid].data.next, { v: 2, games: 1, extra: true });
  assert.equal(sanitize(null), null); assert.deepEqual(merge(null, blank()), blank());
});

test('stays well under the row limit', async () => {
  const srv = fakeServer(), A = device(srv);
  await A.account.register('Big', 'secret1'); await settle(A);
  A.progress.saveSettings({ junk: 'x'.repeat(2900) });
  for (let i = 0; i < 60; i++) match(A, { bot: i % 2 === 0 });
  await settle(A);
  const next = srv.rows[A.account.uid()].data.next;
  assert.equal(next.history.length, 20); assert.ok(Buffer.byteLength(JSON.stringify(next)) < 8192);
});

test('rating: winning against equals raises it, certainty grows', () => {
  const a = rate({ r: 1000, rd: 350, n: 0 }, { r: 1000, rd: 200 }, 1), b = rate({ r: 1000, rd: 350, n: 0 }, { r: 1000, rd: 200 }, 0);
  assert.ok(a.r > 1100 && b.r < 900 && a.rd < 350 && a.n === 1);
});

test('tickets for online matches', async () => {
  const srv = fakeServer(), A = device(srv), B = device(srv);
  await A.account.register('Me', 'secret1');
  const tk = await A.account.ticket('nonce-from-other'); assert.equal(tk.ok, true);
  const who = await B.account.checkTicket(tk.ticket, 'nonce-from-other'); assert.equal(who.ok, true); assert.equal(who.name, 'Me');
  assert.equal((await B.account.checkTicket(tk.ticket, 'another-nonce')).ok, false);
  assert.equal((await B.account.checkTicket('junk', 'x')).ok, false);
  assert.equal((await B.account.ticket()).ok, false);
});
