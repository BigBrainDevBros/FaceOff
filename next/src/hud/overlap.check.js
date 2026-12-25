// Browser check of the HUD with made-up match states of two a side. Owner: ui.
//   node tools/shot.mjs --name hud --q "s=play" --size 1920x1080 --eval src/hud/overlap.check.js
// s = play | low | freeze | end | death | board | scope | flash | none: the state left on screen for the picture. The result lists every pair of
// visible HUD boxes that intersect, for all states at all sizes (expected: overlaps []), and the cost of update().
const N = __next, hud = N.hud, ui = document.getElementById('ui'), want = new URLSearchParams(location.search).get('s') || 'play';
N.app.leave(true); N.app.menu.hide(); const realUpdate = hud.update; for (const c of ui.children) if (c !== hud.el) c.style.display = 'none';
if (want !== 'none') document.getElementById('view').style.background = 'linear-gradient(#a9bfd0 0 42%,#8d8574 42% 60%,#6d675c 60%)';
const P = (id, team, name, o) => ({ id, team, name, bot: id > 1, pos: [0, 0, 0], vel: [0, 0, 0], yaw: 0, pitch: 0, onGround: true, duck: 0, hp: 100, armor: 87, helmet: true, alive: true, money: 12850, slot: 1, lastSlot: 2, punch: [0, 0], scope: 0, weapons: { 1: { id: 'ak47', mag: 30, reserve: 90 }, 2: { id: 'usp', mag: 12, reserve: 24 }, 3: { id: 'knife', mag: 0, reserve: 0 }, 4: ['flash', 'flash', 'smoke', 'he'] }, stats: { kills: 11, deaths: 6, assists: 0, damage: 1384, headshots: 6, mvps: 5 }, fire: {}, ...o });
let clock = 100;
function make(kind) {
  hud.setVisible(false); hud.setVisible(true); clock += 100;
  const a = P(1, 0, '\u957f\u540d\u5b57\u7684\u73a9\u5bb6\u4e00\u4e8c\u4e09\u56db'), b = P(2, 1, 'BOT Wintersmith', { stats: { kills: 6, deaths: 11, assists: 0, damage: 902, headshots: 1, mvps: 2 } });
  const c = P(3, 0, 'BOT Very Long Name Here', { hp: 22 }), d = P(4, 1, '\u5c0f\u7070', { alive: false }); c.pos = [-60, 0, 400]; d.pos = [90, 0, 200];
  a.pos = [40, 0, 700]; b.pos = [40, 0, 250]; const state = { phase: 'live', until: 78, round: 14, score: [8, 5], lossStreak: [0, 0], winner: -1, reason: '', mvp: 1, zone: { id: 'z', i: 0, openAt: 0, open: true, hold: [6, 3], owner: 0, contested: true } };
  const sim = { time: 0, profile: 'casual', mode: 'duel', grenades: [{ gid: 1, kind: 'smoke', by: 1, pos: [-200, 0, 500], state: 'fly', t: 1 }], players: new Map([[1, a], [2, b], [3, c], [4, d]]), world: { visible: () => true }, map: { ...N.app.MAPS.yard, zones: [{ id: 'z', name: { zh: '\u4e2d\u95f4\u96c6\u88c5\u7bb1', en: 'Container stack' }, min: [-200, 0, -200], max: [200, 200, 200] }], name: { zh: '\u8d27\u573a', en: 'Yard' }, callouts: [{ name: { zh: '\u4e2d\u95f4\u96c6\u88c5\u7bb1\u901a\u9053', en: 'Container lane' }, min: [-999, 0, -999], max: [999, 99, 999] }] }, rules: { state, config: { winAt: 9 }, buyStatus: () => ({ ok: true, left: 14 }) } };
  const ctx = { sim, me: a, meId: 1, view: { pos: [40, 64, 700], yaw: 0, pitch: 0, fov: 90 }, now: clock, settings: N.app.settings, ping: 34, fps: 144, profile: 'casual', spectating: 0, remotes: new Map([[2, b], [3, c], [4, d]]) };
  const ev = (e) => hud.onEvent(e, ctx), kill = (id, by, o) => ev({ t: 'death', id, by, weapon: 'ak47', head: false, wall: false, assist: 0, ...o });
  for (let i = 0; i < 13; i++) ev({ t: 'roundend', winner: i % 3 ? 0 : 1, reason: i % 4 ? 'elim' : 'time', score: [0, 0], mvp: 1 });
  ev({ t: 'phase', phase: 'freeze', round: 14, dur: 8 }); a.weapons[1].mag = 5;
  ctx.now += 10; ev({ t: 'phase', phase: 'live', round: 14, dur: 100 });
  for (let i = 0; i < 2; i++) ev({ t: 'chat', id: 1 + i, text: '\u8fd9\u4e00\u6761\u804a\u5929\u6d88\u606f\u5f88\u957f\u5f88\u957f\uff0c\u7528\u6765\u68c0\u67e5\u6362\u884c\u4ee5\u540e\u4f1a\u4e0d\u4f1a\u76d6\u4f4f\u4e0b\u9762\u7684\u751f\u547d\u503c\uff0c\u518d\u957f\u4e00\u70b9\u70b9\u3002' });
  for (let i = 0; i < 4; i++) kill(1 + (i & 1), 2 - (i & 1), { head: i > 1, wall: i === 2, smoke: i === 2, noscope: i === 3 });
  ev({ t: 'hurt', id: 2, by: 1, dmg: 111, hp: 0, group: 'head', kill: true, dir: [0, 0, -1] }); ev({ t: 'hurt', id: 1, by: 2, dmg: 27, hp: 73, group: 'chest', dir: [1, 0, 0.4] }); a.hp = 73;
  if (kind === 'end' || kind === 'death') { ev({ t: 'roundend', winner: kind === 'end' ? 0 : 1, reason: 'elim', score: [9, 5], mvp: kind === 'end' ? 1 : 2 }); state.phase = 'end'; state.until = 4; }
  if (kind === 'death') { a.alive = false; a.hp = 0; b.hp = 41; kill(1, 2, { head: true }); ctx.spectating = 3; }
  if (kind === 'low') { document.querySelector('.h-say').classList.remove('h-off'); a.hp = 12; a.weapons[1].mag = 0; }
  if (kind === 'freeze') { state.phase = 'freeze'; state.until = 6; state.zone.open = false; ev({ t: 'sideswap' }); }
  if (kind === 'scope') { a.weapons[1] = { id: 'awp', mag: 4, reserve: 30 }; a.scope = 1; a.vel = [0, 0, 0]; }
  if (kind === 'flash') ev({ t: 'blind', id: 1, by: 2, dur: 3, amount: 1 });
  if (kind === 'board') dispatchEvent(new KeyboardEvent('keydown', { code: 'Tab' }));
  return ctx;
}
const boxes = () => [...hud.el.querySelectorAll('[data-box]')].map((n) => [n.dataset.box, n.getBoundingClientRect()]).filter(([, r]) => r.width > 1 && r.height > 1);
const overlaps = [], outside = [];
const sizes = [[960, 540], [1024, 576], [1280, 720], [1366, 768], [1920, 1080], [2560, 1080], [1024, 768], [3840, 2160]], radarSeen = new Set();
for (const lang of ['zh', 'en']) for (const ui1 of [1, 1.25]) for (const [w, h] of sizes) {
  N.app.settings.all().uiScale = ui1; N.app.settings.set('lang', lang); ui.style.width = w + 'px'; ui.style.height = h + 'px'; dispatchEvent(new Event('resize'));
  for (const kind of ['play', 'low', 'freeze', 'end', 'death', 'board']) {
    const c = make(kind); for (let i = 0; i < 3; i++) { c.now += 0.02; realUpdate(0.016, c); }
    const B = boxes(), o = ui.getBoundingClientRect(); if (B.some(([n]) => n === 'radar')) radarSeen.add(kind); if (B.length < 4) outside.push(`${kind}: only ${B.length} boxes`);
    for (let i = 0; i < B.length; i++) { const [n, r] = B[i]; if (r.left < o.left - 1 || r.top < -1 || r.right > o.left + w + 1 || r.bottom > h + 1) outside.push(`${lang} ${w}x${h}@${ui1} ${kind} ${n}`); for (let j = i + 1; j < B.length; j++) { const [m, q] = B[j]; if (r.left < q.right - 1 && q.left < r.right - 1 && r.top < q.bottom - 1 && q.top < r.bottom - 1) overlaps.push(`${lang} ${w}x${h}@${ui1} ${kind}: ${n} x ${m}`); } }
  }
}
N.app.settings.all().uiScale = 1; N.app.settings.set('lang', new URLSearchParams(location.search).get('lang') || 'zh'); ui.style.width = ui.style.height = ''; dispatchEvent(new Event('resize'));
const f = make('play'); f.sim.profile = 'competitive'; f.me.punch = [0.05, 0.02]; f.me.fire = { heat: 0, air: 0, scopeT: 0 }; realUpdate(0.016, f); const follow = document.querySelector('.h-cross').style.transform; f.me.punch = [0, 0]; realUpdate(0.016, f); const centred = document.querySelector('.h-cross').style.transform;
const c = make('play'); realUpdate(0.016, c); const t0 = performance.now(); for (let i = 0; i < 1000; i++) { c.now += 0.004; c.sim.time += 0.004; c.view.yaw += 0.01; c.me.punch[0] = i * 1e-5; realUpdate(0.004, c); } const ms = (performance.now() - t0) / 1000;
if (want !== 'none') { const s = make(want); for (let i = 0; i < 60; i++) { s.now += 0.01; realUpdate(0.01, s); } hud.update = () => {}; }
return { overlaps, outside, updateMs: +ms.toFixed(4), follow, centred, radarIn: [...radarSeen] };
