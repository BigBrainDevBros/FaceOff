#!/usr/bin/env node
// Runs src/meta/account.js against a small in-memory stand-in for the two Supabase
// endpoints it uses (auth and the profiles table), without a network or a browser.
// usage: node tools/account-test.js
const path = require('path');
let fails = 0, passes = 0;
const ok = (c, m) => { if (c) passes++; else { fails++; console.error('FAIL ' + m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + ' (got ' + JSON.stringify(a) + ', want ' + JSON.stringify(b) + ')');

// ---- fake server -------------------------------------------------------------------
const srv = { users: {}, rows: {}, tokens: {}, n: 0, down: false, badDomains: [], log: [] };
function res(status, body) { return Promise.resolve({ ok: status >= 200 && status < 300, status, text: () => Promise.resolve(body == null ? '' : JSON.stringify(body)) }); }
function grant(u) { const a = 'acc' + (++srv.n), r = 'ref' + srv.n; srv.tokens[a] = u.id; srv.tokens[r] = u.id; return { access_token: a, refresh_token: r, expires_in: 3600, user: { id: u.id } }; }
function fakeFetch(url, opt) {
  const u = new URL(url), body = opt.body ? JSON.parse(opt.body) : null, h = opt.headers;
  srv.log.push(opt.method + ' ' + u.pathname + u.search);
  if (srv.down) return Promise.reject(new Error('network down'));
  if (!h.apikey) return res(401, { message: 'no api key' });
  if (JSON.stringify(body || {}).indexOf('"password"') >= 0 && !u.pathname.startsWith('/auth/v1/')) throw new Error('a password was sent outside the auth endpoint');
  if (u.pathname === '/auth/v1/signup') {
    if (srv.badDomains.some((d) => body.email.endsWith('@' + d))) return res(400, { error_code: 'email_address_invalid', msg: 'Email address is invalid' });
    if (body.password.length < 6) return res(422, { error_code: 'weak_password', msg: 'Password should be at least 6 characters' });
    if (srv.users[body.email]) return res(422, { error_code: 'user_already_exists', msg: 'User already registered' });
    const user = { id: 'uid' + (++srv.n), email: body.email, password: body.password, meta: body.data };
    srv.users[body.email] = user;
    srv.rows[user.id] = { id: user.id, username: body.data.username, is_dev: body.data.username.toLowerCase() === 'dev', data: {} }; // the database trigger
    return res(200, grant(user));
  }
  if (u.pathname === '/auth/v1/token' && u.searchParams.get('grant_type') === 'password') {
    const user = srv.users[body.email];
    if (!user || user.password !== body.password) return res(400, { error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
    return res(200, grant(user));
  }
  if (u.pathname === '/auth/v1/token' && u.searchParams.get('grant_type') === 'refresh_token') {
    const id = srv.tokens[body.refresh_token]; if (!id) return res(400, { error_code: 'refresh_token_not_found' });
    return res(200, grant({ id }));
  }
  if (u.pathname === '/auth/v1/logout') return res(204, null);
  if (u.pathname === '/rest/v1/profiles') {
    const uid = srv.tokens[(h.Authorization || '').replace('Bearer ', '')];
    if (!uid) return res(401, { message: 'JWT missing' });
    const want = (u.searchParams.get('id') || '').replace('eq.', '');
    const row = want === uid ? srv.rows[uid] : null; // row level security: only the own row
    if (opt.method === 'GET') return res(200, row ? [{ username: row.username, is_dev: row.is_dev, data: row.data }] : []);
    if (opt.method === 'PATCH') {
      if (Object.keys(body).some((k) => k !== 'data' && k !== 'updated_at')) return res(403, { message: 'permission denied for column' });
      if (row) row.data = body.data;
      return res(204, null);
    }
  }
  return res(404, { message: 'not found' });
}

// ---- fake browser ------------------------------------------------------------------
function boot(storage) {
  const mem = storage || {};
  const reg = [];
  const M = {
    T: (zh) => zh, fmt: (s) => s, esc: (s) => s, register: (m) => reg.push(m), sfx() {}, toast() {},
    data: { shells: 0, earned: 0, sign: { last: '', streak: 0, total: 0 }, paints: ['stock'], equip: {}, tut: {}, knives: [], knife: 'stock', career: { matches: 0 }, gfx: 'real' },
    save() { mem['faceoff.meta.v1'] = JSON.stringify(M.data); }
  };
  if (mem['faceoff.meta.v1']) M.data = JSON.parse(mem['faceoff.meta.v1']);
  globalThis._foM = M;
  globalThis.localStorage = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } };
  globalThis.fetch = fakeFetch;
  globalThis.setInterval = undefined; globalThis.addEventListener = undefined;
  delete require.cache[path.resolve(__dirname, '../src/meta/account.js')];
  require(path.resolve(__dirname, '../src/meta/account.js'));
  return { M, A: M.account, mem, install: () => reg.forEach((m) => m.install && m.install()) };
}
const tick = () => new Promise((r) => setTimeout(r, 5));

(async () => {
  let b = boot(), { M, A } = b;
  // names
  ok(A.nameError('a') !== '', 'one character is too short');
  ok(A.nameError('has space') !== '', 'spaces are refused');
  ok(A.nameError('a'.repeat(17)) !== '', '17 characters are too long');
  eq(A.nameError('DEV'), '', 'DEV is a valid name');
  eq(A.nameError('对枪玩家_01'), '', 'Chinese names are valid');
  eq(A.emailFor('DEV'), A.emailFor('dev'), 'names are compared without case');
  ok(A.emailFor('ab') !== A.emailFor('a_b') && A.emailFor('张三') !== A.emailFor('张四'), 'different names give different addresses');
  ok(/^[a-z0-9_-]+@[a-z0-9.-]+$/.test(A.emailFor('对枪玩家_01')), 'the made-up address is plain ASCII');
  ok(A.emailFor('汉'.repeat(12)).split('@')[0].length <= 64, 'twelve Chinese characters fit the address');

  // guest progress, then register: the new account starts with it
  M.data.shells = 120; M.data.paints.push('ember'); M.save();
  let r = await A.register('DEV', '12345'); ok(!r.ok, 'a 5-character password is refused before any request');
  eq(srv.log.length, 0, 'nothing was sent for the refused password');
  r = await A.register('DEV', 'sample-pass-1'); await tick();
  ok(r.ok, 'registering works: ' + r.msg);
  ok(A.signedIn() && A.name() === 'DEV', 'signed in as DEV after registering');
  ok(M.dev.on(), 'the account named DEV is the developer account');
  const uid = A.state.session.uid;
  eq(srv.rows[uid].data.shells, 120, 'the guest progress was uploaded to the new account');
  ok(JSON.stringify(b.mem).indexOf('sample-pass-1') < 0, 'the password is not kept in local storage');
  ok(JSON.stringify(srv.rows).indexOf('sample-pass-1') < 0, 'the password is not in the profiles table');
  r = await A.register('dev', 'another1'); ok(!r.ok && /已经被注册/.test(r.msg), 'the same name in another case is taken');

  // progress follows the account
  M.data.shells = 300; M.data.knives.push('butterfly'); M.save();
  ok(A.state.dirty, 'saving marks the progress as changed');
  await A.push(); eq(srv.rows[uid].data.shells, 300, 'push stores the progress');
  ok(srv.rows[uid].is_dev === true && Object.keys(srv.rows[uid]).sort().join() === 'data,id,is_dev,username', 'push writes the data column only');

  // the new version keeps its progress in the same column
  srv.rows[uid].data.next = { v: 1, games: 4 };
  A.state.next = srv.rows[uid].data.next; M.save(); await A.push(); eq(srv.rows[uid].data.next && srv.rows[uid].data.next.games, 4, 'a push keeps the progress of the new version');

  // sign out: the guest's own progress comes back
  await A.signOut(); await tick();
  ok(!A.signedIn() && !M.dev.on(), 'signed out');
  eq(M.data.shells, 120, 'the guest progress is back after signing out');

  // wrong password, then a second device
  r = await A.signIn('DEV', 'wrong-one'); ok(!r.ok && /不对/.test(r.msg), 'a wrong password is refused');
  b = boot(); ({ M, A } = b);
  M.data.shells = 7; M.save();
  r = await A.signIn('dev', 'sample-pass-1'); await tick();
  ok(r.ok, 'signing in on another device works');
  eq(M.data.shells, 300, 'the account progress replaces the local one');
  ok(M.data.knives.indexOf('butterfly') >= 0, 'knives come with the account');
  eq(M.data.gfx, 'real', 'device settings are left alone');
  await A.signOut(); eq(M.data.shells, 7, 'that device gets its guest progress back');

  // a second player cannot be a developer and cannot see the first row
  r = await A.register('小明', 'password1'); await tick();
  ok(r.ok && !M.dev.on(), 'an ordinary account is not a developer');
  eq(srv.rows[A.state.session.uid].username, '小明', 'the profile keeps the name as typed');

  // session survives a reload and is refreshed when it has run out
  const mem = b.mem; b = boot(mem); ({ M, A } = b);
  ok(A.signedIn(), 'still signed in after a reload');
  A.state.session.exp = Date.now() - 1000;
  b.install(); await tick(); await tick();
  ok(A.state.session.exp > Date.now(), 'an expired session is refreshed');
  ok(A.state.profile && A.state.profile.username === '小明', 'the profile is read again after a reload');

  // server down: clear message, still playable
  srv.down = true;
  r = await A.signIn('DEV', 'sample-pass-1'); ok(!r.ok && /连不上/.test(r.msg), 'a network failure gives a clear message');
  M.data.shells += 5; M.save(); ok((await A.push()) === false && A.state.dirty, 'a failed push is kept for later');
  srv.down = false; ok(await A.push(), 'and goes through when the server is back');

  // the auth server refuses the first address domain: the next one is used, and found again at sign-in
  await A.signOut();
  srv.badDomains = [A.config.domains[0]];
  r = await A.register('fallback', 'password1'); ok(r.ok, 'registration falls back to the second domain: ' + r.msg);
  await A.signOut(); srv.badDomains = [];
  r = await A.signIn('fallback', 'password1'); ok(r.ok, 'sign-in finds the account under the second domain');
  await A.signOut();

  // rank saves (cloudacct.js): which copy is kept, and the id
  {
    globalThis._foM = Object.assign({}, M, { css() {}, register() {}, T: (z) => z });
    delete require.cache[path.resolve(__dirname, '../src/meta/cloudacct.js')];
    require(path.resolve(__dirname, '../src/meta/cloudacct.js'));
    const C = globalThis._foM.cloud, mk = (m, g, at, rp) => ({ stats: { matches: m }, rank: { rp, games: g, base: { rp: 0 } }, history: [], curve: [], updatedAt: at });
    const old = mk(3, 3, 500, 50), far = mk(9, 9, 100, 200);
    ok(C.better(old, far) === far && C.better(far, old) === far, 'the copy with more matches is kept');
    ok(C.better(mk(3, 3, 1, 0), old) === old, 'then the newer one');
    ok(C.better(null, old) === old && C.better({ junk: 1 }, old) === old && C.better(null, null) === null, 'a missing or broken copy never wins');
    ok(C.idFor('u1') === C.idFor('u1') && C.idFor('u1') !== C.idFor('u2') && /^l:c[0-9a-f]{16}$/.test(C.idFor('u1')), 'one fixed id per online account');
    const big = mk(900, 900, 1, 900); let sum = 0;
    for (let i = 0; i < 900; i++) { big.history.push({ seq: i, d: 1, note: 'x'.repeat(60) }); sum++; }
    const small = C.pack(big), left = small.history.reduce((a, e) => a + e.d, 0);
    ok(JSON.stringify(small).length <= 28000 && small.rank.base.rp + left === sum && big.history.length === 900, 'a long history is shortened without changing the rank sum');
  }

  console.log('account: ' + passes + ' passed, ' + fails + ' failed');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
