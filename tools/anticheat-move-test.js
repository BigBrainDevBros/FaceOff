#!/usr/bin/env node
// Movement check of the anti-cheat (Move in src/meta/acwatch.js) on the real simulation.
// Part 1, no false alarms: on every 1v1 map two players run, jump, crouch-jump, stop and climb at
// random for minutes of game time, seen at every tick and through a lossy, jittery snapshot stream.
// Part 2, no misses: hovering, slow rising, gliding, flying along, walking through walls, speeding.
// usage: node tools/anticheat-move-test.js [--game build/unpacked/assets/game.js] [--minutes 4]
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const game = path.resolve(opt('--game', 'build/unpacked/assets/game.js')), minutes = +opt('--minutes', 4);
let passes = 0, fails = 0;
const ok = (c, m) => { if (c) passes++; else { fails++; console.error('FAIL ' + m); } };
const src = fs.readFileSync(game, 'utf8'), i0 = src.indexOf('var Nr={'), i1 = src.indexOf('var av={');
if (i0 < 0 || i1 < 0) { console.error('markers not found'); process.exit(2); }
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'acmove-'));
fs.writeFileSync(path.join(tmp, 'sim.js'), src.slice(i0, i1) + '\nmodule.exports={Bi,vT,Td,sv,Dl,Et};\n');
const S = require(path.join(tmp, 'sim.js'));
const sb = { console, Math }; sb.globalThis = sb; vm.createContext(sb);
vm.runInContext(fs.readFileSync(path.resolve(__dirname, '../src/meta/acwatch.js'), 'utf8'), sb);
const W = sb._foM.acwatch, MV = S.Bi.match.movement;
function rng(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }
const J = 4, C = 8, WALK = 16;
const mkSim = (json, seed) => S.vT({ data: S.Bi, map: S.Td(JSON.parse(JSON.stringify(json))), seed, players: [{ name: 'a', team: 0 }, { name: 'b', team: 1 }], options: { firstAttackTeam: 0, gameMode: 'classic' } });
const setMove = (c, fwd, strafe) => { c.fwd = fwd; c.strafe = strafe; };
const stepSim = (sim, c) => sim.step(c);
const close = (a, b) => a.alive && b.alive && Math.hypot(a.pos[0] - b.pos[0], a.pos[2] - b.pos[2]) < 1.1 && Math.abs(a.pos[1] - b.pos[1]) < 2.6;

const mapsDir = path.join(path.dirname(game), 'maps');
const maps = fs.readdirSync(mapsDir).filter((m) => fs.existsSync(path.join(mapsDir, m, 'map.json')));
let total = 0, air = 0, high = 0;
for (const m of maps) {
  const json = JSON.parse(fs.readFileSync(path.join(mapsDir, m, 'map.json'), 'utf8'));
  let sim; try { sim = mkSim(json, 7); } catch (e) { console.log('skip ' + m + ': ' + String(e.message).slice(0, 80)); continue; }
  const r = rng(m.length * 977 + 5), ps = sim.state.players, det = [0, 1].map(() => [W.Move(sim.world, MV), W.Move(sim.world, MV)]);
  const c = [S.Dl(), S.Dl()], mode = [{ t: 0 }, { t: 0 }], ticks = Math.round(minutes * 3600);
  for (let t = 0; t < ticks; t++) {
    for (let i = 0; i < 2; i++) {
      const k = mode[i], p = ps[i]; p.hp = 100;
      if (--k.t <= 0) { k.t = 15 + r() * 120; k.yaw = r() * 6.283; k.fwd = r() < 0.85 ? 1 : 0; k.str = r() < 0.35 ? (r() < 0.5 ? 1 : -1) : 0; k.jump = r() < 0.6; k.duck = r(); k.spin = r() < 0.3 ? (r() - 0.5) * 0.1 : 0; }
      k.yaw += k.spin; let b = 0;
      if (k.jump && t % 3) b |= J;
      if (k.duck < 0.25 || (k.duck < 0.5 && !p.grounded) || (k.duck < 0.6 && t % 8 < 4)) b |= C; else if (k.duck > 0.93) b |= WALK;
      Object.assign(c[i], { yaw: k.yaw, pitch: 0, buttons: b }); setMove(c[i], k.fwd, k.str);
    }
    stepSim(sim, c);
    if (sim.state.match.phase !== 'combat') { det.flat().forEach((d) => d.reset()); continue; }
    total++;
    for (let i = 0; i < 2; i++) {
      const p = ps[i], near = close(ps[0], ps[1]); if (!p.grounded) air++; if (p.pos[1] > 1) high++;
      if (!p.alive) { det[i][0].reset(); det[i][1].reset(); continue; }
      det[i][0].sample(sim.state.tick, p.pos, near);
      if (r() < 0.55) det[i][1].sample(sim.state.tick, p.pos.map((v) => +v.toFixed(3)), near);
    }
  }
  const bad = det.flat().filter((d) => Object.keys(d.state.found).length);
  ok(!bad.length, m + ': honest movement was flagged ' + JSON.stringify(bad.map((d) => [d.state.found, d.state.events.slice(0, 3)])));
}
ok(total > maps.length * 1000 && air > total * 0.2, 'the players really moved: ' + total + ' ticks, ' + air + ' in the air, ' + high + ' above 1 m');

