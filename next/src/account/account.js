// Online accounts: the same Supabase project, user names and passwords as the first game, over plain fetch.
//   * Passwords go to Supabase Auth over HTTPS and are never stored or sent anywhere else.
//   * A user name becomes a made-up address (emailFor); no mail is ever sent.
//   * The key below is the project's publishable key, public by design. Never put a secret / service_role key here.
//   * The session is kept under the same localStorage key as the first game (faceoff.auth.v1), so on the same origin a
//     signed-in player is signed in in both.
// Database schema: ../../../tools/accounts.sql (read only for this project).
import { t } from '../i18n.js';
export { createProgress } from './progress.js';

// bbarcade.fun publishes the shared backend as BB.BACKEND (site-kit/bb-config.js); the constants are the same project.
const BACKEND = (globalThis.BB && globalThis.BB.BACKEND) || {};
export const CONFIG = {
  url: BACKEND.url || 'https://mvbqerbtkkzmgbphkpam.supabase.co',
  key: BACKEND.key || 'sb_publishable_O9-FIgNNx_o6_B1lycH3hA_S7sOig8I',
  domains: BACKEND.domains || ['bigbraindevbros.github.io', 'users.noreply.github.com'], // for the made-up address, tried in order
  timeout: 12000,
};
export const SESSION_KEY = 'faceoff.auth.v1';
const M = (zh, en) => ({ zh, en });

// ---- user names ----
// 1 to 24 characters: letters, digits, underscore, Chinese, with single spaces, dots or hyphens between them.
// Compared without case. The same rule as src/meta/account.js, site-kit/bb-auth.js and the database (bb_name_local).
const NAME_MAX = 24;
const clean = (n) => String(n == null ? '' : n).trim().replace(/\s+/g, ' ');
// SHA-256 as hex (crypto.subtle is async and not available on every page)
function digest(s) {
  const K = [], H = [], frac = (x) => ((x - Math.floor(x)) * 4294967296) | 0;
  for (let n = 2; K.length < 64; n++) { let j = 2; for (; j * j <= n && n % j; j++); if (j * j > n) { if (H.length < 8) H.push(frac(Math.pow(n, 1 / 2))); K.push(frac(Math.pow(n, 1 / 3))); } }
  const b = unescape(encodeURIComponent(s)), len = b.length, w = [];
  for (let i = 0; i < len; i++) w[i >> 2] |= b.charCodeAt(i) << (24 - (i % 4) * 8);
  w[len >> 2] |= 128 << (24 - (len % 4) * 8);
  const end = ((len + 8) >> 6) * 16 + 15; w[end] = len * 8;
  const rot = (x, k) => (x >>> k) | (x << (32 - k));
  for (let i = 0; i <= end; i += 16) {
    const W = []; let h = H.slice();
    for (let j = 0; j < 64; j++) {
      if (j < 16) W[j] = w[i + j] | 0;
      else { const x = W[j - 15], y = W[j - 2]; W[j] = (W[j - 16] + (rot(x, 7) ^ rot(x, 18) ^ (x >>> 3)) + W[j - 7] + (rot(y, 17) ^ rot(y, 19) ^ (y >>> 10))) | 0; }
      const t = (h[7] + (rot(h[4], 6) ^ rot(h[4], 11) ^ rot(h[4], 25)) + ((h[4] & h[5]) ^ (~h[4] & h[6])) + K[j] + W[j]) | 0;
      h = [(t + (rot(h[0], 2) ^ rot(h[0], 13) ^ rot(h[0], 22)) + ((h[0] & h[1]) ^ (h[0] & h[2]) ^ (h[1] & h[2]))) | 0, h[0], h[1], h[2], (h[3] + t) | 0, h[4], h[5], h[6]];
    }
    for (let j = 0; j < 8; j++) H[j] = (H[j] + h[j]) | 0;
  }
  return H.map((v) => ('0000000' + (v >>> 0).toString(16)).slice(-8)).join('');
}
// lower-case ASCII as it is, anything else as _ + 4 hex digits, so two names never collide. A name that needs
// more than the 64 characters an address may have before the @ gets "q-" and a digest instead.
function localPart(n) {
  const s = clean(n).toLowerCase();
  let out = 'p-';
  for (let i = 0; i < s.length; i++) { const c = s.charAt(i); out += /[a-z0-9]/.test(c) ? c : '_' + ('0000' + s.charCodeAt(i).toString(16)).slice(-4); }
  return out.length > 62 ? 'q-' + digest(s).slice(0, 40) : out;
}
export const emailFor = (n, k = 0) => localPart(n) + '@' + CONFIG.domains[k];
export function nameError(n) {
  n = clean(n);
  if (!n) return M('先写个用户名', 'Enter a user name');
  if (n.length > NAME_MAX) return M('用户名最多 24 个字符', 'The user name can have at most 24 characters');
  if (!/^[A-Za-z0-9_一-鿿](?:[ .·-]?[A-Za-z0-9_一-鿿])*$/.test(n)) return M('用户名用汉字、字母、数字、下划线，中间可以隔一个空格、点或短横', 'Use letters, digits, underscore or Chinese characters, with single spaces, dots or hyphens between them');
  return null;
}

