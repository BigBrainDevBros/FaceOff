#!/usr/bin/env node
// Runs src/meta/account.js against a small in-memory stand-in for the two Supabase
// endpoints it uses (auth and the profiles table), without a network or a browser.
// usage: node tools/account-test.js
const path = require('path');
let fails = 0, passes = 0;
const ok = (c, m) => { if (c) passes++; else { fails++; console.error('FAIL ' + m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + ' (got ' + JSON.stringify(a) + ', want ' + JSON.stringify(b) + ')');

// ---- fake server -------------------------------------------------------------------
const srv = { users: {}, rows: {}, tokens: {}, n: 0, down: false, badDomains: [], renamed: 0, log: [] };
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
    srv.rows[user.id] = { id: user.id, username: body.data.username, is_dev: body.data.username.toLowerCase() === 'dev', data: {}, updated_at: '2026-01-01T00:00:00+00:00' }; // the database trigger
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
    if (opt.method === 'GET') return res(200, row ? [{ username: row.username, is_dev: row.is_dev, data: JSON.parse(JSON.stringify(row.data)), updated_at: row.updated_at }] : []);
    if (opt.method === 'PATCH') {
      if (Object.keys(body).some((k) => k !== 'data' && k !== 'updated_at')) return res(403, { message: 'permission denied for column' });
      const stamp = u.searchParams.get('updated_at');
      if (!stamp) throw new Error('a save was sent without saying which copy it replaces');
      if (!row || stamp !== 'eq.' + row.updated_at) return res(200, []); // another device was faster
      row.data = body.data; row.updated_at = body.updated_at.replace('Z', '+00:00');
      return res(200, [{ updated_at: row.updated_at }]);
    }
  }
  if (u.pathname === '/rest/v1/rpc/bb_rename') { // supabase/bb-rename.sql in the bbarcade repository
    const uid = srv.tokens[(h.Authorization || '').replace('Bearer ', '')], name = body.p_name, row = srv.rows[uid];
    if (!uid) return res(200, { ok: false, code: 'auth' });
    if (/傻/.test(name)) return res(200, { ok: false, code: 'name' });
    const mail = Object.keys(srv.users).filter((k) => srv.users[k].id === uid)[0], to = globalThis._foM.account.emailFor(name);
    if (srv.users[to] && to !== mail) return res(200, { ok: false, code: 'taken' });
    if (srv.renamed >= 3) return res(200, { ok: false, code: 'often', next: '2027-01-20T00:00:00Z' });
    const user = srv.users[mail], old = row.username; delete srv.users[mail]; srv.users[to] = user; user.email = to; row.username = name; srv.renamed++;
    return res(200, { ok: true, name, old });
  }
  return res(404, { message: 'not found' });
}

// ---- fake browser ------------------------------------------------------------------
function boot(storage, tFn) {
  const mem = storage || {};
  const reg = [];
  const M = {
    T: tFn || ((zh) => zh), fmt: (s) => s, esc: (s) => s, register: (m) => reg.push(m), sfx() {}, toast() {},
    data: { shells: 0, earned: 0, sign: { last: '', streak: 0, total: 0 }, paints: ['stock'], equip: {}, tut: {}, knives: [], knife: 'stock', career: { matches: 0 }, gfx: 'real' },
    save() { mem['faceoff.meta.v1'] = JSON.stringify(M.data); }
  };
  if (mem['faceoff.meta.v1']) M.data = JSON.parse(mem['faceoff.meta.v1']);
  globalThis._foM = M;
  globalThis.localStorage = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } };
  globalThis.fetch = fakeFetch;
  globalThis.setInterval = undefined; globalThis.addEventListener = undefined;
  for (const f of ['cloudsave', 'account']) { const file = path.resolve(__dirname, '../src/meta/' + f + '.js'); delete require.cache[file]; require(file); }
  return { M, A: M.account, mem, install: () => reg.forEach((m) => m.install && m.install()) };
}
const tick = () => new Promise((r) => setTimeout(r, 5));

