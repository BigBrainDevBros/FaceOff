#!/usr/bin/env node
// Builds the code-made knives (src/meta/knife.js) without a browser and checks the
// meshes: finite numbers, unit normals, sane size, a triangle budget, and that every
// knife has a grip and a view pose.  usage: node tools/knife-check.js
const path = require('path');
const reg = [];
globalThis._foM = { T: (zh) => zh, register: (m) => reg.push(m), data: { knives: [], knife: 'stock' } };
require(path.resolve(__dirname, '../src/meta/knife.js'));
const K = globalThis._foM.knife;
let fails = 0, passes = 0;
const ok = (c, m) => { if (c) passes++; else { fails++; console.error('FAIL ' + m); } };
ok(K.KNIVES.length >= 3 && K.KNIVES[0].id === 'stock', 'stock knife first, at least three knives');
for (const k of K.KNIVES) {
  ok(k.grip && k.grip.at.length === 2 && k.view && k.view.hand.length === 3, k.id + ': grip and view pose');
  ok(k.price >= 0 && k.zh && k.en, k.id + ': name and price');
  if (!k.build) continue;
  const b = k.build(), meshes = Object.assign({ full: b.full }, b.parts || {});
  for (const n in meshes) {
    const d = meshes[n].data(), P = d.position, N = d.normal;
    let fin = true, unit = true, mn = [9, 9, 9], mx = [-9, -9, -9];
    for (let i = 0; i < P.length; i++) { if (!isFinite(P[i]) || !isFinite(N[i])) fin = false; mn[i % 3] = Math.min(mn[i % 3], P[i]); mx[i % 3] = Math.max(mx[i % 3], P[i]); }
    for (let i = 0; i < N.length; i += 3) if (Math.abs(Math.hypot(N[i], N[i + 1], N[i + 2]) - 1) > 1e-3) unit = false;
    ok(fin, k.id + '.' + n + ': finite');
    ok(unit, k.id + '.' + n + ': unit normals');
    ok(d.tris > 10 && d.tris < 4000, k.id + '.' + n + ': ' + d.tris + ' triangles');
    ok(mx[2] - mn[2] < 0.4 && mx[0] - mn[0] < 0.05 && mx[1] - mn[1] < 0.2, k.id + '.' + n + ': size ' + [0, 1, 2].map((a) => (mx[a] - mn[a]).toFixed(3)).join(' x '));
    ok(d.pbr.length === P.length && d.color.length === P.length && d.index.length === P.length / 3, k.id + '.' + n + ': attribute sizes');
  }
  if (b.parts) ok(b.full.data().tris === Object.values(b.parts).reduce((s, m) => s + m.data().tris, 0), k.id + ': the full model is the sum of its parts');
  ok(b.tip && b.tip.length === 3, k.id + ': tip point');
}