const errorCode = (r) => { const b = r.body || {}; return String(b.error_code || b.code || b.error || ''); };
function message(r) {
  const c = errorCode(r), b = r.body || {}, raw = String(b.msg || b.message || b.error_description || '');
  if (r.net) return M('连不上账号服务器，请检查网络后再试。', 'The account server cannot be reached. Check the connection and try again.');
  if (c === 'user_already_exists' || /already registered/i.test(raw)) return M('这个用户名已经被注册了', 'That user name is already taken');
  if (/database error saving/i.test(raw)) return M('这个用户名有人用过，或者太像别人的，换一个吧', 'That user name was used lately or is too close to another one. Pick a different one');
  if (c === 'invalid_credentials' || /invalid login/i.test(raw)) return M('用户名或密码不对', 'Wrong user name or password');
  if (c === 'weak_password') return M('密码太短，至少 6 位', 'The password is too short: at least 6 characters');
  if (r.status === 429 || /rate limit/i.test(raw)) return M('操作太频繁，过一会儿再试', 'Too many attempts, try again in a while');
  if (c === 'signup_disabled') return M('服务器暂时关闭了注册', 'Registration is closed on the server for now');
  return M('服务器返回了错误：' + (raw || c || r.status), 'The server answered with an error: ' + (raw || c || r.status));
}

function browserStore() {
  try { const s = globalThis.localStorage; s.getItem(SESSION_KEY); return s; } catch { /* private mode, or Node */ }
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
}

