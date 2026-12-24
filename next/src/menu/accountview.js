// Sign-in form, profile page and the adapter around app.account / app.progress (owned by the account module).
import { t, tt, esc, ico, cls, num } from './dom.js';

// register / signIn answer { ok, msg: {zh,en}, net }
export function errorText(e) {
  const m = e && (e.msg || (e.zh ? e : null));
  return m ? tt(m) : t('操作失败，请稍后再试', 'Something went wrong, try again');
}

export function accountState(app) {
  const A = app.account, st = A.state || {};
  const signedIn = !!(A.signedIn && A.signedIn()), usable = typeof A.signIn === 'function';
  return { signedIn, name: signedIn ? A.name() : '', busy: !!st.busy, offline: !usable || A.reachable === false, unknown: usable && A.reachable == null };
}
// Ask the server whether it can be reached at all (any answer counts). Updates account.reachable.
export async function probe(app) {
  try { if (typeof app.account.rpc === 'function') await app.account.rpc('fo_ping', {}, true); } catch {}
  return accountState(app).offline;
}

// The progress record has no level of its own: it is worked out here from matches, wins and eliminations.
export const XP_PER_LEVEL = 600;
export function progressData(app) {
  let p = {}, shells = null;
  try { p = app.progress?.get?.() || {}; } catch {}
  try { shells = app.progress?.wallet?.().shells ?? null; } catch {}
  const xp = (p.games || 0) * 100 + (p.wins || 0) * 100 + (p.kills || 0) * 10;
  return { ...p, shells, xp, level: 1 + Math.floor(xp / XP_PER_LEVEL), xpInto: xp % XP_PER_LEVEL };
}
export const shellText = (p) => (p.shells == null ? '—' : num(p.shells));
export const xpBar = (p) => `<div class="fx-col"><div class="fx-bar"><i style="--v:${(p.xpInto / XP_PER_LEVEL).toFixed(3)}"></i></div><span class="fx-over fx-num">${p.xpInto} / ${XP_PER_LEVEL} XP</span></div>`;

export function profileHtml(app, form) {
  const a = accountState(app);
  if (!a.signedIn) return `<div class="fx-panel fxm-fill">${signInForm(app, form, false)}</div>`;
  const p = progressData(app), games = p.games || 0;
  const pct = (v) => `${Math.round((v || 0) * 100)}%`;
  const stats = [
    [t('段位分', 'Rating'), p.rating ? (p.provisional ? t('定级中', 'Placing') : num(p.rating.r)) : '—'],
    [t('场次', 'Matches'), num(games)], [t('胜率', 'Win rate'), games ? pct(p.winRate) : '—'], [t('击倒', 'Eliminations'), num(p.kills || 0)],
    [t('击倒 / 阵亡', 'K / D'), (p.kd || 0).toFixed(2)], [t('爆头率', 'Headshot rate'), pct(p.hsRate)], [t('总伤害', 'Damage'), num(p.dmg || 0)],
  ].map(([k, v]) => `<div class="fxm-stat"><span class="fx-over">${esc(k)}</span><b class="fx-num">${esc(v)}</b></div>`).join('');
  const history = (p.history || []).slice(-8).reverse().map((h) => `<tr><td><span class="fx-chip ${h.w > 0 ? 'is-good' : h.w < 0 ? '' : 'is-bad'}">${esc(h.w > 0 ? t('胜', 'Win') : h.w < 0 ? t('平', 'Draw') : t('负', 'Loss'))}</span></td><td class="fx-num">${h.s ? `${h.s[0]} : ${h.s[1]}` : ''}</td><td class="fx-num">${h.k} / ${h.d}</td><td>${esc(h.bot ? t('人机', 'Bot') : t('联机', 'Online'))}</td></tr>`).join('');
  return `<div class="fx-panel"><div class="fx-row fx-gap4 fx-between"><div class="fx-row fx-gap4"><span class="fxm-avatar">${esc([...a.name][0] || '?')}</span>
      <div class="fx-col"><h2 class="fx-h2 fxm-name">${esc(a.name)}</h2><span class="fx-dim fx-num">${esc(t('等级 {n}', 'Level {n}', { n: p.level }))} · ${esc(t('贝壳 {n}', '{n} shells', { n: shellText(p) }))}</span></div></div>
      <button type="button" class="fx-btn is-sm" data-act="signout" data-f="signout">${ico('exit')}${esc(t('退出登录', 'Sign out'))}</button></div>
    <div style="margin-top:var(--fx-s4)">${xpBar(p)}</div></div>
    <div class="fx-panel"><h3 class="fx-h3">${esc(t('战绩', 'Record'))}</h3><div class="fxm-stats" style="margin-top:var(--fx-s3)">${stats}</div></div>
    <div class="fx-panel fxm-fill"><h3 class="fx-h3">${esc(t('最近对局', 'Recent matches'))}</h3>${history ? `<table class="fx-table"><tr><th>${esc(t('结果', 'Result'))}</th><th class="fx-num">${esc(t('比分', 'Score'))}</th><th class="fx-num">${esc(t('击倒/阵亡', 'K / D'))}</th><th>${esc(t('类型', 'Type'))}</th></tr>${history}</table>`
    : `<p class="fx-dim">${esc(t('还没有记录，打一场再回来看', 'No matches yet'))}</p>`}</div>`;
}

