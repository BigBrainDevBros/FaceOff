#!/usr/bin/env node
// The shell wallet of a signed-in account is kept by the server (tools/accounts.sql, part 2).
// This runs src/meta/account.js + wallet.js + skins.js against an in-memory stand-in for
// the database functions and checks the client side: it mirrors the server, cannot be
// edited locally, queues rewards over a lost connection, and falls back to the old
// client-side wallet when the database has no wallet functions yet.
// It also checks that the price list in the SQL equals the client's.
// usage: node tools/wallet-test.js
const fs = require('fs'), path = require('path');
let fails = 0, passes = 0;
const ok = (c, m) => { if (c) passes++; else { fails++; console.error('FAIL ' + m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + ' (got ' + JSON.stringify(a) + ', want ' + JSON.stringify(b) + ')');
const root = path.resolve(__dirname, '..');

// ---- prices: SQL seed === client lists ---------------------------------------------------
const sql = fs.readFileSync(path.join(root, 'tools/accounts.sql'), 'utf8');
const seed = {};
for (const m of sql.matchAll(/\('(paint|knife)', '([a-z0-9_]+)', (\d+)\)/g)) seed[m[1] + ':' + m[2]] = +m[3];

// ---- fake server -----------------------------------------------------------------------------
const srv = { users: {}, rows: {}, wallets: {}, tokens: {}, n: 0, down: false, hasWallet: true, calls: [], day: '2026-12-16', gifts: [], claims: {} };
const PRICES = seed;
function res(status, body) { return Promise.resolve({ ok: status >= 200 && status < 300, status, text: () => Promise.resolve(body == null ? '' : JSON.stringify(body)) }); }
function grant(u) { const a = 'acc' + (++srv.n); srv.tokens[a] = u.id; srv.tokens['ref' + srv.n] = u.id; return { access_token: a, refresh_token: 'ref' + srv.n, expires_in: 3600, user: { id: u.id } }; }
function state(uid) {
  const w = srv.wallets[uid], row = srv.rows[uid];
  return { shells: w.shells, earned: w.earned, paints: w.paints.slice(), knives: w.knives.slice(), sign: { last: w.sign_last, streak: w.sign_streak, total: w.sign_total }, today: srv.day,
    day_left: 3000 - w.day_earned, once: w.once.slice(), banned: false, warning: row.warning && !row.warningSeen ? row.warning : null,
    gifts: srv.gifts.map((g) => ({ id: g.id, amount: g.amount, ends_at: g.ends_at, zh: g.zh, en: g.en, eligible: row.created < g.before, claimed: !!srv.claims[g.id + uid] })) };
}
const RPC = {
  fo_wallet(uid, a) {
    if (!srv.wallets[uid]) {
      const c = a.p_carry || {}; let budget = 3000; const w = { shells: 0, earned: 0, paints: [], knives: [], sign_last: null, sign_streak: 0, sign_total: 0, day_earned: 0, once: [], last: 0 };
      Object.keys(PRICES).sort((x, y) => PRICES[x] - PRICES[y] || (x < y ? -1 : 1)).forEach((k) => { const [kind, id] = k.split(':'); const has = (kind === 'paint' ? c.paints : c.knives) || []; if (has.includes(id) && PRICES[k] <= budget) { budget -= PRICES[k]; (kind === 'paint' ? w.paints : w.knives).push(id); } });
      w.shells = w.earned = Math.max(0, Math.min(budget, Math.floor(+c.shells || 0)));
      srv.wallets[uid] = w;
    }
    return { ok: true, wallet: state(uid) };
  },
  fo_sign(uid) {
    const w = srv.wallets[uid]; if (w.sign_last === srv.day) return { ok: false, error: 'signed', wallet: state(uid) };
    const y = new Date(new Date(srv.day + 'T12:00:00Z').getTime() - 864e5).toISOString().slice(0, 10);
    w.sign_streak = w.sign_last === y ? w.sign_streak + 1 : 1; w.sign_last = srv.day; w.sign_total++;
    const amt = Math.min(120, 50 + 10 * (w.sign_streak - 1)); w.shells += amt; w.earned += amt;
    return { ok: true, awarded: amt, streak: w.sign_streak, wallet: state(uid) };
  },
  fo_earn(uid, a) {
    const w = srv.wallets[uid], cap = { match: 40, zombie: 400, tutorial: 150, contract: 1000, rivalry: 15, other: 60 }[a.p_kind];
    if (!cap || !(a.p_amount > 0)) return { ok: false, error: 'kind' };
    if (a.p_kind === 'tutorial') { if (!['basic', 'zombie'].includes(a.p_ref)) return { ok: false, error: 'ref' }; if (w.once.includes('tut:' + a.p_ref)) return { ok: false, error: 'once', wallet: state(uid) }; w.once.push('tut:' + a.p_ref); }
    const amt = Math.min(a.p_amount, cap, 3000 - w.day_earned);
    if (amt <= 0) return { ok: false, error: 'daily', wallet: state(uid) };
    w.shells += amt; w.earned += amt; w.day_earned += amt;
    return { ok: true, awarded: amt, wallet: state(uid) };
  },
  fo_buy(uid, a) {
    const w = srv.wallets[uid], cost = PRICES[a.p_kind + ':' + a.p_id], list = a.p_kind === 'paint' ? w.paints : w.knives;
    if (cost == null) return { ok: false, error: 'item' };
    if (list.includes(a.p_id)) return { ok: true, owned: true, wallet: state(uid) };
    if (w.shells < cost) return { ok: false, error: 'short', short: cost - w.shells, wallet: state(uid) };
    w.shells -= cost; list.push(a.p_id);
    return { ok: true, wallet: state(uid) };
  },
  fo_claim_gift(uid, a) {
    const g = srv.gifts.find((x) => x.id === a.p_id), w = srv.wallets[uid];
    if (!g) return { ok: false, error: 'gift' };
    if (!(srv.rows[uid].created < g.before)) return { ok: false, error: 'new' };
    if (srv.claims[g.id + uid]) return { ok: false, error: 'claimed', wallet: state(uid) };
    srv.claims[g.id + uid] = 1; w.shells += g.amount; w.earned += g.amount;
    return { ok: true, awarded: g.amount, wallet: state(uid) };
  },
  fo_ack_warning(uid) { if (srv.rows[uid].warning) srv.rows[uid].warningSeen = true; return { ok: true }; },
  fo_gifts() { return srv.gifts.map((g) => ({ id: g.id, amount: g.amount, ends_at: g.ends_at, zh: g.zh, en: g.en })); }
};
function fakeFetch(url, opt) {
  const u = new URL(url), body = opt.body ? JSON.parse(opt.body) : null, h = opt.headers;
  if (srv.down) return Promise.reject(new Error('network down'));
  if (u.pathname === '/auth/v1/signup') {
    if (srv.users[body.email]) return res(422, { error_code: 'user_already_exists' });
    const user = { id: 'uid' + (++srv.n), email: body.email, password: body.password };
    srv.users[body.email] = user;
    srv.rows[user.id] = { id: user.id, username: body.data.username, is_dev: false, data: {}, created: srv.clock };
    return res(200, grant(user));
  }
  if (u.pathname === '/auth/v1/token' && u.searchParams.get('grant_type') === 'password') {
    const user = srv.users[body.email];
    if (!user || user.password !== body.password) return res(400, { error_code: 'invalid_credentials' });
    return res(200, grant(user));
  }
  if (u.pathname === '/auth/v1/logout') return res(204, null);
  const uid = srv.tokens[(h.Authorization || '').replace('Bearer ', '')];
  if (u.pathname === '/rest/v1/profiles') {
    if (!uid) return res(401, {});
    const row = srv.rows[uid];
    row.updated_at = row.updated_at || '2026-01-01T00:00:00+00:00';
    if (opt.method === 'GET') return res(200, [{ username: row.username, is_dev: row.is_dev, data: row.data, updated_at: row.updated_at }]);
    if (u.searchParams.get('updated_at') !== 'eq.' + row.updated_at) return res(200, []);
    row.data = body.data; row.updated_at = body.updated_at; return res(200, [{ updated_at: row.updated_at }]);
  }
  if (u.pathname.startsWith('/rest/v1/rpc/')) {
    const fn = u.pathname.split('/').pop();
    srv.calls.push(fn + ' ' + JSON.stringify(body));
    if (!srv.hasWallet || !RPC[fn]) return res(404, { code: 'PGRST202', message: 'Could not find the function' });
    if (fn !== 'fo_gifts' && !uid) return res(401, { code: '42501' });
    return res(200, RPC[fn](uid, body || {}));
  }
  return res(404, {});
}

// ---- fake browser -------------------------------------------------------------------------------
function boot(storage) {
  const mem = storage || {}, reg = [], toasts = [], modals = [];
  const M = {
    T: (zh) => zh, fmt: (s, o) => String(s).replace(/\{(\w+)\}/g, (_, k) => (o && o[k] != null ? o[k] : '')), esc: (s) => s, register: (m) => reg.push(m), sfx() {}, toast: (t) => toasts.push(t),
    today: () => '2026-12-16', css() {}, modal: (html, onClose) => { const m = { html, onClose, box: { innerHTML: '', addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] }, close() { if (onClose) onClose(); } }; modals.push(m); return m; },
    data: { shells: 0, earned: 0, sign: { last: '', streak: 0, total: 0 }, paints: ['stock'], equip: {}, tut: {}, knives: [], knife: 'stock', career: { matches: 0 }, gfx: 'real' },
    save() { mem['faceoff.meta.v1'] = JSON.stringify(M.data); }, me: () => ({ team: 0 }), ctx: null
  };
  if (mem['faceoff.meta.v1']) M.data = JSON.parse(mem['faceoff.meta.v1']);
  globalThis._foM = M;
  globalThis.localStorage = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } };
  globalThis.fetch = fakeFetch;
  globalThis.setInterval = undefined; globalThis.addEventListener = undefined;
  for (const f of ['cloudsave', 'account', 'wallet', 'skins']) { const p = path.join(root, 'src/meta/' + f + '.js'); delete require.cache[p]; require(p); }
  return { M, A: M.account, Wl: M.wallet, mem, toasts, modals, install: () => reg.forEach((m) => m.install && m.install()) };
}
const tick = (n = 8) => new Promise((r) => setTimeout(r, n));

