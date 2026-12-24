// Match and round rules. Pure and deterministic: everything that changes lives in rules.state (plain JSON),
// so snapshots and prediction carry it. Owner: menu+rules.
//
// Events raised from outside step() (join, leave, buy) wait in state.queue and are delivered by the next step(),
// because sim.step() clears sim.events before it calls us.
import { ECON, addMoney, applyPurchase, blockReason, defaultLoadout, fixSlot, killReward, kindOf, lossBonus, priceOf, refillAmmo, revertPurchase, sellIndex } from './economy.js';
import { WEAPONS } from './weapons.js';

export const MODES = {
  duel: { teamSize: 1, winAt: 9, swapAfter: 8, freezeTime: 8, roundTime: 100, endTime: 4, buyTime: 10, buyRadius: 400, warmupRespawn: 2 },
};

const NEW_STATS = () => ({ kills: 0, deaths: 0, assists: 0, damage: 0, headshots: 0, mvps: 0 });

export function createRules(sim, overrides) {
  const cfg = { ...MODES.duel, ...MODES[sim.mode], ...overrides };
  const state = {
    phase: 'warmup', until: 0, round: 0, score: [0, 0], lossStreak: [0, 0], winner: -1, reason: '',
    liveAt: 0, played: 0, swapped: false, mvp: 0, started: false,
    bought: {}, base: {}, respawn: {}, stash: [null, null], rematch: [], queue: [],
  };
  const later = (e) => state.queue.push(e), now = (e) => sim.events.push(e);
  const players = () => [...sim.players.values()];
  const teamCount = (team) => players().filter((p) => p.team === team).length;
  const ready = () => teamCount(0) >= cfg.teamSize && teamCount(1) >= cfg.teamSize;
  const inMatch = () => state.phase === 'freeze' || state.phase === 'live' || state.phase === 'end';

  function setPhase(emit, phase, dur) {
    state.phase = phase;
    state.until = sim.time + dur;
    emit({ t: 'phase', phase, round: state.round, dur });
    setFlags();
  }
  function setFlags() {
    const ph = state.phase;
    sim.canFire = ph === 'warmup' || ph === 'live' || ph === 'end';
    sim.canMove = ph !== 'freeze';
  }

  function freshSpawn(p, keep) {
    if (keep) { refillAmmo(p); fixSlot(p); p.slot = p.weapons[1] ? 1 : p.weapons[2] ? 2 : 3; p.lastSlot = p.slot === 3 ? 2 : 3; }
    else defaultLoadout(p);
    sim.spawn(p); // after the loadout, so combat state is built for the weapon in hand
  }

  function swapSides() {
    for (const p of sim.players.values()) { p.team = 1 - p.team; p.money = ECON.start; p.alive = false; }
    state.score.reverse();
    state.lossStreak = [0, 0];
    state.stash.reverse();
    state.swapped = true;
  }

  function startRound(emit, replay) {
    if (!replay) state.round++;
    const halftime = !state.swapped && state.played >= cfg.swapAfter;
    if (halftime) swapSides();
    state.bought = {}; state.base = {}; state.respawn = {};
    state.winner = -1; state.reason = ''; state.mvp = 0;
    if (sim.grenades) sim.grenades.length = 0;
    for (const p of sim.players.values()) {
      freshSpawn(p, p.alive);
      state.base[p.id] = { kills: p.stats.kills, damage: p.stats.damage };
    }
    setPhase(emit, 'freeze', cfg.freezeTime);
    if (halftime) state.queue.push({ t: 'sideswap', round: state.round });
  }

  function startMatch(emit) {
    Object.assign(state, { round: 0, score: [0, 0], lossStreak: [0, 0], played: 0, swapped: false, started: true, stash: [null, null], rematch: [] });
    for (const p of sim.players.values()) { p.money = ECON.start; p.stats = NEW_STATS(); p.alive = false; }
    startRound(emit, false);
  }

  function endRound(winner, reason) {
    state.winner = winner; state.reason = reason; state.played++;
    const streak = state.lossStreak;
    if (winner >= 0) {
      const loser = 1 - winner;
      state.score[winner]++;
      for (const p of sim.players.values()) addMoney(p, p.team === winner ? ECON.win : lossBonus(streak[loser]));
      streak[loser] = Math.min(4, streak[loser] + 1);
      streak[winner] = Math.max(0, streak[winner] - 1);
    } else for (const p of sim.players.values()) addMoney(p, lossBonus(streak[p.team])); // drawn round
    const mvp = winner < 0 ? null : best(players().filter((p) => p.team === winner), (p) => {
      const b = state.base[p.id] || { kills: 0, damage: 0 };
      return [p.stats.kills - b.kills, p.stats.damage - b.damage, p.alive ? 1 : 0];
    });
    if (mvp) mvp.stats.mvps++;
    state.mvp = mvp ? mvp.id : 0;
    now({ t: 'roundend', winner, reason, score: state.score.slice(), mvp: state.mvp, round: state.round });
    setPhase(now, 'end', cfg.endTime);
  }

  function checkRound() {
    const alive = [0, 0], hp = [0, 0];
    for (const p of sim.players.values()) if (p.alive) { alive[p.team]++; hp[p.team] += p.hp; }
    if (!alive[0] || !alive[1]) endRound(alive[0] ? 0 : alive[1] ? 1 : -1, 'elim');
    else if (sim.time >= state.until) endRound(hp[0] > hp[1] ? 0 : hp[1] > hp[0] ? 1 : -1, 'time');
  }

  function finishMatch() {
    const winner = state.score[0] > state.score[1] ? 0 : 1;
    const mvp = best(players(), (p) => [p.stats.mvps, p.stats.kills, p.stats.damage]);
    state.winner = winner; state.mvp = mvp ? mvp.id : 0; state.rematch = [];
    now({ t: 'matchend', winner, score: state.score.slice(), mvp: state.mvp });
    setPhase(now, 'over', 1e9);
  }

  // ---- buying ----
  const real = (p) => sim.players.get(p.id) || p;
  function nearSpawn(p) {
    const spawns = (sim.map.spawns && sim.map.spawns[p.team]) || [];
    return !spawns.length || spawns.some((s) => Math.hypot(p.pos[0] - s.pos[0], p.pos[2] - s.pos[2]) <= cfg.buyRadius);
  }
  // { ok, why: '' | 'dead' | 'time' | 'zone' | 'closed', left: seconds of buy time (Infinity in warmup) }
  function buyStatus(p) {
    const q = real(p), ph = state.phase;
    const left = ph === 'warmup' ? Infinity : ph === 'freeze' ? Math.max(0, state.until - sim.time) + cfg.buyTime
      : ph === 'live' ? Math.max(0, state.liveAt + cfg.buyTime - sim.time) : 0;
    const why = !q.alive ? 'dead' : ph === 'end' || ph === 'over' ? 'closed' : ph !== 'live' ? '' : left <= 0 ? 'time' : nearSpawn(q) ? '' : 'zone';
    return { ok: !why, why, left };
  }
  const canSellNow = (p) => real(p).alive && (state.phase === 'freeze' || state.phase === 'warmup');

  // The purchase from this freeze time that buying `item` would replace (it is refunded first), or -1.
  function replaced(q, item) {
    if (!canSellNow(q) || kindOf(item) !== 'weapon') return -1;
    const cur = q.weapons[WEAPONS[item].slot];
    return cur && cur.id !== item ? sellIndex(q, state.bought[q.id], cur.id) : -1;
  }
  // Everything buy() would check, without changing anything: { ok, why, cost, credit }
  function quote(p, item) {
    const q = real(p), status = buyStatus(q), cost = priceOf(q, item);
    const i = replaced(q, item), credit = i >= 0 ? state.bought[q.id][i].cost : 0;
    const why = !status.ok ? status.why : blockReason(q, item) || (q.money + credit < cost ? 'money' : '');
    return { ok: !why, why, cost, credit };
  }

  function buy(p, item) {
    const q = real(p);
    if (typeof item !== 'string') return { ok: false, why: 'unknown' };
    if (item.startsWith('sell:')) return sell(q, item.slice(5));
    if (item === 'rematch') return voteRematch(q);
    const qt = quote(q, item);
    if (!qt.ok) return { ok: false, why: qt.why };
    const log = (state.bought[q.id] ||= []), i = replaced(q, item);
    if (i >= 0) {
      const [old] = log.splice(i, 1);
      revertPurchase(q, old);
      later({ t: 'buy', id: q.id, item: old.item, cost: -old.cost, sold: true });
      // the refund may already leave the wanted weapon in hand (the free pistol underneath)
      const def = WEAPONS[item], cur = q.weapons[def.slot];
      if (cur && cur.id === item) { q.slot = def.slot; fixSlot(q); return { ok: true, why: '', cost: 0 }; }
    }
    const rec = applyPurchase(q, item);
    log.push(rec);
    later({ t: 'buy', id: q.id, item, cost: rec.cost });
    return { ok: true, why: '', cost: rec.cost };
  }

  const sellable = (p, item) => canSellNow(p) && sellIndex(real(p), state.bought[p.id], item) >= 0;
  function sell(p, item) {
    const q = real(p);
    if (!canSellNow(q)) return { ok: false, why: q.alive ? 'closed' : 'dead' };
    const log = state.bought[q.id], i = sellIndex(q, log, item);
    if (i < 0) return { ok: false, why: 'not-bought' };
    const [rec] = log.splice(i, 1);
    revertPurchase(q, rec);
    later({ t: 'buy', id: q.id, item: rec.item, cost: -rec.cost, sold: true });
    return { ok: true, why: '', cost: -rec.cost };
  }

  // After the match: everyone who is not a bot has to agree.
  function voteRematch(p) {
    if (state.phase !== 'over') return { ok: false, why: 'closed' };
    if (!state.rematch.includes(p.id)) state.rematch.push(p.id);
    if (ready() && players().every((q) => q.bot || state.rematch.includes(q.id))) startMatch(later);
    return { ok: true, why: '' };
  }

  return {
    config: cfg, state,
    buy, sell, refund: sell, quote, buyStatus, sellable,
    canBuy: (p) => buyStatus(p).ok,

    onJoin(p) {
      if (ready() && (!state.started || state.phase === 'over' || state.phase === 'warmup')) {
        const kept = state.stash[p.team];
        if (state.started && state.phase === 'warmup' && kept && kept.name === p.name) {
          // the same player came back: keep the score and his money, replay the round
          for (const q of sim.players.values()) {
            const s = q === p ? kept : state.stash[q.team];
            if (s) { q.money = s.money; q.stats = { ...s.stats }; }
            q.alive = false;
          }
          state.stash = [null, null];
          startRound(later, true);
        } else startMatch(later);
        return;
      }
      p.stats = NEW_STATS();
      if (inMatch()) { // late joiner in a team mode waits for the next round
        p.money = ECON.start; defaultLoadout(p); sim.spawn(p); p.alive = false;
        state.base[p.id] = { kills: 0, damage: 0 };
      } else {
        p.money = ECON.max; freshSpawn(p, false);
        setFlags();
      }
    },

    onLeave(p) {
      if (state.started && state.phase !== 'over') state.stash[p.team] = { name: p.name, money: p.money, stats: { ...p.stats } };
      delete state.bought[p.id]; delete state.base[p.id]; delete state.respawn[p.id];
      state.rematch = state.rematch.filter((id) => id !== p.id);
    },

    onDeath(victim, killer, info = {}) {
      if (state.phase === 'warmup') state.respawn[victim.id] = sim.time + cfg.warmupRespawn;
      if (state.phase === 'over' || !killer || killer.id === victim.id) return;
      addMoney(killer, killer.team === victim.team ? ECON.teamKill : killReward(info.weapon));
    },

    step() {
      if (state.queue.length) { sim.events.push(...state.queue); state.queue.length = 0; }
      if (inMatch() && (!teamCount(0) || !teamCount(1))) {
        state.reason = 'abandoned';
        setPhase(now, 'warmup', 0);
        for (const p of sim.players.values()) {
          state.stash[p.team] = { name: p.name, money: p.money, stats: { ...p.stats } };
          p.money = ECON.max; freshSpawn(p, false);
        }
      }
      if (state.phase === 'warmup') {
        if (!state.started && ready()) startMatch(now);
        else for (const p of sim.players.values()) if (!p.alive && sim.time >= (state.respawn[p.id] || 0)) { delete state.respawn[p.id]; freshSpawn(p, false); }
      } else if (state.phase === 'freeze') {
        if (sim.time >= state.until) { state.liveAt = sim.time; setPhase(now, 'live', cfg.roundTime); }
      } else if (state.phase === 'live') checkRound();
      else if (state.phase === 'end' && sim.time >= state.until) {
        if (Math.max(...state.score) >= cfg.winAt) finishMatch(); else startRound(now, false);
      }
      if (state.queue.length) { sim.events.push(...state.queue); state.queue.length = 0; }
      setFlags();
    },
  };
}

// The item with the largest key, compared element by element; ties go to the first.
function best(list, key) {
  let top = null, k = null;
  for (const x of list) {
    const v = key(x), d = k ? v.findIndex((n, i) => n !== k[i]) : -1;
    if (!top || (d >= 0 && v[d] > k[d])) { top = x; k = v; }
  }
  return top;
}
