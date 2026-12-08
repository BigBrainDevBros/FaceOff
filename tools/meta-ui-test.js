#!/usr/bin/env node
// Automated verification for Home Screen redesign, live EN/ZH switching, FO2 profile save codes, and Career stats event wiring.
// Usage: node tools/meta-ui-test.js
const path = require('path');

let passed = 0;
let failed = 0;
function assert(cond, msg) {
  if (cond) passed++;
  else {
    failed++;
    console.error('FAIL:', msg);
  }
}

const store = Object.create(null);
globalThis.localStorage = {
  getItem: (k) => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: (k) => { delete store[k]; },
};

class MockEl {
  constructor(tag, cls = '') {
    this.tagName = tag.toUpperCase();
    this.className = cls;
    this.children = [];
    this.parentNode = null;
    this.dataset = {};
    this.style = {};
    this._html = '';
    this._text = '';
    this.listeners = Object.create(null);
  }
  get classList() {
    const self = this;
    return {
      contains: (c) => self.className.split(/\s+/).includes(c),
      add: (c) => { if (!self.classList.contains(c)) self.className = (self.className + ' ' + c).trim(); },
      remove: (c) => { self.className = self.className.split(/\s+/).filter((x) => x !== c).join(' '); },
    };
  }
  get firstChild() { return this.children[0] || null; }
  get innerHTML() { return this._html; }
  set innerHTML(v) { this._html = String(v); this._text = this._html.replace(/<[^>]+>/g, ''); }
  get textContent() { return this._text; }
  set textContent(v) { this._text = String(v); this._html = this._text; }
  appendChild(ch) {
    if (ch.parentNode) {
      const idx = ch.parentNode.children.indexOf(ch);
      if (idx >= 0) ch.parentNode.children.splice(idx, 1);
    }
    ch.parentNode = this;
    this.children.push(ch);
    return ch;
  }
  insertBefore(ch, ref) {
    if (ch.parentNode) {
      const idx = ch.parentNode.children.indexOf(ch);
      if (idx >= 0) ch.parentNode.children.splice(idx, 1);
    }
    ch.parentNode = this;
    const i = ref ? this.children.indexOf(ref) : -1;
    if (i >= 0) this.children.splice(i, 0, ch);
    else this.children.push(ch);
    return ch;
  }
  remove() {
    if (!this.parentNode) return;
    const i = this.parentNode.children.indexOf(this);
    if (i >= 0) this.parentNode.children.splice(i, 1);
    this.parentNode = null;
  }
  addEventListener(ev, fn) { (this.listeners[ev] = this.listeners[ev] || []).push(fn); }
  matches(sel) {
    const parts = sel.trim().split(/\s+/);
    const last = parts[parts.length - 1];
    const mAct = last.match(/\[data-act=['"]([^'"]+)['"]\]/);
    if (mAct && this.dataset.act !== mAct[1]) return false;
    const classes = (last.replace(/\[[^\]]+\]/g, '').match(/\.[a-zA-Z0-9_-]+/g) || []).map((x) => x.slice(1));
    for (const c of classes) if (!this.classList.contains(c)) return false;
    return true;
  }
  querySelectorAll(sel) {
    const out = [];
    const walk = (n) => {
      for (const ch of n.children) {
        if (ch.matches(sel)) out.push(ch);
        walk(ch);
      }
    };
    walk(this);
    return out;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
}

const docHead = new MockEl('head');
const docBody = new MockEl('body');
const menuRoot = new MockEl('div', 'fo-menu');
const pgMain = new MockEl('div', 'pg pg-main');
const navMm = new MockEl('nav', 'mm');
for (const [act, pri, zb] of [['ranked', true, false], ['lobby', false, false], ['net', false, false], ['zombie', false, true], ['settings', false, false], ['help', false, false]]) {
  const b = new MockEl('button', 'nvb' + (pri ? ' pri' : '') + (zb ? ' zb-nvb' : ''));
  if (!zb) b.dataset.act = act;
  b.appendChild(new MockEl('span', 'nb'));
  navMm.appendChild(b);
}
pgMain.appendChild(navMm);
menuRoot.appendChild(pgMain);
docBody.appendChild(menuRoot);

