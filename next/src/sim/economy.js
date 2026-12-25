// Money, prices and loadout changes. Pure functions on plain player objects. Owner: menu+rules.
// Numbers are the public CS-style values; weapon prices and kill rewards come from the weapon table.
import { WEAPONS, GRENADES } from './weapons.js';

export const ECON = { start: 800, max: 16000, win: 3250, lossBase: 1400, lossStep: 500, lossMax: 3400, killDefault: 300, teamKill: -300 };
export const GEAR = { armor: 650, helmet: 1000, helmetUpgrade: 350 };
export const NADE_LIMIT = { total: 4, flash: 2, other: 1 };
const NADE_PRICE = { he: 300, flash: 200, smoke: 300, fire: 400 }, FIRE_PRICE_CT = 600;
export const GRENADE_IDS = ['he', 'flash', 'smoke', 'fire'];

// Weapon `side` may be written as a team number or a name; team 0 carries the usp side, team 1 the glock side.
const SIDES = { 0: 0, 1: 1, a: 0, b: 1, ct: 0, t: 1 };
export function sideOf(def) {
  let s = def && def.side;
  if (Array.isArray(s)) s = s.length === 1 ? s[0] : null;
  if (s == null) return null;
  const v = SIDES[String(s).toLowerCase()];
  return v === undefined ? null : v;
}
export const allowedFor = (def, team) => { const s = sideOf(def); return s === null || s === team; };

export function kindOf(item) {
  if (item === 'armor' || item === 'helmet') return item;
  if (GRENADE_IDS.includes(item) || (GRENADES && GRENADES[item])) return 'grenade';
  const w = WEAPONS[item];
  return w && (w.slot === 1 || w.slot === 2) ? 'weapon' : null;
}

export function priceOf(p, item) {
  const k = kindOf(item);
  if (k === 'weapon') return WEAPONS[item].price || 0;
  if (k === 'armor') return GEAR.armor;
  if (k === 'helmet') return p.helmet ? GEAR.armor : p.armor >= 100 ? GEAR.helmetUpgrade : GEAR.helmet;
  if (k === 'grenade') {
    const g = (GRENADES && GRENADES[item]) || {};
    if (item === 'fire' && p.team === 0) return g.priceCT ?? g.priceCt ?? FIRE_PRICE_CT;
    return g.price ?? NADE_PRICE[item] ?? 300;
  }
  return 0;
}

export const nadeCount = (p, id) => (p.weapons[4] || []).filter((g) => g === id).length;

// Why this item cannot be bought regardless of money and timing: 'unknown' | 'side' | 'owned' | 'limit' | ''.
export function blockReason(p, item) {
  const k = kindOf(item);
  if (!k) return 'unknown';
  if (k === 'weapon') {
    const def = WEAPONS[item];
    if (!allowedFor(def, p.team)) return 'side';
    const cur = p.weapons[def.slot];
    return cur && cur.id === item ? 'owned' : '';
  }
  if (k === 'armor') return p.armor >= 100 ? 'owned' : '';
  if (k === 'helmet') return p.helmet && p.armor >= 100 ? 'owned' : '';
  const g = (GRENADES && GRENADES[item]) || {};
  if (!allowedFor(g, p.team)) return 'side';
  if ((p.weapons[4] || []).length >= NADE_LIMIT.total) return 'limit';
  return nadeCount(p, item) >= (g.carry ?? (item === 'flash' ? NADE_LIMIT.flash : NADE_LIMIT.other)) ? 'limit' : '';
}

export function makeWeapon(id) {
  const d = WEAPONS[id] || {};
  return { id, mag: d.mag || 0, reserve: d.reserve || 0 };
}
export function defaultPistol(team) {
  return team === 1 && WEAPONS.glock ? 'glock' : WEAPONS.usp ? 'usp' : Object.keys(WEAPONS).find((k) => WEAPONS[k].slot === 2);
}
export function defaultLoadout(p) {
  const pistol = defaultPistol(p.team);
  p.weapons = { 1: null, 2: pistol ? makeWeapon(pistol) : null, 3: makeWeapon('knife'), 4: [] };
  p.armor = 0; p.helmet = false; p.slot = pistol ? 2 : 3; p.lastSlot = 3; p.scope = 0;
}
export function refillAmmo(p) {
  for (const s of [1, 2]) if (p.weapons[s]) p.weapons[s] = makeWeapon(p.weapons[s].id);
}
const hasSlot = (p, s) => (s === 4 ? (p.weapons[4] || []).length > 0 : !!p.weapons[s]);
export function fixSlot(p) {
  if (!hasSlot(p, p.slot)) p.slot = [1, 2, 3].find((s) => hasSlot(p, s)) || 3;
  if (!hasSlot(p, p.lastSlot) || p.lastSlot === p.slot) p.lastSlot = p.slot === 3 ? 2 : 3;
}

export const addMoney = (p, n) => { p.money = Math.max(0, Math.min(ECON.max, p.money + n)); };
export const lossBonus = (streak) => Math.min(ECON.lossMax, ECON.lossBase + ECON.lossStep * Math.max(0, streak));
export function killReward(weapon) {
  const d = WEAPONS[weapon] || (GRENADES && GRENADES[weapon]);
  return d && d.kill != null ? d.kill : ECON.killDefault;
}

// Buys `item` without any checks and returns the record needed to undo it.
export function applyPurchase(p, item) {
  const k = kindOf(item), cost = priceOf(p, item), rec = { item, cost, prev: null };
  if (k === 'weapon') {
    const slot = WEAPONS[item].slot;
    rec.prev = p.weapons[slot] ? { ...p.weapons[slot] } : null;
    p.weapons[slot] = makeWeapon(item);
    if (p.slot !== slot) p.lastSlot = p.slot;
    p.slot = slot;
  } else if (k === 'armor' || k === 'helmet') {
    rec.prev = { armor: p.armor, helmet: p.helmet };
    p.armor = 100;
    if (k === 'helmet') p.helmet = true;
  } else p.weapons[4] = [...(p.weapons[4] || []), item];
  p.money -= cost;
  return rec;
}
export function revertPurchase(p, rec) {
  const k = kindOf(rec.item);
  if (k === 'weapon') p.weapons[WEAPONS[rec.item].slot] = rec.prev ? { ...rec.prev } : null;
  else if (k === 'armor' || k === 'helmet') { p.armor = rec.prev.armor; p.helmet = rec.prev.helmet; }
  else { const i = (p.weapons[4] || []).lastIndexOf(rec.item); if (i >= 0) p.weapons[4] = p.weapons[4].filter((_, n) => n !== i); }
  addMoney(p, rec.cost);
  fixSlot(p);
}
// Index in `log` of the purchase that selling `item` would undo, or -1.
export function sellIndex(p, log, item) {
  const gear = item === 'armor' || item === 'helmet';
  for (let i = (log || []).length - 1; i >= 0; i--) {
    const r = log[i];
    if (gear ? r.item === 'armor' || r.item === 'helmet' : r.item === item) {
      const k = kindOf(r.item);
      if (k === 'weapon') { const cur = p.weapons[WEAPONS[r.item].slot]; if (!cur || cur.id !== r.item) continue; }
      if (k === 'grenade' && !nadeCount(p, r.item)) continue;
      return i;
    }
  }
  return -1;
}
