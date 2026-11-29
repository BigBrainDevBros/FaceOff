#!/usr/bin/env node
// Plays both tutorial courses on the training camp from start to finish with scripted
// input: doors stay shut until their stage is done, the obstacles need a jump and a
// crouch, dummies never move or attack, the player cannot die, and no wave ever starts.
// usage: node tools/zombie-course-test.js [--game build/unpacked/assets/game.js]
const H = require('./zsim.js');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const env = H.load({ game: opt('--game') });
const { Z } = env;
const B = { FIRE: 1, ADS: 2, JUMP: 4, CROUCH: 8, RELOAD: 64 };
let fails = 0, passes = 0;
function ok(cond, msg) { if (cond) passes++; else { fails++; console.error('FAIL ' + msg); } }
function eq(a, b, msg) { ok(a === b, msg + ' (got ' + JSON.stringify(a) + ', want ' + JSON.stringify(b) + ')'); }

function start(kind) {
  Z.course.pending = kind;
  const run = env.create({ map: 'camp', seed: 3, players: 1 });
  const sim = run.sim, p = sim.state.players[0], log = [], L = sim._zr.layout;
  ['course:start', 'course:stage', 'course:done', 'zombie:wave', 'zombie:end'].forEach((n) => sim.events.on(n, (e) => log.push(n + ':' + (e.id || e.kind || ''))));
  const r = { sim, p, log, L, yaw: 0, pitch: 0 };
  r.cs = () => sim.state.zm.course;
  r.id = () => { const c = r.cs(); return c.done ? 'END' : Z.course.KINDS[c.kind][c.stage].id; };
  r.step = (n = 1, o = {}) => { for (let i = 0; i < n; i++) { const c = {}; c[p.id] = H.cmd(Object.assign({ yaw: r.yaw, pitch: r.pitch }, o)); sim.step(c); } };
  // walk towards (x, z) until close or out of time; returns true when it got there
  r.walk = (x, z, o = {}, max = 900) => {
    for (let i = 0; i < max; i++) {
      const dx = x - p.pos[0], dz = z - p.pos[2];
      if (Math.hypot(dx, dz) < 0.35) return true;
      r.yaw = Math.atan2(-dx, -dz); r.pitch = 0;
      r.step(1, Object.assign({ fwd: 1 }, o));
    }
    return false;
  };
  r.aim = (z, part) => {
    const v = Z.zombies.volumes(z), eye = sim._fo.eye(p);
    const tx = part === 'head' ? v.hx : z.pos[0], ty = part === 'head' ? v.hy : (v.y0 + v.y1) / 2, tz = part === 'head' ? v.hz : z.pos[2];
    const dx = tx - eye[0], dy = ty - eye[1], dz = tz - eye[2];
    r.yaw = Math.atan2(-dx, -dz); r.pitch = Math.atan2(dy, Math.hypot(dx, dz));
  };
  r.live = () => sim.state.enemies.filter((z) => z.st !== 'dead');
  // tap-fire at a zombie until it is dead
  r.kill = (z, part = 'body', max = 1500) => {
    for (let i = 0; i < max && z.st !== 'dead'; i++) {
      r.aim(z, part);
      const w = p.slot === 'primary' ? p.inv.primary : p.inv.secondary, a = p.ammo[w];
      if (a && a.mag === 0 && a.reserve > 0) { r.step(1, { buttons: B.RELOAD }); r.step(200); continue; }
      r.step(1, { buttons: i % 12 === 0 ? B.FIRE : 0 });
    }
    return z.st === 'dead';
  };
  r.buy = (id) => r.step(1, { buy: [id] });
  r.step(3);
  return r;
}

