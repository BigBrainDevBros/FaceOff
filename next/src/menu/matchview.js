// The pages around a match: the room, the pause menu, the result and the one-question page.
import { t, esc, ico, cls, num } from './dom.js';
import { accountState, progressData, xpBar } from './accountview.js';
import { goBtn, iconBtn, levelControl } from './homeview.js';

export const rulesOf = (app) => app.session?.rules || (app.sim?.rules.config?.teamSize > 1 ? 'duo' : 'duel');
/** Who sits where: from the session when it tells, otherwise read off the match itself. Always 2 x team size. */
export function seatsOf(app) {
  const s = app.session, sim = app.sim; if (s?.seats) return s.seats();
  const size = sim.rules.config?.teamSize || 1, out = [];
  for (const team of [0, 1]) {
    const list = [...sim.players.values()].filter((p) => p.team === team).sort((a, b) => (a.seat ?? 0) - (b.seat ?? 0) || a.id - b.id);
    for (let i = 0; i < Math.max(size, list.length); i++) { const p = list[i]; out.push(p ? { team, seat: i, id: p.id, name: p.name, bot: !!p.bot, me: p.id === s.meId, host: s.kind !== 'local' && (p.id === s.meId) === (s.kind === 'host'), ping: 0, state: 'ok' } : { team, seat: i, id: 0, name: '', bot: false, me: false, host: false, ping: 0, state: 'ok' }); }
  }
  return out;
}
export const seatIcon = (q) => (!q.id ? 'plus' : q.state === 'lost' ? 'cutoff' : q.bot ? 'bot' : 'user');

function seatHtml(q, canSit) {
  const label = !q.id ? t('空位', 'Open') : q.name, extra = q.host ? ico('crown') : q.id && !q.bot && !q.me && q.ping ? `<span class="fx-over fx-num">${Math.round(q.ping)}</span>` : '';
  const what = !q.id ? t('空位', 'Open seat') : q.state === 'lost' ? t('{n} 掉线了', '{n} lost the connection', { n: q.name }) : q.host ? t('{n}，房主', '{n}, host', { n: q.name }) : q.name;
  const cl = cls('fxm-seat', `is-${q.team ? 'b' : 'a'}`, q.me && 'is-me', !q.id && 'is-free', q.state === 'lost' && 'is-lost');
  const inside = `${ico(seatIcon(q))}<b>${esc(label)}</b>${extra}`;
  return canSit && !q.me && (!q.id || q.bot) ? `<button type="button" class="${cl}" data-act="sit" data-id="${q.team}" data-f="sit-${q.team}-${q.seat}" title="${esc(t('坐到这边', 'Move to this side'))}">${inside}</button>` : `<div class="${cl}" title="${esc(what)}">${inside}</div>`;
}

export function lobbyHtml(app, { code, link, level }) {
  const s = app.session, host = s.kind === 'host', duo = rulesOf(app) === 'duo', seats = seatsOf(app), wait = !!(s.sim.rules.state.wait), canSit = typeof s.sit === 'function';
  const people = seats.filter((q) => q.id && !q.bot).length, side = (k) => `<div class="fxm-bench">${seats.filter((q) => q.team === k).map((q) => seatHtml(q, canSit)).join('')}</div>`;
  const start = host && wait && typeof s.begin === 'function' && (duo || people > 1);
  return `<div class="fxm-page fxm-lobby"><header class="fxm-head">${iconBtn('back', 'back', host ? t('关闭房间', 'Close the room') : t('离开房间', 'Leave the room'))}<span class="fx-grow"></span>${iconBtn('go:settings', 'sliders', t('设置', 'Settings'))}</header>
    <main class="fxm-lead"><button type="button" class="fxm-code5" data-act="copycode" data-f="copycode" title="${esc(t('点一下复制房间号', 'Press to copy the code'))}">${esc(code || '·····')}</button>
      ${link ? `<button type="button" class="fxm-line is-slim" data-act="copylink" data-f="copylink">${ico('link')}<b>${esc(t('复制邀请链接', 'Copy invite link'))}</b><span class="fxm-tri">${ico('copy')}</span></button>` : ''}
      <div class="fxm-benches">${side(0)}<span class="fxm-versus">${ico(duo ? 'duo' : 'duel')}</span>${side(1)}</div>
      ${start ? goBtn('begin', 'play', t('开打', 'Start')) : goBtn('resume', 'crosshair', t('先热身', 'Warm up'))}
      <div class="fxm-setup">${host && duo && s.setLevel ? levelControl(level) : ''}${start ? '' : `<span class="fxm-wait"><span class="fx-spin"></span>${esc(host ? t('等朋友进来', 'Waiting for a friend') : t('等房主开打', 'Waiting for the host'))}</span>`}${start ? iconBtn('resume', 'crosshair', t('先热身', 'Warm up')) : ''}</div></main></div>`;
}

const scoreHtml = (app) => {
  const r = app.sim.rules.state, me = app.me; if (!me) return '';
  return `<div class="fxm-score fx-num"><b class="${me.team ? 'is-b' : 'is-a'}">${r.score[me.team]}</b><i>:</i><b class="${me.team ? 'is-a' : 'is-b'}">${r.score[1 - me.team]}</b></div>`;
};