(async () => {
  let b = boot(), { M, A } = b;
  // names
  ok(A.nameError('  ') !== '', 'an empty name is refused');
  for (const n of ['a', '猫', 'has space', 'a.b-c', '小明·二号']) eq(A.nameError(n), '', 'a valid name: ' + n);
  for (const n of ['.a', 'a-', 'a--b', 'a@b', 'a/b', '<b>']) ok(A.nameError(n) !== '', 'refused: ' + n);
  ok(A.nameError('a'.repeat(25)) !== '', '25 characters are too long');
  eq(A.nameError('a'.repeat(24)), '', '24 characters are allowed');
  eq(A.nameError('DEV'), '', 'DEV is a valid name');
  eq(A.nameError('对枪玩家_01'), '', 'Chinese names are valid');
  eq(A.emailFor('DEV'), A.emailFor('dev'), 'names are compared without case');
  ok(A.emailFor('ab') !== A.emailFor('a_b') && A.emailFor('张三') !== A.emailFor('张四'), 'different names give different addresses');
  ok(/^[a-z0-9_-]+@[a-z0-9.-]+$/.test(A.emailFor('对枪玩家_01')), 'the made-up address is plain ASCII');
  eq(A.emailFor('汉'.repeat(12)).split('@')[0], 'p-' + '_6c49'.repeat(12), 'twelve Chinese characters keep the address they always had');
  eq(A.emailFor('汉'.repeat(24)).split('@')[0], 'q-' + require('crypto').createHash('sha256').update('汉'.repeat(24)).digest('hex').slice(0, 40), 'a longer Chinese name gets a digest');
  ok(A.emailFor('汉'.repeat(23) + 'A') === A.emailFor('汉'.repeat(23) + 'a') && A.emailFor('汉'.repeat(23)) !== A.emailFor('汉'.repeat(24)), 'also without case, and different for different names');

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
  ok(srv.rows[uid].is_dev === true && Object.keys(srv.rows[uid]).sort().join() === 'data,id,is_dev,updated_at,username', 'push writes the data column and its time only');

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

  // renaming: progress, password and session stay; the old name no longer signs in
  r = await A.signIn('小明', 'password1'); await tick();
  M.data.shells = 77; M.save(); await A.push();
  const ming = A.state.session.uid;
  r = await A.rename('-x-'); ok(!r.ok, 'a name that breaks the rule is refused here');
  r = await A.rename('傻瓜'); ok(!r.ok && /不能用/.test(r.msg), 'a bad word is refused by the server');
  r = await A.rename('dev'); ok(!r.ok && /有人用/.test(r.msg), 'a name in use is refused');
  srv.down = true; r = await A.rename('大明'); ok(!r.ok && /连不上/.test(r.msg) && A.name() === '小明', 'no connection: the name stays'); srv.down = false;
  M.ctx = { game: { inMatch: true } }; r = await A.rename('大明'); ok(!r.ok && srv.rows[ming].username === '小明', 'not in the middle of a match'); M.ctx = null;
  r = await A.rename('一个很长很长很长很长很长很长的中文名字_2026'); await tick();
  ok(r.ok && A.name() === '一个很长很长很长很长很长很长的中文名字_2026' && A.state.session.uid === ming && A.state.session.exp > Date.now(), 'renamed, still signed in: ' + r.msg);
  ok(await A.push(), 'saving goes on under the new name'); eq(srv.rows[ming].data.shells, 77, 'the progress is still there');
  await A.signOut();
  r = await A.signIn('小明', 'password1'); ok(!r.ok, 'the old name no longer signs in');
  r = await A.signIn('一个很长很长很长很长很长很长的中文名字_2026', 'password1'); await tick(); ok(r.ok && M.data.shells === 77, 'the new name does, with the progress');
  r = await A.rename('大明'); r = await A.rename('小明'); ok(r.ok, 'and back'); r = await A.rename('中明'); ok(!r.ok && /2027-01-20/.test(r.msg), 'the fourth time says when it is possible again');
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

  // ---- BBArcade (BB.auth) SSO ------------------------------------------------------
  {
    srv.log.length = 0;
    srv.renamed = 0;
    function makeBBAuth(initialName, initialPass) {
      const subs = [];
      let cur = null;
      const emit = () => subs.slice().forEach((fn) => fn());
      const setSession = (u, name) => {
        if (!u) { cur = null; bb.status = 'out'; bb.user = null; bb.name = ''; return; }
        const g = grant(u);
        cur = { access_token: g.access_token, refresh_token: g.refresh_token, expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: u.id, user_metadata: { username: name } } };
        bb.status = 'in'; bb.user = { id: u.id }; bb.name = name;
      };
      const mailOf = (n) => globalThis._foM ? globalThis._foM.account.emailFor(n) : '';
      const bb = {
        status: 'out', user: null, name: '', ready: Promise.resolve(),
        getSessionCalls: 0, signInCalls: 0, signUpCalls: 0, renameCalls: 0, signOutCalls: 0,
        client: { auth: { getSession: async () => { bb.getSessionCalls++; return { data: { session: cur }, error: null }; } } },
        on(fn) { subs.push(fn); return () => { const i = subs.indexOf(fn); if (i >= 0) subs.splice(i, 1); }; },
        async signIn(name, pass) {
          bb.signInCalls++;
          const u = srv.users[mailOf(name)];
          if (!u || u.password !== String(pass)) return { ok: false, error: '用户名或密码不对', code: 'invalid_credentials' };
          setSession(u, srv.rows[u.id].username); emit(); return { ok: true };
        },
        async signUp(name, pass) {
          bb.signUpCalls++;
          const email = mailOf(name);
          if (srv.users[email]) return { ok: false, error: '这个用户名已经被注册了', code: 'user_already_exists' };
          const u = { id: 'uid' + (++srv.n), email, password: String(pass), meta: { username: name } };
          srv.users[email] = u;
          srv.rows[u.id] = { id: u.id, username: name, is_dev: false, data: {}, updated_at: '2026-01-01T00:00:00+00:00' };
          setSession(u, name); emit(); return { ok: true };
        },
        async rename(name) {
          bb.renameCalls++;
          if (!cur) return { ok: false, error: 'auth', code: 'auth' };
          const uid0 = cur.user.id, row = srv.rows[uid0], old = row.username;
          const oldMail = Object.keys(srv.users).find((k) => srv.users[k].id === uid0);
          const to = mailOf(name);
          if (srv.users[to] && to !== oldMail) return { ok: false, error: 'taken', code: 'taken' };
          const u = srv.users[oldMail]; delete srv.users[oldMail]; srv.users[to] = u; u.email = to; row.username = name;
          cur.user.user_metadata.username = name; bb.name = name; emit();
          return { ok: true, name, old };
        },
        async signOut() {
          bb.signOutCalls++;
          setSession(null); emit();
        },
        _switchExternal(email, name) { setSession(srv.users[email], name); emit(); }
      };
      if (initialName) {
        const u = Object.values(srv.users).find((x) => srv.rows[x.id].username.toLowerCase() === initialName.toLowerCase() && x.password === initialPass);
        if (u) setSession(u, srv.rows[u.id].username);
      }
      return bb;
    }

    const bb = makeBBAuth('DEV', 'sample-pass-1');
    const devUid = bb.user.id;
    globalThis.BB = { auth: bb };
    b = boot(); ({ M, A } = b);
    M.data.shells = 15; M.save();
    ok(A.signedIn() && A.uid() === devUid, 'BB.auth SSO: signed in immediately on boot');
    eq(b.mem['faceoff.auth.v1'], undefined, 'BB.auth SSO: never writes faceoff.auth.v1');
    b.install(); await tick(); await tick(); await tick();
    ok(bb.getSessionCalls > 0, 'BB.auth SSO: delegates token() to BB.auth.client.auth.getSession()');
    eq(M.data.shells, 300, 'BB.auth SSO: loads account progress from server');
    M.data.shells = 325; M.save();
    ok(await A.push(), 'BB.auth SSO: pushes progress through BB.auth token');
    eq(srv.rows[devUid].data.shells, 325, 'BB.auth SSO: server received updated progress');
    ok(!srv.log.some((l) => l.includes('grant_type=refresh_token')), 'BB.auth SSO: never calls refresh_token directly');
    eq(b.mem['faceoff.auth.v1'], undefined, 'BB.auth SSO: faceoff.auth.v1 remains absent after push');

    // Sign out from FaceOff flushes dirty progress and signs BB.auth out
    M.data.shells = 333; M.save();
    await A.signOut(); await tick();
    eq(bb.status, 'out', 'BB.auth SSO: signOut signs BB.auth out');
    ok(bb.signOutCalls === 1 && !A.signedIn(), 'BB.auth SSO: FaceOff signed out cleanly');
    eq(srv.rows[devUid].data.shells, 333, 'BB.auth SSO: unsent progress flushed before signOut');

    // Guest progress made while signed out is kept across delegated signIn and restored on signOut
    M.data.shells = 15; M.save();
    r = await A.signIn('DEV', 'sample-pass-1'); await tick(); await tick();
    ok(r.ok && bb.signInCalls === 1 && A.signedIn(), 'BB.auth SSO: signIn delegates to BB.auth.signIn');
    eq(b.mem['faceoff.auth.v1'], undefined, 'BB.auth SSO: faceoff.auth.v1 remains absent after signIn');
    eq(M.data.shells, 333, 'BB.auth SSO: progress restored after delegated signIn');

    // Rename through FaceOff delegates to BB.auth.rename
    r = await A.rename('DEV_HUB'); await tick();
    ok(r.ok && bb.renameCalls === 1 && A.name() === 'DEV_HUB' && bb.name === 'DEV_HUB', 'BB.auth SSO: rename delegates to BB.auth.rename');
    r = await A.rename('DEV'); await tick();
    ok(r.ok && A.name() === 'DEV' && bb.name === 'DEV', 'BB.auth SSO: rename back to DEV succeeds');

    // External hub account switch (Account A -> Account B)
    const mingMail = Object.keys(srv.users).find((k) => srv.rows[srv.users[k].id].username === '小明');
    const mingUid = srv.users[mingMail].id;
    bb._switchExternal(mingMail, '小明'); await tick(); await tick(); await tick();
    ok(A.signedIn() && A.uid() === mingUid && A.name() === '小明', 'BB.auth SSO: external account switch updates FaceOff session');
    eq(M.data.shells, 77, 'BB.auth SSO: external account switch loads new account progress');

    // External hub sign-out preserves unsent progress in cloudsave.left(uid) and restores guest progress
    M.data.shells = 88; M.save();
    await bb.signOut(); await tick();
    ok(!A.signedIn(), 'BB.auth SSO: external sign-out signs FaceOff out');
    eq(M.data.shells, 15, 'BB.auth SSO: guest progress restored on external sign-out');
    const left = b.M.cloudsave.left(mingUid);
    ok(!!left && left.mine && left.mine.shells === 88, 'BB.auth SSO: external sign-out preserves unsent progress in cloudsave.left');

    // 1. First-ever SSO visit already signed into BB.auth backs up guest progress and sets faceoff.bb.uid
    {
      const bbFirst = makeBBAuth('DEV', 'sample-pass-1');
      globalThis.BB = { auth: bbFirst };
      const b1 = boot();
      b1.M.data.shells = 21; b1.M.save();
      b1.install(); await tick(); await tick(); await tick();
      eq(b1.mem['faceoff.bb.uid'], devUid, 'BB.auth SSO: first-ever visit persists faceoff.bb.uid');
      eq(b1.M.data.shells, 333, 'BB.auth SSO: first-ever visit loads server profile');
      ok(!!b1.mem['faceoff.meta.guest'] && JSON.parse(b1.mem['faceoff.meta.guest']).shells === 21, 'BB.auth SSO: first-ever visit backs up guest progress');
      await b1.M.account.signOut(); await tick();
      eq(b1.M.data.shells, 21, 'BB.auth SSO: first-ever visit restores guest progress on signOut');
      eq(b1.mem['faceoff.bb.uid'], undefined, 'BB.auth SSO: signOut clears faceoff.bb.uid');
    }

    // 2. Cross-account switch on hub while FaceOff is closed isolates A from B and stashes A's unsent edits
    {
      const bbA = makeBBAuth('DEV', 'sample-pass-1');
      globalThis.BB = { auth: bbA };
      const bA = boot();
      bA.M.data.shells = 12; bA.M.save();
      bA.install(); await tick(); await tick(); await tick();
      bA.M.data.shells = 444; bA.M.save(); // unsent edit for DEV before closing tab
      const savedMem = JSON.parse(JSON.stringify(bA.mem));
      eq(savedMem['faceoff.bb.uid'], devUid, 'BB.auth SSO: closed-tab storage records DEV uid');

      const bbB = makeBBAuth('小明', 'password1');
      globalThis.BB = { auth: bbB };
      const bB = boot(savedMem);
      bB.install(); await tick(); await tick(); await tick();
      eq(bB.M.account.uid(), mingUid, 'BB.auth SSO: reopen after hub switch enters B');
      eq(bB.mem['faceoff.bb.uid'], mingUid, 'BB.auth SSO: faceoff.bb.uid updated to B');
      eq(bB.M.data.shells, 77, 'BB.auth SSO: A progress does not leak into B M.data');
      eq(srv.rows[mingUid].data.shells, 77, 'BB.auth SSO: A progress does not leak into B server row');
      const leftA = bB.M.cloudsave.left(devUid);
      ok(!!leftA && leftA.mine && leftA.mine.shells === 444, 'BB.auth SSO: A unsent edits stashed in cloudsave.left on closed-tab switch');
    }

    // 3. Hub sign-out while FaceOff is closed (both status=out at install and status=wait -> out via ready)
    {
      const bbOut = makeBBAuth('DEV', 'sample-pass-1');
      globalThis.BB = { auth: bbOut };
      const bOut = boot();
      bOut.M.data.shells = 19; bOut.M.save();
      bOut.install(); await tick(); await tick(); await tick();
      bOut.M.data.shells = 555; bOut.M.save();
      const closedMemOut = JSON.parse(JSON.stringify(bOut.mem));

      const bbSignedOut = makeBBAuth();
      globalThis.BB = { auth: bbSignedOut };
      const bReopenOut = boot(JSON.parse(JSON.stringify(closedMemOut)));
      bReopenOut.install(); await tick();
      ok(!bReopenOut.M.account.signedIn(), 'BB.auth SSO: closed-tab sign-out stays signed out');
      eq(bReopenOut.mem['faceoff.bb.uid'], undefined, 'BB.auth SSO: closed-tab sign-out clears faceoff.bb.uid');
      eq(bReopenOut.M.data.shells, 19, 'BB.auth SSO: closed-tab sign-out restores guest progress');
      const leftOut = bReopenOut.M.cloudsave.left(devUid);
      ok(!!leftOut && leftOut.mine && leftOut.mine.shells === 555, 'BB.auth SSO: closed-tab sign-out stashes unsent edits');

      // Wait -> out via bb.ready
      let resolveReady;
      const bbWait = makeBBAuth();
      bbWait.status = 'wait';
      bbWait.ready = new Promise((res) => { resolveReady = res; });
      globalThis.BB = { auth: bbWait };
      const bReopenWait = boot(JSON.parse(JSON.stringify(closedMemOut)));
      bReopenWait.install();
      eq(bReopenWait.mem['faceoff.bb.uid'], devUid, 'BB.auth SSO: wait status keeps faceoff.bb.uid until ready resolves');
      bbWait.status = 'out';
      resolveReady();
      await tick(); await tick();
      eq(bReopenWait.mem['faceoff.bb.uid'], undefined, 'BB.auth SSO: wait -> out clears faceoff.bb.uid');
      eq(bReopenWait.M.data.shells, 19, 'BB.auth SSO: wait -> out restores guest progress');
      ok(!!bReopenWait.M.cloudsave.left(devUid), 'BB.auth SSO: wait -> out stashes unsent edits');
    }

    // 4. pagehide keepalive fast path uses cached token without calling getSession()
    {
      const bbFast = makeBBAuth('DEV', 'sample-pass-1');
      globalThis.BB = { auth: bbFast };
      const bFast = boot();
      bFast.install(); await tick(); await tick(); await tick();
      const callsBefore = bbFast.getSessionCalls;
      bFast.M.account.state.session.access = Object.keys(srv.tokens).find((k) => k.startsWith('acc') && srv.tokens[k] === devUid);
      bFast.M.account.state.session.exp = Date.now() + 600000;
      bFast.M.data.shells = 345; bFast.M.save();
      let sawKeepalive = false;
      const origFetch = globalThis.fetch;
      globalThis.fetch = (url, opt) => { if (opt && opt.keepalive) sawKeepalive = true; return origFetch(url, opt); };
      ok(await bFast.M.account.push(true), 'BB.auth SSO: keepalive push succeeds');
      globalThis.fetch = origFetch;
      ok(sawKeepalive, 'BB.auth SSO: keepalive push sets fetch keepalive: true');
      eq(bbFast.getSessionCalls, callsBefore, 'BB.auth SSO: keepalive push skips getSession() when cached token is valid');
      eq(srv.rows[devUid].data.shells, 345, 'BB.auth SSO: keepalive push updates server row');
    }

    // 5. Synchronous throw in bb.signIn / bb.rename does not wedge bbLocalOp
    {
      const bbThrow = makeBBAuth('DEV', 'sample-pass-1');
      globalThis.BB = { auth: bbThrow };
      const bThrow = boot();
      bThrow.install(); await tick(); await tick(); await tick();
      bbThrow.rename = () => { throw new Error('boom rename'); };
      r = await bThrow.M.account.rename('DEV_TWO');
      ok(!r.ok && /连不上/.test(r.msg), 'BB.auth SSO: sync throw in bb.rename returns clean error');
      bbThrow.signIn = () => { throw new Error('boom signIn'); };
      r = await bThrow.M.account.signIn('DEV', 'sample-pass-1');
      ok(!r.ok && /连不上/.test(r.msg), 'BB.auth SSO: sync throw in bb.signIn returns clean error');
      bbThrow._switchExternal(mingMail, '小明'); await tick(); await tick(); await tick();
      eq(bThrow.M.account.uid(), mingUid, 'BB.auth SSO: bbLocalOp is not wedged after sync throws');
    }

    // 6. Bilingual bbMsg in English mode + open() returns dialog handle
    {
      const bbErr = makeBBAuth();
      globalThis.BB = { auth: bbErr };
      const bEn = boot(undefined, (_zh, en) => en);
      bEn.install(); await tick();
      const cases = [
        { code: 'often', error: '30 天里最多改 3 次', re: /3 times in 30 days/i },
        { code: 'no_session', error: '邮箱确认', re: /Confirm email/i },
        { code: 'over_request_rate_limit', error: '操作太频繁', re: /Too many attempts/i },
        { code: '', error: '这个用户名有人用过，或者太像别人的', re: /used lately|too close/i },
        { code: 'bad', error: '用户名最多 24 个字', re: /24 characters/i },
        { code: 'off', error: '账号服务没有加载出来', re: /did not load/i },
      ];
      for (const tc of cases) {
        bbErr.signIn = async () => ({ ok: false, code: tc.code, error: tc.error });
        const rr = await bEn.M.account.signIn('DEV', 'password1');
        ok(!rr.ok && tc.re.test(rr.msg), 'BB.auth SSO en bbMsg for ' + (tc.code || 'raw') + ' (got ' + rr.msg + ')');
      }

      // open() returns dialog handle with close()
      let closedCount = 0;
      const fakeEl = () => ({ classList: { add() {} }, querySelectorAll: () => [], querySelector: () => null, addEventListener() {}, innerHTML: '' });
      const fakeDlg = { veil: fakeEl(), box: fakeEl(), close() { closedCount++; if (this._done) this._done(); } };
      bEn.M.modal = (_html, done) => { fakeDlg._done = done; return fakeDlg; };
      const handle = bEn.M.account.open({ gate: true });
      ok(handle === fakeDlg && typeof handle.close === 'function', 'account.open() returns dialog handle with close()');
      handle.close();
      eq(closedCount, 1, 'returned dialog handle closes cleanly');
    }

    delete globalThis.BB;
  }

  console.log('account: ' + passes + ' passed, ' + fails + ' failed');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
