import test from 'node:test'; import assert from 'node:assert/strict';
import { fmtTime, initials, hudScale, crosshairRects, spreadPx, hitAngle, flashAlpha, createLedger, calloutAt, hsPct, project, keepIn, roundsFor } from '../src/hud/model.js';
import { ICONS, icon } from '../src/ui/icons.js'; import { THEME_CSS } from '../src/ui/theme.css.js';

test('time, initials, percentages', () => {
  assert.equal(fmtTime(100), '1:40'); assert.equal(fmtTime(9.2), '0:10'); assert.equal(fmtTime(-3), '0:00'); assert.equal(fmtTime(59.5), '1:00');
  assert.equal(initials('张三'), '张'); assert.equal(initials('BOT Winter'), 'BW'); assert.equal(initials('alice'), 'AL'); assert.equal(initials(''), '?');
  assert.equal(hsPct({ kills: 0, headshots: 0 }), 0); assert.equal(hsPct({ kills: 3, headshots: 1 }), 33);
});
test('hud scale: bounded, leaves the minimum layout area', () => {
  for (const [w, h] of [[960, 540], [1024, 576], [1366, 768], [1920, 1080], [2560, 1080], [3840, 2160]]) for (const u of [0.8, 1, 1.25]) { const s = hudScale(w, h, u); assert.ok(s >= 0.6 && s <= 4, `${w}x${h}`); assert.ok(w / s >= 1179 && h / s >= 659, `${w}x${h}@${u}`); }
});
test('crosshair is symmetric, integer and opens with spread only when dynamic', () => {
  for (const h of [576, 768, 1080, 1440, 2160]) for (const thick of [0.5, 1, 2, 3]) for (const size of [1, 3, 5]) {
    const [l, r, d, u] = crosshairRects({ style: 'static', size, thick, gap: 0 }, h); for (const v of [...l, ...r, ...d, ...u]) assert.ok(Number.isInteger(v));
    const th = l[3]; assert.equal(l[2], r[2]); assert.equal(-(l[0] + l[2]) - Math.floor(th / 2), r[0] + Math.floor(th / 2) - th); assert.equal(l[0], u[1]); assert.equal(r[0], d[1]);
  }
  assert.deepEqual(crosshairRects({ style: 'static' }, 1080, 80), crosshairRects({ style: 'static' }, 1080, 0));
  assert.ok(crosshairRects({ style: 'dynamic' }, 1080, 80)[1][0] > 79);
  assert.equal(crosshairRects({ style: 'dot' }, 1080).length, 1); assert.equal(crosshairRects({ t: true }, 1080).length, 3);
  assert.ok(crosshairRects({ gap: -5 }, 1080)[1][0] >= 0);
});
test('spread in pixels follows the field of view', () => { assert.equal(spreadPx(0, 1080, 90), 0); assert.ok(Math.abs(spreadPx(1, 1080, 90) - 540 * Math.tan(Math.PI / 180) / 0.75) < 1e-9); assert.ok(spreadPx(1, 1080, 40) > 2 * spreadPx(1, 1080, 90)); });
test('damage direction', () => { // yaw 0 looks along -Z; the bullet direction points away from the shooter
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ${b}`);
  near(hitAngle([0, 0, 1], 0), 0); near(hitAngle([-1, 0, 0], 0), Math.PI / 2); near(hitAngle([1, 0, 0], 0), -Math.PI / 2); near(Math.abs(hitAngle([0, 0, -1], 0)), Math.PI);
  near(hitAngle([1, 0, 0], Math.PI / 2), 0); // looking along -X at a shooter at -X
});
test('flash fades monotonically to nothing', () => { let p = 2; for (let t = 0; t <= 3; t += 0.05) { const a = flashAlpha(t, 3, 1); assert.ok(a <= p + 1e-9 && a >= 0 && a <= 1); p = a; } assert.equal(flashAlpha(0.5, 3, 1), 1); assert.equal(flashAlpha(3, 3, 1), 0); assert.ok(flashAlpha(1.5, 3, 0.2) < 0.5); });
test('ledger counts real damage only', () => {
  const l = createLedger(); l.hurt({ id: 2, by: 1, dmg: 80, hp: 20 }, 1); l.hurt({ id: 2, by: 1, dmg: 110, hp: 0 }, 1); l.hurt({ id: 1, by: 2, dmg: 30, hp: 70 }, 1); l.hurt({ id: 1, by: 1, dmg: 10, hp: 60 }, 1);
  assert.deepEqual(l.total(), { given: 100, givenHits: 2, taken: 30, takenHits: 1 }); l.reset(); assert.equal(l.total().given, 0);
});
test('callout: smallest region wins', () => { const map = { callouts: [{ name: 'big', min: [-100, 0, -100], max: [100, 100, 100] }, { name: 'small', min: [0, 0, 0], max: [20, 50, 20] }] }; assert.equal(calloutAt(map, [10, 0, 10]).name, 'small'); assert.equal(calloutAt(map, [50, 0, 50]).name, 'big'); assert.equal(calloutAt(map, [500, 0, 0]), null); });
test('icons and theme are well formed', () => {
  for (const n in ICONS) { const s = icon(n); assert.match(s, /^<svg [^>]*viewBox="0 0 24 24"/); assert.ok(!/NaN|undefined/.test(s)); assert.equal((s.match(/<g/g) || []).length, (s.match(/<\/g>/g) || []).length, n); }
  assert.equal((THEME_CSS.match(/{/g) || []).length, (THEME_CSS.match(/}/g) || []).length);
});
test('points of the world on the picture', () => {
  const v = { pos: [0, 64, 0], yaw: 0, pitch: 0, fov: 90 }, c = project(v, 1280, 720, [0, 64, -500]); assert.ok(c.front && Math.abs(c.x) < 1e-9 && Math.abs(c.y) < 1e-9 && c.dist === 500);
  assert.ok(project(v, 1280, 720, [100, 64, -500]).x > 0); assert.ok(project(v, 1280, 720, [0, 164, -500]).y < 0); assert.equal(project(v, 1280, 720, [0, 64, 500]).front, false);
  const turned = project({ ...v, yaw: Math.PI / 2 }, 1280, 720, [-500, 64, 0]); assert.ok(turned.front && Math.abs(turned.x) < 1e-6, 'yaw 90 degrees looks along -X');
  assert.ok(Math.abs(project({ ...v, pitch: 0.3 }, 1280, 720, [0, 64 + 500 * Math.tan(0.3), -500]).y) < 1e-6);
  assert.equal(keepIn(c, 400, 200).out, false);
  for (const p of [[900, 64, -100], [-900, 64, 500], [10, 64, 500], [0, 900, -100]]) { const k = keepIn(project(v, 1280, 720, p), 400, 200); assert.ok(k.out && Math.abs(Math.hypot(k.x / 400, k.y / 200) - 1) < 1e-9); }
  assert.ok(keepIn(project(v, 1280, 720, [50, 64, 500]), 400, 200).x > 0 && keepIn(project(v, 1280, 720, [50, 64, 500]), 400, 200).y > 0, 'behind and to the right: lower right');
});
test('finished rounds as one team sees them', () => {
  const h = [{ team: 0, reason: 'elim' }, { team: 1, reason: 'zone' }, { team: -1, reason: 'time' }, { team: 0, reason: 'unknown' }];
  assert.deepEqual(roundsFor(h, 0), [{ won: 1, icon: 'elim' }, { won: -1, icon: 'zoneheld' }, { won: 0, icon: 'time' }, { won: 1, icon: 'elim' }]); assert.equal(roundsFor(h, 1)[1].won, 1);
});
