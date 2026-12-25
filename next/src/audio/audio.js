// Game audio: plays the synthesised sounds of synth.js in space. Owner: ui+audio.
//   const a = createAudio(settings); a.unlock() after a click; a.onEvent(e, ctx); a.update(dt, ctx); a.ui('click'); a.music('menu' | 'off')
// Settings: volume, volumeEffects, volumeUi, volumeMusic (0..1). Distances are world units (inches).
import { SR, SOUNDS, variants, render, gunSpec, gunshot, gunTail, fireLoop } from './synth.js';
import { MATERIALS, U, clamp, dirFrom, eyeHeight } from '../shared.js';
import { statsFor } from '../sim/weapons.js';
import { kindOfWeapon } from '../hud/weaponicon.js';
import { marks, CYCLE } from '../viewmodel/clips.js';

const MAX_VOICES = 44, STEP_RANGE = 1300, SPEED = 13500; // units per second: sound travels, a far shot arrives late
export const stepGain = (d) => Math.pow(clamp(1 - d / STEP_RANGE, 0, 1), 1.2);
export const shotGain = (d, silent) => (silent ? Math.pow(clamp(1 - d / 2200, 0, 1), 1.6) : Math.max(0.16, 1 / (1 + Math.pow(d / 1100, 1.3))));
// closest approach of a bullet path to the ear: { d, k: 0..1 along the path, pos }
export function passBy(from, end, ear) {
  const v = [end[0] - from[0], end[1] - from[1], end[2] - from[2]], l2 = v[0] * v[0] + v[1] * v[1] + v[2] * v[2] || 1, k = ((ear[0] - from[0]) * v[0] + (ear[1] - from[1]) * v[1] + (ear[2] - from[2]) * v[2]) / l2, c = clamp(k, 0, 1), pos = [from[0] + v[0] * c, from[1] + v[1] * c, from[2] + v[2] * c];
  return { d: Math.hypot(pos[0] - ear[0], pos[1] - ear[1], pos[2] - ear[2]), k, pos };
}
// What a reload sounds like: the moments come from the hand clips, so sound and picture agree. [sound, how long it runs before its loudest click, level]
const FOLEY = { magout: ['magout', 0.01, 0.95], magin: ['magin', 0.036, 1], tap: ['magin', 0.036, 0.45], grab: ['cloth', 0.03, 0.6], shell: ['shell', 0.02, 1], bolt: ['bolt', 0.105, 1], boltback: ['boltback', 0.1, 1] };
/** -> [[sound, seconds from the start, level]...] for a reload of `dur` seconds; `empty`: the gun has to be cocked as well. */
export function reloadSounds(id, kind, empty, dur) {
  const out = kind === 'shotgun' || kind === 'knife' ? [] : [['cloth', 0.02 * dur, 0.8]];
  for (const [k, m] of marks(id, empty)) { if (m === 'boltback' && kind !== 'sniper') continue; let [n, lead, level] = FOLEY[m] || []; if (!n) continue; if (m === 'bolt') { if (kind === 'pistol') n = 'slide', lead = 0.07; else if (kind === 'sniper') n = 'boltfwd', lead = 0.075; } out.push([n, Math.max(0, k * dur - lead), level]); }
  return out;
}