// ---- the moves: draw, slashes, stab, hit reactions, inspect (a stand-in rig, no browser) --------------
{
  const M = globalThis._foM, MOVES = K.MOVES, F = K.feel, S = K.state;
  for (const n in MOVES) {
    const m = MOVES[n]; let inc = true, bounded = true, prev = 0;
    for (const k of m.keys) { if (k[0] <= prev) inc = false; prev = k[0]; if (k[1].length !== 6 || k[1].slice(0, 3).some((v) => Math.abs(v) > 0.35) || k[1].slice(3).some((v) => Math.abs(v) > 110)) bounded = false; }
    ok(inc, n + ': key times increase');
    ok(bounded, n + ': poses stay near the body');
    ok(m.keys[m.keys.length - 1][1].every((v) => v === 0), n + ': ends in the rest pose');
    if (m.contact != null) ok(m.contact <= 0.07 && m.stop > 0 && m.stop <= 0.1, n + ': the blade is at the target within 70 ms (' + m.contact + ' s), hit-stop ' + m.stop + ' s');
  }
  const dur = (n) => MOVES[n].keys[MOVES[n].keys.length - 1][0];
  ok(dur('draw') <= 0.4, 'the draw fits the sim draw time (0.4 s)');
  ok(dur('heavy') <= 1 && dur('hook') <= 1, 'a heavy attack is over before the next one is allowed (1 s)');
  ok(MOVES.lightA.keys[1][0] < 0.1 && MOVES.lightB.keys[1][0] < 0.1, 'a light cut is across in under 0.1 s');

  // stand-in rig and game
  const sounds = [], cams = [];
  const mesh = () => ({ rotation: { x: 0, y: 0, z: 0, set() {} }, position: { set() {} } });
  const rig = { itemKey: 'usp', item: {}, slashT: -1, inspectT: -1, drawUntil: 0, heavy: false, slashDir: 1,
    items: { knife: { mesh: mesh(), _fmParts: { blade: mesh(), h2: mesh() } } },
    onFire(e) { this.inspectT = -1; if (e.melee) { this.slashT = 0; this.heavy = !!e.heavy; } },
    show(key, now, draw) { this.itemKey = key; this.drawUntil = draw > 0 ? now + draw : 0; } };
  M.ctx = { hud: {}, modules: { viewmodel: { rig }, audio: { engine: { play: (n, o) => sounds.push([n, o]) } }, weaponFx: { cam: { fire: (a, b) => cams.push([a, b]) } } } };
  const upd = reg.find((r) => r.update).update;
  S.cur = K.KNIVES[0];
  upd(1 / 60);
  ok(typeof rig._foKn === 'function', 'the rig gets the motion hook');
  const frame = (dt = 1 / 60) => { upd(dt); const o = rig._foKn(dt); return o ? Array.from(o) : null; };
  const run = (sec, each) => { let last = null; for (let t = 0; t < sec - 1e-9; t += 1 / 60) { last = frame(); if (each) each(last, t); } return last; };
  const rest = (o) => o && o.every((v) => Math.abs(v) < 1e-3);
  const fire = (hit, heavy, extra) => rig.onFire({ melee: true, heavy: !!heavy, traces: [Object.assign({ hit: hit || null }, extra || {})] });
  ok(frame() === null, 'no motion while another weapon is out');

  // draw
  rig.show('knife', 10, 0.4);
  ok(rig.drawUntil === 0, 'the base draw motion is switched off for the knife');
  let o = frame();
  ok(o && o[1] < -0.12 && F.cur && F.cur.name === 'draw', 'the draw starts below the screen (y ' + o[1].toFixed(2) + ' m)');
  o = run(0.42);
  ok(rest(o) && !F.cur, 'and is home within 0.4 s');
  ok(sounds.length >= 1, 'with a sound');

  // forehand, miss
  fire(null);
  ok(rig.slashT === -1 && F.cur && F.cur.name === 'lightA', 'a light attack plays the forehand; the base slash stays off');
  let minX = 9, at50 = null; run(0.6, (p, t) => { minX = Math.min(minX, p[0]); if (at50 === null && t >= 0.05) at50 = p[0]; });
  ok(at50 < -0.02 && minX < -0.15, 'the blade is already across at the moment of the hit (x ' + at50.toFixed(3) + ' m at 50 ms, ' + minX.toFixed(2) + ' m at the end of the cut)');
  ok(rest(frame()) && !F.cur, 'and home again half a second later');
  ok(cams.length === 0, 'a miss does not shake the camera');

  // alternation
  run(1); fire(null); const a1 = F.cur.name; run(0.4); fire(null); const a2 = F.cur.name; run(0.4); fire(null); const a3 = F.cur.name;
  ok(a1 === 'lightA' && a2 === 'lightB' && a3 === 'lightA', 'held down, forehand and backhand alternate (' + [a1, a2, a3].join(' ') + ')');
  let jump = 0, prevP = null; run(0.3, (p) => { if (prevP) jump = Math.max(jump, Math.abs(p[0] - prevP[0])); prevP = p; });
  run(0.4); fire(null); const mid = F.cur.name; let big = 0; prevP = null; run(0.4, (p) => { if (prevP) big = Math.max(big, Math.abs(p[0] - prevP[0]), Math.abs(p[4] - prevP[4])); prevP = p; });
  ok(big < 0.45, 'no frame of a cut moves the blade more than a quarter of the way (largest step ' + big.toFixed(3) + ')');
  run(0.62); fire(null);
  ok(F.cur.name === 'lightA', 'a cut from the rest pose is a forehand even inside the combo time');
  run(1.0); fire(null);
  ok(F.cur.name === 'lightA', 'after a pause the first cut is the forehand again (was ' + mid + ' before the pause)');
  run(1.0);

  // hit: hit-stop and camera
  cams.length = 0;
  fire('player');
  let frozen = 0, last = null, total = 0; run(0.8, (p) => { if (F.cur) total += 1 / 60; if (last && F.stop > 0 && p.slice(0, 3).every((v, i) => Math.abs(v - last[i]) < 0.004)) frozen++; last = p; });
  ok(frozen >= 2 && frozen <= 4, 'on a hit the blade stays in the target for a moment (' + frozen + ' frames)');
  ok(cams.length === 1 && cams[0][0] > 0.1, 'and the camera takes a knock (' + JSON.stringify(cams[0]) + ')');
  ok(rest(frame()), 'then the cut finishes');
  // backstab: more of everything
  cams.length = 0; sounds.length = 0;
  run(1); fire('player', true, { backstab: true });
  ok(F.cur.name === 'heavy' && F.cur.back, 'a heavy attack plays the stab');
  run(0.2);
  ok(cams.length === 1 && cams[0][0] > MOVES.heavy.shake * 1.3 && sounds.some((x) => x[0] === 'knife_stab'), 'a backstab hits harder: camera ' + JSON.stringify(cams[0]) + ' and a second thud');
  run(1);
  // wall: the blade bounces back
  cams.length = 0;
  fire('world');
  let xs = []; run(0.5, (p) => xs.push(p[0]));
  const iMin = xs.indexOf(Math.min(...xs));
  ok(Math.min(...xs) > -0.12 && iMin <= 5 && xs[iMin + 4] > xs[iMin] + 0.02, 'against a wall the cut stops short and bounces back (reach ' + Math.min(...xs).toFixed(3) + ' m instead of ' + minX.toFixed(2) + ')');
  ok(rest(frame()) && cams.length === 1 && cams[0][1] === 0, 'and comes home; a small knock, no zoom');
  // the host's word for a swing that was already predicted
  run(1); fire(null); frame(); const cur = F.cur; fire('player');
  ok(F.cur === cur && cur.hit === 'player', 'a second report of the same swing only corrects what was hit');
  run(1);

  // karambit: its own heavy
  S.cur = K.KNIVES.find((k) => k.id === 'karambit');
  fire(null, true);
  ok(F.cur.name === 'hook', 'the karambit hooks upwards instead of stabbing');
  let maxY = -9; run(1, (p) => { maxY = Math.max(maxY, p[1]); });
  ok(maxY > 0.1, 'the hook rises (' + maxY.toFixed(2) + ' m)');

  // inspect
  for (const k of K.KNIVES) {
    S.cur = k; run(0.2);
    K.inspect(); frame();
    ok(F.cur && F.cur.name === 'inspect' && rig.inspectT === -1, k.id + ': F starts the inspect (the base inspect stays off)');
    let moved = 0, cont = true, pq = null, pp = null;
    run(dur('inspect') + 0.1, (p) => {
      const q = F.q, v = [q.blade, q.h2, q.spin, q.toss, q.hop];
      if (pq) { const d = Math.max(...v.map((x, i) => i < 4 ? Math.abs(Math.atan2(Math.sin(x - pq[i]), Math.cos(x - pq[i]))) : Math.abs(x - pq[i]))); moved = Math.max(moved, d); if (d > 0.9) cont = false; }
      if (pp && p.some((x, i) => Math.abs(x - pp[i]) > 0.08)) cont = false;
      pq = v; pp = p;
    });
    ok(moved > 0.05 && cont, k.id + ': its parts move, without a jump (largest step ' + moved.toFixed(2) + ' rad)');
    const q = F.q;
    ok(rest(frame()) && !F.cur && [q.blade, q.h2, q.toss, q.hop].every((v) => Math.abs(v) < 1e-6) && Math.abs(Math.sin(q.spin)) < 1e-6, k.id + ': ends in the hand as it started');
    // an attack ends it at once
    K.inspect(); frame(); run(k.id === 'stock' ? 2.6 : 1.5); fire(null);
    ok(F.cur.name.indexOf('light') === 0 && !F.part, k.id + ': an attack cuts the inspect short');
    run(0.15);
    ok([F.q.blade, F.q.h2, F.q.toss, F.q.hop].every((v) => Math.abs(v) < 1e-6), k.id + ': and the parts are home 0.1 s later');
    run(1);
  }
  // draw of the butterfly: shut at first, open at the end; an attack hurries it
  S.cur = K.KNIVES.find((k) => k.id === 'butterfly');
  rig.show('usp', 20, 0.3); frame(); rig.show('knife', 21, 0.4); frame();
  ok(F.q.blade > 3 && F.q.h2 > 3, 'the butterfly knife comes out shut');
  run(0.5);
  ok(F.q.blade === 0 && F.q.h2 === 0, 'and is open when the draw is over');
  rig.show('usp', 22, 0.3); frame(); rig.show('knife', 23, 0.4); run(0.1); fire(null); run(0.16);
  ok(F.q.blade === 0 && F.q.h2 === 0, 'an attack during the draw snaps it open');
  // switching away
  run(0.1); rig.show('usp', 30, 0.3);
  ok(frame() === null && !F.cur && !F.part, 'switching to a gun ends every knife motion');
  // a first spawn with the knife out has no draw
  rig.show('knife', 31, 0);
  ok(rest(frame()) && !F.cur, 'a knife that is simply there (no draw time) does not play the draw');
}
console.log('knife models and moves: ' + passes + ' passed, ' + fails + ' failed');
process.exit(fails ? 1 : 0);