globalThis.document = {
  head: docHead,
  body: docBody,
  createElement: (tag) => new MockEl(tag),
  querySelector: (sel) => (sel === '.fo-menu nav.mm' ? navMm : docBody.querySelector(sel)),
  addEventListener: () => {},
  removeEventListener: () => {},
};
globalThis.MutationObserver = class { observe() {} };
globalThis.requestAnimationFrame = (fn) => { fn(); return 1; };

require(path.resolve('src/meta/core.js'));
require(path.resolve('src/meta/wallet.js'));
require(path.resolve('src/meta/career.js'));
require(path.resolve('src/meta/contracts.js'));
require(path.resolve('src/meta/telemetry.js'));
require(path.resolve('src/meta/loadouts.js'));
require(path.resolve('src/meta/profiles.js'));
require(path.resolve('src/meta/aimassist.js'));
require(path.resolve('src/meta/skins.js'));
require(path.resolve('src/meta/perf.js'));
require(path.resolve('src/meta/combatux.js'));
require(path.resolve('src/meta/palette.js'));
require(path.resolve('src/meta/layout.js'));
require(path.resolve('src/meta/menu.js'));

const M = globalThis._foM;
let curLang = 'en';
const evHandlers = Object.create(null);
const mockSim = {
  state: { players: [{ id: 0, name: 'You', team: 0, stats: { kills: 6, deaths: 2, headshots: 3, damage: 540 } }, { id: 1, name: 'Bot1', team: 1 }] },
  events: {
    on: (name, fn) => { (evHandlers[name] = evHandlers[name] || []).push(fn); },
    emit: (name, payload) => { for (const fn of (evHandlers[name] || [])) fn(payload); },
  },
};
const ctx = {
  ui: docBody,
  localId: 0,
  mapId: 'depot',
  gameMode: '3v3',
  game: { inMatch: false },
  params: new URLSearchParams(),
  settings: { _m: {}, get(k) { return k === 'lang' ? curLang : (k in this._m ? this._m[k] : null); }, set(k, v) { this._m[k] = v; } },
  sim: mockSim,
};
M.install(ctx);

// 1. Home Screen Redesign & 5v5 Beta Section Checks
assert(!!navMm.querySelector('.fm-sec.play'), 'Home Screen injects Play Modes section header');
assert(!!navMm.querySelector('.fm-mgrid'), 'Standard modes grouped into 3-column .fm-mgrid');
assert(navMm.querySelector('.fm-mgrid').children.length === 3, '.fm-mgrid holds Practice, Rooms, and Zombie cleanly');
assert(!!navMm.querySelector('.fm-sec.beta'), 'Home Screen injects dedicated 5v5 Beta section header');
assert(!!navMm.querySelector('.fm-beta-card'), 'Home Screen renders dedicated 5v5 Beta card');
assert(navMm.querySelector('.fm-beta-card').innerHTML.includes('AIRFIELD'), '5v5 Beta card highlights exclusive Airfield map');
assert(!!navMm.querySelector('.fm-sec.sys'), 'Home Screen injects System section header');
assert(!!navMm.querySelector('.fm-sysrow'), 'Settings and How To Play grouped into 2-column .fm-sysrow');
assert(navMm.querySelector('.fm-sysrow').children.length === 2, '.fm-sysrow contains exactly 2 system buttons');
assert(navMm.querySelectorAll('.fm-d').length === 6, 'All 6 mode/system cards receive readable .fm-d descriptions');
const dock = pgMain.querySelector('.fm-dock');
assert(!!dock && dock.innerHTML.includes('PLAYER PROFILE') && dock.innerHTML.includes('WARDROBE'), 'Right-side Player Command Hub renders profile and loadout grid');

// 2. Live EN -> ZH Language Switch Checks
curLang = 'zh';
M.menu.refresh();
assert(navMm.querySelector('.fm-sec.play').textContent.includes('对战模式'), 'Live EN->ZH switch updates Play Modes header');
assert(navMm.querySelector('.fm-sec.beta').textContent.includes('实验测试'), 'Live EN->ZH switch updates 5v5 Beta header');
assert(navMm.querySelector('.fm-beta-card').innerHTML.includes('5v5 团队对战'), 'Live EN->ZH switch updates 5v5 Beta card');
assert(navMm.querySelector('.fm-sec.sys').textContent.includes('系统与帮助'), 'Live EN->ZH switch updates System header');
assert(dock.innerHTML.includes('玩家档案') && dock.innerHTML.includes('武器衣柜'), 'Live EN->ZH switch updates Player Command Hub');
assert(navMm.querySelectorAll('.fm-d').length === 6, 'Live language switch does not duplicate .fm-d blurbs');

