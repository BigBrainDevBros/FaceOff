// Everything that flashes, flies, burns or leaves a mark. Reads sim events and ctx, never changes the sim. Owner: gunplay.
// Fixed budget: particles 1 draw call, tracers 1, decals 1, shells 1, smoke 1 (+1 veil), fire 1, thrown grenades 1 each, no lights of its own.
import * as THREE from 'three';
import { MATERIALS, TICK, dirFrom } from '../shared.js';
import { statsFor } from '../sim/weapons.js';
import { nodeAt } from '../sim/hitboxes.js';
import { buildWeapon } from '../viewmodel/weapons.js';
import { CELL, MARK, fxTextures } from './textures.js';
import { createParticles, createTracers } from './particles.js';
import { createDecals } from './decals.js';
import { createShells } from './shells.js';
import { createFire, createSmoke } from './smoke.js';

const rnd = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a)), pick = (L) => L[Math.floor(Math.random() * L.length)];
const DUST = { concrete: [0.6, 0.58, 0.54], plaster: [0.74, 0.68, 0.58], brick: [0.52, 0.33, 0.25], tile: [0.72, 0.71, 0.67], wood: [0.46, 0.33, 0.2], metal: [0.34, 0.34, 0.36], grate: [0.34, 0.34, 0.36], dirt: [0.34, 0.26, 0.18], sand: [0.68, 0.56, 0.4], glass: [0.8, 0.87, 0.9] };
const SPARK = [6, 3.1, 1.1], HOT = [9, 5.2, 2.1], FLASH = [2.6, 1.25, 0.42], BLOOD = [0.13, 0.008, 0.007], BLOOD_LIGHT = [0.25, 0.018, 0.014];
// chipped edges take the colour of what is under the paint
const TINT = { plaster: [1.25, 1.15, 1], brick: [1.15, 0.72, 0.56], sand: [1.7, 1.4, 1], tile: [1.2, 1.18, 1.1] };
const NOBLOOD = [0.62, 0.6, 0.56];
const around = (n, k, s, out = [0, 0, 0]) => { for (let i = 0; i < 3; i++) out[i] = (n[i] + (Math.random() * 2 - 1) * k) * s; return out; };

