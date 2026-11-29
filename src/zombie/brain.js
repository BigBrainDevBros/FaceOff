/*
 * src/zombie/brain.js - scripted zombie-mode player. Used by the AI teammate in the
 * game (client/bot.js) and by the headless tools (tools/zbot.js re-exports it for
 * the balance simulation and tests). It reads sim.state directly and degrades
 * itself with a skill profile: aim error, headshot share, reaction time, kiting,
 * buying style and mod picks. Deterministic for a given seed.
 *
 *   const bot = Z.brain.makeBot({ id: 1, seed: 1, skill: 'mid', mate: 0 });
 *   cmds[1] = bot.command(sim);
 * With `mate` set (or more than one player) it also revives downed players and keeps
 * close to its leader when nothing is near.
 */
(function (Z) {
  "use strict";
  const FIRE = 1, JUMP = 4, USE = 32, RELOAD = 64;

  function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

  const SKILLS = {
    low: { aimErrDeg: 4.5, headRate: 0.12, react: 0.45, kite: 0.6, buy: 'cheap' },
    mid: { aimErrDeg: 2.6, headRate: 0.3, react: 0.3, kite: 0.8, buy: 'normal' },
    high: { aimErrDeg: 1.2, headRate: 0.55, react: 0.18, kite: 1, buy: 'smart' },
  };

  function makeBot({ id = 0, seed = 1, skill = 'mid', perkPolicy = 'random', buyPlan = null, mate = -1 } = {}) {
    const sk = typeof skill === 'string' ? SKILLS[skill] : skill;
    const r = rng(seed * 2654435761 + id);
    const st = { target: -1, acquiredAt: -1, errY: 0, errP: 0, wantHead: false, pressed: false, lastBuyTick: -1, boughtWave: -1,
      strafe: 1, strafeUntil: 0, picked: {} };

    function nearest(sim, p) {
      let best = null, bd = 1e9;
      for (const z of sim.state.enemies) {
        if (z.st === 'dead' || z.st === 'in') continue;
        // threat-weighted distance: exploders and runners first
        const d = Math.hypot(z.pos[0] - p.pos[0], z.pos[2] - p.pos[2]) + Math.abs(z.pos[1] - p.pos[1]) * 2 - (z.type === 'exploder' ? 4 : z.type === 'runner' ? 1.5 : 0);
        if (d < bd && sim.world.lineClear([p.pos[0], p.pos[1] + 1.6, p.pos[2]], [z.pos[0], z.pos[1] + 1.4, z.pos[2]], { solidOnly: true })) { bd = d; best = z; }
      }
      return best ? { z: best, d: bd } : null;
    }

    // walk to the shop along a flow field built once from the shop area's nav nodes
    let shopField = null;
    function toShop(sim, p) {
      const Z = sim.zombie, g = sim._zr.g, sh = sim._zr.layout.shop;
      if (!shopField) {
        const src = [];
        for (let x = sh.min[0] + 0.25; x < sh.max[0]; x += 0.5) for (let z = sh.min[2] + 0.25; z < sh.max[2]; z += 0.5) {
          const n = Z.nav.nodeAt(g, x, sh.min[1] + 0.8, z);
          if (n >= 0 && g.hy[n] >= sh.min[1] - 0.2 && g.hy[n] <= sh.max[1]) src.push(n);
        }
        shopField = Z.nav.field(g, src);
      }
      const n = Z.nav.nearestWalkable(g, p.pos[0], p.pos[1], p.pos[2], 3);
      if (n < 0) return null;
      const out = Z.nav.downhill(g, shopField, n, [0, 0]);
      if (out) return out;
      const sx = (sh.min[0] + sh.max[0]) / 2 - p.pos[0], sz = (sh.min[2] + sh.max[2]) / 2 - p.pos[2], l = Math.hypot(sx, sz) || 1;
      return [sx / l, sz / l];
    }
    // walkable cells within 2 m (cached per cell): prefers open ground over dead ends
    const openCache = new Map();
    function open(sim, x, y, z) {
      const Z = sim.zombie, g = sim._zr.g, n = Z.nav.walkable(g, x, y, z);
      if (n < 0) return 0;
      if (openCache.has(n)) return openCache.get(n);
      let c = 0;
      for (let dz = -4; dz <= 4; dz++) for (let dx = -4; dx <= 4; dx++) if (Z.nav.walkable(g, x + dx * 0.5, y, z + dz * 0.5) >= 0) c++;
      openCache.set(n, c);
      return c;
    }
    function crowd(sim, p, r) {
      let n = 0;
      for (const z of sim.state.enemies) if (z.st !== 'dead' && z.st !== 'in' && Math.hypot(z.pos[0] - p.pos[0], z.pos[2] - p.pos[2]) < r) n++;
      return n;
    }
    function fleeDir(sim, p, banned) {
      const Z = sim.zombie, g = sim._zr.g, zs = sim.state.enemies.filter((z) => z.st !== 'dead' && Math.hypot(z.pos[0] - p.pos[0], z.pos[2] - p.pos[2]) < 16);
      let best = null, bs = -1e9;
      for (let k = 0; k < 16; k++) {
        const a = k * Math.PI / 8, dx = Math.cos(a), dz = Math.sin(a);
        if (banned && dx * banned[0] + dz * banned[1] > 0.7) continue;
        let reach = 0;
        for (let s = 0.5; s <= 7; s += 0.5) {
          if (Z.nav.walkable(g, p.pos[0] + dx * s, p.pos[1], p.pos[2] + dz * s) < 0) break;
          reach = s;
        }
        if (reach < 1) continue;
        const cx = p.pos[0] + dx * Math.min(reach, 2), cz = p.pos[2] + dz * Math.min(reach, 2);
        let md = 99, sum = 0, block = 0;
        for (const z of zs) {
          const dd = Math.hypot(z.pos[0] - cx, z.pos[2] - cz); md = Math.min(md, dd); sum += 1 / Math.max(0.5, dd);
          // zombies standing in this corridor within the reach
          const along = (z.pos[0] - p.pos[0]) * dx + (z.pos[2] - p.pos[2]) * dz, side = Math.abs((z.pos[0] - p.pos[0]) * dz - (z.pos[2] - p.pos[2]) * dx);
          if (along > 0 && along < reach + 1 && side < 1.1) block++;
        }
        const score = md * 2 - sum * 1.5 + Math.min(reach, 5) * 0.9 + open(sim, cx, p.pos[1], cz) * 0.15 - block * 3;
        if (score > bs) { bs = score; best = [dx, dz]; }
      }
      return best;
    }


    // AI teammate: walk to a point along a flow field (rebuilt when the goal cell changes, at most once a second)
    let goalField = null, goalNode = -1, goalAt = -9;
    function toward(sim, p, x, y, z) {
      const Z = sim.zombie, g = sim._zr.g, S = sim.state;
      const gn = Z.nav.nearestWalkable(g, x, y, z, 3);
      if (gn >= 0 && gn !== goalNode && S.time - goalAt > 1) { goalField = Z.nav.field(g, [gn]); goalNode = gn; goalAt = S.time; }
      const n = Z.nav.nearestWalkable(g, p.pos[0], p.pos[1], p.pos[2], 3);
      const out = goalField && n >= 0 ? Z.nav.downhill(g, goalField, n, [0, 0]) : null;
      if (out) return out;
      const dx = x - p.pos[0], dz = z - p.pos[2], l = Math.hypot(dx, dz) || 1;
      return [dx / l, dz / l];
    }
    function moveCmd(cmd, dir) {
      const fy = cmd.yaw, a = dir[0] * -Math.sin(fy) + dir[1] * -Math.cos(fy), b = dir[0] * Math.cos(fy) + dir[1] * -Math.sin(fy);
      const m = Math.max(Math.abs(a), Math.abs(b)) || 1;
      cmd.fwd = Math.round(a / m); cmd.strafe = Math.round(b / m);
    }
    // teammate duties in a wave: revive a downed player, otherwise stay within a few metres of the leader
    function mateDuty(sim, p, cmd, dN) {
      const S = sim.state, zm = S.zm, rc = sim.zombie.cfg.revive;
      let down = null, dd = 1e9;
      for (const q of S.players) {
        if (q.id === id || !zm.pl[q.id] || !zm.pl[q.id].down) continue;
        const d = Math.hypot(q.pos[0] - p.pos[0], q.pos[2] - p.pos[2]);
        if (d < dd) { dd = d; down = q; }
      }
      if (down) {
        if (dd < rc.radius - 0.4 && Math.abs(down.pos[1] - p.pos[1]) < 1.4) { cmd.buttons |= USE; cmd.fwd = 0; cmd.strafe = 0; }
        else moveCmd(cmd, toward(sim, p, down.pos[0], down.pos[1], down.pos[2]));
        return true;
      }
      const L = mate >= 0 && S.players[mate];
      if (L && L.alive && dN > 5) {
        const d = Math.hypot(L.pos[0] - p.pos[0], L.pos[2] - p.pos[2]) + Math.abs(L.pos[1] - p.pos[1]) * 2;
        if (d > 6) { moveCmd(cmd, toward(sim, p, L.pos[0], L.pos[1], L.pos[2])); return true; }
      }
      return false;
    }

    function full(sim, p, w) { const a = p.ammo[w], c = sim.zombie.cfg.weapons[w]; return a && a.reserve >= c.reserveMax && a.mag >= sim.data.weapons[w].mag; }
    function stash(sim, p, Z, cmd) {
      const S = sim.state, zm = S.zm, c = Z.cfg, w = p.inv.primary;
      if (sk.buy === 'cheap' || zm.wave + 1 < 8 || !w || S.tick % 6) return false;
      const wc = c.weapons[w], def = sim.data.weapons[w], a = p.ammo[w];
      const near = S.drops.filter((d) => d.weapon === w && Math.hypot(d.pos[0] - p.pos[0], d.pos[2] - p.pos[2]) < 1.4);
      const empty = near.find((d) => d.mag + d.reserve === 0);
      if (a.mag + a.reserve === 0 && !empty) return false;
      if (!full(sim, p, w)) {
        // fill the gun in hand: buy magazines, reload into the mag, top the reserve up again
        if (a.mag < def.mag && a.reserve > 0) cmd.buttons |= RELOAD;
        else if (a.reserve < wc.reserveMax && p.money >= wc.magazinePrice) cmd.buy = (cmd.buy || []).concat(['am_' + w]);
        else return false;
        return true;
      }
      if (empty) { cmd.buttons |= USE; return true; } // hand: full gun -> ground; ground: empty gun -> hand
      const keep = 3 * (c.weapons[p.inv.secondary] ? c.weapons[p.inv.secondary].magazinePrice : 0);
      const cost = wc.price + wc.magazinePrice * Math.ceil((def.mag + wc.reserveMax) / wc.magazineRounds);
      if (near.length < 6 && p.money - keep >= cost && S.match.timeLeft > 3) { cmd.buy = (cmd.buy || []).concat([w]); return true; }
      return false;
    }

    function shopping(sim, p, Z) {
      const zm = sim.state.zm, out = [], c = Z.cfg;
      if (st.boughtWave === zm.wave) return out;
      st.boughtWave = zm.wave;
      let money = p.money;
      const can = (price) => { if (money >= price) { money -= price; return true; } return false; };
      // pick mods first
      if (zm.station && zm.station.picks[p.id] == null) {
        const k = perkPolicy === 'random' ? Math.floor(r() * zm.station.options.length) : typeof perkPolicy === 'function' ? perkPolicy(zm.station.options) : 0;
        out.push('!perk' + k);
      }
      // keep enough for two pistol magazines
      if (p.inv.secondary && c.weapons[p.inv.secondary]) money -= Math.max(0, 2 * c.weapons[p.inv.secondary].magazinePrice - 0);
      const plan = buyPlan || (sk.buy === 'cheap' ? ['deagle', 'ak47', 'negev'] : sk.buy === 'smart' ? ['ak47', 'negev'] : ['p90', 'ak47', 'negev']);
      const prim = p.inv.primary;
      const targetGun = plan.slice().reverse().find((w) => c.weapons[w] && c.weapons[w].price + c.weapons[w].magazinePrice * 2 <= money && w !== prim && (!prim || c.weapons[w].price > c.weapons[prim].price));
      if (targetGun && (targetGun === 'deagle' ? p.inv.secondary !== 'deagle' : true)) {
        if (targetGun !== 'deagle' && prim) { /* upgrade: old gun goes to the ground automatically? no: slot full -> new gun drops */ }
        if (can(c.weapons[targetGun].price)) out.push(targetGun);
      }
      // ammo for carried guns (an AI teammate's ammo is free)
      for (const w of (p.isBot && c.players.botFreeAmmo ? [] : [p.inv.primary, p.inv.secondary])) {
        if (!w || !c.weapons[w]) continue;
        const wc = c.weapons[w];
        const am = p.ammo[w] || { reserve: 0 };
        let reserve = am.reserve;
        while (reserve + wc.magazineRounds <= wc.reserveMax && can(wc.magazinePrice)) { out.push('am_' + w); reserve += wc.magazineRounds; if (out.length > 7) break; }
      }
      if (zm.wave >= 3 && can(c.utility.he.price) && !p.inv.utility.includes('he')) out.push('he');
      if (sim.state.players.length === 1 && zm.wave >= 4 && can(c.selfRevive.price) && !zm.pl[p.id].charges) out.push('revive');
      // body armour: light once there is a real gun, medium with the Negev or from wave 7, heavy from wave 10
      if (c.armor && p.inv.primary) {
        const cur = Z.coop.armorTier(sim.state, p), T = c.armor.tiers;
        const want = Math.min(T.length - 1, zm.wave >= 10 ? 3 : (p.inv.primary === 'negev' || zm.wave >= 7) ? 2 : 1);
        let buy = null;
        for (let t = want; t > cur; t--) if (money >= T[t].price) { buy = t; break; }
        if (buy && can(T[buy].price)) out.unshift(T[buy].id);
        else if (cur > 0 && p.armor < c.armor.durability * 0.7 && can(Z.shop.repairPrice(p, { price: T[cur].price }))) out.unshift(T[cur].id);
      }
      return out.slice(0, 8);
    }

    function command(sim) {
      const S = sim.state, p = S.players[id], Z = sim.zombie;
      const cmd = { yaw: p.yaw, pitch: p.pitch, fwd: 0, strafe: 0, buttons: 0, select: null, buy: null };
      if (!p.alive) return cmd;
      const phase = S.match.phase;
      if (phase === 'victory') { cmd.buy = ['!finish']; return cmd; }
      if (phase === 'intermission') {
        // stand in the shop and buy; then pick up a better ground gun if any
        if (!Z.shop.inShop(sim, p)) {
          const dir = toShop(sim, p);
          if (dir) { cmd.yaw = Math.atan2(-dir[0], -dir[1]); cmd.fwd = 1; }
        } else {
          const b = shopping(sim, p, Z);
          if (b.length) cmd.buy = b;
          // stockpile (mid/high, from the break before wave 8): extra guns go to the ground empty; swap to the
          // empty one, fill it, repeat. The full ones stay at the shop for quick swaps during the wave.
          const stashing = stash(sim, p, Z, cmd);
          // swap the new ground gun into hand when the primary slot was full
          if (!stashing && S.drops.length && S.tick % 20 === 0) {
            const best = S.drops.filter((d) => d.slot === 'primary' && Math.hypot(d.pos[0] - p.pos[0], d.pos[2] - p.pos[2]) < 1.3)
              .sort((a, b) => (Z.cfg.weapons[b.weapon]?.price || 0) - (Z.cfg.weapons[a.weapon]?.price || 0))[0];
            if (best && (!p.inv.primary || (Z.cfg.weapons[best.weapon].price > Z.cfg.weapons[p.inv.primary].price))) cmd.buttons |= USE;
          }
          // reload during the break; buy more ammo for the new gun next tick
          const w = p.inv.primary || p.inv.secondary;
          if (w && p.ammo[w] && p.ammo[w].mag < sim.data.weapons[w].mag && p.ammo[w].reserve > 0) cmd.buttons |= RELOAD;
          if (S.tick % 30 === 0) st.boughtWave = -1; // re-evaluate purchases (ammo for a just-equipped gun)
          if (!stashing && S.match.timeLeft > 4 && S.tick % 60 === 0) cmd.buy = (cmd.buy || []).concat(['!ready']);
        }
        if (p.slot !== 'primary' && p.inv.primary) cmd.select = 'primary';
        return cmd;
      }
      // combat
      // primary empty with zombies close: switch to the pistol instead of a long reload
      let dN = 99;
      for (const q of S.enemies) if (q.st !== 'dead' && q.st !== 'in') dN = Math.min(dN, Math.hypot(q.pos[0] - p.pos[0], q.pos[2] - p.pos[2]));
      const pa = p.inv.primary && p.ammo[p.inv.primary], sa = p.inv.secondary && p.ammo[p.inv.secondary];
      let w = pa && pa.mag + pa.reserve > 0 ? 'primary' : 'secondary';
      if (pa && pa.mag === 0) {
        const g = S.drops.filter((d) => d.weapon === p.inv.primary && d.mag > 0 && Math.hypot(d.pos[0] - p.pos[0], d.pos[2] - p.pos[2]) < 7)
          .sort((x, y) => Math.hypot(x.pos[0] - p.pos[0], x.pos[2] - p.pos[2]) - Math.hypot(y.pos[0] - p.pos[0], y.pos[2] - p.pos[2]))[0];
        if (g) {
          const gd = Math.hypot(g.pos[0] - p.pos[0], g.pos[2] - p.pos[2]);
          if (gd < 1.2) { cmd.buttons |= USE; }
          else { st.goto = [g.pos[0], g.pos[2]]; }
        }
      } else st.goto = null;
      if (w === 'primary' && pa.mag === 0 && dN < 6 && sa && sa.mag > 0 && !(p.slot === 'primary' && p.fs.reloadEndsAt && p.fs.reloadEndsAt - S.time < 0.6)) w = 'secondary';
      const wid = p.inv[w];
      const am = wid && p.ammo[wid];
      let useKnife = !am || am.mag + am.reserve <= 0;
      if (useKnife && p.slot !== 'knife') cmd.select = 'knife';
      else if (!useKnife && p.slot !== w) cmd.select = w;
      let t = nearest(sim, p);
      if (!t) { st.target = -1; if (mate >= 0 || S.players.length > 1) mateDuty(sim, p, cmd, dN); return cmd; }
      // keep the current target unless the nearest one is much closer (no flicking every tick)
      const cur = st.target >= 0 && S.enemies.find((q) => q.id === st.target && q.st !== 'dead');
      if (cur && cur !== t.z) {
        const cd = Math.hypot(cur.pos[0] - p.pos[0], cur.pos[2] - p.pos[2]);
        if (cd < t.d + 1.5 && sim.world.lineClear([p.pos[0], p.pos[1] + 1.6, p.pos[2]], [cur.pos[0], cur.pos[1] + 1.4, cur.pos[2]], { solidOnly: true })) t = { z: cur, d: t.d };
      }
      const z = t.z;
      if (z.id !== st.target) {
        // switching targets: a short re-acquire delay, the full reaction time only after a pause
        const fresh = st.target < 0 || S.time - (st.lastSeen || 0) > 1;
        st.target = z.id; st.acquiredAt = S.time - (fresh ? 0 : sk.react * 0.6);
        // body shots barely hurt armoured zombies: go for the head (more often with the P90)
        st.wantHead = r() < (z.type === 'armored' ? Math.min(0.9, sk.headRate * (wid === 'p90' ? 2.5 : 1.6)) : sk.headRate);
        st.errY = (r() * 2 - 1) * sk.aimErrDeg * Math.PI / 180; st.errP = (r() * 2 - 1) * sk.aimErrDeg * 0.6 * Math.PI / 180;
      }
      st.lastSeen = S.time;
      const v = Z.zombies.volumes(z);
      const tx = st.wantHead ? v.hx : z.pos[0], ty = st.wantHead ? v.hy : (v.y0 + v.y1) / 2, tz = st.wantHead ? v.hz : z.pos[2];
      const ex = p.pos[0], ey = p.pos[1] + 1.62, ez = p.pos[2];
      const dx = tx - ex, dy = ty - ey, dz = tz - ez, hd = Math.hypot(dx, dz);
      // error shrinks while tracking
      const track = Math.min(1, (S.time - st.acquiredAt) / 1.5);
      const err = 1 - 0.5 * track;
      cmd.yaw = Math.atan2(-dx, -dz) + st.errY * err - ((p.fs.recoilY || 0) * Math.PI / 180) * 0.8;
      cmd.pitch = Math.atan2(dy, hd) + st.errP * err - ((p.fs.recoilP || 0) * Math.PI / 180) * 0.8;
      // kite: when a zombie gets close, walk to the open spot that keeps the most distance
      // (16 directions, checked against the nav grid); otherwise stand still and shoot
      const d = t.d;
      const close = d < 5.5 * sk.kite || crowd(sim, p, 4.0) >= 3;
      if (close) {
        // stuck against geometry the nav grid calls walkable: ban that direction for a second
        if (st.flee && st.lastPos && Math.hypot(p.pos[0] - st.lastPos[0], p.pos[2] - st.lastPos[2]) < 0.02) { st.ban = { dir: st.flee, until: S.time + 1 }; st.flee = null; }
        if (S.tick % 8 === 0 || !st.flee) st.flee = fleeDir(sim, p, st.ban && st.ban.until > S.time ? st.ban.dir : null);
        if (st.flee) {
          const fy = cmd.yaw, fx = -Math.sin(fy), fz = -Math.cos(fy), rx = Math.cos(fy), rz = -Math.sin(fy);
          const a = st.flee[0] * fx + st.flee[1] * fz, b = st.flee[0] * rx + st.flee[1] * rz;
          const m = Math.max(Math.abs(a), Math.abs(b)) || 1;
          cmd.fwd = Math.round(a / m); cmd.strafe = Math.round(b / m);
        } else cmd.fwd = -1;
      } else st.flee = null;
      if (st.goto) {
        const gx = st.goto[0] - p.pos[0], gz = st.goto[1] - p.pos[2], gl = Math.hypot(gx, gz) || 1;
        const fy = cmd.yaw, a = (gx * -Math.sin(fy) + gz * -Math.cos(fy)) / gl, b = (gx * Math.cos(fy) + gz * -Math.sin(fy)) / gl;
        const m = Math.max(Math.abs(a), Math.abs(b)) || 1;
        cmd.fwd = Math.round(a / m); cmd.strafe = Math.round(b / m);
      }
      const duty = mate >= 0 || S.players.length > 1 ? mateDuty(sim, p, cmd, dN) : false;
      st.lastPos = p.pos.slice();
      if (useKnife) { cmd.fwd = d > 1.2 ? 1 : 0; if (d < 1.6) cmd.buttons |= FIRE; return cmd; }
      // reload early while nothing is close
      if (am.mag < sim.data.weapons[wid].mag * 0.4 && am.reserve > 0 && d > 7 && !p.fs.reloadEndsAt) { cmd.buttons |= RELOAD; return cmd; }
      const def = sim.data.weapons[wid];
      const maxRange = def.class === 'pistol' ? 13 : def.class === 'smg' ? 16 : 40;
      if (S.time - st.acquiredAt >= sk.react && d < maxRange) {
        if (am.mag > 0) {
          if (def.auto) cmd.buttons |= FIRE;
          else { st.pressed = !st.pressed; if (st.pressed) cmd.buttons |= FIRE; }
        } else if (am.reserve > 0) cmd.buttons |= RELOAD;
      }
      if (def_scope(sim, wid) && p.fs.zoom === 0 && S.tick % 2 === 0) cmd.buttons |= 2;
      return cmd;
    }
    function def_scope(sim, wid) { const d = sim.data.weapons[wid]; return !!(d && d.scope); }
    return { command, state: st };
  }

  Z.brain = { makeBot: makeBot, SKILLS: SKILLS, FIRE: FIRE, USE: USE, RELOAD: RELOAD, JUMP: JUMP };
  if (typeof module !== "undefined" && module.exports) module.exports = Z.brain;
})(typeof globalThis !== "undefined" ? (globalThis._foZ = globalThis._foZ || {}) : {});
