// The home page, the loading page and the small print. One button starts a match with the last set-up; everything else is an icon or a row.
import { t, tt, esc, ico, cls } from './dom.js';
import { TRIAL, ROOMS } from '../trial/trial.js';
import { accountState, progressData, avatar, XP_PER_LEVEL } from './accountview.js';

export const LEVELS = [['新手', 'Beginner'], ['普通', 'Casual'], ['熟练', 'Regular'], ['高手', 'Expert']];
export const DISCLAIMER = ['玩法灵感来自 CS2，非官方作品，与 Valve 无关；未使用其素材或代码，也未进行逆向，数值参考公开资料。',
  'Gameplay inspired by CS2. Unofficial and not affiliated with Valve; none of its assets or code are used, nothing was reverse engineered, and numbers come from public references.'];

export const mapsFor = (app, rules) => { const all = Object.values(app.MAPS || {}), fit = all.filter((m) => !m.modes || m.modes.includes(rules)); return fit.length ? fit : all; };
export const mapOf = (app, state) => { const l = mapsFor(app, state.rules); return l.find((m) => m.id === state.map) || l[0]; };

export const logo = () => `<h1 class="fxm-brand" aria-label="${esc(t('对枪', 'FaceOff'))}">${esc(t('对枪', 'FaceOff'))}</h1><span class="fxm-under" aria-hidden="true">${esc(t('FACEOFF', '对枪'))}</span>`; // i18n-ok: the other name of the game, on purpose
// act is an action, or "go:page"
export const iconBtn = (act, icon, label) => `<button type="button" class="fxm-ib" data-act="${act.split(':')[0]}" data-id="${act.split(':')[1] || ''}" data-f="${act}" title="${esc(label)}" aria-label="${esc(label)}">${ico(icon)}</button>`;
// the one filled button of a page
export const goBtn = (act, icon, label, extra = '') => `<button type="button" class="fxm-go" data-act="${act}" data-f="${act}" data-auto="1" ${extra}>${ico(icon)}<b>${esc(label)}</b><span class="fxm-tri">${ico('play')}</span></button>`;

// four bars to drag or click: how good the computer players are
export function levelControl(level) {
  const name = t(...LEVELS[level]);
  return `<label class="fxm-level" title="${esc(t('电脑难度：{n}', 'Bots: {n}', { n: name }))}">${ico('bot')}<span class="fxm-pips">${LEVELS.map((_, i) => `<i class="${i <= level ? 'is-on' : ''}"></i>`).join('')}<input type="range" min="0" max="3" step="1" value="${level}" data-field="level" data-f="level" aria-label="${esc(t('电脑难度', 'Bot skill'))}" aria-valuetext="${esc(name)}"></span><span class="fxm-levelname">${esc(name)}</span></label>`;
}
export function modeControl(rules) {
  const duo = rules === 'duo', label = t('换成 {m}', 'Switch to {m}', { m: duo ? '1v1' : '2v2' });
  return `<button type="button" class="fxm-vs" role="switch" aria-checked="${duo}" data-act="rules" data-f="rules" title="${esc(label)}" aria-label="${esc(label)}"><span class="${cls(!duo && 'is-on')}">${ico('duel')}1v1</span><span class="${cls(duo && 'is-on')}">${ico('duo')}2v2</span></button>`;
}
const mapControl = (app, state) => {
  const l = mapsFor(app, state.rules); if (l.length < 2) return '';
  return `<button type="button" class="fxm-mapbtn" data-act="map" data-f="map" title="${esc(t('换地图', 'Next map'))}" aria-label="${esc(t('地图：{n}，点一下换', 'Map: {n}, press for the next one', { n: tt(mapOf(app, state).name) }))}">${ico('map')}<span>${esc(tt(mapOf(app, state).name))}</span>${ico('right')}</button>`;
};

