// Browser check of the real mix, rendered offline. Owner: ui+audio.   node tools/shot.mjs --name audio --eval src/audio/mix.check.js
// Per scene: peak (must stay below 1), loudest 100 ms and left/right balance in dB.
const N = __next, out = {}; const S = N.app.settings;
const P = (id, team, pos) => ({ id, team, name: 'p' + id, pos, vel: [0, 0, 0], yaw: 0, pitch: 0, duck: 0, hp: 100, armor: 100, helmet: true, alive: true, slot: 1, weapons: { 1: { id: 'ak47', mag: 30, reserve: 90 }, 2: { id: 'usp', mag: 12, reserve: 24 }, 3: { id: 'knife' }, 4: [] } });
async function scene(name, sec, events, wall) {
  const c = new OfflineAudioContext(2, 48000 * sec, 48000), a = N.app.audio.fork(() => c), me = P(1, 0, [0, 0, 0]), foe = P(2, 1, [600, 0, 0]);
  const ctx = { meId: 1, me, remotes: new Map([[2, foe]]), profile: 'casual', view: { pos: [0, 64, 0], yaw: 0, pitch: 0 }, sim: { time: 0, players: new Map([[1, me], [2, foe]]), world: { visible: () => !wall }, rules: { state: { phase: 'live', until: 99 } } } };
  a.unlock(); if (wall === 'music') a.music('menu'); else a.update(0.016, ctx); const by = new Map(); for (const [t, e] of events) { const q = Math.round(t * 375) / 375; if (!by.has(q)) by.set(q, []); by.get(q).push(e); }
  for (const [t, l] of by) { const f = () => { for (const e of l) a.onEvent(e, ctx); }; if (t <= 0) f(); else c.suspend(t).then(() => { f(); c.resume(); }); }
  const b = await c.startRendering(), L = b.getChannelData(0), R = b.getChannelData(1); let pk = 0, m = 0, l = 0, r = 0, w = 0, bad = 0;
  for (let i = 0; i < L.length; i++) { const x = L[i], y = R[i]; if (!(Math.abs(x) < 9)) bad++; pk = Math.max(pk, Math.abs(x), Math.abs(y)); l += x * x; r += y * y; w += (x * x + y * y) / 2; if (i >= 4800) w -= (L[i - 4800] ** 2 + R[i - 4800] ** 2) / 2; m = Math.max(m, w / 4800); }
  out[name] = { peak: +pk.toFixed(3), loud: +(10 * Math.log10(m + 1e-12)).toFixed(1), LR: +(10 * Math.log10((l + 1e-12) / (r + 1e-12))).toFixed(1), ...(bad ? { bad } : {}) };
}
const sh = (id, weapon, x = 0, o) => ({ t: 'shot', id, weapon, from: [x, 64, 0], dir: [0, 0, -1], end: [x, 64, -900], impacts: [{ pos: [x, 64, -900], n: [0, 0, 1], mat: 'concrete', exit: false, player: 0 }], ...o });
const spray = (id, w, x) => Array.from({ length: 12 }, (_, i) => [i * 0.1, sh(id, w, x)]);
for (const w of ['ak47', 'm4a4', 'm4a1s', 'awp', 'deagle', 'usp', 'glock', 'mp9', 'nova', 'p250', 'mac10', 'ump45', 'p90', 'galil', 'famas', 'ssg08']) await scene('own ' + w, 1.6, [[0, sh(1, w)]]);
await scene('own ak spray', 2.4, spray(1, 'ak47')); await scene('foe ak 600 right', 1.6, [[0, sh(2, 'ak47', 600)]]); await scene('foe ak 600 wall', 1.6, [[0, sh(2, 'ak47', 600)]], true); await scene('foe ak 2500', 2, [[0, sh(2, 'ak47', 2500)]]);
const st = (d, o) => [[0, { t: 'step', id: 2, pos: [-d, 0, 0], mat: 'concrete', loud: true, ...o }]];
await scene('foe step 200 left', 0.6, st(200)); await scene('foe step 600 left', 0.6, st(600)); await scene('foe step 600 wall', 0.6, st(600), true); await scene('foe step 1000', 0.6, st(1000)); await scene('foe walk 200', 0.6, st(200, { loud: false })); await scene('own step', 0.6, [[0, { t: 'step', id: 1, pos: [0, 0, 0], mat: 'concrete', loud: true }]]);
const hu = (g, o) => ({ t: 'hurt', id: 2, by: 1, weapon: 'ak47', dmg: 30, armorDmg: 4, hp: 60, group: g, pos: [0, 64, -900], dir: [0, 0, -1], kill: false, ...o });
await scene('hit body', 0.6, [[0, hu('chest')]]); await scene('hit head', 0.8, [[0, hu('head')]]); await scene('ak + head', 1.4, [[0, sh(1, 'ak47')], [0, hu('head')]]); await scene('kill confirm', 0.8, [[0, { t: 'death', id: 2, by: 1, weapon: 'ak47' }]]);
const hot = [...spray(1, 'ak47'), ...spray(2, 'awp', 90), [0.2, { t: 'detonate', gid: 1, kind: 'he', pos: [80, 10, 0] }], [0.5, { t: 'detonate', gid: 2, kind: 'flash', pos: [60, 60, 0] }]]; await scene('worst case', 2.5, hot);
await scene('flash ring', 3, [[0, { t: 'blind', id: 1, by: 2, dur: 3, amount: 1 }]]); await scene('reload', 2.6, [[0, { t: 'reload', id: 1, weapon: 'ak47', dur: 2.4 }]]); await scene('fire', 3, [[0, { t: 'detonate', gid: 3, kind: 'fire', pos: [200, 0, 0] }]]);
await scene('menu music', 14, [], 'music');
return out;
