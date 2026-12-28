// The Play tab: gunplay profile, the three ways to start and the map card.
import { SCHEMA } from '../settings.js';
import { t, tt, esc, ico, cls } from './dom.js';
import { accountState } from './accountview.js';

export const LEVELS = [['新手', 'Beginner'], ['普通', 'Casual'], ['熟练', 'Regular'], ['高手', 'Expert']];

// a small top-down drawing made from the map's own brushes
function mapSketch(map) {
  const bb = map.bounds, solid = (map.brushes || []).filter((b) => b.type !== 'convex' && b.min && !b.clip);
  if (!solid.length) return '';
  const min = bb ? bb.min : [0, 1, 2].map((i) => Math.min(...solid.map((b) => b.min[i]))), max = bb ? bb.max : [0, 1, 2].map((i) => Math.max(...solid.map((b) => b.max[i])));
  const w = max[0] - min[0], h = max[2] - min[2];
  const rects = solid.filter((b) => b.max[1] - b.min[1] > 30 && (b.max[0] - b.min[0]) * (b.max[2] - b.min[2]) < w * h * 0.6).slice(0, 300)
    .map((b) => `<rect x="${(b.min[0] - min[0]).toFixed(0)}" y="${(b.min[2] - min[2]).toFixed(0)}" width="${(b.max[0] - b.min[0]).toFixed(0)}" height="${(b.max[2] - b.min[2]).toFixed(0)}"/>`).join('');
  const dots = (map.spawns || []).map((l, team) => (l[0] ? `<circle cx="${l[0].pos[0] - min[0]}" cy="${l[0].pos[2] - min[2]}" r="${w / 34}" fill="${team ? '#d9a441' : '#7fa8d6'}"/>` : '')).join('');
  return `<svg viewBox="0 0 ${w.toFixed(0)} ${h.toFixed(0)}" preserveAspectRatio="xMidYMid meet" aria-hidden="true"><g fill="rgba(255,255,255,.3)">${rects}</g>${dots}</svg>`;
}

export function playHtml(app, state, news = []) {
  const profile = app.settings.get('profile'), opts = SCHEMA.profile.options, cur = opts.find((o) => o.value === profile) || opts[0];
  const maps = Object.values(app.MAPS || {}), map = maps.find((m) => m.id === state.map) || maps[0], a = accountState(app);
  const lock = !a.signedIn ? `<span class="fx-hint">${esc(a.offline ? t('联机需要账号服务器，暂时连不上', 'Online play needs the account server, which is unreachable') : t('需要登录账号', 'Sign-in required'))}</span>` : '';
  const newsHtml = news.length ? `<ul class="fxm-news">${news.map(([h, b]) => `<li><span>${esc(t(...h))}</span><span class="fx-over">${esc(t(...b))}</span></li>`).join('')}</ul>` : '';
  return `<div class="fxm-play">
    <section class="fx-panel fxm-hero">
      <div class="fxm-hero-head">
        <div class="fx-col"><h2 class="fx-h2">${ico('bot')} ${esc(t('人机对战', 'Play vs Bots'))}</h2><span class="fx-dim">${esc(t('一对一 · 先到 9 分 · 8 回合后换边', '1v1 · First to 9 · Sides swap after 8'))}</span></div>
        <div class="fx-seg">${opts.map((o) => `<button type="button" data-act="profile" data-id="${o.value}" data-f="profile-${o.value}" class="${cls(o.value === profile && 'is-on')}" aria-pressed="${o.value === profile}">${esc(tt(o.label))}</button>`).join('')}</div>
      </div>
      <div class="fxm-hero-grid">
        ${map ? `<div class="fxm-map">${mapSketch(map)}<div class="fx-col fx-grow"><span class="fx-over">${esc(t('地图', 'Map'))}</span><h3 class="fx-h3">${esc(tt(map.name))}</h3>
          <div class="fxm-chips">${maps.length > 1 ? maps.map((m) => `<button type="button" class="${cls('fx-btn is-sm', m.id === map.id && 'is-on')}" data-act="map" data-id="${esc(m.id)}" data-f="map-${esc(m.id)}">${esc(tt(m.name))}</button>`).join('')
    : `<span class="fx-chip">${esc(t('决斗', 'Duel'))}</span><span class="fx-chip">${esc(t('每回合 1:40', '1:40'))}</span>`}</div></div></div>` : ''}
        <div class="fx-col fx-gap2"><span class="fx-over">${esc(t('难度', 'Difficulty'))}</span>
          <div class="fxm-levels" role="group" aria-label="${esc(t('难度', 'Difficulty'))}">${LEVELS.map((l, i) => `<button type="button" class="${cls('fx-btn is-sm', i === state.level && 'is-on')}" data-act="level" data-id="${i}" data-f="level-${i}" aria-pressed="${i === state.level}">${esc(t(...l))}</button>`).join('')}</div>
        </div>
      </div>
      <button type="button" class="fx-btn is-primary is-lg is-block" data-act="bots" data-f="bots">${ico('play')}${esc(t('开始对战', 'Play'))}</button>
    </section>
    <section class="fx-panel fxm-online">
      <div class="fx-row fx-between fx-wrap"><h3 class="fx-h3">${ico('users')} ${esc(t('联机房间', 'Online Room'))}</h3>${lock}</div>
      <div class="fxm-online-row">
        <button type="button" class="fx-btn is-lg" data-act="host" data-f="host">${ico('plus')}${esc(t('创建房间', 'Create room'))}</button>
        <form class="fxm-join" data-form="join">
          <input class="fx-input is-code" data-field="code" data-f="code" maxlength="200" spellcheck="false" autocomplete="off" placeholder="${esc(t('输入房间号', 'ROOM CODE'))}" value="${esc(state.code)}" aria-label="${esc(t('房间号', 'Room code'))}">
          <button type="submit" class="fx-btn is-lg" data-f="join">${esc(t('加入', 'Join'))}</button>
        </form>
      </div>
      ${state.joinError ? `<div class="fxm-err" role="alert">${esc(state.joinError)}</div>` : ''}
    </section>
    <details class="fxm-more">
      <summary>${esc(t('更新与规则', 'Updates & rules'))}</summary>
      <div class="fxm-more-body"><p class="fx-dim" style="margin:0">${esc(tt(cur.hint))}</p>${newsHtml}</div>
    </details>
  </div>`;
}
