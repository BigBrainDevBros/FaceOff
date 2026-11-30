/*
 * src/zombie/brain.js - scripted zombie-mode player. Used by the AI teammate in the
 * game (client/bot.js) and by the headless tools (tools/zbot.js re-exports it for
 * the balance simulation and tests). It reads sim.state directly and degrades
 * itself with a skill profile: aim error, headshot share, reaction time, kiting,
 * buying style and mod picks. Deterministic for a given seed.
 *
 *   const bot = Z.brain.makeBot({ id: 1, seed: 1, skill: 'pro', perkPolicy: 'smart', mate: 0 });
 *   cmds[1] = bot.command(sim);
 * With `mate` set (or more than one player) it also revives downed players, covers
 * the leader's flanks, avoids detonating exploders near teammates, and keeps
 * tactical spacing when nothing is near.
 */
(function (Z) {
  "use strict";
  const FIRE = 1, JUMP = 4, USE = 32, RELOAD = 64;

  function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

  const SKILLS = {
    low: { aimErrDeg: 4.5, headRate: 0.12, react: 0.45, kite: 0.6, buy: 'cheap' },
    mid: { aimErrDeg: 2.6, headRate: 0.3, react: 0.3, kite: 0.8, buy: 'normal' },
    high: { aimErrDeg: 1.2, headRate: 0.55, react: 0.18, kite: 1, buy: 'smart' },
    pro: { aimErrDeg: 0.42, headRate: 0.86, react: 0.08, kite: 1.15, buy: 'pro', pro: true }
  };

  const PERK_RANK_COOP = { quickload: 100, bigmag: 95, medic: 92, rungun: 86, bounty: 82, payday: 76, pouch: 68, pistol: 62, vamp: 54, awp: 48, stash: 40 };
  const PERK_RANK_SOLO = { quickload: 100, bigmag: 96, rungun: 88, bounty: 84, payday: 78, medic: 70, pouch: 64, pistol: 58, vamp: 52, awp: 48, stash: 44 };

  function makeBot({ id = 0, seed = 1, skill = 'mid', perkPolicy = 'random', buyPlan = null, mate = -1 } = {}) {
    const sk = typeof skill === 'string' ? (SKILLS[skill] || SKILLS.mid) : skill;
    const isPro = !!sk.pro;
    const r = rng(seed * 2654435761 + id);
    const st = {
      target: -1, acquiredAt: -1, errY: 0, errP: 0, wantHead: false, pressed: false, lastBuyTick: -1, boughtWave: -1,
      strafe: 1, strafeUntil: 0, picked: {}, prevZ: Object.create(null), utilThrow: null, lastUtilAt: -9
    };

    function leaderOf(sim) {
      const S = sim.state;
      if (mate >= 0 && S.players[mate]) return S.players[mate];
      if (S.players.length > 1) return S.players.find((q) => q.id !== id) || null;
      return null;
    }

    function updateVelocities(sim) {
      if (!isPro) return;
      const dt = sim.dt || (1 / 60), prev = st.prevZ;
      for (const z of sim.state.enemies) {
        if (z.st === 'dead') { delete prev[z.id]; continue; }
        const old = prev[z.id];
        if (old) {
          old.vx = (z.pos[0] - old.x) / dt;
          old.vz = (z.pos[2] - old.z) / dt;
          old.x = z.pos[0]; old.z = z.pos[2];
        } else {
          prev[z.id] = { x: z.pos[0], z: z.pos[2], vx: 0, vz: 0 };
        }
      }
    }

    function lineUpCount(sim, p, z) {
      const dx = z.pos[0] - p.pos[0], dz = z.pos[2] - p.pos[2], l = Math.hypot(dx, dz) || 1;
      const ux = dx / l, uz = dz / l;
      let count = 0;
      for (const q of sim.state.enemies) {
        if (q === z || q.st === 'dead' || q.st === 'in') continue;
        const qx = q.pos[0] - z.pos[0], qz = q.pos[2] - z.pos[2];
        const along = qx * ux + qz * uz;
        if (along > 0.2 && along < 8.5) {
          const side = Math.abs(qx * uz - qz * ux);
          if (side < 0.65) count++;
        }
      }
      return Math.min(3, count);
    }

    function nearest(sim, p) {
      const L = leaderOf(sim), zm = sim.state.zm;
      const leaderDown = !!(L && zm.pl[L.id] && zm.pl[L.id].down);
      const leaderHurt = !!(L && L.alive && L.hp < 55);
      let best = null, bd = 1e9, bestRaw = 1e9;
      for (const z of sim.state.enemies) {
        if (z.st === 'dead' || z.st === 'in') continue;
        const raw = Math.hypot(z.pos[0] - p.pos[0], z.pos[2] - p.pos[2]);
        let score = raw + Math.abs(z.pos[1] - p.pos[1]) * 2;
        if (isPro) {
          if (z.type === 'exploder') {
            const dL = L ? Math.hypot(z.pos[0] - L.pos[0], z.pos[2] - L.pos[2]) : 99;
            // Hold fire on non-fusing exploders standing right on top of the leader or self so deathBlast doesn't hit them
            if (z.st !== 'fuse' && (dL < 3.1 || raw < 2.7)) score += 16;
            else if (z.st === 'fuse') score -= 9;
            else if (raw < 14 || dL < 12) score -= 6.5;
          } else if (z.type === 'boss') {
            score -= (z.st === 'charge' || z.cd ? 10 : 5.5);
          } else if (z.type === 'runner') {
            score -= raw < 12 ? 3.2 : 1.5;
          } else if (z.type === 'armored') {
            score -= raw < 10 ? 2.5 : 1.0;
          }
          // Teammate protection: prioritize zombies pressuring the human player (especially downed, hurt, or reloading)
          if (L && (L.alive || leaderDown)) {
            const dL = Math.hypot(z.pos[0] - L.pos[0], z.pos[2] - L.pos[2]);
            const leaderReload = !!(L.alive && L.fs && L.fs.reloadEndsAt > sim.state.time);
            const protectR = leaderReload ? 6.5 : 4.8;
            if (dL < protectR) score -= (leaderDown ? 14 : leaderHurt ? 11 : leaderReload ? 10.5 : 7.5) * (1 - dL / (protectR + 0.8));
          }
          // Reward corridor line-ups to maximize multi-zombie penetration
          if (raw < 18) score -= lineUpCount(sim, p, z) * 1.1;
        } else {
          score -= (z.type === 'exploder' ? 4 : z.type === 'runner' ? 1.5 : 0);
        }
        if (score < bd && sim.world.lineClear([p.pos[0], p.pos[1] + 1.6, p.pos[2]], [z.pos[0], z.pos[1] + 1.4, z.pos[2]], { solidOnly: true })) {
          bd = score; best = z; bestRaw = raw;
        }
      }
      return best ? { z: best, d: bestRaw, score: bd } : null;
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
      const Z = sim.zombie, g = sim._zr.g, L = leaderOf(sim);
      const zs = sim.state.enemies.filter((z) => z.st !== 'dead' && Math.hypot(z.pos[0] - p.pos[0], z.pos[2] - p.pos[2]) < 16);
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
        let md = 99, sum = 0, block = 0, danger = 0;
        for (const z of zs) {
          const dd = Math.hypot(z.pos[0] - cx, z.pos[2] - cz); md = Math.min(md, dd); sum += 1 / Math.max(0.5, dd);
          if (isPro && z.type === 'exploder' && dd < 4.8) danger += (4.8 - dd) * 3.5 * (z.st === 'fuse' ? 2 : 1);
          // zombies standing in this corridor within the reach
          const along = (z.pos[0] - p.pos[0]) * dx + (z.pos[2] - p.pos[2]) * dz, side = Math.abs((z.pos[0] - p.pos[0]) * dz - (z.pos[2] - p.pos[2]) * dx);
          if (along > 0 && along < reach + 1 && side < 1.1) block++;
        }
        // Avoid body-blocking the human teammate while kiting
        let matePen = 0;
        if (isPro && L && L.alive) {
          const dl = Math.hypot(L.pos[0] - cx, L.pos[2] - cz);
          if (dl < 1.8) matePen = (1.8 - dl) * 2.5;
        }
        const score = md * 2 - sum * 1.5 + Math.min(reach, 5) * 0.9 + open(sim, cx, p.pos[1], cz) * 0.15 - block * 3 - danger - matePen;
        if (score > bs) { bs = score; best = [dx, dz]; }
      }
      return best;
    }

    // Pro survival check: detect imminent boss charge, fusing exploder, or critical low-HP swarm
    function evadeHazard(sim, p) {
      if (!isPro) return null;
      const Z = sim.zombie, g = sim._zr.g;
      let nearZ = null, nearD = 1e9, nearCnt = 0;
      for (const z of sim.state.enemies) {
        if (z.st === 'dead') continue;
        const dx = p.pos[0] - z.pos[0], dz = p.pos[2] - z.pos[2], d = Math.hypot(dx, dz);
        if (d < 3.4) { nearCnt++; if (d < nearD) { nearD = d; nearZ = z; } }
        if (z.type === 'exploder' && (z.st === 'fuse' ? d < 5.4 : d < 3.6)) {
          const l = d || 1;
          return [dx / l, dz / l];
        }
        if (z.type === 'boss' && z.cd && d < 10) {
          // Boss charging toward us: sidestep perpendicular to the charge vector
          const along = dx * z.cd[0] + dz * z.cd[1];
          const side = dx * -z.cd[1] + dz * z.cd[0];
          if (along > -1 && Math.abs(side) < 2.6) {
            const sign = side >= 0 ? 1 : -1;
            const px = -z.cd[1] * sign, pz = z.cd[0] * sign;
            if (Z.nav.walkable(g, p.pos[0] + px * 1.5, p.pos[1], p.pos[2] + pz * 1.5) >= 0) return [px, pz];
            if (Z.nav.walkable(g, p.pos[0] - px * 1.5, p.pos[1], p.pos[2] - pz * 1.5) >= 0) return [-px, -pz];
          }
        }
      }
      if (p.hp < 35 && nearCnt >= 2 && nearZ) {
        const dx = p.pos[0] - nearZ.pos[0], dz = p.pos[2] - nearZ.pos[2], l = Math.hypot(dx, dz) || 1;
        return [dx / l, dz / l];
      }
      return null;
    }

    // Train-decouple evacuation: sprint forward off a detached/cutting rear car
    function evacuateDecouple(sim, p, cmd) {
      if (!sim._zr || sim._zr.cutX == null) return false;
      if (p.pos[0] < sim._zr.cutX + 1.5) {
        moveCmd(cmd, toward(sim, p, sim._zr.cutX + 4.0, p.pos[1], 0));
        return true;
      }
      return false;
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
    // teammate duties in a wave: revive a downed player, execute tactical orders (hold/follow), or maintain spacing near leader
    function mateDuty(sim, p, cmd, dN) {
      const S = sim.state, zm = S.zm, rc = sim.zombie.cfg.revive;
      let down = null, dd = 1e9;
      for (const q of S.players) {
        if (q.id === id || !zm.pl[q.id] || !zm.pl[q.id].down) continue;
        const d = Math.hypot(q.pos[0] - p.pos[0], q.pos[2] - p.pos[2]);
        if (d < dd) { dd = d; down = q; }
      }
      if (down) {
        if (dd < rc.radius - 0.35 && Math.abs(down.pos[1] - p.pos[1]) < 1.4) { cmd.buttons |= USE; cmd.fwd = 0; cmd.strafe = 0; }
        else moveCmd(cmd, toward(sim, p, down.pos[0], down.pos[1], down.pos[2]));
        return true;
      }
      // Execute player tactical radio orders (Hold Position / Follow Me)
      const ord = zm.order;
      if (ord && ord.type === 'hold' && ord.pos) {
        if (sim._zr && sim._zr.cutX != null && ord.pos[0] < sim._zr.cutX) { zm.order = null; }
        else if (dN > 3.2) {
          const dh = Math.hypot(ord.pos[0] - p.pos[0], ord.pos[2] - p.pos[2]) + Math.abs(ord.pos[1] - p.pos[1]) * 2;
          if (dh > 2.6) { moveCmd(cmd, toward(sim, p, ord.pos[0], ord.pos[1], ord.pos[2])); return true; }
          return false;
        }
      }
      const L = mate >= 0 && S.players[mate];
      const leaderHurt = !!(L && L.alive && L.hp < 45);
      const followRange = (ord && ord.type === 'follow') ? 3.8 : (leaderHurt && isPro ? 4.4 : isPro ? 6.5 : 6);
      if (L && L.alive && dN > (isPro ? 3.8 : 5)) {
        const d = Math.hypot(L.pos[0] - p.pos[0], L.pos[2] - p.pos[2]) + Math.abs(L.pos[1] - p.pos[1]) * 2;
        if (d > followRange) { moveCmd(cmd, toward(sim, p, L.pos[0], L.pos[1], L.pos[2])); return true; }
        // Staggered tactical spacing: step aside if stacked directly on top of the human player
        if (isPro && d < 1.55) {
          const sx = p.pos[0] - L.pos[0], sz = p.pos[2] - L.pos[2], sl = Math.hypot(sx, sz) || 1;
          moveCmd(cmd, [sx / sl, sz / sl]);
          return true;
        }
      }
      return false;
    }

    // Pro active utility throwing: Flashbangs (revive rescue / boss windup / swarm stun), Decoys (horde peel), HE & Molotov
    function tryUtility(sim, p, cmd) {
      if (!isPro || !p.inv.utility || !p.inv.utility.length) return false;
      const S = sim.state;
      if (st.utilThrow && S.time < st.utilThrow.until) {
        const tgt = st.utilThrow.pos;
        const dx = tgt[0] - p.pos[0], dz = tgt[2] - p.pos[2], hd = Math.hypot(dx, dz) || 1;
        cmd.select = st.utilThrow.u;
        cmd.yaw = Math.atan2(-dx, -dz);
        cmd.pitch = Math.atan2((tgt[1] + 0.5) - (p.pos[1] + 1.62), hd) + Math.min(0.28, hd * 0.018);
        if (p.slot === 'utility' && p.inv.utility[0] === st.utilThrow.u) {
          cmd.buttons |= FIRE;
          st.utilThrow = null;
          st.lastUtilAt = S.time;
        }
        return true;
      }
      st.utilThrow = null;
      if (S.time - st.lastUtilAt < 5 || S.tick % 16 !== 0) return false;
      const L = leaderOf(sim), zm = S.zm;
      // 1. Emergency Flashbang to stun zombies swarming a downed teammate or charging boss
      if (p.inv.utility.includes('flash')) {
        const downL = L && zm.pl[L.id] && zm.pl[L.id].down ? L : null;
        if (downL && crowd(sim, downL, 4.5) >= 2 && Math.hypot(downL.pos[0] - p.pos[0], downL.pos[2] - p.pos[2]) < 15) {
          st.utilThrow = { u: 'flash', pos: downL.pos.slice(), until: S.time + 0.85 };
          cmd.select = 'flash';
          return true;
        }
        const boss = S.enemies.find((z) => z.type === 'boss' && (z.st === 'wind' || z.st === 'charge') && Math.hypot(z.pos[0] - p.pos[0], z.pos[2] - p.pos[2]) < 14);
        if (boss) {
          st.utilThrow = { u: 'flash', pos: boss.pos.slice(), until: S.time + 0.85 };
          cmd.select = 'flash';
          return true;
        }
      }
      // 2. Decoy to peel a dense horde away from a hurt teammate or self
      if (p.inv.utility.includes('decoy') && (crowd(sim, p, 7) >= 6 || (L && L.alive && L.hp < 50 && crowd(sim, L, 6) >= 4))) {
        const away = S.enemies.find((z) => z.st !== 'dead' && z.st !== 'in' && Math.hypot(z.pos[0] - p.pos[0], z.pos[2] - p.pos[2]) > 8 && Math.hypot(z.pos[0] - p.pos[0], z.pos[2] - p.pos[2]) < 18);
        if (away) {
          st.utilThrow = { u: 'decoy', pos: away.pos.slice(), until: S.time + 0.85 };
          cmd.select = 'decoy';
          return true;
        }
      }
      // 3. HE / Molotov into dense zombie clusters at safe distance from players
      const u = p.inv.utility.includes('he') ? 'he' : p.inv.utility.includes('molotov') ? 'molotov' : null;
      if (!u) return false;
      let best = null, bn = 3;
      for (const z of S.enemies) {
        if (z.st === 'dead' || z.st === 'in') continue;
        const dp = Math.hypot(z.pos[0] - p.pos[0], z.pos[2] - p.pos[2]);
        if (dp < 6.5 || dp > 17) continue;
        if (L && L.alive && Math.hypot(z.pos[0] - L.pos[0], z.pos[2] - L.pos[2]) < 6.0) continue;
        let cnt = 0;
        for (const q of S.enemies) if (q.st !== 'dead' && q.st !== 'in' && Math.hypot(q.pos[0] - z.pos[0], q.pos[2] - z.pos[2]) < 4.2) cnt++;
        if (cnt > bn && sim.world.lineClear([p.pos[0], p.pos[1] + 1.6, p.pos[2]], [z.pos[0], z.pos[1] + 1.4, z.pos[2]], { solidOnly: true })) {
          bn = cnt; best = z;
        }
      }
      if (best) {
        st.utilThrow = { u, pos: best.pos.slice(), until: S.time + 0.9 };
        cmd.select = u;
        return true;
      }
      return false;
    }

    function full(sim, p, w) { const a = p.ammo[w], c = sim.zombie.cfg.weapons[w]; return a && a.reserve >= c.reserveMax && a.mag >= sim.data.weapons[w].mag; }
    function stash(sim, p, Z, cmd) {
      const S = sim.state, zm = S.zm, c = Z.cfg, w = p.inv.primary;
      if (sk.buy === 'cheap' || zm.wave + 1 < 8 || !w || S.tick % 6) return false;
      if (p.isBot && c.players.botFreeAmmo) return false; // AI teammate has free reserve ammo, no need to clutter floor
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

    function pickSmartPerk(sim, options) {
      const ranks = sim.state.players.length > 1 ? PERK_RANK_COOP : PERK_RANK_SOLO;
      let bestIdx = 0, bestScore = -1;
      for (let i = 0; i < options.length; i++) {
        const sc = ranks[options[i]] || 30;
        if (sc > bestScore) { bestScore = sc; bestIdx = i; }
      }
      return bestIdx;
    }

    function shopping(sim, p, Z) {
      const zm = sim.state.zm, out = [], c = Z.cfg, nextWave = zm.wave + 1;
      if (st.boughtWave === zm.wave) return out;
      st.boughtWave = zm.wave;
      let money = p.money;
      const can = (price) => { if (money >= price) { money -= price; return true; } return false; };
      const freeAmmo = !!(p.isBot && c.players.botFreeAmmo);
      // pick mods first
      if (zm.station && zm.station.picks[p.id] == null) {
        let k = 0;
        if (perkPolicy === 'smart' || isPro) k = pickSmartPerk(sim, zm.station.options);
        else if (perkPolicy === 'random') k = Math.floor(r() * zm.station.options.length);
        else if (typeof perkPolicy === 'function') k = perkPolicy(zm.station.options);
        out.push('!perk' + k);
      }
      // Wave-aware threat forecasting for Pro purchasing
      const isBossNext = c.waves.bossWaves.includes(nextWave) || (nextWave > c.waves.totalWaves && nextWave % c.waves.endlessBossEvery === 0);
      const isHordeNext = nextWave >= c.waves.horde.fromWave;
      const hasArmoredNext = nextWave >= 5;
      const hasExploderNext = nextWave >= 7;

      if (sk.buy === 'pro') {
        const curArmor = Z.coop.armorTier(sim.state, p), T = c.armor.tiers;
        const prim = p.inv.primary;
        // 1. Reserve ammo budget if ammo is not free
        const ammoKeep = freeAmmo ? 0 : (prim && c.weapons[prim] ? c.weapons[prim].magazinePrice * 2 : 60);
        // 2. Weapon progression tailored to upcoming wave, map tightness & funds
        let targetGun = null;
        if (!prim) {
          if (money - ammoKeep >= c.weapons.negev.price && isHordeNext) targetGun = 'negev';
          else if (money - ammoKeep >= c.weapons.ak47.price) targetGun = 'ak47';
          else if (money - ammoKeep >= c.weapons.p90.price && nextWave >= 4) targetGun = 'p90';
          else if (c.weapons.nova && money - ammoKeep >= c.weapons.nova.price && nextWave >= 2 && nextWave <= 4) targetGun = 'nova';
          else if (p.inv.secondary !== 'elite' && money >= c.weapons.elite.price + (freeAmmo ? 0 : 60) && nextWave <= 3) targetGun = 'elite';
        } else if (prim !== 'negev' && (nextWave >= 8 || isHordeNext) && money - ammoKeep >= c.weapons.negev.price) {
          targetGun = 'negev';
        } else if ((prim === 'p90' || prim === 'nova') && (hasArmoredNext || isBossNext) && money - ammoKeep >= c.weapons.ak47.price) {
          targetGun = 'ak47';
        } else if (p.inv.secondary !== 'elite' && prim && curArmor >= 1 && money >= c.weapons.elite.price + 600) {
          targetGun = 'elite';
        }
        if (targetGun && can(c.weapons[targetGun].price)) out.push(targetGun);

        // 3. Armor upgrade / proactive repair based on upcoming boss/horde/exploder wave and current HP/durability
        if (c.armor && (prim || targetGun || nextWave >= 3)) {
          const wantTier = Math.min(T.length - 1, (isHordeNext || nextWave >= 9) ? 3 : (isBossNext || hasExploderNext || nextWave >= 5) ? 2 : 1);
          let boughtArmor = false;
          for (let t = wantTier; t > curArmor; t--) {
            if (can(T[t].price)) { out.unshift(T[t].id); boughtArmor = true; break; }
          }
          const repairThresh = (isBossNext || isHordeNext || p.hp < 70) ? 0.85 : 0.72;
          if (!boughtArmor && curArmor > 0 && p.armor < c.armor.durability * repairThresh) {
            const rp = Z.shop.repairPrice(p, { price: T[curArmor].price });
            if (can(rp)) out.unshift(T[curArmor].id);
          }
        }

        // 4. Ammo top-up (when not botFreeAmmo)
        if (!freeAmmo) {
          for (const w of [prim, p.inv.secondary]) {
            if (!w || !c.weapons[w]) continue;
            const wc = c.weapons[w], am = p.ammo[w] || { reserve: 0 };
            let reserve = am.reserve;
            while (reserve + wc.magazineRounds <= wc.reserveMax && can(wc.magazinePrice)) { out.push('am_' + w); reserve += wc.magazineRounds; if (out.length > 7) break; }
          }
        }

        // 5. Tactical utility (HE wave 3+, Flashbang wave 4+ for rescue/boss stun, Molotov wave 6+, Decoy wave 9+ horde peel)
        if (nextWave >= 3 && !p.inv.utility.includes('he') && can(c.utility.he.price)) out.push('he');
        if (nextWave >= 4 && !p.inv.utility.includes('flash') && can(c.utility.flash.price)) out.push('flash');
        if ((nextWave >= 6 || isHordeNext) && !p.inv.utility.includes('molotov') && can(c.utility.molotov.price)) out.push('molotov');
        if (nextWave >= 9 && !p.inv.utility.includes('decoy') && can(c.utility.decoy.price)) out.push('decoy');
        if (sim.state.players.length === 1 && nextWave >= 4 && !zm.pl[p.id].charges && can(c.selfRevive.price)) out.push('revive');
        return out.slice(0, 8);
      }

      // Standard low / mid / high purchasing (preserved for balance regression consistency)
      if (p.inv.secondary && c.weapons[p.inv.secondary]) money -= Math.max(0, 2 * c.weapons[p.inv.secondary].magazinePrice);
      const plan = buyPlan || (sk.buy === 'cheap' ? ['elite', 'ak47', 'negev'] : sk.buy === 'smart' ? ['ak47', 'negev'] : ['p90', 'ak47', 'negev']);
      const prim = p.inv.primary;
      const targetGun = plan.slice().reverse().find((w) => c.weapons[w] && c.weapons[w].price + c.weapons[w].magazinePrice * 2 <= money && w !== prim && (!prim || c.weapons[w].price > c.weapons[prim].price));
      if (targetGun && (targetGun === 'elite' ? p.inv.secondary !== 'elite' : true)) {
        if (can(c.weapons[targetGun].price)) out.push(targetGun);
      }
      for (const w of (freeAmmo ? [] : [p.inv.primary, p.inv.secondary])) {
        if (!w || !c.weapons[w]) continue;
        const wc = c.weapons[w];
        const am = p.ammo[w] || { reserve: 0 };
        let reserve = am.reserve;
        while (reserve + wc.magazineRounds <= wc.reserveMax && can(wc.magazinePrice)) { out.push('am_' + w); reserve += wc.magazineRounds; if (out.length > 7) break; }
      }
      if (zm.wave >= 3 && can(c.utility.he.price) && !p.inv.utility.includes('he')) out.push('he');
      if (sim.state.players.length === 1 && zm.wave >= 4 && can(c.selfRevive.price) && !zm.pl[p.id].charges) out.push('revive');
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
          const stashing = stash(sim, p, Z, cmd);
          // swap the new ground gun into hand when the primary or secondary slot was full
          if (!stashing && S.drops.length && S.tick % (isPro ? 10 : 20) === 0) {
            const best = S.drops.filter((d) => (d.slot === 'primary' || (isPro && d.slot === 'secondary')) && Math.hypot(d.pos[0] - p.pos[0], d.pos[2] - p.pos[2]) < 1.4)
              .sort((a, b) => (Z.cfg.weapons[b.weapon]?.price || 0) - (Z.cfg.weapons[a.weapon]?.price || 0))[0];
            if (best) {
              const curW = p.inv[best.slot];
              if (!curW || (Z.cfg.weapons[best.weapon].price > (Z.cfg.weapons[curW]?.price || 0))) cmd.buttons |= USE;
            }
          }
          // reload during the break; buy more ammo for the new gun next tick
          const w = p.inv.primary || p.inv.secondary;
          if (w && p.ammo[w] && p.ammo[w].mag < sim.data.weapons[w].mag && p.ammo[w].reserve > 0) cmd.buttons |= RELOAD;
          if (S.tick % 30 === 0) st.boughtWave = -1;
          // Don't cut a human teammate's intermission short; only ready up when solo or human is ready
          const humanReady = mate < 0 || !S.zm.pl[mate] || S.zm.pl[mate].ready;
          if (!stashing && humanReady && S.match.timeLeft > 4 && S.tick % 60 === 0) cmd.buy = (cmd.buy || []).concat(['!ready']);
        }
        if (p.slot !== 'primary' && p.inv.primary) cmd.select = 'primary';
        return cmd;
      }
      // combat
      if (evacuateDecouple(sim, p, cmd)) return cmd;
      updateVelocities(sim);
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
      if (w === 'primary' && pa.mag === 0 && dN < (isPro ? 7.5 : 6) && sa && sa.mag > 0 && !(p.slot === 'primary' && p.fs.reloadEndsAt && p.fs.reloadEndsAt - S.time < 0.6)) w = 'secondary';
      const wid = p.inv[w];
      const am = wid && p.ammo[wid];
      let useKnife = !am || am.mag + am.reserve <= 0;

      // Pro tactical utility throw when safe
      if (!useKnife && dN > 5 && tryUtility(sim, p, cmd)) return cmd;

      if (useKnife && p.slot !== 'knife') cmd.select = 'knife';
      else if (!useKnife && p.slot !== w) cmd.select = w;
      let t = nearest(sim, p);
      if (!t) { st.target = -1; if (mate >= 0 || S.players.length > 1) mateDuty(sim, p, cmd, dN); return cmd; }
      // keep the current target unless a much higher priority / closer threat appears
      const cur = st.target >= 0 && S.enemies.find((q) => q.id === st.target && q.st !== 'dead');
      if (cur && cur !== t.z) {
        const cd = Math.hypot(cur.pos[0] - p.pos[0], cur.pos[2] - p.pos[2]);
        const urgentSwitch = isPro && (t.d < 3.6 || (t.z.type === 'exploder' && t.z.st === 'fuse') || (t.z.type === 'boss' && t.z.st === 'charge'));
        if (!urgentSwitch && cd < t.d + (isPro ? 1.2 : 1.5) && sim.world.lineClear([p.pos[0], p.pos[1] + 1.6, p.pos[2]], [cur.pos[0], cur.pos[1] + 1.4, cur.pos[2]], { solidOnly: true })) t = { z: cur, d: cd };
      }
      const z = t.z;
      if (z.id !== st.target) {
        const fresh = st.target < 0 || S.time - (st.lastSeen || 0) > 1;
        st.target = z.id; st.acquiredAt = S.time - (fresh ? 0 : sk.react * 0.65);
        st.wantHead = useKnife ? isPro : r() < (z.type === 'armored' ? Math.min(0.96, sk.headRate * (wid === 'p90' ? 2.5 : 1.6)) : z.type === 'boss' && isPro ? 0.92 : sk.headRate);
        st.errY = (r() * 2 - 1) * sk.aimErrDeg * Math.PI / 180; st.errP = (r() * 2 - 1) * sk.aimErrDeg * 0.55 * Math.PI / 180;
      }
      st.lastSeen = S.time;
      const v = Z.zombies.volumes(z);
      let tx = st.wantHead ? v.hx : z.pos[0], ty = st.wantHead ? v.hy : (v.y0 + v.y1) / 2, tz = st.wantHead ? v.hz : z.pos[2];
      // Subtle velocity lead for moving targets on Pro
      if (isPro && st.prevZ[z.id] && t.d > 3.5) {
        const lead = Math.min(0.08, t.d * 0.004);
        tx += st.prevZ[z.id].vx * lead;
        tz += st.prevZ[z.id].vz * lead;
      }
      const ex = p.pos[0], ey = p.pos[1] + 1.62, ez = p.pos[2];
      const dx = tx - ex, dy = ty - ey, dz = tz - ez, hd = Math.hypot(dx, dz);
      const track = Math.min(1, (S.time - st.acquiredAt) / (isPro ? 0.8 : 1.5));
      const err = 1 - (isPro ? 0.75 : 0.5) * track;
      const recComp = isPro ? 1.0 : 0.8;
      const punchY = isPro ? (p.punchY || 0) : 0;
      const punchP = isPro ? (p.punchP || 0) : 0;
      cmd.yaw = Math.atan2(-dx, -dz) + st.errY * err - (((p.fs.recoilY || 0) + punchY) * Math.PI / 180) * recComp;
      cmd.pitch = Math.atan2(dy, hd) + st.errP * err - (((p.fs.recoilP || 0) + punchP) * Math.PI / 180) * recComp;

      // Survival movement: boss charge sidestep / exploder blast escape / reload cover retreat / open-ground kiting
      const d = t.d;
      const hazard = evadeHazard(sim, p);
      const reloadingNear = isPro && p.fs.reloadEndsAt > S.time && d < 10.5;
      const close = !!hazard || reloadingNear || d < 5.5 * sk.kite || crowd(sim, p, 4.0) >= 3;
      if (hazard) {
        moveCmd(cmd, hazard);
        st.flee = null;
      } else if (close) {
        if (st.flee && st.lastPos && Math.hypot(p.pos[0] - st.lastPos[0], p.pos[2] - st.lastPos[2]) < 0.02) { st.ban = { dir: st.flee, until: S.time + 1 }; st.flee = null; }
        if (S.tick % 8 === 0 || !st.flee) st.flee = fleeDir(sim, p, st.ban && st.ban.until > S.time ? st.ban.dir : null);
        if (st.flee) moveCmd(cmd, st.flee);
        else cmd.fwd = -1;
      } else st.flee = null;
      if (st.goto) {
        const gx = st.goto[0] - p.pos[0], gz = st.goto[1] - p.pos[2], gl = Math.hypot(gx, gz) || 1;
        moveCmd(cmd, [gx / gl, gz / gl]);
      }
      if (mate >= 0 || S.players.length > 1) mateDuty(sim, p, cmd, dN);
      st.lastPos = p.pos.slice();
      if (useKnife) { cmd.fwd = d > 1.2 ? 1 : 0; if (d < 1.65) cmd.buttons |= FIRE; return cmd; }
      // Tactical reload during lulls
      const relThresh = isPro ? 0.5 : 0.4;
      if (am.mag < sim.data.weapons[wid].mag * relThresh && am.reserve > 0 && d > (isPro ? 6.5 : 7) && !p.fs.reloadEndsAt) { cmd.buttons |= RELOAD; return cmd; }
      const def = sim.data.weapons[wid];
      const maxRange = def.class === 'shotgun' ? 14.5 : def.class === 'pistol' ? (isPro ? 18 : 13) : def.class === 'smg' ? (isPro ? 22 : 16) : 40;
      // Don't detonate a non-fusing exploder right next to the leader
      const L = leaderOf(sim);
      const unsafeExploder = isPro && z.type === 'exploder' && z.st !== 'fuse' && ((L && L.alive && Math.hypot(z.pos[0] - L.pos[0], z.pos[2] - L.pos[2]) < 2.8) || d < 2.5);
      // Controlled long-range recoil reset on rifles/SMGs for Pro
      const recoilPause = isPro && wid !== 'negev' && d > 14 && Math.abs(p.fs.recoilP || 0) > 2.8;
      if (!unsafeExploder && !recoilPause && S.time - st.acquiredAt >= sk.react && d < maxRange) {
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
