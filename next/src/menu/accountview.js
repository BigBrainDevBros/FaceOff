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
export const avatar = (name) => `<span class="fxm-avatar">${name ? esc([...name][0]) : ico('user')}</span>`;
export const xpBar = (p) => `<div class="fxm-xp" title="${p.xpInto} / ${XP_PER_LEVEL} XP"><b class="fxm-lv fx-num">${p.level}</b><div class="fx-bar"><i style="--v:${(p.xpInto / XP_PER_LEVEL).toFixed(3)}"></i></div><b class="fxm-lv fx-num is-next">${p.level + 1}</b></div>`;

export function profileHtml(app, form) {
  const a = accountState(app);
  if (!a.signedIn) return signInForm(app, form);
  const p = progressData(app), games = p.games || 0;
  const pct = (v) => `${Math.round((v || 0) * 100)}%`;
  const stats = [
    ['trophy', t('段位分', 'Rating'), p.rating ? (p.provisional ? t('定级中', 'Placing') : num(p.rating.r)) : '—'],
    ['flag', t('场次', 'Matches'), num(games)], ['chart', t('胜率', 'Win rate'), games ? pct(p.winRate) : '—'], ['skull', t('击倒 / 阵亡', 'K / D'), (p.kd || 0).toFixed(2)],
    ['headshot', t('爆头率', 'Headshots'), pct(p.hsRate)], ['money', t('贝壳', 'Shells'), shellText(p)],
  ].map(([i, k, v]) => `<div class="fxm-stat">${ico(i)}<b class="fx-num">${esc(v)}</b><span class="fx-over">${esc(k)}</span></div>`).join('');
  const history = (p.history || []).slice(-10).reverse().map((h) => {
    const word = h.w > 0 ? t('胜', 'Win') : h.w < 0 ? t('平', 'Draw') : t('负', 'Loss');
    return `<li class="${h.w > 0 ? 'is-won' : h.w < 0 ? '' : 'is-lost'}" title="${esc(`${word} · ${h.bot ? t('人机', 'Bots') : t('联机', 'Online')}`)}">${ico(h.bot ? 'bot' : 'users')}<b class="fx-num">${h.s ? `${h.s[0]}:${h.s[1]}` : word}</b><span class="fx-over fx-num">${h.k} / ${h.d}</span></li>`;
  }).join('');
  return `<div class="fxm-profile"><div class="fxm-whoami">${avatar(a.name)}<h2 class="fxm-big">${esc(a.name)}</h2></div>${xpBar(p)}
    <div class="fxm-stats">${stats}</div>
    ${history ? `<ul class="fxm-history" aria-label="${esc(t('最近对局', 'Recent matches'))}">${history}</ul>` : `<p class="fx-dim">${esc(t('还没有记录，打一场再回来看', 'No matches yet'))}</p>`}</div>`;
}

// form = { mode: 'in' | 'up', name, pass, error, busy, intent }
export function signInForm(app, form) {
  const up = form.mode === 'up', a = accountState(app), why = form.intent === 'host' || form.intent === 'join' ? t('联机需要账号', 'Online play needs an account') : '';
  return `<form class="fxm-form" data-form="auth" autocomplete="on">
    <div class="fx-seg"><button type="button" data-act="authmode" data-id="in" data-f="auth-in" class="${cls(!up && 'is-on')}">${esc(t('登录', 'Sign in'))}</button><button type="button" data-act="authmode" data-id="up" data-f="auth-up" class="${cls(up && 'is-on')}">${esc(t('注册', 'Register'))}</button></div>
    <label class="fxm-infield" title="${esc(t('名字', 'Name'))}">${ico('user')}<input data-field="name" data-f="auth-name" data-auto="1" autocomplete="username" maxlength="24" required placeholder="${esc(t('名字', 'Name'))}" aria-label="${esc(t('名字', 'Name'))}" value="${esc(form.name)}"></label>
    <label class="fxm-infield" title="${esc(t('密码', 'Password'))}">${ico('lock')}<input type="password" data-field="pass" data-f="auth-pass" autocomplete="${up ? 'new-password' : 'current-password'}" maxlength="72" minlength="6" required placeholder="${esc(t('密码', 'Password'))}" aria-label="${esc(t('密码', 'Password'))}" value="${esc(form.pass)}"></label>
    <div class="fxm-err" role="alert">${esc(form.error || (a.offline ? t('账号服务器连不上', 'The account server is unreachable') : why))}</div>
    <button type="submit" class="fxm-go" data-f="auth-go" ${form.busy ? 'disabled' : ''}>${form.busy ? '<span class="fx-spin"></span>' : ico('enter')}<b>${esc(up ? t('注册', 'Register') : t('登录', 'Sign in'))}</b><span class="fxm-tri">${ico('play')}</span></button>
    ${a.offline && form.intent === 'bots' ? `<button type="button" class="fx-btn is-ghost" data-act="unsaved" data-f="auth-unsaved">${esc(t('不保存，直接打', 'Play unsaved'))}</button>` : ''}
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
