// Simple economy sense. Everything goes through sim.rules.buy, the same door a human uses.
import { WEAPONS } from '../sim/weapons.js';

const RIFLES = ['ak47', 'm4a1s', 'm4a4', 'm4a1', 'aug', 'sg553', 'galil', 'galilar', 'famas'];
const SMGS = ['mac10', 'mp9', 'mp7', 'mp5sd', 'ump45', 'p90', 'bizon', 'mp5'];
const PISTOLS = ['deagle', 'p250', 'fiveseven', 'tec9', 'cz75a', 'cz75', 'elite', 'dualies'];

/** Is this round's zone small enough to be fought over at shotgun range? */
function closeZone(sim) {
  const z = sim.rules.state.zone && sim.map.zones[sim.rules.state.zone.i]; return !!z && (z.max[0] - z.min[0]) * (z.max[2] - z.min[2]) < 135e3;
}

/** Money left over buys a gun for a mate who has none. Bots only do this for the mates of their own side, like people would. */
export function helpOut(sim, p, level, rng) {
  const quote = sim.rules && sim.rules.giftQuote; if (!quote || level < 1 || !p.weapons[1]) return;
  for (const id of [...(rng.next() < 0.7 ? RIFLES : []), ...SMGS]) { if (!WEAPONS[id]) continue; const q = quote(p, id); if (q.ok && p.money - q.cost >= 1000) { sim.rules.buy(p, 'gift:' + id); return; } }
}

export function shop(sim, p, level, rng) {
  const rules = sim.rules; if (!rules || !rules.buy || !rules.quote) return;
  const can = (id) => { const q = rules.quote(p, id); return !!(q && q.ok); };
  const buy = (id) => (can(id) ? !!rules.buy(p, id).ok : false);
  const first = (list) => list.find((id) => WEAPONS[id] && can(id));
  const price = (id) => (WEAPONS[id] ? WEAPONS[id].price : Infinity);
  const score = (rules.state && rules.state.score) || [0, 0], winAt = (rules.config && rules.config.winAt) || 9;
  const desperate = score[1 - p.team] >= winAt - 1 || score[p.team] >= winAt - 1;
  const gear = () => { if (p.armor < 100 || (!p.helmet && level >= 1)) { if (!(level >= 1 && buy('helmet'))) buy('armor'); } };
  const nades = () => {
    if (level < 2) return;
    for (const id of rng.next() < 0.5 ? ['he', 'flash', 'smoke'] : ['flash', 'he', 'fire']) if (p.money > 600) buy(id);
  };
  if (level === 0) { // buys whatever looks fun, sometimes forgets armour
    if (rng.next() < 0.4) buy('armor');
    if (!p.weapons[1]) { const list = [...SMGS, ...RIFLES].filter((id) => WEAPONS[id] && can(id)); if (list.length && rng.next() < 0.75) buy(list[Math.floor(rng.next() * list.length)]); }
    return;
  }
  if (p.weapons[1]) { gear(); nades(); return; }
  const rifle = first(rng.next() < 0.75 ? RIFLES : [...RIFLES].reverse()) || first(RIFLES);
  if (level >= 2 && can('awp') && p.money >= price('awp') + 1000 && rng.next() < 0.22) { buy('awp'); gear(); nades(); return; }
  if (rifle && p.money >= price(rifle) + 650) { buy(rifle); gear(); nades(); return; }
  if (p.money <= 1100) { // pistol round
    if (rng.next() < 0.6) buy('armor'); else { const g = first(PISTOLS.slice(1)); if (g) buy(g); }
    return;
  }
  // guns for the money in between: a light rifle for a steady hand, a shotgun where the fight will be close
  if (level >= 2 && p.money >= price('ssg08') && p.money < 2600 && can('ssg08') && rng.next() < 0.3) { buy('ssg08'); gear(); return; }
  if (can('nova') && p.money < 2600 && rng.next() < (closeZone(sim) ? 0.35 : 0.12)) { buy('nova'); gear(); return; }
  const smg = first(SMGS);
  if (desperate || p.money >= 2600 || (level === 1 && p.money >= 2000)) { // force
    if (rifle && rng.next() < 0.5) { buy(rifle); gear(); return; }
    if (smg) buy(smg); else { const g = first(PISTOLS); if (g) buy(g); }
    gear(); return;
  }
  // save: a little armour or a better pistol at most
  if (p.money >= 1900 && p.armor < 100) buy('armor');
  else if (p.money >= 1700 && rng.next() < 0.3) { const g = first(PISTOLS.slice(1)); if (g) buy(g); }
}