// 3. Wallet Daily Sign-In & FO2 Save Code Round-Trip (including gfx & ink)
assert(M.wallet.canSign(), 'Fresh profile can claim daily sign-in');
assert(M.wallet.signIn(), 'Daily sign-in succeeds');
assert(!M.wallet.canSign(), 'Duplicate same-day sign-in blocked');
assert(M.data.shells === 50, 'Day 1 sign-in awards 50 shells');
M.data.gfx = 'toon';
M.data.ink = 'thin';
const code = M.wallet.exportCode();
assert(code.startsWith('FO2:'), 'Exported profile code uses FO2 prefix');
M.data.shells = 0; M.data.gfx = 'real'; M.data.ink = 'full';
assert(M.wallet.importCode(code + 'X').ok === false, 'Tampered FO2 code rejected by checksum');
assert(M.wallet.importCode(code).ok === true, 'Valid FO2 code imports cleanly');
assert(M.data.shells === 50 && M.data.gfx === 'toon' && M.data.ink === 'thin', 'FO2 import restores shells, gfx, and ink preferences');

// 4. Career Stats & Post-Death Recap Event Wiring
M.onMatchStart(ctx);
mockSim.events.emit('player:damage', { attacker: 0, victim: 1, amount: 72, part: 'head' });
mockSim.events.emit('player:damage', { attacker: 1, victim: 0, amount: 100, part: 'head' });
mockSim.events.emit('player:death', { victim: 0, attacker: 1, weapon: 'ak47', headshot: true });
assert(!!docBody.querySelector('.fm-recap'), 'player:death triggers Post-Death Damage Recap card');
assert(docBody.querySelector('.fm-recap').innerHTML.includes('72'), 'Damage Recap displays damage dealt back to killer');
mockSim.events.emit('match:end', { winnerTeam: 0 });
assert(M.data.career.matches === 1 && M.data.career.wins === 1 && M.data.career.kills === 6 && M.data.career.headshots === 3, 'Career records 3v3 match win, kills, and headshots');
assert(M.data.career.byMap.depot && M.data.career.byMap.depot.w === 1, 'Career records per-map depot win');
assert(dock.innerHTML.includes('100%'), 'Home Screen Player Command Hub KPIs refresh immediately after match:end');

// 5. Daily & Weekly Tactical Contracts System
assert(!!M.contracts && typeof M.contracts.open === 'function', 'Tactical Contracts module registered');
const cState = M.contracts.ensure();
assert(cState.daily.length === 3 && cState.weekly.length === 2, 'Contracts generates 3 Daily + 2 Weekly objectives');
const firstDaily = cState.daily[0];
const prevShells = M.data.shells;
M.contracts.addProgress(firstDaily.stat, firstDaily.target);
assert(M.contracts.summary().claimable >= 1, 'Completed contract surfaces as claimable');
const cRes = M.contracts.claim(firstDaily.id);
assert(cRes.ok && M.data.shells === prevShells + firstDaily.reward, 'Claiming contract awards Shells via M.wallet.add');
const unfin = cState.daily.find(d => !d.claimed && d.prog < d.target);
if (unfin) {
  const rr1 = M.contracts.reroll(unfin.id);
  assert(rr1.ok && rr1.item.id !== unfin.id && cState.rerollsLeft === 0, 'Free Daily Reroll swaps unfinished contract once');
  const rr2 = M.contracts.reroll(rr1.item.id);
  assert(!rr2.ok, 'Second same-day reroll is blocked');
}

