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
  settings: { get: (k) => (k === 'lang' ? curLang : null) },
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

console.log(`meta-ui-test: ${passed}/${passed + failed} passed`);
if (failed > 0) process.exit(1);