export function pauseHtml(app, { code, reconnecting }) {
  const r = app.sim.rules.state, online = app.session.kind !== 'local';
  return `<div class="fxm-page fxm-pause"><main class="fxm-mid">${r.phase !== 'warmup' ? scoreHtml(app) : ''}
    ${reconnecting ? `<span class="fxm-err">${esc(reconnecting)}</span>` : online ? `<span class="fxm-wait">${ico('signal')}${esc(t('对局还在继续', 'The match goes on'))}</span>` : ''}
    ${goBtn('resume', 'play', t('继续', 'Resume'))}
    <div class="fxm-setup">${iconBtn('go:settings', 'sliders', t('设置', 'Settings'))}${online && code ? `<button type="button" class="fxm-ib is-wide" data-act="copylink" data-f="copylink" title="${esc(t('复制邀请链接', 'Copy invite link'))}">${ico('link')}<b>${esc(code)}</b></button>` : ''}${iconBtn('leave', 'exit', t('离开比赛', 'Leave match'))}</div></main></div>`;
}

export function resultHtml(app, { asked, rounds }) {
  const r = app.sim.rules.state, me = app.me; if (!me) return '';
  const online = app.session.kind !== 'local', won = r.winner === me.team, draw = r.winner < 0, a = accountState(app), p = progressData(app), last = a.signedIn && p.history?.[p.history.length - 1];
  const list = [...app.sim.players.values()], order = (x, y) => y.stats.kills - x.stats.kills || y.stats.damage - x.stats.damage || x.id - y.id, others = list.filter((q) => q.id !== me.id && !q.bot).length;
  const row = (q) => `<tr class="${cls(q.id === me.id && 'is-me', q.team ? 'is-b' : 'is-a')}"><td><span class="fxm-pname">${ico(q.bot ? 'bot' : 'user')}<b>${esc(q.name)}</b>${q.id === r.mvp ? `<span class="fxm-star" title="${esc(t('本场最佳', 'Match MVP'))}">${ico('star')}</span>` : ''}</span></td><td>${q.stats.kills}</td><td>${q.stats.deaths}</td><td>${num(q.stats.damage)}</td><td>${q.stats.kills ? Math.round((q.stats.headshots / q.stats.kills) * 100) : 0}%</td></tr>`;
  const head = (i, zh, en) => `<th title="${esc(t(zh, en))}" aria-label="${esc(t(zh, en))}">${ico(i)}</th>`;
  const waiting = asked && online, gone = online && !others;
  return `<div class="fxm-page fxm-result ${won ? 'is-won' : 'is-lost'}"><main class="fxm-mid is-wide"><h2 class="fxm-verdict">${esc(draw ? t('平局', 'Draw') : won ? t('胜利', 'Victory') : t('失败', 'Defeat'))}</h2>${scoreHtml(app)}
    ${rounds.length ? `<div class="fxm-rounds" aria-hidden="true">${rounds.map((h) => `<i class="${h.won > 0 ? 'is-won' : h.won < 0 ? 'is-lost' : ''}">${ico(h.icon)}</i>`).join('')}</div>` : ''}
    <table class="fxm-table fx-num"><tr><th></th>${head('skull', '击倒', 'Kills')}${head('close', '阵亡', 'Deaths')}${head('fire', '伤害', 'Damage')}${head('headshot', '爆头率', 'Headshots')}</tr>${[me.team, 1 - me.team].map((k) => list.filter((q) => q.team === k).sort(order).map(row).join('')).join('<tr class="is-gap"><td colspan="5"></td></tr>')}</table>
    ${a.signedIn ? `<div class="fxm-gain">${xpBar(p)}${last && last.dr ? `<span class="${last.dr > 0 ? 'fx-good-t' : 'fx-bad-t'} fx-num" title="${esc(t('段位分', 'Rating'))}">${ico('trophy')}${last.dr > 0 ? '+' : ''}${last.dr}</span>` : ''}</div>` : `<span class="fxm-wait">${ico('user')}${esc(t('没登录，这场不保存', 'Not signed in, not saved'))}</span>`}
    <div class="fxm-ends">${iconBtn('back', 'home', t('回首页', 'Home'))}${goBtn('again', 'refresh', gone ? t('对手走了', 'Opponent left') : waiting ? t('等对方点头', 'Waiting for a yes') : t('再来一局', 'Play again'), gone || waiting ? 'disabled' : '')}</div></main></div>`;
}

export const askHtml = (ask) => `<div class="fxm-page fxm-ask" role="alertdialog" aria-label="${esc(t(...ask.title))}"><main class="fxm-mid"><h2 class="fxm-big">${esc(t(...ask.title))}</h2>${ask.text ? `<p>${esc(t(...ask.text))}</p>` : ''}
  <div class="fxm-ends">${ask.only ? '' : `<button type="button" class="fx-btn is-lg" data-act="back" data-f="no" data-auto="1">${esc(t(...(ask.no || ['不了', 'No'])))}</button>`}<button type="button" class="fx-btn is-lg ${ask.danger ? 'is-danger' : 'is-primary'}" data-act="ok" data-f="ok" ${ask.only ? 'data-auto="1"' : ''}>${esc(t(...ask.ok))}</button></div></main></div>`;