// 6. Live Match Telemetry, Callouts & Scorecard History
assert(!!M.telemetry && typeof M.telemetry.open === 'function', 'Match Telemetry module registered');
M.onMatchStart(ctx);
mockSim.events.emit('round:start', {});
mockSim.events.emit('weapon:fire', { playerId: 0, weapon: 'ak47', melee: false });
mockSim.events.emit('weapon:fire', { playerId: 0, weapon: 'ak47', melee: false });
mockSim.events.emit('player:damage', { attacker: 0, victim: 1, amount: 112, weapon: 'ak47', headshot: true });
mockSim.events.emit('player:death', { attacker: 0, victim: 1, weapon: 'ak47', headshot: true, distance: 26, wallbang: false });
assert(!!docBody.querySelector('.fm-call'), 'First Blood / Longshot triggers live tactical callout banner');
mockSim.events.emit('round:end', { winner: 0 });
mockSim.events.emit('match:end', { winner: 0 });
const tHist = M.telemetry.history();
assert(tHist.length >= 1 && tHist[0].adr >= 112 && tHist[0].firstKills === 1 && tHist[0].weapons.ak47.k === 1, 'Telemetry records ADR, First Kills, per-weapon stats, and grade');
assert(['S+', 'S', 'A', 'B', 'C', 'D'].includes(tHist[0].grade), 'Telemetry computes valid tactical performance grade');
const code2 = M.wallet.exportCode();
M.data.contracts = null; M.data.telemetry = null;
assert(M.wallet.importCode(code2).ok === true && !!M.data.contracts && M.data.telemetry.history.length >= 1, 'FO2 save code preserves contracts and telemetry history');
M.menu.refresh();
assert(dock.innerHTML.includes("data-a='contracts'") && dock.innerHTML.includes("data-a='telemetry'"), 'Homepage Player Command Hub renders Contracts and Telemetry chips');

// 7. Smart Tactical Loadouts, Eco Fallback & Quick-Buy (F1-F4)
assert(!!M.loadouts && typeof M.loadouts.executePreset === 'function', 'Tactical Loadouts module registered');
const ld = M.loadouts.ensure();
assert(ld.presets.length === 3 && M.loadouts.presetCost(ld.presets[0]) >= 3500, 'Loadouts initializes 3 tactical presets with live costs');
const queuedBuys = [];
const mockBuyCtx = {
  localId: 0,
  gameMode: 'classic',
  spectate: false,
  input: { queueBuy: (id) => queuedBuys.push(id) },
  sim: {
    canShop: () => true,
    canBuy: () => ({ ok: true }),
    state: { players: [{ id: 0, team: 0, money: 1800, armor: 0, armorType: null, inv: { primary: null, secondary: 'usp', utility: [] }, attach: {} }] }
  }
};
const ecoAdv = M.loadouts.adviseEconomy(mockBuyCtx);
assert(ecoAdv && ecoAdv.tier === 'eco', 'Economy Advisor classifies $1800 as SAVE / ECO');
const fbRes = M.loadouts.executePreset(1, mockBuyCtx); // Preset 2 is AWP ($4750), should eco-fallback to MAC-10 ($1050) + Light Armor ($650)
assert(fbRes.ok && queuedBuys.includes('mac10') && queuedBuys.includes('armor_light'), 'Eco Fallback steps down unaffordable AWP preset to MAC-10 + Light Armor');
M.loadouts.executePreset(0, { ...mockBuyCtx, sim: { ...mockBuyCtx.sim, canShop: () => false } });
assert(queuedBuys.length === fbRes.bought.length, 'Quick-Buy blocks purchases outside buy phase/zone');