function playerCard(app) {
  const a = accountState(app), p = progressData(app);
  const inside = a.signedIn
    ? `${avatar(a.name)}<span class="fxm-id"><span class="fxm-name">${esc(a.name)}</span><span class="fx-bar"><i style="--v:${(p.xpInto / XP_PER_LEVEL).toFixed(3)}"></i></span></span><b class="fxm-lv fx-num">${p.level}</b>`
    : `${avatar('')}<span class="fxm-id"><span class="fxm-name">${esc(a.offline ? t('账号连不上', 'Offline') : t('登录', 'Sign in'))}</span></span>`;
  const label = a.signedIn ? t('个人资料，等级 {n}', 'Profile, level {n}', { n: p.level }) : t('登录', 'Sign in');
  return `<button type="button" class="fxm-me" data-act="go" data-id="profile" data-f="profile" title="${esc(label)}" aria-label="${esc(label)}">${inside}</button>`;
}

// a trial stands alone: there is no first game next to it, and in a sandboxed page no rooms either
const roomRows = (state, need, lock) => `<button type="button" class="fxm-line" data-act="host" data-f="host" ${need}>${ico('door')}<b>${esc(t('开房间', 'Open a room'))}</b><span class="fxm-tri">${lock}</span></button>
      <form class="fxm-line" data-form="join" ${need}>${ico('enter')}<input data-field="code" data-f="code" maxlength="200" spellcheck="false" autocomplete="off" placeholder="${esc(t('输入房间号', 'Room code'))}" value="${esc(state.code)}" aria-label="${esc(t('朋友的房间号', "A friend's room code"))}"><button type="submit" class="fxm-tri" data-f="join" title="${esc(t('加入', 'Join'))}" aria-label="${esc(t('加入', 'Join'))}">${lock}</button></form>`;

export function homeHtml(app, state) {
  const a = accountState(app), lock = !a.signedIn ? ico('lock') : ico('play'), need = a.signedIn ? '' : `title="${esc(t('需要登录', 'Sign-in needed'))}"`;
  return `<div class="fxm-page fxm-home">
    <nav class="fxm-icons">${iconBtn('go:loadout', 'rifle', t('装备库', 'Weapons'))}${iconBtn('lang', 'globe', t('English', '中文'))}${iconBtn('go:settings', 'sliders', t('设置', 'Settings'))}</nav>
    <main class="fxm-lead">${logo()}
      ${state.rejoin ? goBtn('rejoin', 'refresh', t('回到刚才那局', 'Back to the match')) : goBtn('bots', state.rules === 'duo' ? 'duo' : 'duel', t('开打', 'Play'))}
      <div class="fxm-setup">${modeControl(state.rules)}${levelControl(state.level)}${mapControl(app, state)}</div>
      ${ROOMS ? roomRows(state, need, lock) : ''}
      <div class="fxm-err" role="alert">${esc(state.joinError)}</div></main>
    <footer class="fxm-foot">${playerCard(app)}<span class="fx-row">${TRIAL ? '' : `<a class="fxm-ib" href="../" data-f="classic" title="${esc(t('旧版和僵尸模式', 'Classic version and zombies'))}" aria-label="${esc(t('旧版和僵尸模式', 'Classic version and zombies'))}">${ico('classic')}</a>`}${iconBtn('go:about', 'info', t('关于', 'About'))}</span></footer></div>`;
}

export const loadHtml = (app, state, load) => {
  const map = mapOf(app, state);
  return `<div class="fxm-page fxm-load" role="status"><main class="fxm-lead"><span class="fxm-loadicon">${ico(load.icon || (state.rules === 'duo' ? 'duo' : 'duel'))}</span><h2 class="fxm-big">${esc(load.text ? t(...load.text) : map ? tt(map.name) : '')}</h2><div class="fxm-run"><i></i></div>
    ${load.cancel ? `<button type="button" class="fx-btn is-ghost" data-act="back" data-f="cancel" data-auto="1">${ico('close')}${esc(t('取消', 'Cancel'))}</button>` : ''}</main></div>`;
};
export const aboutHtml = () => `<div class="fxm-about">${logo()}<p>${esc(t(...DISCLAIMER))}</p>${TRIAL ? '' : `<a class="fxm-line" href="../" data-f="classic">${ico('classic')}<b>${esc(t('旧版和僵尸模式', 'Classic version and zombies'))}</b><span class="fxm-tri">${ico('play')}</span></a>`}</div>`;
