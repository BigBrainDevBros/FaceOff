// Scripted zombie-mode player for headless tests and the balance simulation.
// It reads sim.state directly (perfect information) and degrades itself with
// configurable skill: accuracy (aim error in degrees), headshot share, reaction
// time, buying style and random mod picks. Deterministic for a given seed.
//
//   const bot = makeBot({ id: 0, seed: 1, skill: { aimErrDeg: 2.5, headRate: 0.35, react: 0.25 } });
//   cmds[0] = bot.command(sim);
const FIRE = 1, JUMP = 4, USE = 32, RELOAD = 64;

function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const SKILLS = {
  low: { aimErrDeg: 4.5, headRate: 0.12, react: 0.45, kite: 0.6, buy: 'cheap' },
  mid: { aimErrDeg: 2.6, headRate: 0.3, react: 0.3, kite: 0.8, buy: 'normal' },
  high: { aimErrDeg: 1.2, headRate: 0.55, react: 0.18, kite: 1, buy: 'smart' },
};

function makeBot({ id = 0, seed = 1, skill = 'mid', perkPolicy = 'random', buyPlan = null } = {}) {
  const sk = typeof skill === 'string' ? SKILLS[skill] : skill;
  const r = rng(seed * 2654435761 + id);
  const st = { target: -1, acquiredAt: -1, errY: 0, errP: 0, wantHead: false, pressed: false, lastBuyTick: -1, boughtWave: -1,
    strafe: 1, strafeUntil: 0, picked: {} };

  function nearest(sim, p) {
    let best = null, bd = 1e9;
    for (const z of sim.state.enemies) {
      if (z.st === 'dead' || z.st === 'in') continue;
      const d = Math.hypot(z.pos[0] - p.pos[0], z.pos[2] - p.pos[2]) + Math.abs(z.pos[1] - p.pos[1]) * 2;
      if (d < bd && sim.world.lineClear([p.pos[0], p.pos[1] + 1.6, p.pos[2]], [z.pos[0], z.pos[1] + 1.4, z.pos[2]], { solidOnly: true })) { bd = d; best = z; }
    }
    return best ? { z: best, d: bd } : null;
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
    const plan = buyPlan || (sk.buy === 'cheap' ? ['deagle', 'ak47', 'negev'] : sk.buy === 'smart' ? ['ak47', 'negev', 'awp'] : ['p90', 'ak47', 'negev']);
    const prim = p.inv.primary;
    const targetGun = plan.slice().reverse().find((w) => c.weapons[w] && c.weapons[w].price + c.weapons[w].magazinePrice * 2 <= money && w !== prim && (!prim || c.weapons[w].price > c.weapons[prim].price));
    if (targetGun && (targetGun === 'deagle' ? p.inv.secondary !== 'deagle' : true)) {
      if (targetGun !== 'deagle' && prim) { /* upgrade: old gun goes to the ground automatically? no: slot full -> new gun drops */ }
      if (can(c.weapons[targetGun].price)) out.push(targetGun);
    }
    // ammo for carried guns
    for (const w of [p.inv.primary, p.inv.secondary]) {
      if (!w || !c.weapons[w]) continue;
      const wc = c.weapons[w];
      const am = p.ammo[w] || { reserve: 0 };
      let reserve = am.reserve;
      while (reserve + wc.magazineRounds <= wc.reserveMax && can(wc.magazinePrice)) { out.push('am_' + w); reserve += wc.magazineRounds; if (out.length > 7) break; }
    }
    if (zm.wave >= 3 && can(c.utility.he.price) && !p.inv.utility.includes('he')) out.push('he');
    if (sim.state.players.length === 1 && zm.wave >= 6 && can(c.selfRevive.price) && !zm.pl[p.id].charges) out.push('revive');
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
        const sh = sim._zr.layout.shop;
        const cx = (sh.min[0] + sh.max[0]) / 2, cz = (sh.min[2] + sh.max[2]) / 2;
        cmd.yaw = Math.atan2(-(cx - p.pos[0]), -(cz - p.pos[2])); cmd.fwd = 1;
      } else {
        const b = shopping(sim, p, Z);
        if (b.length) cmd.buy = b;
        // swap the new ground gun into hand when the primary slot was full
        if (S.drops.length && S.tick % 20 === 0) {
          const best = S.drops.filter((d) => d.slot === 'primary' && Math.hypot(d.pos[0] - p.pos[0], d.pos[2] - p.pos[2]) < 1.3)
            .sort((a, b) => (Z.cfg.weapons[b.weapon]?.price || 0) - (Z.cfg.weapons[a.weapon]?.price || 0))[0];
          if (best && (!p.inv.primary || (Z.cfg.weapons[best.weapon].price > Z.cfg.weapons[p.inv.primary].price))) cmd.buttons |= USE;
        }
        // reload during the break; buy more ammo for the new gun next tick
        const w = p.inv.primary || p.inv.secondary;
        if (w && p.ammo[w] && p.ammo[w].mag < sim.data.weapons[w].mag && p.ammo[w].reserve > 0) cmd.buttons |= RELOAD;
        if (S.tick % 30 === 0) st.boughtWave = -1; // re-evaluate purchases (ammo for a just-equipped gun)
        if (S.match.timeLeft > 4 && S.tick % 60 === 0) cmd.buy = (cmd.buy || []).concat(['!ready']);
      }
      if (p.slot !== 'primary' && p.inv.primary) cmd.select = 'primary';
      return cmd;
    }
    // combat
    const w = p.inv.primary && p.ammo[p.inv.primary] && (p.ammo[p.inv.primary].mag + p.ammo[p.inv.primary].reserve > 0) ? 'primary' : 'secondary';
    const wid = p.inv[w];
    const am = wid && p.ammo[wid];
    let useKnife = !am || am.mag + am.reserve <= 0;
    if (useKnife && p.slot !== 'knife') cmd.select = 'knife';
    else if (!useKnife && p.slot !== w) cmd.select = w;
    const t = nearest(sim, p);
    if (!t) { st.target = -1; return cmd; }
    const z = t.z;
    if (z.id !== st.target) {
      st.target = z.id; st.acquiredAt = S.time;
      st.wantHead = r() < sk.headRate;
      st.errY = (r() * 2 - 1) * sk.aimErrDeg * Math.PI / 180; st.errP = (r() * 2 - 1) * sk.aimErrDeg * 0.6 * Math.PI / 180;
    }
    const v = Z.zombies.volumes(z);
    const tx = st.wantHead ? v.hx : z.pos[0], ty = st.wantHead ? v.hy : (v.y0 + v.y1) / 2, tz = st.wantHead ? v.hz : z.pos[2];
    const ex = p.pos[0], ey = p.pos[1] + 1.62, ez = p.pos[2];
    const dx = tx - ex, dy = ty - ey, dz = tz - ez, hd = Math.hypot(dx, dz);
    // error shrinks while tracking
    const track = Math.min(1, (S.time - st.acquiredAt) / 1.5);
    const err = 1 - 0.5 * track;
    cmd.yaw = Math.atan2(-dx, -dz) + st.errY * err - ((p.fs.recoilY || 0) * Math.PI / 180) * 0.8;
    cmd.pitch = Math.atan2(dy, hd) + st.errP * err - ((p.fs.recoilP || 0) * Math.PI / 180) * 0.8;
    // kite: back off when close, strafe a bit
    const d = t.d;
    if (d < 3.5 * sk.kite) cmd.fwd = -1;
    if (S.time > st.strafeUntil) { st.strafe = r() < 0.5 ? -1 : 1; st.strafeUntil = S.time + 0.8 + r() * 1.5; }
    if (d < 6) cmd.strafe = st.strafe;
    if (useKnife) { cmd.fwd = d > 1.2 ? 1 : 0; if (d < 1.6) cmd.buttons |= FIRE; return cmd; }
    if (S.time - st.acquiredAt >= sk.react) {
      const def = sim.data.weapons[wid];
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

module.exports = { makeBot, SKILLS, FIRE, USE, RELOAD, JUMP };