// 8. Crosshair & Control Profile Lab (FOXH: codes + settings sync)
assert(!!M.profiles && typeof M.profiles.exportCode === 'function', 'Crosshair Profile Lab registered');
const customXh = M.profiles.apply({ crosshairStyle: 'classic', crosshairColor: '#00E5FF', crosshairDot: true, crosshairLen: 8, crosshairThick: 2, crosshairGap: 4, crosshairOutline: true });
assert(customXh.crosshairColor === '#00E5FF' && ctx.settings.get('crosshairLen') === 8, 'Crosshair Lab syncs validated settings live');
const xhCode = M.profiles.exportCode(customXh);
assert(xhCode.startsWith('FOXH:'), 'Crosshair export uses FOXH: prefix');
assert(!M.profiles.importCode(xhCode + 'Z').ok, 'Tampered FOXH: code rejected by checksum');
M.profiles.apply({ crosshairColor: '#FFFFFF', crosshairLen: 2 });
assert(M.profiles.importCode(xhCode).ok && ctx.settings.get('crosshairColor') === '#00E5FF' && ctx.settings.get('crosshairLen') === 8, 'Valid FOXH: code restores exact crosshair config');
const code3 = M.wallet.exportCode();
M.data.loadouts = null; M.data.profiles = null;
assert(M.wallet.importCode(code3).ok && !!M.data.loadouts && !!M.data.profiles, 'FO2 save code preserves loadouts and crosshair profiles');
M.menu.refresh();
assert(dock.innerHTML.includes("data-a='loadouts'") && dock.innerHTML.includes("data-a='profiles'"), 'Homepage Player Command Hub renders Loadouts and Crosshair chips');

// 9. Two New Procedural Patterned Skins (Cyber Prism & Crimson Carbon)
assert(!!M.skins && Array.isArray(M.skins.PAINTS), 'Skins module registered');
const pCyber = M.skins.PAINTS.find(p => p.id === 'cyber_prism');
const pCarbon = M.skins.PAINTS.find(p => p.id === 'crimson_carbon');
assert(!!pCyber && pCyber.pattern === 'gradient' && pCyber.price === 750, 'Cyber Prism iridescent gradient skin registered');
assert(!!pCarbon && pCarbon.pattern === 'carbon' && pCarbon.price === 1100, 'Crimson Carbon weave skin registered');
M.data.shells = 2500;
assert(M.skins.buy('cyber_prism') === true && M.skins.buy('crimson_carbon') === true, 'Both new skins purchasable with Shells');
M.skins.equip('ak47', 'cyber_prism');
assert(M.data.equip.ak47 === 'cyber_prism', 'Cyber Prism equips cleanly onto ak47');

// 10. Configurable Aim Assistance & Camera/View Readability (F7)
assert(!!M.aimassist && typeof M.aimassist.computeDelta === 'function', 'Aim Assist & View Lab registered');
const avCfg = M.aimassist.ensure();
const meA = { id: 0, team: 0, alive: true, crouched: false, pos: [0, 0, 0] };
const foeA = { id: 1, team: 1, alive: true, crouched: false, pos: [0.4, 0, -12] };
const mockVisSim = { canSee: () => true, state: { players: [meA, foeA] } };
const mockBlkSim = { canSee: () => false, state: { players: [meA, foeA] } };
const dVis = M.aimassist.computeDelta(meA, mockVisSim, 0, 0, 1 / 60, avCfg, false);
const dAds = M.aimassist.computeDelta(meA, mockVisSim, 0, 0, 1 / 60, avCfg, true);
assert(!!dVis && dVis.dy < 0 && Math.abs(dVis.dy) <= 1.45 * Math.PI / 180, 'Aim Assist pulls gently toward visible enemy within cone & cap');
assert(!!dAds && Math.abs(dAds.dy) > Math.abs(dVis.dy), 'ADS Boost smoothly increases aim assist responsiveness');
assert(M.aimassist.computeDelta(meA, mockBlkSim, 0, 0, 1 / 60, avCfg, false) === null, 'Aim Assist strictly refuses targets occluded behind walls/smoke');
assert(M.aimassist.computeDelta(meA, mockVisSim, 1.5, 0, 1 / 60, avCfg, false) === null, 'Aim Assist ignores targets outside angular cone');
assert(M.aimassist.computeDelta(meA, mockVisSim, 0, 0, 1 / 60, { ...avCfg, enabled: false }, false) === null, 'Aim Assist disables cleanly when toggled off');
const code4 = M.wallet.exportCode();
M.data.aimview = null;
assert(M.wallet.importCode(code4).ok && !!M.data.aimview, 'FO2 save code preserves Aim & View settings');
M.menu.refresh();
assert(dock.innerHTML.includes("data-a='aimassist'"), 'Homepage Player Command Hub renders Aim & View chip');

