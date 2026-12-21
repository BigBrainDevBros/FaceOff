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
  ok(k.hold && typeof k.hold.guard === 'number' && k.view && k.view.hand.length === 3 && [k.view.pitch, k.view.yaw, k.view.roll].every(Number.isFinite), k.id + ': hold and view pose');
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

// ---- the hand: the closed fingers go round the handle ------------------------------------------------
{
  const H = K.HAND, o = [], c = K.wrapCentre();
  let far = 0, near = 9, stepMax = 0, prev = null, tipAngle = 0;
  for (let s = 0; s <= 0.075; s += 0.0005) {
    K.fingerPath(s, H.n0, o);
    if (prev) stepMax = Math.max(stepMax, Math.abs(Math.hypot(o[0] - prev[0], o[1] - prev[1]) - 0.0005));
    if (s > H.l1 + H.ls) { const d = Math.hypot(o[0] - c[0], o[1] - c[1]); far = Math.max(far, d); near = Math.min(near, d); }
    prev = o.slice(); tipAngle = o[2];
  }
  ok(stepMax < 2e-5, 'a closed finger keeps its length (largest stretch per half millimetre ' + stepMax.toExponential(1) + ' m)');
  ok(Math.abs(far - H.rho) < 1e-6 && Math.abs(near - H.rho) < 1e-6, 'past the knuckle it stays exactly one handle-and-finger radius from the line it closes round (' + H.rho + ' m)');
  ok(tipAngle > Math.PI * 0.95 && tipAngle < Math.PI * 1.4, 'the fingertip has come right round and points back at the palm (' + (tipAngle * 180 / Math.PI).toFixed(0) + ' degrees)');
  K.fingerPath(0.075, H.n0, o, 0);
  ok(Math.abs(o[0] - (H.y0 + 0.075)) < 1e-9 && Math.abs(o[1] - H.n0) < 1e-9 && o[2] === 0, 'an open finger (0) is straight');
  let jump = 0; prev = null;
  for (let cc = 0; cc <= 1.0001; cc += 0.02) { K.fingerPath(0.06, H.n0, o, cc); if (prev) jump = Math.max(jump, Math.hypot(o[0] - prev[0], o[1] - prev[1])); prev = o.slice(); }
  ok(jump < 0.006, 'opening and closing is smooth (largest step of a fingertip for 2% of the way: ' + jump.toFixed(4) + ' m)');
  ok(c[0] > 0.08 && c[0] < 0.12 && c[1] > 0 && c[1] < 0.04, 'the handle lies across the roots of the fingers on the palm side (y ' + c[0].toFixed(3) + ', n ' + c[1].toFixed(3) + ')');
  for (const k of K.KNIVES) ok(k.hold && k.hold.guard > 0.03 && k.hold.guard < 0.07 && k.hold.lean >= 0 && k.hold.lean <= 40, k.id + ': held by its handle, guard against the index finger, leaning ' + k.hold.lean + ' degrees forward');
}