export function createFx(renderer, world) {
  const scene = renderer.scene, T = fxTextures(), map = world.map || {}, sun = map.sun || { dir: [0.4, 0.8, 0.3], color: '#fff2dc', intensity: 3 };
  const light = { dir: new THREE.Vector3(...sun.dir).normalize(), color: new THREE.Color(sun.color || '#fff2dc').multiplyScalar(0.8), sky: new THREE.Color('#d2d4d4').multiplyScalar(0.72) };
  const parts = createParticles(scene, T.particles), tracers = createTracers(scene), decals = createDecals(scene, T.decals), shells = createShells(scene, world), smoke = createSmoke(scene, T.smoke, light), fire = createFire(scene, T.flame);
  const queue = [], nades = new Map(), spare = { he: [], flash: [], smoke: [], fire: [] }, holder = new THREE.Group(); holder.name = 'fx-grenades'; holder.userData.noShadow = true; scene.add(holder);
  const size = new THREE.Vector2(); let time = 0, amount = 1, gore = true, muzzle = null, emberAt = 0, lampAt = 0, warm = 0;
  const count = (n) => Math.max(1, Math.round(n * amount));
  const glow = (pos, color, power, life, reach = 420, own = false) => { if (renderer.flash) renderer.flash(pos, color, power, reach, life, own); }; // the renderer owns the lights
  // how bright an unlit thing at this place has to be drawn to fit in: shade and rooms are darker than the sunny yard
  const up = light.dir.toArray(), lit = (p) => { const L = renderer.sampleLight ? renderer.sampleLight(p) : null, sky = L ? L.sky * 0.42 + (L.rgb[0] + L.rgb[1] + L.rgb[2]) * 0.4 : 0.5; return Math.min(1.25, 0.12 + sky + (world.ray(p, up, 3000) ? 0 : 0.6)); };
  const floorAt = (p) => { const h = world.ray(p, [0, -1, 0], 300); return h ? h.pos[1] + 0.15 : -1e6; };

  // ---------------------------------------------------------------- guns
  function muzzleFlash(p, dir, S, local, at) {
    const k = local ? 1 : 2.1, quiet = S && S.silenced, big = S && (S.damage > 60 || S.pellets) ? 1.7 : S && (S.slot === 2 || S.shellSize < 0.9) ? 0.8 : 1, M = local ? { muzzle: true } : {}, x = local ? 0 : at[0], y = local ? 0 : at[1], z = local ? 0 : at[2];
    if (quiet) { parts.add(x, y, z, 0, 0, 0, { life: 0.035, size: 1.4 * k, cell: CELL.glow, color: [2.4, 1.6, 0.9], alpha: 0.5, add: 1, fade: 3, ...M }); }
    else {
      const s = rnd(0.8, 1.25) * big * k; parts.add(x, y, z, 0, 0, 0, { life: 0.05, size: 7.5 * s, size2: 9.5 * s, cell: pick([CELL.starA, CELL.starB]), color: FLASH, alpha: 0.55, add: 1, fade: 4, ...M });
      parts.add(x, y, z, 0, 0, 0, { life: 0.045, size: 3 * s, cell: CELL.glow, color: [2.8, 1.9, 0.85], alpha: 0.6, add: 1, fade: 4, ...M }); parts.add(x, y, z, 0, 0, 0, { life: 0.06, size: 12 * s, cell: CELL.soft, color: [0.7, 0.3, 0.08], alpha: 0.2, add: 1, fade: 2, ...M });
      for (let i = 0; i < count(3); i++) { const v = around(dir, 0.22, rnd(260, 620)); parts.add(x, y, z, v[0], v[1], v[2], { life: rnd(0.05, 0.12), drag: 5, gravity: 200, size: 0.16 * k, stretch: 0.014, cell: CELL.streak, color: HOT, alpha: 0.9, add: 1, ...M }); }
      glow(at, '#ffbf78', (local ? 0.28 : 0.5) * big, 0.055, 420, local);
    }
    for (let i = 0; i < count(quiet ? 1 : 2); i++) { const v = around(dir, 0.3, rnd(18, 60)); parts.add(at[0] + dir[0] * 2, at[1] + dir[1] * 2, at[2] + dir[2] * 2, v[0], v[1] + 8, v[2], { life: rnd(0.35, 0.7), drag: 2.5, gravity: -14, size: 1.6 * k, size2: rnd(6, 10) * k, spin: rnd(-1, 1), cell: pick([CELL.puffA, CELL.puffB]), color: [0.6, 0.6, 0.6], alpha: local ? 0.1 : 0.16, fade: 1 }); }
  }
  function impact(im, dir, S, first) {
    const m = im.mat, n = im.n, p = im.pos, b = lit([p[0] + n[0] * 3, p[1] + n[1] * 3, p[2] + n[2] * 3]), c = (DUST[m] || DUST.concrete).map((v) => v * b), kind = (MATERIALS[m] || {}).decal || 'stone', heavy = S ? (S.pellets ? 0.62 : Math.min(1.8, 0.65 + S.damage / 90)) : 1, out = im.exit;
    const x = p[0] + n[0] * 0.6, y = p[1] + n[1] * 0.6, z = p[2] + n[2] * 0.6, dn = dir[0] * n[0] + dir[1] * n[1] + dir[2] * n[2], r = out ? n : [0, 1, 2].map((i) => n[i] * 0.75 + (dir[i] - 2 * dn * n[i]) * 0.35);
    const hole = { stone: [out || heavy > 1.4 ? MARK.crater : MARK.stone, 5.4], wood: [MARK.wood, 5.2], metal: [MARK.metal, 4.4], dirt: [MARK.dirt, 8], glass: [MARK.glass, 15] }[kind]; decals.add(p, n, { cell: pick(hole[0]), size: hole[1] * heavy * rnd(0.85, 1.2) * (out ? 1.25 : 1), angle: kind === 'wood' ? rnd(-0.2, 0.2) : undefined, alpha: 0.96, color: TINT[m] });
    if (!first && (amount < 0.7 || first === 0)) return; // first: true, false, or 0 = only the hole
    const puff = (k, sp, life, s0, s1, a) => { for (let i = 0; i < count(k); i++) { const v = around(r, 0.55, rnd(0.3, 1) * sp); parts.add(x, y, z, v[0], v[1], v[2], { life: life * rnd(0.7, 1.3), drag: 5.5, gravity: 22, size: s0, size2: s1 * rnd(0.7, 1.25) * heavy, spin: rnd(-1.4, 1.4), cell: pick([CELL.puffA, CELL.puffB]), color: c.map((v2) => v2 * rnd(0.82, 1.05)), alpha: a, fade: 0.8 }); } };
    const chips = (k, cell, s, sp, col) => { const f = floorAt([x, y, z]); for (let i = 0; i < count(k); i++) { const v = around(r, 0.75, rnd(0.35, 1) * sp); parts.add(x, y, z, v[0], v[1] + 30, v[2], { life: rnd(0.5, 1), drag: 0.6, gravity: 800, size: s * rnd(0.6, 1.3), spin: rnd(-22, 22), cell, color: col.map((v2) => v2 * rnd(0.6, 1)), alpha: 1, fade: 6, floor: f }); } };
    const sparks = (k, sp, s) => { for (let i = 0; i < count(k); i++) { const v = around(r, 0.8, rnd(0.25, 1) * sp); parts.add(x, y, z, v[0], v[1], v[2], { life: rnd(0.1, 0.34), drag: 2.4, gravity: 620, size: s, stretch: 0.016, cell: CELL.streak, color: SPARK, alpha: 1, add: 1, fade: 1.5 }); } };
    if (kind === 'metal') { sparks(9, 460, 0.3); parts.add(x, y, z, 0, 0, 0, { life: 0.07, size: 4.5 * heavy, size2: 2, cell: CELL.starB, color: HOT, alpha: 0.9, add: 1, fade: 2 }); puff(3, 70, 0.5, 1.8, 10, 0.34); }
    else if (kind === 'wood') { puff(5, 105, 0.6, 2, 12, 0.5); chips(6, CELL.splinter, 1.7, 190, [0.62 * b, 0.44 * b, 0.26 * b]); }
    else if (kind === 'dirt') { puff(6, 130, 0.75, 2.4, 15, 0.55); chips(5, CELL.chip, 0.7, 170, c.map((v) => v * 0.7)); }
    else if (kind === 'glass') { puff(2, 70, 0.4, 2, 9, 0.25); chips(9, CELL.shard, 1.25, 210, [0.85 * b, 0.95 * b, b]); sparks(1, 200, 0.2); }
    else { puff(6, 130, 0.7, 2.6, 15, 0.6); chips(6, CELL.chip, 0.66, 200, c); if (Math.random() < 0.55) sparks(2, 300, 0.2); }
  }
  // the first puff comes from the shot itself, so a hit reads at once even before the server confirms it
  function flesh(p, dir, k) {
    const b = 0.35 + 0.65 * lit(p), c = (gore ? BLOOD : NOBLOOD).map((v) => v * b), l = (gore ? BLOOD_LIGHT : NOBLOOD).map((v) => v * b), back = dir.map((v) => -v); p = [p[0] - dir[0] * 3.5, p[1] - dir[1] * 3.5, p[2] - dir[2] * 3.5]; // in front of the skin
    parts.add(p[0], p[1], p[2], back[0] * 30, 6, back[2] * 30, { life: 0.16, drag: 6, size: 3 * k, size2: 7 * k, cell: CELL.mistA, color: l.map((v) => v * 1.2), alpha: 0.95, fade: 1.6 });
    for (let i = 0; i < count(5); i++) { const v = around(i % 2 ? dir : back, 0.55, rnd(24, 95) * k); parts.add(p[0], p[1], p[2], v[0], v[1] + 12, v[2], { life: rnd(0.24, 0.5), drag: 6, gravity: 90, size: 2 * k, size2: rnd(6.5, 11) * k, spin: rnd(-2, 2), cell: pick([CELL.mistA, CELL.mistB]), color: i ? c : l, alpha: 0.8, fade: 1.1 }); }
    for (let i = 0; i < count(6); i++) { const v = around(i < 4 ? dir : back, 0.5, rnd(90, 300) * k); parts.add(p[0], p[1], p[2], v[0], v[1] + 40, v[2], { life: rnd(0.25, 0.5), drag: 1.5, gravity: 800, size: rnd(0.3, 0.62), stretch: 0.006, cell: CELL.drop, color: c, alpha: 0.95, fade: 3 }); }
  }
  function splatter(p, dir, k) { if (!gore) return; const h = world.ray([p[0] + dir[0] * 12, p[1] + dir[1] * 12, p[2] + dir[2] * 12], dir, 150 * k); if (h) decals.add(h.pos, h.n, { cell: pick(MARK.blood), size: rnd(18, 30) * k, alpha: 0.85 * (1 - h.dist / (190 * k)) }); }
  function shot(e, ctx, local) {
    const S = statsFor(e.weapon, ctx.profile), d = e.dir, cy = Math.cos(ctx.view.yaw), sy = Math.sin(ctx.view.yaw); let at;
    if (local) at = muzzle || [0, 1, 2].map((i) => ctx.view.pos[i] + d[i] * 28 + [cy, 0, -sy][i] * 6 - (i === 1 ? 5 : 0));
    else { const q = ctx.remotes && ctx.remotes.get(e.id); at = q ? nodeAt(q, 'handL') : e.from; at = [0, 1, 2].map((i) => at[i] + d[i] * 16); }
    if (!local || !ctx.view.thirdPerson) muzzleFlash(e, d, S, local, at);
    const L = Math.hypot(e.end[0] - at[0], e.end[1] - at[1], e.end[2] - at[2]), show = S && S.tracer !== false;
    if (L > 60 && show) { if (S.scope) tracers.add(at, e.end, { speed: 0, len: 0.38, width: 0.5, bright: local ? 0.16 : 0.42, warm: 0.1 }); if (!local || e.shotIndex % 2 === 0) tracers.add(at, e.end, { speed: local ? 14000 : 11000, len: local ? 230 : 280, width: local ? 0.28 : 0.5, bright: local ? 0.75 : 1.6, warm: 1 }); }
    let first = true, dust = S && S.pellets ? 3 : 99, blood = S && S.pellets ? 3 : 99; for (const im of e.impacts) { if (im.player) { if (im.player !== ctx.meId && blood-- > 0) flesh(im.pos, d, S && S.damage > 60 ? 1.35 : 1); } else impact(im, d, S, dust-- > 0 ? first : 0); first = false; }
    if (S && S.slot < 3) { // brass
      const r = [cy, 0, -sy], f = dirFrom(ctx.view.yaw, 0); let o, v;
      if (local) { const w = ctx.me.vel || [0, 0, 0]; o = [0, 1, 2].map((i) => ctx.view.pos[i] + d[i] * 15 + r[i] * 5.4 - (i === 1 ? 4.2 : 0)); v = [0, 1, 2].map((i) => r[i] * rnd(70, 115) - f[i] * rnd(5, 30) + w[i] + (i === 1 ? rnd(60, 105) : 0)); }
      else { const q = ctx.remotes && ctx.remotes.get(e.id); if (!q) return; const y = q.yaw; o = nodeAt(q, 'handR'); v = [Math.cos(y) * rnd(60, 110), rnd(60, 100), -Math.sin(y) * rnd(60, 110)]; }
      const wait = { awp: 0.55, ssg08: 0.47, nova: 0.33 }[S.id]; if (!wait) shells.add(o, v, S.shellSize); else late.push({ t: wait, o, v, s: S.shellSize }); // the case leaves when the action is worked
    }
  }
  const late = [];

  // ---------------------------------------------------------------- explosions
  function explosion(p, n) {
    const f = floorAt([p[0], p[1] + 4, p[2]]), x = p[0], y = p[1] + 8, z = p[2], b = lit([x, y + 20, z]); glow([x, y + 14, z], '#ffd29a', 2.6, 0.22, 700);
    parts.add(x, y, z, 0, 0, 0, { life: 0.075, size: 46, size2: 80, cell: CELL.glow, color: [5, 2.4, 0.8], alpha: 0.9, add: 1, fade: 1.6, floor: f });
    for (let i = 0; i < count(18); i++) { const v = around([0, 0.55, 0], 1, rnd(120, 360)); parts.add(x, y, z, v[0], v[1], v[2], { life: rnd(0.2, 0.5), drag: 7, gravity: -70, size: rnd(12, 20), size2: rnd(36, 62), spin: rnd(-3, 3), cell: CELL.ball, color: [rnd(1.1, 1.9), rnd(0.2, 0.36), rnd(0.02, 0.05)], alpha: 0.95, add: 0.1, fade: 2, floor: f }); }
    for (let i = 0; i < count(26); i++) { const v = around([0, 0.8, 0], 1, rnd(90, 320)), g = rnd(0.07, 0.17); parts.add(x, y, z, v[0], v[1], v[2], { delay: rnd(0.1, 0.26), life: rnd(1.2, 2.8), drag: 3.4, gravity: -24, size: rnd(14, 24), size2: rnd(62, 112), spin: rnd(-0.8, 0.8), cell: pick([CELL.puffA, CELL.puffB]), color: [g * b, g * b * 0.96, g * b * 0.92], alpha: 0.9, fade: 1.3, floor: f }); }
    for (let i = 0; i < count(18); i++) { const a = i / count(18) * 6.283 + rnd(0.3), s = rnd(200, 420); parts.add(x, f + 7, z, Math.cos(a) * s, rnd(8, 40), Math.sin(a) * s, { life: rnd(0.8, 1.6), drag: 3.8, size: 10, size2: rnd(38, 64), spin: rnd(-1, 1), cell: pick([CELL.puffA, CELL.puffB]), color: [0.46 * b, 0.42 * b, 0.36 * b], alpha: 0.5, fade: 0.8, floor: f }); }
    for (let i = 0; i < count(30); i++) { const v = around([0, 0.6, 0], 1, rnd(260, 900)); parts.add(x, y, z, v[0], v[1], v[2], { life: rnd(0.2, 0.7), drag: 1.6, gravity: 620, size: rnd(0.35, 0.7), stretch: 0.014, cell: CELL.streak, color: HOT, alpha: 1, add: 1, fade: 1.5, floor: f }); }
    for (let i = 0; i < count(14); i++) { const v = around([0, 0.9, 0], 1, rnd(140, 420)); parts.add(x, y, z, v[0], v[1], v[2], { life: rnd(0.8, 1.5), drag: 0.5, gravity: 800, size: rnd(0.7, 1.7), spin: rnd(-20, 20), cell: CELL.chip, color: [0.2, 0.18, 0.16], alpha: 1, fade: 6, floor: f }); }
    const h = world.ray([x, p[1] + 6, z], [0, -1, 0], 60); if (h) decals.add(h.pos, h.n, { cell: MARK.scorch[0], size: 120, alpha: 0.72 }); void n;
  }
  function flashbang(p) { glow([p[0], p[1] + 10, p[2]], '#ffffff', 5, 0.18, 1000); parts.add(p[0], p[1] + 4, p[2], 0, 0, 0, { life: 0.16, size: 70, size2: 150, cell: CELL.glow, color: [18, 18, 19], alpha: 1, add: 1, fade: 2 }); for (let i = 0; i < count(18); i++) { const v = around([0, 0.4, 0], 1, rnd(200, 700)); parts.add(p[0], p[1] + 4, p[2], v[0], v[1], v[2], { life: rnd(0.15, 0.45), drag: 2, gravity: 500, size: 0.4, stretch: 0.012, cell: CELL.streak, color: [10, 10, 11], alpha: 1, add: 1 }); } for (let i = 0; i < count(7); i++) { const v = around([0, 0.6, 0], 1, rnd(20, 90)); parts.add(p[0], p[1] + 4, p[2], v[0], v[1], v[2], { life: rnd(0.8, 1.5), drag: 3, gravity: -12, size: 8, size2: rnd(26, 42), spin: rnd(-1, 1), cell: CELL.puffA, color: [0.7, 0.7, 0.72], alpha: 0.32, fade: 0.8 }); } }
  function ignite(e, ctx) { const g = (ctx.sim.grenades || []).find((q) => q.gid === e.gid), p = e.pos; glow([p[0], p[1] + 20, p[2]], '#ff9a48', 1.6, 0.3, 560); for (let i = 0; i < count(14); i++) { const v = around([0, 0.7, 0], 1, rnd(60, 220)); parts.add(p[0], p[1] + 5, p[2], v[0], v[1], v[2], { life: rnd(0.2, 0.5), drag: 4, gravity: -80, size: rnd(8, 14), size2: rnd(24, 42), spin: rnd(-3, 3), cell: CELL.ball, color: [1.5, 0.27, 0.03], alpha: 0.9, add: 0.1, fade: 1.2 }); } const s = floorAt([p[0], p[1] + 6, p[2]]); for (let i = 0; i < count(10); i++) { const v = around([0, 0.8, 0], 1, rnd(90, 240)); parts.add(p[0], p[1] + 5, p[2], v[0], v[1], v[2], { life: rnd(0.6, 1.1), gravity: 800, size: rnd(0.7, 1.3), spin: rnd(-20, 20), cell: CELL.shard, color: [0.5, 0.42, 0.25], fade: 6, floor: s }); } if (g && g.pts) for (let i = 0; i < g.pts.length; i += 2) decals.add([g.pts[i][0], g.pts[i][1], g.pts[i][2]], [0, 1, 0], { cell: MARK.burn[0], size: rnd(60, 84), alpha: 0.8 }); }

  function handle(e, ctx) {
    const local = e.id === ctx.meId;
    switch (e.t) {
      case 'shot': shot(e, ctx, local); break;
      case 'hurt': if (e.id !== ctx.meId && e.dir && e.weapon !== 'fire') { const head = e.group === 'head'; if (head || e.kill) { flesh(e.pos, e.dir, head ? 1.15 : 1.05); if (head) { parts.add(e.pos[0], e.pos[1], e.pos[2], 0, 0, 0, { life: 0.07, size: 7, size2: 3, cell: CELL.starB, color: gore ? [1.7, 0.75, 0.55] : HOT, alpha: 0.6, add: 1, fade: 2 }); if (e.armored) for (let i = 0; i < count(7); i++) { const v = around(e.dir.map((q) => -q), 0.9, rnd(120, 420)); parts.add(e.pos[0], e.pos[1], e.pos[2], v[0], v[1], v[2], { life: rnd(0.1, 0.26), drag: 2, gravity: 600, size: 0.3, stretch: 0.014, cell: CELL.streak, color: SPARK, add: 1 }); } } } if (e.weapon !== 'he') splatter(e.pos, e.dir, head ? 1.25 : 1); if (statsFor(e.weapon) && statsFor(e.weapon).melee) flesh(e.pos, e.dir, 1); } break;
      case 'swing': if (e.hit === 'world' && e.pos && e.n) { decals.add(e.pos, e.n, { cell: MARK.slash[0], size: 4, long: 2.6, along: [Math.cos(ctx.view.yaw), -0.35, -Math.sin(ctx.view.yaw)], alpha: 0.9 }); const metal = (MATERIALS[e.mat] || {}).decal === 'metal'; for (let i = 0; i < count(metal ? 6 : 3); i++) { const v = around(e.n, 0.8, rnd(60, 200)); parts.add(e.pos[0], e.pos[1], e.pos[2], v[0], v[1], v[2], metal ? { life: rnd(0.1, 0.25), gravity: 600, size: 0.25, stretch: 0.014, cell: CELL.streak, color: SPARK, add: 1 } : { life: rnd(0.3, 0.6), drag: 5, size: 1.5, size2: 7, cell: CELL.puffA, color: DUST[e.mat] || DUST.concrete, alpha: 0.35 }); } } break;
      case 'detonate': if (e.kind === 'he') explosion(e.pos, e.n); else if (e.kind === 'flash') flashbang(e.pos); else if (e.kind === 'fire') ignite(e, ctx); break;
      case 'expire': if (e.kind === 'fire') for (let i = 0; i < count(10); i++) { const p = e.pos || [0, -9999, 0]; parts.add(p[0] + rnd(-90, 90), p[1] + 6, p[2] + rnd(-90, 90), 0, rnd(20, 60), 0, { life: rnd(1, 2), drag: 1, size: 8, size2: rnd(30, 46), cell: CELL.puffB, color: [0.16, 0.15, 0.15], alpha: 0.35 }); } break;
      case 'land': if (e.speed > 420) { const q = local ? ctx.me : ctx.remotes && ctx.remotes.get(e.id); if (q) for (let i = 0; i < count(8); i++) { const a = rnd(6.283), s = rnd(40, 110); parts.add(q.pos[0], q.pos[1] + 2, q.pos[2], Math.cos(a) * s, 6, Math.sin(a) * s, { life: rnd(0.4, 0.8), drag: 5, size: 3, size2: 16, cell: CELL.puffA, color: [0.6, 0.56, 0.5], alpha: 0.25 }); } } break;
      case 'phase': if (e.phase === 'freeze') { decals.clear(); late.length = 0; } break;
    }
  }

  // ---------------------------------------------------------------- thrown grenades
  function model(kind) { const o = spare[kind].pop(); if (o) return o; const g = new THREE.Group(), w = buildWeapon(kind, { lod: 1 }); w.scale.setScalar(1 / 0.0254); w.traverse((m) => { m.castShadow = false; }); g.add(w); return g; }
  function thrown(dt, ctx) {
    const L = ctx.sim.grenades || [];
    for (const g of L) {
      if (g.state !== 'fly' && !(g.state === 'smoke' && g.t < 17)) continue; let q = nades.get(g.gid);
      if (!q) { const o = model(g.kind); holder.add(o); nades.set(g.gid, (q = { o, kind: g.kind, p: new THREE.Vector3(...g.pos), spin: new THREE.Vector3(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).normalize(), puff: 0 })); o.rotation.set(rnd(6), rnd(6), rnd(6)); }
      const b = (g.rest ? 0 : (ctx.alpha ?? 1) - 1) * TICK, x = g.pos[0] + g.vel[0] * b, y = g.pos[1] + g.vel[1] * b, z = g.pos[2] + g.vel[2] * b, d = Math.hypot(x - q.p.x, y - q.p.y, z - q.p.z), k = d > 90 ? 1 : 1 - Math.exp(-45 * dt); q.p.x += (x - q.p.x) * k; q.p.y += (y - q.p.y) * k; q.p.z += (z - q.p.z) * k; q.o.position.copy(q.p);
      const v = Math.hypot(...g.vel); if (v > 8) q.o.rotateOnWorldAxis(q.spin, Math.min(14, v * 0.022) * dt); q.seen = time;
      if (g.state === 'fly' && v > 60 && (q.puff -= dt) < 0) { q.puff = 0.03; parts.add(q.p.x, q.p.y, q.p.z, 0, 4, 0, { life: 0.45, size: 0.9, size2: 3.4, cell: CELL.puffA, color: g.kind === 'fire' ? [0.9, 0.42, 0.12] : [0.75, 0.75, 0.75], alpha: g.kind === 'fire' ? 0.5 : 0.16, add: g.kind === 'fire' ? 0.8 : 0 }); }
    }
    for (const [id, q] of nades) if (q.seen !== time) { holder.remove(q.o); spare[q.kind].push(q.o); nades.delete(id); }
  }
  function flames(dt, ctx) {
    const F = (ctx.sim.grenades || []).filter((g) => g.state === 'fire'); if (!F.length) return; if ((lampAt -= dt) < 0) { lampAt = 0.09; const g = F[Math.floor(Math.random() * F.length)], out = Math.min(1, (g.time - g.t) / 0.9) * Math.min(1, g.t / 0.4); glow([g.pos[0] + rnd(-20, 20), g.pos[1] + 40, g.pos[2] + rnd(-20, 20)], '#ff8a3c', out * rnd(0.75, 1.05), 0.22, 460); } emberAt -= dt; if (emberAt < 0) { emberAt = 0.07 / amount; for (const f of F) { const q = pick(f.pts); if (q[3] > f.t) continue; parts.add(q[0] + rnd(-14, 14), q[1] + 24, q[2] + rnd(-14, 14), rnd(-14, 14), rnd(50, 110), rnd(-14, 14), Math.random() < 0.5 ? { life: rnd(0.6, 1.2), drag: 0.6, gravity: -30, size: 0.32, stretch: 0.012, cell: CELL.streak, color: SPARK, add: 1 } : { life: rnd(1, 1.9), drag: 0.8, gravity: -20, size: 9, size2: rnd(30, 46), spin: rnd(-1, 1), cell: pick([CELL.puffA, CELL.puffB]), color: [0.09, 0.085, 0.08], alpha: 0.26 }); } }
  }

  return {
    parts, tracers, decals, shells, smoke, fire,
    onEvent(e) { if (queue.length < 400) queue.push(e); }, // drawn in update(), when the camera and the muzzle of this frame are known
    update(dt, ctx) {
      time += dt; const q = ctx.settings && ctx.settings.get ? ctx.settings.get('quality') : 'medium'; amount = q === 'low' ? 0.5 : q === 'high' || q === 'ultra' ? 1.2 : 0.9; gore = !(ctx.settings && ctx.settings.get && ctx.settings.get('blood') === false); muzzle = ctx.muzzle || null;
      if (warm < 4 && (warm += dt) > 0.4) { for (const k in spare) if (!spare[k].length && ![...nades.values()].some((x) => x.kind === k)) { spare[k].push(model(k)); break; } if (Object.values(spare).every((s) => s.length)) warm = 9; else warm = 0.2; } // build the grenade models one by one, so the first throw does not stutter
      parts.update(time, null); tracers.update(time, renderer.camera, 1); const local = muzzle || ctx.view.pos; for (const e of queue) handle(e, ctx); queue.length = 0;
      for (let i = late.length - 1; i >= 0; i--) if ((late[i].t -= dt) <= 0) { const s = late.splice(i, 1)[0], r = ctx.view.yaw, w = ctx.view.pos; shells.add(Math.hypot(s.o[0] - w[0], s.o[2] - w[2]) < 60 ? [w[0] - Math.sin(r) * 14 + Math.cos(r) * 5, w[1] - 5, w[2] - Math.cos(r) * 14 - Math.sin(r) * 5] : s.o, s.v, s.s); }
      renderer.gl.getDrawingBufferSize(size); parts.update(time, muzzle || [0, 1, 2].map((i) => local[i] + dirFrom(ctx.view.yaw, ctx.view.pitch)[i] * 28 + (i === 1 ? -5 : 0) + [Math.cos(ctx.view.yaw), 0, -Math.sin(ctx.view.yaw)][i] * 6)); tracers.update(time, renderer.camera, size.y);
      thrown(dt, ctx); flames(dt, ctx); shells.update(dt); smoke.update(dt, ctx.sim, renderer.camera, time, lit); fire.update(ctx.sim, renderer.camera, time);
    },
    dispose() { for (const m of [parts, tracers, decals, shells, smoke, fire]) m.dispose(); scene.remove(holder); queue.length = 0; },
  };
}