// form = { mode: 'in' | 'up', name, pass, error, busy }
export function signInForm(app, form, gate) {
  const up = form.mode === 'up', a = accountState(app);
  return `<form class="fxm-form" data-form="auth" autocomplete="on">
    <h2 class="fx-h2">${esc(up ? t('注册账号', 'Create an account') : t('登录', 'Sign in'))}</h2>
    <div class="fx-seg"><button type="button" data-act="authmode" data-id="in" data-f="auth-in" class="${cls(!up && 'is-on')}">${esc(t('登录', 'Sign in'))}</button><button type="button" data-act="authmode" data-id="up" data-f="auth-up" class="${cls(up && 'is-on')}">${esc(t('注册', 'Register'))}</button></div>
    ${gate ? `<span class="fx-hint">${esc(t('开房间、进房间和保存进度都需要账号。', 'Rooms and saved progress need an account.'))}</span>` : ''}
    <label class="fx-col"><span class="fx-over">${esc(t('名字', 'Name'))}</span><input class="fx-input" data-field="name" data-f="auth-name" autocomplete="username" maxlength="16" required value="${esc(form.name)}"></label>
    <label class="fx-col"><span class="fx-over">${esc(t('密码', 'Password'))}</span><input class="fx-input" type="password" data-field="pass" data-f="auth-pass" autocomplete="${up ? 'new-password' : 'current-password'}" maxlength="72" minlength="6" required value="${esc(form.pass)}"></label>
    <div class="fxm-err" role="alert">${esc(form.error || (a.offline ? t('账号服务器连不上。人机对战仍可玩，但不保存进度。', 'The account server is unreachable. Bot matches still work, unsaved.') : ''))}</div>
    ${gate && a.offline && form.intent === 'bots' ? `<button type="button" class="fx-btn is-block" data-act="unsaved" data-f="auth-unsaved">${esc(t('不保存进度，直接打人机', 'Play bots without saving'))}</button>` : ''}
    <div class="fxm-btns">${gate ? `<button type="button" class="fx-btn is-ghost" data-act="close" data-f="auth-cancel">${esc(t('取消', 'Cancel'))}</button>` : ''}<button type="submit" class="fx-btn is-primary" data-f="auth-go" ${form.busy ? 'disabled' : ''}>${form.busy ? '<span class="fx-spin"></span>' : ''}${esc(up ? t('注册并登录', 'Register') : t('登录', 'Sign in'))}</button></div>
  </form>`;
}

// Runs the sign-in or registration; resolves true on success, otherwise leaves a message in form.error.
export async function submitAuth(app, form) {
  const name = form.name.trim(), A = app.account;
  if (!name || !form.pass) { form.error = t('请填写名字和密码', 'Enter a name and a password'); return false; }
  const fn = form.mode === 'up' ? A.register : A.signIn;
  if (!fn) { form.error = t('这个版本还不能登录', 'Sign-in is not available in this build'); return false; }
  try {
    const r = await fn.call(A, name, form.pass);
    if (!r || r.ok === false) { form.error = errorText(r); return false; }
  } catch (e) { form.error = errorText(e); return false; }
  form.pass = ''; form.error = '';
  return true;
}