// `env` is for tests: { fetch, storage, now, window }
export function createAccount(settings, env = {}) {
  const store = env.storage || browserStore();
  const now = env.now || (() => Date.now());
  const win = env.window !== undefined ? env.window : globalThis.window;
  const listeners = [], beforeOut = [];
  let profile = null, status = null, busy = false, reachable = null, refreshing = null;

  function session() {
    try { const s = JSON.parse(store.getItem(SESSION_KEY) || 'null'); return s && typeof s === 'object' && s.refresh && s.uid ? s : null; } catch { return null; }
  }
  function saveSession(s) { try { if (s) store.setItem(SESSION_KEY, JSON.stringify(s)); else store.removeItem(SESSION_KEY); } catch { /* storage full or blocked */ } }
  const state = () => { const s = session(); return { signedIn: !!s, uid: s ? s.uid : '', name: s ? (profile && profile.uid === s.uid && profile.username) || s.name || '' : '', dev: !!(s && profile && profile.uid === s.uid && profile.dev),
    status: busy ? 'pending' : reachable === false ? 'offline' : '', msg: status, busy, offline: reachable === false, reachable }; };
  function emit(event) { const st = state(); for (const fn of listeners.slice()) { try { fn(st, event || { type: 'state' }); } catch (e) { console.warn('[account]', e); } } }

  // ---- HTTP ----
  async function request(method, path, body, token, headers, keepalive) {
    const h = { apikey: CONFIG.key, 'Content-Type': 'application/json', ...headers };
    if (token) h.Authorization = 'Bearer ' + token;
    const ctl = typeof AbortController === 'undefined' ? null : new AbortController();
    const timer = ctl ? setTimeout(() => ctl.abort(), CONFIG.timeout) : null;
    const opt = { method, headers: h, signal: ctl ? ctl.signal : undefined };
    if (body != null) opt.body = JSON.stringify(body);
    if (keepalive) opt.keepalive = true;
    try {
      const r = await (env.fetch || globalThis.fetch)(CONFIG.url + path, opt), text = await r.text();
      let json = null; try { json = text ? JSON.parse(text) : null; } catch { json = null; }
      reachable = true;
      return { ok: r.ok, status: r.status, body: json };
    } catch (e) {
      reachable = false;
      return { ok: false, status: 0, body: null, net: true, err: String((e && e.message) || e) };
    } finally { if (timer) clearTimeout(timer); }
  }

  function takeTokens(b, name, dom) {
    const old = session();
    saveSession({ access: b.access_token, refresh: b.refresh_token, exp: now() + (b.expires_in || 3600) * 1000, uid: (b.user && b.user.id) || (old && old.uid), name: name || (old && old.name), dom: dom != null ? dom : (old && old.dom) || 0 });
  }
  function drop() { profile = null; saveSession(null); }

  // a valid access token, refreshed when it is about to run out; null when signed out or unreachable.
  // The stored session is read every time: the first game, or another tab, may have refreshed it.
  function token() {
    const s = session();
    if (!s) return Promise.resolve(null);
    if (s.exp - now() > 60000) return Promise.resolve(s.access);
    if (refreshing) return refreshing;
    refreshing = (async () => {
      const r = await request('POST', '/auth/v1/token?grant_type=refresh_token', { refresh_token: s.refresh });
      const cur = session();
      if (!cur || cur.uid !== s.uid) return null; // signed out or switched meanwhile
      if (cur.refresh !== s.refresh) return cur.exp - now() > 0 ? cur.access : null; // somebody else refreshed first
      if (r.ok && r.body && r.body.access_token) { takeTokens(r.body); return r.body.access_token; }
      if (!r.net && (r.status === 400 || r.status === 401 || r.status === 403)) { drop(); emit({ type: 'signout', expired: true }); } // revoked or run out
      return null;
    })().finally(() => { refreshing = null; });
    return refreshing;
  }
  // for page hide, where there is no time to wait
  const tokenNow = () => { const s = session(); return s && s.exp - now() > 5000 ? s.access : null; };

  // a database function: { ok, status, body, net, missing (the database does not have it), auth }
  async function rpc(fn, args, anon) {
    const tk = anon ? null : await token();
    if (!tk && !anon) return { ok: false, status: 0, body: null, auth: true, net: !!session() };
    const r = await request('POST', '/rest/v1/rpc/' + fn, args || {}, tk);
    if (!r.ok && (r.status === 404 || errorCode(r) === 'PGRST202' || errorCode(r) === '42883')) r.missing = true;
    return r;
  }

  // ---- the player's own row ----
  async function readRow() {
    const s = session(), tk = await token();
    if (!s || !tk) return { ok: false, net: !!session(), row: null };
    const r = await request('GET', '/rest/v1/profiles?select=username,is_dev,data,updated_at&id=eq.' + encodeURIComponent(s.uid), null, tk);
    if (!r.ok) { status = message(r); return { ok: false, net: !!r.net, row: null, msg: status }; }
    const row = Array.isArray(r.body) && r.body[0];
    if (!row) { status = M('账号资料还没建好', 'The profile row is missing'); return { ok: false, row: null, msg: status }; }
    status = null;
    profile = { uid: s.uid, username: row.username, dev: !!row.is_dev };
    return { ok: true, row, uid: s.uid };
  }
  // replace the data column, but only if the row still is the one that was read (`stamp` = its updated_at):
  // { ok, conflict, net, updated_at }
  async function writeData(uid, data, stamp, keepalive) {
    const s = session();
    if (!s || s.uid !== uid) return { ok: false };
    const tk = keepalive ? tokenNow() : await token();
    if (!tk) return { ok: false, net: true };
    const path = '/rest/v1/profiles?id=eq.' + encodeURIComponent(uid) + (stamp ? '&updated_at=eq.' + encodeURIComponent(stamp) : '') + '&select=updated_at';
    const r = await request('PATCH', path, { data, updated_at: new Date(now()).toISOString() }, tk, { Prefer: 'return=representation' }, keepalive);
    if (!r.ok) return { ok: false, net: !!r.net, status: r.status, msg: message(r) };
    const row = Array.isArray(r.body) && r.body[0];
    return row ? { ok: true, updated_at: row.updated_at } : { ok: false, conflict: true };
  }

  // ---- register / sign in / sign out ----
  const fail = (msg, net = false) => ({ ok: false, msg, net });
  async function withBusy(fn) {
    if (busy) return fail(M('请稍候…', 'Please wait…'));
    busy = true; status = null; emit();
    try { return await fn(); } finally { busy = false; emit(); }
  }
  async function enter(isNew) {
    const got = await readRow(); // the user name as it was registered
    if (got.ok) { const s = session(); if (s) saveSession({ ...s, name: got.row.username }); }
    emit({ type: 'signin', isNew });
    return { ok: true, msg: got.ok ? (isNew ? M('注册成功', 'Account created') : M('已登录', 'Signed in')) : got.msg || M('已登录，资料稍后同步', 'Signed in; the profile will sync later'), net: !!got.net };
  }
  function register(name, pass) {
    const bad = nameError(name) || (String(pass || '').length < 6 ? M('密码至少 6 位', 'The password needs at least 6 characters') : null);
    if (bad) return Promise.resolve(fail(bad));
    name = clean(name);
    return withBusy(async () => {
      for (let k = 0; ; k++) {
        const r = await request('POST', '/auth/v1/signup', { email: emailFor(name, k), password: String(pass), data: { username: name } });
        if (!r.ok && errorCode(r) === 'email_address_invalid' && k + 1 < CONFIG.domains.length) continue;
        if (!r.ok) return fail(message(r), !!r.net);
        if (!r.body || !r.body.access_token) return fail(M('服务器要求邮箱验证，暂时无法注册', 'The server asks for e-mail confirmation, so registering is not possible now'));
        drop(); takeTokens(r.body, name, k);
        return enter(true);
      }
    });
  }
  function signIn(name, pass) {
    const bad = nameError(name) || (pass ? null : M('请输入密码', 'Enter the password'));
    if (bad) return Promise.resolve(fail(bad));
    name = clean(name);
    return withBusy(async () => {
      let first = null;
      for (let k = 0; k < CONFIG.domains.length; k++) { // the account may have been made under the next domain
        const r = await request('POST', '/auth/v1/token?grant_type=password', { email: emailFor(name, k), password: String(pass) });
        if (r.ok && r.body && r.body.access_token) { drop(); takeTokens(r.body, name, k); return enter(false); }
        first = first || r;
        if (r.net || errorCode(r) !== 'invalid_credentials') break;
      }
      return fail(message(first), !!first.net);
    });
  }
  async function signOut() {
    const s = session();
    if (!s) return { ok: true, msg: M('未登录', 'Not signed in'), net: false };
    for (const fn of beforeOut) { try { await fn(); } catch { /* send what can be sent */ } }
    const tk = (session() || s).access;
    drop(); status = null; emit({ type: 'signout' });
    request('POST', '/auth/v1/logout?scope=local', null, tk); // best effort
    return { ok: true, msg: M('已退出登录', 'Signed out'), net: false };
  }

  // ---- proof of identity for an online match ----
  // The other side picks the nonce, we answer with a ticket made for it, they ask the server whose it is.
  const newNonce = () => { const b = new Uint8Array(18); globalThis.crypto.getRandomValues(b); return Array.from(b, (x) => 'abcdefghijklmnopqrstuvwxyz0123456789'[x % 36]).join(''); };
  async function ticket(nonce = newNonce()) {
    const r = await rpc('fo_ticket', { p_nonce: nonce }), b = r.body;
    if (r.ok && b && b.ok && b.ticket) return { ok: true, ticket: { id: b.ticket, nonce }, name: b.name, msg: M('已验证', 'Verified'), net: false };
    const banned = b && b.error === 'banned';
    return { ok: false, banned: !!banned, msg: banned ? M('这个账号已被禁止验证联机', 'This account is banned from verified play') : r.auth ? M('未登录', 'Not signed in') : message(r), net: !!r.net };
  }
  // `nonce` = the one this side chose; without it the ticket's own is used (which does not rule out a replay)
  async function checkTicket(tk, nonce) {
    const ticketId = tk && typeof tk === 'object' ? tk.id : tk, n = nonce || (tk && tk.nonce);
    if (!/^[0-9a-fA-F-]{36}$/.test(String(ticketId)) || !n) return fail(M('验证信息无效', 'Invalid ticket'));
    const r = await rpc('fo_ticket_check', { p_ticket: ticketId, p_nonce: n }, !session()), b = r.body;
    if (r.ok && b && b.ok) return { ok: true, name: String(b.name || ''), dev: !!b.dev, days: b.days | 0, msg: M('对方账号已验证', 'The other player is verified'), net: false };
    return fail(M('对方的账号验证没有通过', 'The other player could not be verified'), !!r.net);
  }

  const account = {
    signedIn: () => !!session(),
    name: () => { const s = state(); return s.name || t('玩家', 'Player'); },
    uid: () => state().uid,
    get state() { return state(); },
    get reachable() { return reachable; },
    signIn, register, signOut, ticket, checkTicket, nameError, emailFor,
    on(fn) { listeners.push(fn); return () => { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); }; },
    // for progress.js
    rpc, readRow, writeData, token, tokenNow, storage: store,
    beforeSignOut: (fn) => { beforeOut.push(fn); },
    ready: Promise.resolve(),
  };
  if (win && win.addEventListener) win.addEventListener('storage', (e) => { if (e.key === SESSION_KEY) { profile = null; emit({ type: session() ? 'signin' : 'signout', otherTab: true }); } });
  if (session() && env.autoload !== false) account.ready = Promise.resolve().then(readRow).then((r) => { if (r.ok) emit(); });
  return account;
}