// ---- basic course ------------------------------------------------------------------
{
  const r = start('basic'), { sim, p, L } = r;
  eq(r.id(), 'move', 'basic course starts at the walk stage');
  eq(sim.state.match.phase, 'intermission', 'the course is never in a buy / round phase');
  ok(p.inv.secondary === 'usp' && p.ammo.usp.reserve > 0, 'basic course: pistol with spare ammo');
  // the first door is shut: walking at it does not get through
  r.walk(3, -11.4); r.walk(0, -11.4); r.walk(0, -14, {}, 300); // around the pad, then straight at the door
  eq(r.id(), 'move', 'walking around the pad does not finish the stage');
  ok(p.pos[2] > -12, 'door 1 is shut before the pad was reached (z ' + p.pos[2].toFixed(2) + ')');
  r.walk(0, -9.6);
  r.step(2);
  eq(r.id(), 'jump', 'reaching the pad finishes the walk stage');
  eq(r.cs().gates[0], 1, 'door 1 opens');
  // low wall: walking is not enough, jumping is
  r.walk(0, -14.6);
  r.walk(0, -17.5, {}, 240);
  ok(p.pos[2] > L.low.z, 'the low wall stops a walking player (z ' + p.pos[2].toFixed(2) + ')');
  eq(r.id(), 'jump', 'still on the jump stage');
  r.walk(0, -14.2);
  for (let i = 0; i < 200 && r.id() === 'jump'; i++) { r.yaw = 0; r.step(1, { fwd: 1, buttons: i % 30 < 2 ? B.JUMP : 0 }); }
  eq(r.id(), 'crouch', 'jumping the low wall finishes the jump stage');
  // beam: standing is not enough, crouching is
  r.walk(0, -23, {}, 240);
  ok(p.pos[2] > L.beam.z, 'the beam stops a standing player (z ' + p.pos[2].toFixed(2) + ')');
  r.walk(0, -23.5, { buttons: B.CROUCH }, 900);
  eq(r.id(), 'shoot', 'crouching under the beam finishes the crouch stage');
  eq(r.cs().gates[1], 1, 'door 2 opens');
  eq(r.live().length, 3, 'three dummies on the range');
  r.walk(0, -31);
  const d0 = r.live().map((z) => z.pos.slice());
  r.step(240);
  ok(r.live().every((z, i) => z.pos[0] === d0[i][0] && z.pos[2] === d0[i][2]), 'dummies do not move');
  eq(p.hp, 100, 'dummies do not attack');
  r.live().slice().forEach((z) => ok(r.kill(z, 'head'), 'dummy can be shot down'));
  r.step(2);
  eq(r.id(), 'reload', 'three kills finish the shooting stage');
  ok(p.ammo.usp.mag <= 4, 'the reload stage starts with a nearly empty magazine');
  r.step(1, { buttons: B.RELOAD }); r.step(240);
  eq(r.id(), 'spray', 'reloading finishes the reload stage');
  eq(p.inv.primary, 'ak47', 'the spray stage hands out an AK-47');
  eq(p.slot, 'primary', 'and puts it in the hands');
  r.step(60); r.yaw = 0; r.pitch = 0.05;
  for (let i = 0; i < 300 && r.id() === 'spray'; i++) r.step(1, { buttons: B.FIRE });
  eq(r.id(), 'ads', 'eight sprayed shots finish the spray stage');
  r.step(20);
  for (let i = 0; i < 60 && r.id() === 'ads'; i++) r.step(1, { buttons: B.ADS });
  eq(r.id(), 'switch', 'aiming down sights finishes the ADS stage');
  r.step(10); r.step(1, { select: 'secondary' }); r.step(40); r.step(1, { select: 'primary' }); r.step(40);
  eq(r.id(), 'buy', 'two switches finish the switch stage');
  eq(r.cs().gates[2], 1, 'door 3 opens');
  ok(p.money >= 2000, 'the buy stage gives money');
  r.buy('he');
  eq(r.id(), 'buy', 'the shop does not sell outside the shop room');
  r.walk(0, -49);
  ok(sim.canShop(p), 'the shop room is a buy zone');
  r.buy('he'); r.step(2);
  eq(r.id(), 'exam', 'buying anything finishes the buy stage');
  eq(r.cs().gates[3], 1, 'door 4 opens');
  const m = r.live()[0];
  ok(m && m.hold === 2, 'the final target is a moving dummy');
  const x0 = m.pos[0]; r.step(90);
  ok(Math.abs(m.pos[0] - x0) > 0.5, 'it paces left and right');
  r.walk(0, -57);
  ok(r.kill(m, 'body', 4000), 'the moving dummy can be shot down');
  r.step(2);
  eq(r.id(), 'done', 'killing it finishes the exam');
  r.step(60 * 8);
  ok(r.cs().done, 'the course ends after the closing text');
  ok(r.log.indexOf('course:done:basic') >= 0, 'course:done is emitted');
  ok(!r.log.some((l) => l.indexOf('zombie:wave') === 0 || l.indexOf('zombie:end') === 0), 'no wave starts and no run ends in a course');
  eq(sim.state.zm.wave, 0, 'wave counter stays 0');
}
// ---- zombie course -----------------------------------------------------------------
{
  const r = start('zombie'), { sim, p, L } = r;
  eq(r.id(), 'ammo', 'zombie course starts at the ammo stage');
  ok(p.pos[2] < -44 && p.pos[2] > -54, 'the player starts in the shop room');
  eq(p.ammo.usp.reserve, 0, 'no spare ammo at the start');
  ok(sim.canShop(p), 'the shop is open');
  r.walk(0, -56, {}, 300);
  ok(p.pos[2] > -54, 'the arena door is shut before ammo was bought');
  r.walk(0, -49);
  r.buy('am_usp'); r.step(2);
  eq(r.id(), 'kill', 'buying a magazine finishes the ammo stage');
  ok(p.ammo.usp.reserve > 0, 'the magazine arrived');
  eq(r.live().length, 3, 'three dummies in the arena');
  r.walk(0, -57);
  const money = p.money;
  r.live().slice().forEach((z) => ok(r.kill(z, 'body'), 'zombie dummy can be shot down'));
  ok(p.money > money, 'kills pay');
  r.step(2);
  eq(r.id(), 'head', 'three kills finish the kill stage');
  ok(r.kill(r.live()[0], 'head'), 'headshot kill');
  r.step(2);
  eq(r.id(), 'knife', 'a headshot kill finishes the headshot stage');
  r.step(1, { select: 'knife' }); r.step(60);
  const kz = r.live()[1];
  r.walk(kz.pos[0], kz.pos[2] + 1.0);
  for (let i = 0; i < 600 && r.id() === 'knife'; i++) { const t = r.live().find((z) => z.id === kz.id) || r.live()[0]; r.aim(t, 'head'); r.step(1, { buttons: i % 40 === 0 ? B.FIRE : 0 }); }
  eq(r.id(), 'gun', 'a knife kill finishes the knife stage');
  eq(r.live().length, 0, 'the dummies are cleared away');
  r.walk(0, -49);
  r.buy('p90'); r.step(2);
  eq(r.id(), 'mag', 'buying a primary finishes the gun stage');
  eq(p.ammo.p90.mag + p.ammo.p90.reserve, 0, 'the new gun is empty');
  r.buy('am_usp'); r.step(2);
  eq(r.id(), 'mag', 'pistol ammo does not count for the new gun');
  r.buy('am_p90'); r.step(2);
  eq(r.id(), 'fight', 'a magazine for the new gun finishes the stage');
  eq(sim.state.match.phase, 'combat', 'the last fight is the only combat stage');
  r.step(1, { select: 'primary' }); r.step(60); r.step(1, { buttons: B.RELOAD }); r.step(240);
  // stand still for a while: zombies arrive and hit, but the player cannot die
  r.step(60 * 25);
  ok(r.live().length > 0, 'real zombies came out');
  ok(r.live().some((z) => !z.hold), 'they are not dummies');
  ok(p.hp < 100, 'they hurt (hp ' + p.hp + ')');
  ok(p.alive && p.hp >= 35, 'but nobody fails a lesson (hp ' + p.hp + ')');
  for (let g = 0; g < 40 && r.id() === 'fight'; g++) { const z = r.live()[0]; if (z) r.kill(z, 'body', 900); else r.step(60); }
  eq(r.id(), 'done', 'killing all of them finishes the fight');
  eq(sim.state.match.phase, 'intermission', 'combat is over');
  r.step(60 * 13);
  ok(r.cs().done, 'the zombie course ends');
  ok(!r.log.some((l) => l.indexOf('zombie:wave') === 0 || l.indexOf('zombie:end') === 0), 'no wave starts and no run ends');
}
// ---- skipping ----------------------------------------------------------------------
{
  const r = start('basic');
  for (let i = 0; i < 30 && !r.cs().done; i++) { Z.course.skip(r.sim); r.step(2); }
  ok(r.cs().done, 'every stage can be skipped');
  eq(r.cs().gates.join(''), '1111', 'skipping opens every door');
  eq(Z.course.progress(r.sim), 1, 'progress is 1 at the end');
}
// ---- other maps are untouched ------------------------------------------------------
{
  Z.course.pending = 'basic';
  const run = env.create({ map: 'range', seed: 1, players: 1 });
  ok(!run.sim.state.zm.course, 'no course on other maps');
}
console.log('zombie course: ' + passes + ' passed, ' + fails + ' failed');
process.exit(fails ? 1 : 0);