// ---- the moves: draw, cuts, stab, hit reactions, inspect (a stand-in rig, no browser) --------------
{
  const M = globalThis._foM, MOVES = K.MOVES, F = K.feel, S = K.state;
  for (const n in MOVES) {
    const m = MOVES[n]; let inc = true, bounded = true, prev = 0;
    for (const k of m.keys) { if (k[0] <= prev) inc = false; prev = k[0]; if (k[1].length !== 6 || k[1].slice(0, 3).some((v) => Math.abs(v) > 0.35) || k[1].slice(3).some((v) => Math.abs(v) > 110)) bounded = false; }
    ok(inc, n + ': key times increase');
    ok(bounded, n + ': poses stay within reach');
    ok(m.keys[m.keys.length - 1][1].every((v) => v === 0), n + ': ends in the rest pose');
    if (m.contact != null) {
      ok(m.contact >= 0.08 && m.contact <= 0.12 && m.keys.some((k) => k[0] === m.contact), n + ': the blade is on the target ' + m.contact + ' s after the click, at a key of its own');
      ok(m.keys[0][0] >= 0.035 && m.keys[0][0] < m.contact, n + ': the arm is cocked first (' + m.keys[0][0] + ' s)');
      ok(m.stop > 0 && m.stop <= 0.1, n + ': hit-stop ' + m.stop + ' s');
    }
    // the curve through the keys: no overshoot to speak of, no faster than an arm
    // (the backhand never starts from rest: it starts where the forehand has left the hand)
    const from = m.from || [0, 0, 0, 0, 0, 0], out = [0, 0, 0, 0, 0, 0]; if (n === 'lightB') K.evalKeys([0, 0, 0, 0, 0, 0], MOVES.lightA.keys, 0.4, from);
    const lo = from.slice(), hi = from.slice(); let over = 0, vmax = 0, pp = null;
    for (const k of m.keys) for (let j = 0; j < 6; j++) { lo[j] = Math.min(lo[j], k[1][j]); hi[j] = Math.max(hi[j], k[1][j]); }
    for (let t = 0; t <= prev + 1e-9; t += 1 / 240) { K.evalKeys(from, m.keys, t, out); for (let j = 0; j < 3; j++) over = Math.max(over, lo[j] - out[j], out[j] - hi[j]); if (pp) vmax = Math.max(vmax, Math.hypot(out[0] - pp[0], out[1] - pp[1], out[2] - pp[2]) * 240); pp = out.slice(); }
    ok(over < 0.02 && vmax < 9, n + ': a smooth path (overshoot ' + (over * 1000).toFixed(0) + ' mm, fastest ' + vmax.toFixed(1) + ' m/s)');
  }
  // the curve goes exactly through its keys and does not stop at them
  {
    const m = MOVES.lightA, out = [0, 0, 0, 0, 0, 0], a = [0, 0, 0, 0, 0, 0], b = [0, 0, 0, 0, 0, 0];
    let exact = true, moving = true;
    for (let i = 0; i < m.keys.length - 1; i++) { K.evalKeys([0, 0, 0, 0, 0, 0], m.keys, m.keys[i][0], out); if (m.keys[i][1].some((v, j) => Math.abs(v - out[j]) > 1e-9)) exact = false;
      K.evalKeys([0, 0, 0, 0, 0, 0], m.keys, m.keys[i][0] - 0.002, a); K.evalKeys([0, 0, 0, 0, 0, 0], m.keys, m.keys[i][0] + 0.002, b); if (Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / 0.004 < 0.05) moving = false; }
    ok(exact, 'the hand passes exactly through every key');
    ok(moving, 'and keeps moving through them (no stop-and-go between keys)');
  }
  const dur = (n) => MOVES[n].keys[MOVES[n].keys.length - 1][0];
  ok(dur('draw') <= 0.4, 'the draw fits the sim draw time (0.4 s)');
  ok(dur('heavy') <= 1 && dur('hook') <= 1, 'a heavy attack is over before the next one is allowed (1 s)');

  // stand-in rig and game
  const sounds = [], cams = [], sways = [];
  const mesh = () => ({ rotation: { x: 0, y: 0, z: 0, set() {} }, position: { x: 0, y: 0, z: 0, set() {} } });
  const rig = { itemKey: 'usp', item: {}, slashT: -1, inspectT: -1, drawUntil: 0, heavy: false, slashDir: 1,
    items: { knife: { mesh: mesh(), _fmParts: { blade: mesh(), h2: mesh() } } },
    onFire(e) { this.inspectT = -1; if (e.melee) { this.slashT = 0; this.heavy = !!e.heavy; } },
    show(key, now, draw) { this.itemKey = key; this.drawUntil = draw > 0 ? now + draw : 0; } };
  M.ctx = { hud: {}, modules: { viewmodel: { rig }, audio: { engine: { play: (n, o) => sounds.push([n, o]) } }, weaponFx: { cam: { fire: (a, b) => cams.push([a, b]), hit: (d, h, p) => sways.push(p) } } } };
  const upd = reg.find((r) => r.update).update;
  S.cur = K.KNIVES[0];
  upd(1 / 60);
  ok(typeof rig._foKn === 'function', 'the rig gets the motion hook');
  const frame = (dt = 1 / 60) => { upd(dt); const o = rig._foKn(dt); return o ? Array.from(o) : null; };
  const run = (sec, each) => { let last = null; for (let t = 0; t < sec - 1e-9; t += 1 / 60) { last = frame(); if (each) each(last, t); } return last; };
  const rest = (o) => o && o.every((v) => Math.abs(v) < 1e-3);
  const fire = (hit, heavy, extra) => rig.onFire({ melee: true, heavy: !!heavy, traces: [Object.assign({ hit: hit || null }, extra || {})] });
  const shut = () => F.q.curl.every((v) => v === 1);
  ok(frame() === null, 'no motion while another weapon is out');

  // draw
  rig.show('knife', 10, 0.4);
  ok(rig.drawUntil === 0, 'the base draw motion is switched off for the knife');
  let o = frame();
  ok(o && o[1] < -0.12 && F.cur && F.cur.name === 'draw', 'the draw starts below the screen (y ' + o[1].toFixed(2) + ' m)');
  o = run(0.44);
  ok(rest(o) && !F.cur, 'and is home within 0.4 s');
  ok(sounds.length >= 1, 'with a sound');

  // forehand, miss
  fire(null);
  ok(rig.slashT === -1 && F.cur && F.cur.name === 'lightA', 'a light attack plays the forehand; the base slash stays off');
  ok(sways.length === 1 && sways[0] === 1, 'the camera leans into it');
  let minX = 9, maxX = -9, atHit = null; run(0.75, (p, t) => { minX = Math.min(minX, p[0]); if (t < 0.06) maxX = Math.max(maxX, p[0]); if (atHit === null && t >= MOVES.lightA.contact) atHit = p[0]; });
  ok(maxX > 0.02, 'it cocks back to the right first (' + maxX.toFixed(3) + ' m)');
  ok(atHit < -0.06 && minX < -0.25, 'the blade is across at the moment of contact (x ' + atHit.toFixed(3) + ' m) and carries on (' + minX.toFixed(2) + ' m)');
  ok(rest(frame()) && !F.cur, 'and is home again 0.7 s after the click');
  ok(cams.length === 0, 'a miss does not shake the camera');

  // alternation
  run(1); fire(null); const a1 = F.cur.name; run(0.4); fire(null); const a2 = F.cur.name; run(0.4); fire(null); const a3 = F.cur.name;
  ok(a1 === 'lightA' && a2 === 'lightB' && a3 === 'lightA', 'held down, forehand and backhand alternate (' + [a1, a2, a3].join(' ') + ')');
  run(0.4); fire(null); let big = 0, prevP = null; run(0.4, (p) => { if (prevP) big = Math.max(big, Math.abs(p[0] - prevP[0])); prevP = p; });
  ok(big < 0.07, 'no frame of a cut moves the fist more than 7 cm (largest step ' + big.toFixed(3) + ' m)');
  run(0.75); fire(null);
  ok(F.cur.name === 'lightA', 'a cut from the rest pose is a forehand even inside the combo time');
  run(1.0); fire(null);
  ok(F.cur.name === 'lightA', 'and so is the first cut after a pause');
  run(1.0);

  // hit: hit-stop and camera
  cams.length = 0;
  fire('player');
  let frozen = 0, last = null; run(0.9, (p) => { if (last && F.stop > 0 && p.slice(0, 3).every((v, i) => Math.abs(v - last[i]) < 0.004)) frozen++; last = p; });
  ok(frozen >= 1 && frozen <= 4, 'on a hit the blade stays in the target for a moment (' + frozen + ' frames)');
  ok(cams.length === 1 && cams[0][0] > 0.1, 'and the camera takes a knock (' + JSON.stringify(cams[0]) + ')');
  ok(rest(frame()), 'then the cut finishes');
  // backstab: more of everything
  cams.length = 0; sounds.length = 0;
  run(1); fire('player', true, { backstab: true });
  ok(F.cur.name === 'heavy' && F.cur.back, 'a heavy attack plays the stab');
  run(0.25);
  ok(cams.length === 1 && cams[0][0] > MOVES.heavy.shake * 1.3 && sounds.some((x) => x[0] === 'knife_stab'), 'a backstab hits harder: camera ' + JSON.stringify(cams[0]) + ' and a second thud');
  run(1);
  // wall: the blade bounces back
  cams.length = 0;
  fire('world');
  let xs = []; run(0.6, (p) => xs.push(p[0]));
  const iMin = xs.indexOf(Math.min(...xs));
  ok(Math.min(...xs) > -0.14 && iMin <= 8 && xs[iMin + 4] > xs[iMin] + 0.02, 'against a wall the cut stops short and bounces back (reach ' + Math.min(...xs).toFixed(3) + ' m instead of ' + minX.toFixed(2) + ')');
  ok(rest(frame()) && cams.length === 1 && cams[0][1] === 0, 'and comes home; a small knock, no zoom');
  // the host's word for a swing that was already predicted
  run(1); fire(null); frame(); const cur = F.cur; fire('player');
  ok(F.cur === cur && cur.hit === 'player', 'a second report of the same swing only corrects what was hit');
  run(1);

  // karambit: its own heavy
  S.cur = K.KNIVES.find((k) => k.id === 'karambit');
  fire(null, true);
  ok(F.cur.name === 'hook', 'the karambit hooks upwards instead of stabbing');
  let maxY = -9, minY = 9; run(1, (p) => { maxY = Math.max(maxY, p[1]); minY = Math.min(minY, p[1]); });
  ok(minY < -0.03 && maxY > 0.12, 'the hook drops (' + minY.toFixed(2) + ' m), then rises (' + maxY.toFixed(2) + ' m)');

  // inspect
  for (const k of K.KNIVES) {
    S.cur = k; run(0.2);
    K.inspect(); frame();
    ok(F.cur && F.cur.name === 'inspect' && rig.inspectT === -1, k.id + ': F starts the inspect (the base inspect stays off)');
    let moved = 0, cont = true, pq = null, pp = null, opened = 1, still = 0, lo = null, hi = null;
    run(dur('inspect') + 0.15, (p) => {
      const q = F.q, v = [q.blade, q.h2, q.spin, q.ring].concat(q.curl);
      if (pq) { const d = Math.max(...v.map((x, i) => i < 3 ? Math.abs(Math.atan2(Math.sin(x - pq[i]), Math.cos(x - pq[i]))) : Math.abs(x - pq[i]))); if (d > 1.3) cont = false; }
      lo = lo ? lo.map((x, i) => Math.min(x, v[i])) : v.slice(); hi = hi ? hi.map((x, i) => Math.max(x, v[i])) : v.slice(); moved = Math.max(...hi.map((x, i) => x - lo[i]));
      if (pp) { if (p.some((x, i) => Math.abs(x - pp[i]) > 0.15)) cont = false; if (F.cur && p.every((x, i) => Math.abs(x - pp[i]) < 1e-7)) still++; }
      opened = Math.min(opened, ...q.curl);
      pq = v; pp = p;
    });
    ok(moved > 0.05 && cont, k.id + ': something moves in the hand, without a jump (range ' + moved.toFixed(2) + ')');
    ok(still === 0, k.id + ': the hand is never perfectly still while it holds the knife up');
    if (k.id === 'stock') ok(opened > 0.6 && opened < 0.8, 'stock: the fingers shift their grip and close again (down to ' + opened.toFixed(2) + ')');
    if (k.id === 'karambit') ok(opened < 0.45, 'karambit: the hand opens to let it swing on the index finger (index down to ' + opened.toFixed(2) + ')');
    if (k.id === 'butterfly') ok(opened === 1, 'butterfly: the fist stays shut round the held handle');
    const q = F.q;
    ok(rest(frame()) && !F.cur && [q.blade, q.h2, q.spin, q.ring].every((v) => Math.abs(v) < 1e-6) && shut(), k.id + ': ends in the fist as it started');
    // an attack ends it at once
    K.inspect(); frame(); run(k.id === 'butterfly' ? 1.5 : 2.95); fire(null);
    ok(F.cur.name.indexOf('light') === 0 && !F.part, k.id + ': an attack cuts the inspect short');
    run(0.15);
    ok([F.q.blade, F.q.h2, F.q.ring].every((v) => Math.abs(v) < 1e-6) && Math.abs(Math.sin(F.q.spin)) < 1e-6 && shut(), k.id + ': and the knife is back in a closed fist 0.1 s later');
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
