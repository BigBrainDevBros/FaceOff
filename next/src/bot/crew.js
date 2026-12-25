// The computer players of a match, for a local session and for the host of an online one: fills empty seats, thinks for every bot, and keeps the seat
// of a person who has lost the connection alive until he is back.
import { t } from '../i18n.js';
import { createBot } from './bot.js';
import { createTeam } from './team.js';

const NAMES = [['青柠', 'Lime'], ['砂砾', 'Gravel'], ['灰雀', 'Finch'], ['海盐', 'Salt'], ['山核桃', 'Pecan'], ['火漆', 'Wax'], ['北风', 'Norther'], ['铆钉', 'Rivet']];

export function createCrew(sim, { level = 1 } = {}) {
  const bots = new Map(), driven = new Set(), teams = [0, 1].map((k) => createTeam(sim, k, level)), of = (p) => teams[p.team], all = () => [...sim.players.values()], size = () => sim.rules.config.teamSize;
  const nextName = () => { if (size() === 1) return t('电脑', 'BOT'); const used = new Set(all().map((p) => p.name)), n = NAMES.map((x) => t(...x)).find((x) => !used.has(x)); return n || t('电脑', 'BOT'); };
  const crew = {
    get level() { return level; }, teams,
    /** Bots on every empty seat. Returns how many were added. */
    fill() { let n = 0; for (const team of [0, 1]) while (all().filter((p) => p.team === team).length < size()) { sim.addPlayer({ team, name: nextName(), bot: true }); n++; } return n; },
    /** Id of a seat a person can take: of `team`, or of the side with fewer people. 0 if there is none. */
    seatFor(team) {
      const people = [0, 1].map((k) => all().filter((p) => p.team === k && !p.bot).length), order = team === 0 || team === 1 ? [team] : people[1] < people[0] ? [1, 0] : [0, 1];
      for (const k of order) { const free = all().filter((p) => p.team === k && p.bot).sort((a, b) => a.seat - b.seat)[0]; if (free) return free.id; } return 0;
    },
    /** A name for the bot that takes over from a person who has left. */
    nextName,
    drive(id) { driven.add(id); }, release(id) { driven.delete(id); if (!sim.players.get(id)?.bot) bots.delete(id); }, drives: (id) => driven.has(id),
    /** Call once per tick before sim.step: writes the Cmd of every bot into out[id]. */
    cmds(out = {}) {
      for (const k of teams) k.step();
      for (const p of sim.players.values()) {
        if (!p.bot && !driven.has(p.id)) { if (bots.size) bots.delete(p.id); continue; }
        let b = bots.get(p.id); if (!b) bots.set(p.id, (b = createBot(sim, p.id, level, of))); out[p.id] = b.think();
      }
      for (const id of bots.keys()) if (!sim.players.has(id)) { bots.delete(id); driven.delete(id); }
      return out;
    },
    setLevel(n) { level = Math.max(0, Math.min(3, Math.round(n) || 0)); bots.clear(); for (const k of teams) k.setLevel(level); },
    bot: (id) => bots.get(id),
  };
  return crew;
}
