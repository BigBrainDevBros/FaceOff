// The score table that is on screen while the scoreboard key is held. Returns HTML. Owner: ui.
import { icon } from '../ui/icons.js';
import { t, tt } from '../i18n.js';
import { hsPct, roundsFor } from './model.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
export const ico = (n) => `<span class="h-ico">${icon(n)}</span>`;
export const side = (team) => (team === 1 ? 'is-b' : 'is-a');
/** One square per finished round: colour = who won, picture = how. */
export const roundsHtml = (history, team) => roundsFor(history, team).map((r) => `<i class="${r.won > 0 ? side(team) : r.won < 0 ? side(1 - team) : ''}">${ico(r.icon)}</i>`).join('');

/** lost = ids of players whose connection is gone */
export function boardHtml(ctx, { target, history, lost }) {
  const S = ctx.sim, st = S.rules.state, me = ctx.me, all = [...S.players.values()];
  const head = (i, zh, en) => `<span aria-label="${esc(t(zh, en))}">${ico(i)}</span>`;
  const ping = (p) => { const v = p.id === me.id ? ctx.ping : p.ping != null ? p.ping : S.players.size === 2 ? ctx.ping : 0; return lost.has(p.id) ? ico('cutoff') : p.bot ? ico('bot') : v ? Math.round(v) : ''; };
  const row = (p) => `<div class="o-row${p.id === me.id ? ' is-me' : ''}${p.alive ? '' : ' is-dead'}"><span class="n">${p.alive ? '' : ico('skull')}<b>${esc(p.name)}</b></span><span class="m">${p.team === me.team ? '$' + p.money : ''}</span><span>${p.stats.kills}</span><span>${p.stats.deaths}</span><span>${p.stats.assists}</span><span>${Math.round(p.stats.damage)}</span><span>${hsPct(p.stats)}%</span><span>${ping(p)}</span></div>`;
  const team = (k) => `<div class="o-team ${side(k)}"><div class="o-num">${st.score[k]}</div><div>${all.filter((p) => p.team === k).sort((a, b) => b.stats.kills - a.stats.kills || b.stats.damage - a.stats.damage).map(row).join('') || `<div class="o-row"><span class="n h-dim">${esc(t('等人加入', 'Waiting for a player'))}</span></div>`}</div></div>`;
  return `<div class="o-head"><b>${esc(tt(S.map.name))}</b><span class="o-goal">${ico('flag')}${target}</span></div>
<div class="o-cols"><div class="o-row is-h"><span></span>${head('money', '金钱', 'Money')}${head('elim', '击倒', 'Kills')}${head('close', '阵亡', 'Deaths')}${head('assist', '助攻', 'Assists')}${head('fire', '伤害', 'Damage')}${head('headshot', '爆头率', 'Headshots')}${head('signal', '延迟', 'Ping')}</div></div>${team(me.team)}${team(1 - me.team)}${history.length ? `<div class="o-rounds">${roundsHtml(history.slice(-20), me.team)}</div>` : ''}`;
}