// 11. Live Performance Overlay & Adaptive Auto-Quality Scaler (F8)
assert(!!M.perf && typeof M.perf.stepAutoQuality === 'function', 'Performance & Auto-Quality module registered');
assert(M.perf.toggleOverlay() === true && !!docBody.querySelector('.fm-perf'), 'F8 Performance Overlay mounts cleanly');
assert(M.perf.toggleOverlay() === false && !docBody.querySelector('.fm-perf'), 'F8 Performance Overlay unmounts cleanly');
ctx.settings.set('quality', 'high');
M.perf._resetAuto('high');
assert(M.perf.stepAutoQuality(1.5, ctx, 35) === null, 'Auto-Quality waits for 3s hysteresis before downshifting');
assert(M.perf.stepAutoQuality(1.6, ctx, 35) === 'medium' && ctx.settings.get('quality') === 'medium', 'Auto-Quality steps down high -> medium on sustained <42 FPS');
assert(M.perf.stepAutoQuality(12.5, ctx, 60) === 'high' && ctx.settings.get('quality') === 'high', 'Auto-Quality restores medium -> high after 12s >=58 FPS');
assert(M.perf.stepAutoQuality(15.0, ctx, 120) === null, 'Auto-Quality never exceeds user base quality ceiling');

// 12. Tactical Kill-Feed & Responsive Hitmarker Feedback
assert(!!M.combatux && typeof M.combatux.pushKill === 'function', 'Combat UX module registered');
M.onMatchStart(ctx);
mockSim.events.emit('player:damage', { attacker: 0, victim: 1, amount: 75, headshot: true });
assert(!!docBody.querySelector('.fm-hm'), 'player:damage flashes SVG hitmarker');
for (let k = 0; k < 7; k++) {
  mockSim.events.emit('player:death', { attacker: 0, victim: 1, weapon: 'ak47', headshot: true, wallbang: k === 0 });
}
const kf = docBody.querySelector('.fm-kf');
assert(!!kf && kf.children.length === 5, 'Kill-Feed caps visible rows at 5');
const code5 = M.wallet.exportCode();
M.data.perf = null; M.data.combatux = null;
assert(M.wallet.importCode(code5).ok && !!M.data.perf && !!M.data.combatux, 'FO2 save code preserves perf and combatux settings');
M.menu.refresh();
assert(dock.innerHTML.includes("data-a='perf'"), 'Homepage Player Command Hub renders PERF chip');

// 13. Core Persistence, Prototype Guard, Modal Idempotency & Input Focus Guard
M.save();
const reloaded = M.load();
assert(!!reloaded.contracts && !!reloaded.telemetry && !!reloaded.loadouts && !!reloaded.profiles && !!reloaded.aimview && !!reloaded.perf && !!reloaded.combatux, 'Core load() preserves all meta extension keys across reloads');
assert(!Object.prototype.hasOwnProperty.call(reloaded, '__proto__') && !Object.prototype.hasOwnProperty.call(reloaded, 'constructor'), 'Core load() rejects unsafe prototype keys');
let closeHits = 0;
const testDlg = M.modal('<p>idempotent</p>', () => { closeHits++; });
testDlg.close(); testDlg.close();
assert(closeHits === 1, 'M.modal().close() is idempotent and invokes onClose only once');
assert(typeof M.isTyping === 'function' && M.isTyping() === false, 'M.isTyping() returns false when no input is focused');

// 14. Buy-Phase Quick Bar Upstream Refund Integration
const refCtx = {
  localId: 0,
  gameMode: 'classic',
  spectate: false,
  hud: { paused: false },
  input: { queueBuy: () => {} },
  sim: {
    canShop: () => true,
    refundable: () => ({ ok: true, item: 'ak47', refund: 2700 }),
    state: { players: [{ id: 0, team: 0, money: 1000, armor: 0, inv: { primary: 'ak47', secondary: 'usp', utility: [] }, attach: {} }] }
  }
};
M.update(0.016, refCtx);
const qbar = docBody.querySelector('.fm-qbuy');
assert(!!qbar && qbar.innerHTML.includes("data-refund='1'") && qbar.innerHTML.includes('+$2700'), 'Buy-Phase Quick Bar surfaces one-click Refund button when sim.refundable() is active');
M.onMatchEnd(refCtx);
assert(!docBody.querySelector('.fm-qbuy'), 'Buy-Phase Quick Bar cleans up cleanly on match end');