export function createAudio(settings, makeCtx) {
  let C = null, master, fx, muffle, uiBus, musicBus, ear = { pos: [0, 0, 0], yaw: 0 }, seenAt = -1e9, auto = true;
  const store = new Map(), voices = [], loops = new Map(), pending = new Set(), kills = new Map();
  const vol = (k, d) => { const v = settings.get(k); return typeof v === 'number' ? v : d; };
  const curve = (v) => v * v; // sliders feel even

  // ---- sound store: arrays first, AudioBuffers once there is a context ----
  function sample(key) {
    let s = store.get(key); if (s) return s;
    const [name, v] = key.split('#');
    if (name.startsWith('gun:')) { const [, id, kind, sil] = name.split(':'), p = gunSpec(id, kind, sil === '1'); const a = gunshot(p, +v + 1); s = { ch: [a] }; }
    else if (name.startsWith('tail:')) { const [, id, kind, sil] = name.split(':'), p = gunSpec(id, kind, sil === '1'), c = sample(`gun:${id}:${kind}:${sil}#0`).ch[0]; s = { ch: [gunTail(p, 1, c), gunTail(p, 2, c)] }; }
    else s = { ch: [name === 'fireloop' ? fireLoop() : render(name, +v)] };
    store.set(key, s); return s;
  }
  function buffer(key, mono) {
    const s = sample(key), f = mono ? 'm' : 'b'; if (s[f]) return s[f];
    const ch = mono ? s.ch.slice(0, 1) : s.ch, b = C.createBuffer(ch.length, ch[0].length, SR); ch.forEach((x, i) => b.copyToChannel(x, i)); return (s[f] = b);
  }
  const pick = (name) => `${name}#${Math.floor(Math.random() * Math.max(1, variants(name)))}`;
  // everything common is prepared in small steps while the menu is open, so no sound is computed in a fight
  const queue = []; for (const n of ['click', 'hover', 'back', ...Object.keys(SOUNDS)]) for (let v = 0; v < variants(n); v++) queue.push(`${n}#${v}`); queue.push('fireloop#0');
  const known = new Set(), gunKeys = (id, sil) => { const k = `${id}:${kindOfWeapon(id)}:${sil ? 1 : 0}`; return [0, 1, 2].map((v) => `gun:${k}#${v}`).concat(`tail:${k}#0`); };
  const prepareGun = (id, sil) => { const k = id + (sil ? 1 : 0); if (!id || known.has(k)) return; known.add(k); queue.unshift(...gunKeys(id, sil)); work(); };
  let working = false;
  function work() { if (working || !queue.length) return; working = true; setTimeout(() => { working = false; const t0 = performance.now(); while (queue.length && performance.now() - t0 < 4) sample(queue.shift()); work(); }, 12); }
  if (typeof document !== 'undefined') work();

  function start() {
    try { C = makeCtx ? makeCtx() : new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' }); } catch { return false; }
    master = C.createGain(); const lim = C.createDynamicsCompressor(), post = C.createGain(), clip = C.createWaveShaper();
    lim.threshold.value = -8; lim.knee.value = 6; lim.ratio.value = 16; lim.attack.value = 0.001; lim.release.value = 0.09; post.gain.value = 0.72; // takes back the make-up gain of the compressor
    const cv = new Float32Array(1025); for (let i = 0; i < 1025; i++) { const x = i / 512 - 1, a = Math.abs(x); cv[i] = Math.sign(x) * (a < 0.8 ? a : 0.8 + 0.17 * Math.tanh((a - 0.8) / 0.17)); } clip.curve = cv;
    master.connect(lim); lim.connect(post); post.connect(clip); clip.connect(C.destination);
    fx = C.createGain(); muffle = C.createBiquadFilter(); muffle.type = 'lowpass'; muffle.frequency.value = 20000; muffle.Q.value = 0.5; fx.connect(muffle); muffle.connect(master);
    uiBus = C.createGain(); uiBus.connect(master); musicBus = C.createGain(); musicBus.connect(master); levels(true); return true;
  }
  function levels(now) { if (!C) return; const set = (n, v) => (now ? (n.gain.value = v) : n.gain.setTargetAtTime(v, C.currentTime, 0.03)); set(master, curve(vol('volume', 0.7)) * 1.9); set(fx, curve(vol('volumeEffects', 1))); set(uiBus, curve(vol('volumeUi', 0.8)) * 1.3); set(musicBus, curve(vol('volumeMusic', 0.5))); }
  if (settings.on) settings.on((k) => { if (/^volume/.test(k)) levels(); });

  // ---- voices ----
  function drop(v) { const i = voices.indexOf(v); if (i >= 0) voices.splice(i, 1); }
  // o: { pos, gain, prio 0..3, delay, rate, lp (Hz), bus, group, max }
  function play(key, o = {}) {
    if (!C || !(o.gain > 0.004 || o.gain === undefined)) return null;
    if (C.state === 'suspended' && !makeCtx) return null;
    const prio = o.prio ?? 1, group = o.group;
    if (group) { const same = voices.filter((v) => v.group === group); if (same.length >= (o.max || 6)) same[0].stop(); }
    if (voices.length >= MAX_VOICES) { let low = null; for (const v of voices) if (!low || v.prio < low.prio) low = v; if (low.prio > prio) return null; low.stop(); }
    const src = C.createBufferSource(), g = C.createGain(), t = C.currentTime + (o.delay || 0); src.buffer = buffer(key, !!o.pos); src.playbackRate.value = o.rate || 1; src.loop = !!o.loop;
    g.gain.value = o.gain ?? 1; let head = src; const nodes = [src, g];
    if (o.lp && o.lp < 18000) { const f = C.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = o.lp; f.Q.value = 0.4; head.connect(f); head = f; nodes.push(f); }
    head.connect(g); head = g;
    if (o.pos) { const p = C.createPanner(); p.panningModel = prio >= 2 ? 'HRTF' : 'equalpower'; p.distanceModel = 'linear'; p.rolloffFactor = 0; setPos(p, o.pos); head.connect(p); head = p; nodes.push(p); }
    head.connect(o.bus || fx);
    const v = { prio, group, src, g, nodes, stop(f = 0.012) { drop(v); try { g.gain.setTargetAtTime(0, C.currentTime, f / 3); src.stop(C.currentTime + f * 2); } catch {} } };
    src.onended = () => { drop(v); for (const n of nodes) n.disconnect(); }; src.start(t); voices.push(v); return v;
  }
  function setPos(p, w) { if (p.positionX) { p.positionX.value = w[0] * U; p.positionY.value = w[1] * U; p.positionZ.value = w[2] * U; } else p.setPosition(w[0] * U, w[1] * U, w[2] * U); }

  // Position -> level and tone: distance, air, walls, and a slightly duller sound from behind
  function space(ctx, pos, gainAt, { air = 1 } = {}) {
    const dx = pos[0] - ear.pos[0], dy = pos[1] - ear.pos[1], dz = pos[2] - ear.pos[2], d = Math.hypot(dx, dy, dz); let gain = gainAt(d), lp = 20000 / (1 + (d * air) / 900);
    if (gain <= 0.004) return null;
    let seen = d < 48; const W = ctx.sim.world;
    if (!seen && W && W.visible) seen = W.visible(ear.pos, [pos[0], pos[1] + 6, pos[2]]) || W.visible(ear.pos, [pos[0], pos[1] + 48, pos[2]]);
    if (!seen) { lp = Math.min(lp, 1900); gain *= 0.72; }
    const f = dirFrom(ear.yaw, 0); if (d > 40 && (dx * f[0] + dz * f[2]) / d < -0.35) lp = Math.min(lp, 9500);
    return { gain, lp, d, delay: d / SPEED };
  }
  const near = (range, k = 1) => (d) => Math.pow(clamp(1 - d / range, 0, 1), k);
  function world(ctx, name, pos, gainAt, o = {}) { const s = space(ctx, pos, gainAt, o); if (!s) return null; return play(name.includes('#') ? name : pick(name), { pos, lp: s.lp, gain: s.gain * (o.level ?? 1), rate: 0.97 + Math.random() * 0.06, prio: 1, ...o, delay: (o.delay || 0) + (o.late ? s.delay : 0) }); }
  // `own` sounds are heard in the head; others where they happen
  const by = (ctx, id, name, gainAt, o = {}) => { if (id === ctx.meId) return play(pick(name), { gain: (o.level ?? 1) * (o.own ?? 1), delay: o.delay, prio: o.prio ?? 1, rate: 0.98 + Math.random() * 0.04, group: o.group, max: o.max }); const p = who(ctx, id); return p && world(ctx, name, [p.pos[0], p.pos[1] + (o.up ?? 44), p.pos[2]], gainAt, o); };
  const who = (ctx, id) => (ctx.remotes && ctx.remotes.get && ctx.remotes.get(id)) || ctx.sim.players.get(id);
  const later = (id, list) => { cancel(id); kills.set(id, list.filter(Boolean)); }; const cancel = (id) => { for (const v of kills.get(id) || []) v.stop(0.02); kills.delete(id); };

  function shot(e, ctx) {
    cancel(e.id); // firing breaks off a reload
    const kind = kindOfWeapon(e.weapon), sil = !!e.silenced, spec = gunSpec(e.weapon, kind, sil), quiet = spec.crack < 0.3, k = `${e.weapon}:${kind}:${sil ? 1 : 0}`, v = Math.floor(Math.random() * 3), own = e.id === ctx.meId, rate = 0.985 + Math.random() * 0.03;
    if (own) {
      play(`gun:${k}#${v}`, { gain: 1, prio: 3, rate, group: 'own', max: 5 }); play(`tail:${k}#0`, { gain: 1, prio: 2, rate, group: 'owntail', max: 4 });
    } else {
      const s = space(ctx, e.from, (d) => shotGain(d, quiet), { air: 0.55 });
      if (s) { const far = clamp(s.d / 2600, 0, 1); play(`gun:${k}#${v}`, { pos: e.from, gain: s.gain * 1.05, lp: s.lp, prio: 3, rate, delay: s.delay, group: 'g' + e.id, max: 4 }); play(`tail:${k}#0`, { pos: e.from, gain: s.gain * (1 + far * 1.6), lp: Math.min(9000, s.lp * 1.3), prio: 2, rate, delay: s.delay + 0.004, group: 't' + e.id, max: 3 }); }
      const m = passBy(e.from, e.end, ear.pos), hitMe = (e.impacts || []).some((i) => i.player === ctx.meId);
      if (!hitMe && m.d < 90 && m.k > 0.05 && ctx.me.alive) play(pick('whizz'), { pos: m.d < 6 ? undefined : m.pos, gain: 0.85 * (1 - m.d / 100), prio: 2, rate: 0.9 + Math.random() * 0.2, group: 'whizz', max: 3 });
    }
    let n = 0; for (const i of e.impacts || []) { if (i.player || i.exit || n > 2) continue; n++; const m = MATERIALS[i.mat] || {}; world(ctx, 'hit-' + (SOUNDS['hit-' + m.decal] ? m.decal : 'stone'), i.pos, near(1500, 2), { level: 0.7, group: 'impact', max: 8, prio: 0, late: true }); }
    if (kind === 'sniper' && e.weapon !== 'g3sg1' && e.weapon !== 'scar20') { const o = { level: 0.8, prio: 1, up: 50 }, k = CYCLE[e.weapon] ? CYCLE[e.weapon].dur / CYCLE.awp.dur : 1; later(e.id, [by(ctx, e.id, 'boltback', near(700), { ...o, delay: 0.42 * k }), by(ctx, e.id, 'boltfwd', near(700), { ...o, delay: 0.76 * k })]); }
    if (kind === 'shotgun' && !/xm/.test(e.weapon)) later(e.id, [by(ctx, e.id, 'pump', near(700), { level: 0.9, delay: 0.32 })]);
  }

  // Ears: a flash rings and dulls everything for a while
  let ring = null; function deafen(amount, dur) {
    if (!C) return; const t = C.currentTime;
    muffle.frequency.cancelScheduledValues(t); muffle.frequency.setValueAtTime(Math.max(400, 20000 * Math.pow(0.02, amount)), t); muffle.frequency.setValueAtTime(Math.max(400, 20000 * Math.pow(0.02, amount)), t + dur * 0.3); muffle.frequency.exponentialRampToValueAtTime(20000, t + dur);
    if (amount < 0.25) return; if (ring) ring.stop(); const g = C.createGain(), os = [3150, 4710].map((f, i) => { const o = C.createOscillator(), h = C.createGain(); o.frequency.value = f; h.gain.value = i ? 0.35 : 1; o.connect(h); h.connect(g); o.start(t); o.stop(t + dur + 0.3); return o; });
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.055 * amount, t + 0.05); g.gain.setTargetAtTime(0, t + dur * 0.35, dur * 0.22); g.connect(master); os[0].onended = () => { g.disconnect(); }; ring = { stop() { g.gain.cancelScheduledValues(C.currentTime); g.gain.setTargetAtTime(0, C.currentTime, 0.02); } };
  }

  function onEvent(e, ctx) {
    if (!C) return; hear(ctx); const me = ctx.meId, own = e.id === me;
    switch (e.t) {
      case 'shot': return void shot(e, ctx);
      case 'dryfire': return void by(ctx, e.id, 'dry', near(500), { own: 1, level: 0.9 });
      case 'reload': { const w = statsFor(e.weapon, ctx.profile), held = own && ctx.me.weapons && ctx.me.weapons[ctx.me.slot], d = e.dur || (w && w.reload) || 2; return void later(e.id, reloadSounds(e.weapon, kindOfWeapon(e.weapon), !!held && held.mag === 0, d).map(([n, t, l]) => by(ctx, e.id, n, near(900, 1.3), { delay: t, level: l, own: 0.55, prio: own ? 1 : 2, up: 48 }))); }
      case 'reloadcancel': return void cancel(e.id);
      case 'draw': cancel(e.id); prepareGun(e.weapon); return void by(ctx, e.id, kindOfWeapon(e.weapon) === 'knife' ? 'knifedraw' : 'draw', near(600), { level: 0.9 });
      case 'scope': return void by(ctx, e.id, 'scope', near(350), { level: e.level ? 1 : 0.7 });
      case 'swing': { by(ctx, e.id, 'swing', near(600), { rate: e.heavy ? 0.85 : 1, level: 0.9 }); if (e.hit === 'world') by(ctx, e.id, 'knifewall', near(1000), { delay: 0.05, level: 0.8 }); if (e.hit === 'player') by(ctx, e.id, 'stab', near(1000), { delay: 0.04 }); return; }
      case 'step': {
        const mat = (MATERIALS[e.mat] || MATERIALS.concrete).step, name = 'step-' + (SOUNDS['step-' + mat] ? mat : 'concrete'), quiet = !e.loud;
        if (own) return void play(pick(name), { gain: quiet ? 0.1 : 0.42, prio: 1, rate: 0.96 + Math.random() * 0.08, group: 'mystep', max: 2 });
        if (quiet) return; // walking and crouching are silent for the opponent, as players expect
        return void world(ctx, name, [e.pos[0], e.pos[1] + 2, e.pos[2]], stepGain, { prio: 3, level: 1.35, air: 0.6, group: 's' + e.id, max: 3 });
      }
      case 'jump': return void by(ctx, e.id, 'jump', stepGain, { own: 0.8, level: 1, prio: own ? 1 : 3, up: 4 });
      case 'land': { const k = clamp((e.speed || 0) / 600, 0.35, 1.1); if ((e.speed || 0) < 90) return; return void by(ctx, e.id, 'land', stepGain, { own: 0.75 * k, level: 0.8 + 0.4 * k, prio: own ? 1 : 3, up: 4 }); }
      case 'hurt': {
        const v = ctx.sim.players.get(e.id), helmet = v && (v.helmet || e.helmet), head = e.group === 'head', pos = e.pos || (v && v.pos); if (own && e.by !== me) return void (head && play(pick(helmet ? 'dink' : 'headflesh'), { gain: 0.75, prio: 3 }), play(pick('hurt'), { gain: 0.95, prio: 3, group: 'hurt', max: 3 }));
        if (!pos || e.weapon === 'fire') return; const name = head ? (helmet ? 'dink' : 'headflesh') : e.armorDmg > 0 ? 'kevlar' : 'flesh', mine = e.by === me;
        // the shooter gets a clear, distance-independent part besides the one at the target
        if (mine) play(pick(name), { gain: head ? 1.25 : 0.6, prio: 3, delay: 0.012, group: 'hit', max: 4 });
        world(ctx, name, pos, head ? near(3200, 1.2) : near(1400, 1.5), { prio: 2, level: mine ? 0.5 : 0.9, late: !mine }); return;
      }
      case 'death': { cancel(e.id); const v = ctx.sim.players.get(e.id); if (v) world(ctx, 'bodyfall', [v.pos[0], v.pos[1] + 8, v.pos[2]], near(1300, 1.3), { delay: 0.28, prio: 1, level: 0.5 }); if (e.by === me && !own) play('kill#0', { gain: 0.7, delay: 0.06, prio: 3, bus: uiBus }); return; }
      case 'throw': { by(ctx, e.id, 'pin', near(500), { level: 0.8 }); by(ctx, e.id, 'throw', near(600), { delay: 0.05 }); return; }
      case 'bounce': return void (e.pos && world(ctx, 'bounce', e.pos, near(1500, 1.4), { prio: 2, group: 'bounce', max: 4, level: e.speed ? clamp(e.speed / 300, 0.25, 1) : 0.8 }));
      case 'detonate': {
        const p = e.pos; if (!p) return; const o = { prio: 3, late: true, air: 0.4 };
        if (e.kind === 'he') { world(ctx, 'he', p, (d) => 1 / (1 + Math.pow(d / 700, 1.2)), o); world(ctx, 'hetail', p, (d) => 1 / (1 + d / 2500), o); const d = Math.hypot(p[0] - ear.pos[0], p[1] - ear.pos[1], p[2] - ear.pos[2]); if (d < 320 && ctx.me.alive) deafen(0.45 * (1 - d / 340), 1.3); }
        else if (e.kind === 'flash') world(ctx, 'flash', p, (d) => 1 / (1 + Math.pow(d / 800, 1.2)), o);
        else if (e.kind === 'smoke') world(ctx, 'smoke', p, near(1500, 1.2), o);
        else if (e.kind === 'fire') { world(ctx, 'ignite', p, near(2200, 1.2), o); stopLoop(e.gid, 0.1); const l = play('fireloop#0', { pos: p, gain: 0.0041, lp: 14000, prio: 2, loop: true, group: 'fire', max: 3 }); if (l) loops.set(e.gid, { v: l, pos: p, until: ctx.sim.time + 9, lp: l.nodes[2] }); }
        return;
      }
      case 'expire': return void stopLoop(e.gid, 0.5);
      case 'blind': if (own) deafen(e.amount ?? 1, Math.max(0.6, e.dur * 0.95)); return;
      case 'phase': if (e.phase === 'freeze') { for (const id of [...loops.keys()]) stopLoop(id, 0.1); lastTick = -1; } else if (e.phase === 'live') cue('start', 0.55); return;
      case 'roundend': cue(ctx.me && e.winner === ctx.me.team ? 'win' : 'lose', 0.6, 0.35); return;
      case 'matchend': cue(ctx.me && e.winner === ctx.me.team ? 'matchwin' : 'matchlose', 0.8, 0.15); return;
      case 'chat': return void play('chat#0', { bus: uiBus, gain: 0.8 });
    }
  }
  const cue = (n, gain, delay = 0) => play(n + '#0', { bus: uiBus, gain, delay, prio: 3, group: 'cue', max: 1 });
  function stopLoop(id, f) { const l = loops.get(id); if (l) { l.v.stop(f); loops.delete(id); } }

  function hear(ctx) { const v = ctx.view; ear.pos = v && !v.thirdPerson ? v.pos : [ctx.me.pos[0], ctx.me.pos[1] + eyeHeight(ctx.me), ctx.me.pos[2]]; ear.yaw = v ? v.yaw : ctx.me.yaw; }
  let lastTick = -1, loopAt = 0;
  function update(dt, ctx) {
    if (!C || !ctx || !ctx.me) return; hear(ctx); seenAt = performance.now(); if (mode !== 'off') setMusic('off');
    const L = C.listener, f = dirFrom(ear.yaw, ctx.view.pitch || 0), up = dirFrom(ear.yaw, (ctx.view.pitch || 0) + Math.PI / 2);
    if (L.positionX) { L.positionX.value = ear.pos[0] * U; L.positionY.value = ear.pos[1] * U; L.positionZ.value = ear.pos[2] * U; L.forwardX.value = f[0]; L.forwardY.value = f[1]; L.forwardZ.value = f[2]; L.upX.value = up[0]; L.upY.value = up[1]; L.upZ.value = up[2]; }
    else { L.setPosition(ear.pos[0] * U, ear.pos[1] * U, ear.pos[2] * U); L.setOrientation(...f, ...up); }
    const w = ctx.me.weapons; for (const s of [1, 2]) if (w[s]) prepareGun(w[s].id, w[s].silenced);
    const st = ctx.sim.rules.state, left = st.until - ctx.sim.time, n = Math.ceil(left);
    if ((st.phase === 'live' && left <= 10 && left > 0) || (st.phase === 'freeze' && left <= 3 && left > 0)) { if (n !== lastTick) { lastTick = n; play('tick#0', { bus: uiBus, gain: st.phase === 'live' ? 0.75 : 0.5, rate: st.phase === 'live' && n <= 3 ? 1.19 : 1, prio: 2 }); } }
    if ((loopAt -= dt) <= 0) { loopAt = 0.1; for (const [id, l] of loops) { if (ctx.sim.time > l.until) { stopLoop(id, 0.4); continue; } const s = space(ctx, l.pos, near(1100, 1.5)); l.v.g.gain.setTargetAtTime(s ? s.gain * 0.9 : 0, C.currentTime, 0.08); if (l.lp && l.lp.frequency) l.lp.frequency.setTargetAtTime(s ? Math.min(14000, s.lp) : 1000, C.currentTime, 0.08); } }
  }

  // ---- menu ambience: slow open chords, generated while the menu is up ----
  let mode = 'off', bed = null; const CH = [[73.42, 146.83, 220, 329.63], [58.27, 146.83, 233.08, 293.66], [87.31, 130.81, 220, 349.23], [65.41, 164.81, 196, 293.66]];
  // Without a call it runs by itself whenever no match is being updated; music('off') stops that, music('menu') allows it again
  function music(m) { auto = m !== 'off' && m !== false; setMusic(m); }
  if (!makeCtx && typeof document !== 'undefined') setInterval(() => { if (C && auto && !document.hidden && mode === 'off' && performance.now() - seenAt > 1500) setMusic('menu'); }, 700);
  function setMusic(m) {
    if (m === true || m === undefined) m = 'menu'; if (!m || m === 'none' || m === 'game') m = 'off'; if (m === mode && (bed || m === 'off')) return; mode = m;
    if (bed) { const b = bed; bed = null; clearTimeout(b.timer); b.out.gain.setTargetAtTime(0, C.currentTime, 0.4); setTimeout(() => { for (const o of b.osc) try { o.stop(); } catch {} b.out.disconnect(); }, 2500); }
    if (mode === 'off' || !C) return;
    const out = C.createGain(), lp = C.createBiquadFilter(), d = C.createDelay(1), fb = C.createGain(); out.gain.value = 0; out.gain.setTargetAtTime(0.5, C.currentTime, 2.5); lp.type = 'lowpass'; lp.frequency.value = 900; lp.Q.value = 0.3; d.delayTime.value = 0.61; fb.gain.value = 0.42; lp.connect(out); lp.connect(d); d.connect(fb); fb.connect(d); d.connect(out); out.connect(musicBus);
    const B = (bed = { out, osc: new Set(), timer: 0 }); let i = 0, next = C.currentTime + 0.1;
    const step = () => {
      if (bed !== B) return;
      while (next < C.currentTime + 10) {
        const c = CH[i++ % CH.length], len = 9;
        c.forEach((f, k) => [-1, 1].forEach((s) => { const o = C.createOscillator(), g = C.createGain(), p = C.createStereoPanner ? C.createStereoPanner() : null, a = (k ? 0.05 : 0.085) / (1 + k * 0.25); o.type = k ? 'triangle' : 'sine'; o.frequency.value = f; o.detune.value = s * (3 + k); g.gain.setValueAtTime(0, next); g.gain.linearRampToValueAtTime(a, next + 2.8 + k * 0.5); g.gain.setTargetAtTime(0, next + len - 2, 1.4); o.connect(g); if (p) { p.pan.value = s * 0.25 * k; g.connect(p); p.connect(lp); } else g.connect(lp); o.start(next); o.stop(next + len + 6); B.osc.add(o); o.onended = () => { B.osc.delete(o); g.disconnect(); }; }));
        if (i % 2) [2, 3].forEach((k, j) => { const o = C.createOscillator(), g = C.createGain(), t = next + 3.5 + j * 1.22; o.frequency.value = c[k] * 2; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.022, t + 0.03); g.gain.setTargetAtTime(0, t + 0.04, 0.5); o.connect(g); g.connect(d); o.start(t); o.stop(t + 4); B.osc.add(o); o.onended = () => { B.osc.delete(o); g.disconnect(); }; });
        next += len;
      }
      B.timer = setTimeout(step, 3000);
    }; step();
  }

  const ALIAS = { select: 'click', toggle: 'click', tab: 'click', open: 'click', close: 'back', cancel: 'back', deny: 'error', ready: 'start', move: 'hover' };
  const A = {
    // call from a user gesture; safe to call again
    unlock() { if (!C && !start()) return; if (C.state === 'suspended' && C.resume) C.resume().catch(() => {}); if (mode !== 'off' && !bed) { const m = mode; mode = 'off'; setMusic(m); } },
    onEvent, update, music,
    ui(name) { const n = ALIAS[name] || name; if (!C && !(typeof navigator !== 'undefined' && navigator.userActivation && !navigator.userActivation.hasBeenActive)) A.unlock(); if (SOUNDS[n]) play(n + '#0', { bus: uiBus, prio: 2, group: 'ui-' + n, max: 2 }); else if (SOUNDS[n] === undefined) play('click#0', { bus: uiBus, prio: 2 }); },
    stats: () => ({ music: !!bed, state: C ? C.state : 'none', voices: voices.length, ready: store.size, queued: queue.length }), fork: (f) => createAudio(settings, f),
  };
  return A;
}