(async () => {
  // prices
  let b = boot(), { M, A, Wl } = b;
  const client = {};
  M.skins.PAINTS.filter((p) => p.price > 0).forEach((p) => { client['paint:' + p.id] = p.price; });
  const knifeSrc = fs.readFileSync(path.join(root, 'src/meta/knife.js'), 'utf8');
  for (const m of knifeSrc.matchAll(/\{ id: "([a-z0-9_]+)", zh: "[^"]*", en: "[^"]*", price: (\d+)/g)) if (+m[2] > 0) client['knife:' + m[1]] = +m[2];
  ok(Object.keys(client).length >= 12, 'found the client price lists (' + Object.keys(client).length + ' items)');
  eq(Object.keys(seed).sort().map((k) => k + '=' + seed[k]), Object.keys(client).sort().map((k) => k + '=' + client[k]), 'tools/accounts.sql lists the same items and prices as skins.js and knife.js');

  // ---- database without the wallet functions: everything works the old way ------------------------
  srv.hasWallet = false; srv.clock = 100;
  let r = await A.register('Legacy', 'sample-pass-1'); await tick();
  ok(r.ok && !Wl.server(), 'no wallet functions on the server: the account uses the client-side wallet');
  Wl.add(40, '对局胜利', 'match'); eq(M.data.shells, 40, 'rewards are added locally');
  ok(Wl.canSign() && Wl.signIn() && M.data.shells === 90, 'sign-in pays locally');
  M.data.shells = 800;
  ok(await M.skins.purchase('neon') && M.data.shells === 200 && M.data.paints.includes('neon'), 'buying works locally');
  eq(Wl.gift(), null, 'no gift without the server');
  await A.push(); await A.signOut(); await tick();

  // ---- the SQL script is run: the same account is now kept by the server ----------------------------
  srv.hasWallet = true;
  const legacyId = Object.keys(srv.rows)[0];
  srv.wallets[legacyId] = { shells: 200, earned: 890, paints: ['neon'], knives: [], sign_last: null, sign_streak: 0, sign_total: 0, day_earned: 0, once: [], last: 0 }; // what the migration made
  srv.gifts = [{ id: '2026-12-veterans', amount: 1000, before: 500, ends_at: new Date(Date.now() + 6.5 * 864e5).toISOString(), zh: '老玩家礼物', en: 'Veteran gift' }];
  b = boot(); ({ M, A, Wl } = b); b.install(); await tick();
  ok(!A.signedIn() && Wl.gift() && Wl.gift().state === 'signin' && Wl.gift().amount === 1000, 'signed out: the menu can say there is a gift to sign in for');
  M.data.shells = 77; M.save(); // guest progress
  r = await A.signIn('Legacy', 'sample-pass-1'); await tick();
  ok(r.ok && Wl.server(), 'signed in: the wallet is the server\'s');
  eq([M.data.shells, M.data.paints, M.data.earned], [200, ['stock', 'neon'], 890], 'the menus show the server\'s balance and items');
  ok(b.mem['faceoff.wallet.on'] === legacyId, 'the browser remembers that this wallet is on the server');

  // editing the local copy changes nothing
  M.data.shells = 999999; M.data.paints.push('blackgold'); M.data.knives = ['butterfly']; M.save();
  await Wl.sync(); 
  eq([M.data.shells, M.data.paints, M.data.knives], [200, ['stock', 'neon'], []], 'an edited local balance and edited items are overwritten by the server');
  M.data.shells = 999999;
  ok(!(await M.skins.purchase('blackgold')) && !M.data.paints.includes('blackgold') && M.data.shells === 200, 'a fake local balance cannot buy: the server says 700 short');
  ok(/700/.test(b.toasts[b.toasts.length - 1]), 'and the message names what is missing: ' + b.toasts[b.toasts.length - 1]);
  ok(M.skins.buy('sand') === false && srv.wallets[legacyId].shells === 200, 'the old synchronous buy does nothing for an account');
  const code = Wl.exportCode().replace(/^/, '');
  const forged = (() => { const raw = JSON.stringify({ v: 2, meta: Object.assign({}, M.data, { shells: 50000, paints: ['stock', 'blackgold'], knives: ['butterfly'] }), zombie: {} }); let h = 2166136261 >>> 0; for (let i = 0; i < raw.length; i++) { h ^= raw.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return 'FO2:' + h.toString(16).padStart(8, '0') + ':' + Buffer.from(raw, 'utf8').toString('base64'); })();
  ok(Wl.importCode(forged).ok && M.data.shells === 200 && !M.data.paints.includes('blackgold') && !M.data.knives.length, 'a forged save code cannot set an account\'s shells or items');
  ok(code.startsWith('FO2:'), 'save codes still export');

  // rewards go through the server
  srv.calls.length = 0;
  Wl.add(40, '对局胜利', 'match'); await tick();
  eq([M.data.shells, srv.wallets[legacyId].shells], [240, 240], 'a match reward is paid by the server');
  Wl.add(4000, '对局胜利', 'match'); await tick();
  eq(M.data.shells, 280, 'the server pays its own maximum whatever the client asks for');
  Wl.add(55, 'contract:d_hs'); Wl.add(15, 'rivalry:revenge'); await tick(20);
  ok(srv.calls.some((c) => /fo_earn.*"contract"/.test(c)) && srv.calls.some((c) => /fo_earn.*"rivalry"/.test(c)) && M.data.shells === 350, 'other modules\' rewards are filed under their kind');
  Wl.add(150, '完成教学', 'tutorial', 'basic'); await tick();
  Wl.add(150, '完成教学', 'tutorial', 'basic'); await tick();
  eq(M.data.shells, 500, 'a tutorial pays once');
  // lost connection: the reward waits
  srv.down = true;
  Wl.add(40, '对局胜利', 'match'); await tick();
  eq([M.data.shells, Wl.state.queue.length], [500, 1], 'offline: the reward is queued, the balance does not move');
  srv.down = false; await Wl.sync(); await tick(20);
  eq([M.data.shells, Wl.state.queue.length], [540, 0], 'back online: the queued reward is paid');

  // sign-in and shop
  ok(Wl.canSign(), 'can sign in today');
  Wl.signIn(); await tick();
  ok(!Wl.canSign() && M.data.shells === 590 && M.data.sign.streak === 1, 'the server signs in');
  ok(await M.skins.purchase('sand') && M.data.shells === 390 && M.data.paints.includes('sand') && srv.wallets[legacyId].paints.includes('sand'), 'buying a paint goes through the server');

  // the gift
  let g = Wl.gift();
  ok(g && g.state === 'claim' && g.days === 7 && g.amount === 1000, 'an old account is offered the gift with the days left ' + JSON.stringify(g && [g.state, g.days]));
  ok(await Wl.claimGift(g.id) && M.data.shells === 1390, 'claiming adds 1000 shells');
  eq(Wl.gift(), null, 'after claiming the offer is gone');
  ok(!(await Wl.claimGift('2026-12-veterans')) && M.data.shells === 1390, 'a second claim is refused');

  // signing out gives the guest progress back and leaves server mode
  await A.signOut(); await tick();
  ok(!Wl.server() && M.data.shells === 77 && !b.mem['faceoff.wallet.on'], 'signed out: guest progress is back, local wallet again');
  Wl.add(40, '对局胜利', 'match'); eq(M.data.shells, 117, 'a guest earns locally');

  // ---- a new account: carries a bounded part of the guest progress, gets no gift ---------------------
  srv.clock = 900; // registered after the gift's cut-off (500)
  M.data.shells = 99999; M.data.paints = ['stock', 'sand', 'neon', 'blackgold', 'crimson_carbon']; M.data.knives = ['butterfly']; M.save();
  r = await A.register('Newbie', 'sample-pass-2'); await tick();
  const nid = A.uid();
  ok(r.ok && Wl.server(), 'a new account is on the server wallet at once');
  const worth = srv.wallets[nid].paints.concat(srv.wallets[nid].knives).reduce((s, id) => s + (seed['paint:' + id] || seed['knife:' + id]), 0) + srv.wallets[nid].shells;
  ok(worth <= 3000 && M.data.shells === srv.wallets[nid].shells && M.data.shells < 3000, 'an edited guest save carries over at most 3000 worth (' + worth + ')');
  eq(Wl.gift(), null, 'a new account is not offered the gift');
  ok(!(await Wl.claimGift('2026-12-veterans')) && /公告之前/.test(b.toasts[b.toasts.length - 1]), 'and the server refuses it: ' + b.toasts[b.toasts.length - 1]);

  // ---- reload: server mode is assumed before the first answer, so nothing is paid locally ------------
  const mem = b.mem; srv.down = true;
  b = boot(mem); ({ M, A, Wl } = b); b.install(); await tick();
  ok(A.signedIn() && Wl.server(), 'after a reload without a connection the wallet is still treated as the server\'s');
  const before = M.data.shells;
  Wl.add(40, '对局胜利', 'match'); await tick();
  eq([M.data.shells, Wl.state.queue.length], [before, 1], 'so an offline reward is queued, not invented locally');
  srv.down = false;

  // ---- a warning from the developers: shown once, outside a match, and acknowledged -------------------
  b = boot(mem); ({ M, A, Wl } = b); b.install(); await tick();
  const wid = A.uid();
  srv.rows[wid].warning = '余额已调整为 3000。\n再次作弊会被封禁。';
  M.ctx = { game: { inMatch: true } };
  await Wl.sync(); await tick();
  eq(b.modals.length, 0, 'a warning is not put over a match in progress');
  M.ctx.game.inMatch = false; Wl.warn();
  ok(b.modals.length === 1 && /警告/.test(b.modals[0].html) && /余额已调整为 3000。<br>再次作弊会被封禁。/.test(b.modals[0].html), 'it is shown as soon as the match is over');
  await Wl.sync(); await tick();
  eq(b.modals.length, 1, 'and only once while it is open');
  ok(!srv.rows[wid].warningSeen, 'the server is not told before the player has closed it');
  b.modals[0].close(); await tick();
  ok(srv.rows[wid].warningSeen === true, 'closing it tells the server');
  await Wl.sync(); await tick();
  eq(b.modals.length, 1, 'after that it never comes back');

  console.log('wallet: ' + passes + ' passed, ' + fails + ' failed');
  process.exit(fails ? 1 : 0);
})();