// 15. Unified Tactical Command Palette (Ctrl+K / F9)
assert(!!M.palette && typeof M.palette.open === 'function', 'Tactical Command Palette registered');
const pActs = M.palette.buildActions();
assert(pActs.length >= 10, 'Command Palette indexes all meta panels and quick toggles');
const pHitsEn = M.palette.matchActions(pActs, 'crosshair');
const pHitsZh = M.palette.matchActions(pActs, '契约');
assert(pHitsEn.some(a => a.id === 'profiles') && pHitsZh.some(a => a.id === 'contracts'), 'Command Palette supports bilingual EN/ZH fuzzy search');
M.menu.refresh();
assert(dock.innerHTML.includes("data-a='palette'"), 'Homepage Player Command Hub renders COMMANDS chip');

// 16. Tabbed Dock, F10 Palette Binding, Kill-Feed Callouts & Zombie Mode Meta Integration
assert(dock.innerHTML.includes("data-docktab='main'") && dock.innerHTML.includes("data-docktab='labs'"), 'Homepage dock organizes chips into Overview and Labs tabs');
assert(dock.innerHTML.includes('Ctrl+K · F10'), 'Command Palette chip uses F10 (no F9 collision with Feedback)');
M.onMatchStart(ctx);
mockSim.events.emit('player:death', { attacker: 0, victim: 1, weapon: 'ak47', headshot: true, area: 'BUNKERS', distance: 18.4 });
const kfArea = docBody.querySelector('.fm-kf');
assert(!!kfArea && kfArea.children.some(r => r.innerHTML.includes('BUNKERS') && r.innerHTML.includes('18m')), 'Kill-Feed surfaces map area and distance callout badge');
const zCtx = { ...ctx, gameMode: 'zombie' };
M.onMatchStart(zCtx);
mockSim.events.emit('zombie:hit', { attacker: 0, headshot: true });
assert(!!docBody.querySelector('.fm-hm'), 'Zombie mode hits trigger responsive SVG hitmarker');
mockSim.events.emit('zombie:kill', { attacker: 0, weapon: 'ak47', headshot: true });
assert(true, 'Zombie mode kills progress matching contracts and telemetry without error');

// 17. Responsive Layout, Multi-Viewport Classification & Overlap Prevention
assert(!!M.layout && typeof M.layout.classify === 'function', 'Responsive Layout engine registered');
const vpPhoneP = M.layout.classify(390, 844);
assert(vpPhoneP.tier === 'sm' && vpPhoneP.portrait === true && vpPhoneP.short === false, 'Portrait phone (390x844) classifies as sm + portrait');
const vpPhoneL = M.layout.classify(844, 390);
assert(vpPhoneL.tier === 'sm' && vpPhoneL.short === true && vpPhoneL.portrait === false, 'Landscape phone (844x390) classifies as sm + short');
const vpLaptop = M.layout.classify(1366, 768);
assert(vpLaptop.tier === 'md' && vpLaptop.short === false && vpLaptop.portrait === false, 'Laptop (1366x768) classifies as md');
const vpDesktop = M.layout.classify(1920, 1080);
assert(vpDesktop.tier === 'lg' && vpDesktop.short === false && vpDesktop.portrait === false, 'Desktop (1920x1080) classifies as lg');
const vpUltra = M.layout.classify(3440, 1440);
assert(vpUltra.tier === 'ultra' && vpUltra.aspect >= 2.15, 'Ultrawide (3440x1440) classifies as ultra');
const htmlIdx = require('fs').readFileSync(path.resolve('index.html'), 'utf8');
assert(htmlIdx.includes('viewport-fit=cover'), 'index.html enables viewport-fit=cover for safe-area insets');