// cheats, on the first map
const json = JSON.parse(fs.readFileSync(path.join(mapsDir, 'range', 'map.json'), 'utf8'));
function cheat(name, kind, secs, fn, every) {
  const sim = mkSim(json, 3), d = W.Move(sim.world, MV), p = sim.state.players[0], q = sim.state.players[1], c = [S.Dl(), S.Dl()];
  let at = -1, n = 0;
  for (let t = 0; n < secs * 60 && t < 7200; t++) {
    setMove(c[0], 0, 0); stepSim(sim, c); if (sim.state.match.phase !== 'combat') continue; n++;
    fn(p, n, sim); if (n % (every || 1) === 0) d.sample(sim.state.tick, p.pos, false);
    if (at < 0 && d.state.found[kind]) at = n;
  }
  const v = d.verdict();
  ok(at >= 0 && v.score >= 80, name + ': not caught ' + JSON.stringify([d.state.found, v]));
  if (at >= 0) console.log('  ' + name + ': found after ' + (at / 60).toFixed(1) + ' s, score ' + v.score);
}
let y0 = 0, x0 = 0, z0 = 0; const keep = (p, n) => { if (n === 1) { y0 = p.pos[1]; x0 = p.pos[0]; z0 = p.pos[2]; } p.vel[1] = 0; };
cheat('hovering 1.8 m up', 'fly', 8, (p, n) => { keep(p, n); p.pos[1] = y0 + Math.min(1.8, n * 0.05); });
cheat('hovering at jump height', 'fly', 8, (p, n) => { keep(p, n); p.pos[1] = y0 + Math.min(1.0, n * 0.04); });
cheat('rising slowly, 0.5 m/s', 'fly', 10, (p, n) => { keep(p, n); p.pos[1] = y0 + n * 0.5 / 60; });
cheat('rising fast', 'fly', 6, (p, n) => { keep(p, n); p.pos[1] = y0 + Math.min(8, n * 0.15); }, 3);
cheat('low gravity', 'fly', 10, (p, n) => { keep(p, n); const t = (n % 150) / 60; p.pos[1] = y0 + Math.max(0, 5.65 * t - 0.5 * 4.6 * t * t); });
cheat('speed x1.5', 'speed', 12, (p, n) => { keep(p, n); const a = n * 0.07; p.pos[0] = x0 + Math.cos(a) * 1.7; p.pos[2] = z0 + Math.sin(a) * 1.7; p.pos[1] = y0; });
{ // through walls: straight across the whole map at walking pace
  const sim = mkSim(json, 3), d = W.Move(sim.world, MV), b = sim.map.bounds, y = sim.state.players[0].pos[1];
  for (let line = 0; line < 4; line++) { let t = line * 9000; for (let x = b.min[0] + 1; x < b.max[0] - 1; x += 0.07) d.sample(++t, [x, y, b.min[2] + (b.max[2] - b.min[2]) * (0.25 + line * 0.15)], false); }
  ok(d.state.found.noclip >= 4 && d.verdict().score >= 80, 'walking through walls: ' + JSON.stringify(d.state.found));
}
{ // every gun held down at point-blank range, head and body, through reloads: the rules on rate, magazine and damage must not trip
  const D = S.Bi, guns = Object.keys(D.weapons).filter((w) => !D.weapons[w].melee); let shots = 0;
  for (const g of guns) for (const pitch of [0, -0.12]) {
    const sim = mkSim(json, 5), A = W.HostAudit(D), [me, foe] = sim.state.players, c = [S.Dl(), S.Dl()], slot = D.weapons[g].slot === 'secondary' ? 'secondary' : 'primary', q = [];
    for (const t of ['weapon:fire', 'player:damage', 'weapon:reloadEnd', 'player:pickup', 'player:spawn', 'eco:buy', 'player:death']) sim.events.on(t, (e) => q.push([t, e]));
    let n = 0;
    for (let t = 0; n < 1500 && t < 6000; t++) {
      if (sim.state.match.phase === 'combat') {
        n++; if (n === 1) { me.inv[slot] = g; me.ammo[g] = { mag: D.weapons[g].mag, reserve: 999 }; me.slot = slot; me.fs.nextFireAt = 0; }
        me.hp = 100; foe.armor = 0; foe.vel[0] = foe.vel[2] = 0; if (n % 40 === 1) { foe.hp = 100; for (const x of Object.values(A.state.players)) { x.hp = null; x.dmgIn = x.lost = 0; } }
        foe.pos[0] = me.pos[0]; foe.pos[1] = me.pos[1]; foe.pos[2] = me.pos[2] - 1.3; c[0].yaw = 0; c[0].pitch = pitch; c[0].buttons = me.ammo[g] && me.ammo[g].mag <= 0 ? 64 : n % 3 ? 1 : (D.weapons[g].auto === false ? 0 : 1); if (foe.hp < 60) foe.hp = 100;
      }
      stepSim(sim, c);
      for (const [t2, e] of q) { if (t2 === 'weapon:fire' && e.playerId === 0) shots++; A.event(sim.state.tick, t2, e); } q.length = 0;
    }
    const f = A.state.found; ok(!f.rapid_fire && !f.ammo && !f.damage, g + ': honest fire was flagged ' + JSON.stringify([f, A.state.events.slice(0, 2)]));
  }
  ok(shots > guns.length * 30, 'every gun was really fired: ' + shots + ' shots with ' + guns.length + ' guns');
}
{ // a sped-up host
  const run = (f, stall) => { const c = W.Clock(60); let ms = 0; for (let k = 0; k < 60 * 60; k++) { ms += 1000 / 60 / f; if (stall && k % 1200 === 600) ms += 1500; c.tick(k, ms); } return c.verdict().level; };
  ok(run(1.3) === 'strong' && run(1) === 'clean' && run(1.03, true) === 'clean', 'game speed: 1.3x found; normal, stalling not');
}
fs.rmSync(tmp, { recursive: true, force: true });
console.log('anticheat move: ' + passes + ' passed, ' + fails + ' failed (' + maps.length + ' maps, ' + (total / 3600).toFixed(0) + ' minutes of honest movement)');
process.exit(fails ? 1 : 0);