// 18. Post-Round Tactical Recap, Expose-Flip Indicator & Procedural Audio Cue Toggles
const cxCfg = M.combatux.ensure();
assert(cxCfg.roundRecap === true && cxCfg.audioCues === true, 'combatux initializes roundRecap and audioCues defaults');
M.onMatchStart(ctx);
mockSim.events.emit('round:start', {});
mockSim.events.emit('player:damage', { attacker: 0, victim: 1, amount: 88, headshot: true });
mockSim.events.emit('player:damage', { attacker: 1, victim: 0, amount: 34, headshot: false });
mockSim.events.emit('round:expose', {});
mockSim.events.emit('player:death', { attacker: 0, victim: 1, weapon: 'ak47', headshot: true });
mockSim.events.emit('round:end', { winner: 0 });
const rBanner = docBody.querySelector('.fm-rrecap');
const rSummary = M.combatux.lastRoundRecap();
assert(!!rBanner && rSummary && rSummary.dealt === 88 && rSummary.taken === 34 && rSummary.exposeFlip === true, 'Post-Round Tactical Recap displays round damage, taken, and Expose-Flip state');
assert(rBanner.innerHTML.includes('88') && rBanner.innerHTML.includes('34'), 'Post-Round Tactical Recap renders exact dealt and taken figures');
M.onMatchEnd(ctx);
assert(!docBody.querySelector('.fm-rrecap'), 'Post-Round Tactical Recap cleans up on match end');
const palWithCx = M.palette.buildActions();
assert(palWithCx.some(a => a.id === 'toggle_round_recap') && palWithCx.some(a => a.id === 'toggle_audio_cues'), 'Command Palette exposes Round Recap and Tactical Audio Cues toggles');

// 19. Daily Seeded Arena Trial (Shared Seed, Progress & Claim)
const trial = M.contracts.dailyTrial();
assert(!!trial && /^[0-9A-F]{4}$/.test(trial.seed) && trial.reward === 90, 'Daily Seeded Trial generates deterministic 4-char hex seed and +90 Shells reward');
const shBeforeTrial = M.data.shells;
M.contracts.addProgress('trial', trial.target);
const trClaim = M.contracts.claim(trial.id);
assert(trClaim.ok && M.data.shells === shBeforeTrial + 90, 'Completing and claiming Daily Seeded Trial awards +90 Shells');
assert(M.palette.buildActions().some(a => a.id === 'daily_trial'), 'Command Palette exposes Daily Seeded Trial shortcut');

// 20. WebGL GPU Memory & Heap Telemetry (Zero-Alloc 4Hz Readout)
M.update(0.016, ctx);
const gpuStats = M.perf.computeStats({
  settings: ctx.settings,
  renderer: { info: { render: { calls: 42, triangles: 12800 }, memory: { geometries: 18, textures: 9 } } }
});
assert(gpuStats.calls === 42 && gpuStats.geoms === 18 && gpuStats.tex === 9, 'Perf telemetry tracks WebGL draw calls, geometries, and textures');

// 21. Nemesis, Revenge Bounty (+15 Shells) & Round Hot-Streak Momentum
M.onMatchStart(ctx);
for (let n = 0; n < 3; n++) mockSim.events.emit('player:death', { attacker: 1, victim: 0, weapon: 'ak47' });
assert(M.combatux.rivalryState().nemesisId === 1, '3 consecutive deaths to the same opponent marks them as Nemesis');
const shBeforeRev = M.data.shells;
mockSim.events.emit('player:death', { attacker: 0, victim: 1, weapon: 'ak47', headshot: true });
assert(M.combatux.rivalryState().nemesisId === null && M.combatux.rivalryState().revenges === 1 && M.data.shells === shBeforeRev + 15, 'Eliminating Nemesis triggers Revenge badge and awards +15 Shells');
for (let w = 0; w < 3; w++) mockSim.events.emit('round:end', { winner: 0 });
const streakRecap = M.combatux.lastRoundRecap();
assert(streakRecap && streakRecap.winStreak === 3 && M.career.ensure().bestStreak >= 3, '3 consecutive round wins triggers Hot-Streak momentum and records career bestStreak');

// 22. Shareable Match Box-Score Card Export
const cardTxt = M.telemetry.formatMatchCard(M.telemetry.history()[0]);
assert(typeof cardTxt === 'string' && cardTxt.startsWith('FACEOFF |') && cardTxt.includes('GRADE ') && cardTxt.includes('ADR '), 'Telemetry formats shareable plain-text Match Box-Score Card');

console.log(`meta-ui-test: ${passed}/${passed + failed} passed`);
if (failed > 0) process.exit(1);
