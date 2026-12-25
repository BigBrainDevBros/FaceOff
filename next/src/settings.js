// Settings store with a declared schema. Owner: menu+rules.
// get(key) / set(key, value) / all() / on(fn(key, value)) - dotted keys such as 'crosshair.size' work too.
// Values are validated against the schema; unknown keys (other modules' data) are kept as they are.

const KEY = 'faceoff.next.settings', VERSION = 2;
const L = (zh, en) => ({ zh, en });
const range = (page, def, min, max, step, label, extra) => ({ type: 'range', page, def, min, max, step, label, ...extra });
const toggle = (page, def, label, extra) => ({ type: 'toggle', page, def, label, ...extra });
const select = (page, def, options, label, extra) => ({ type: 'select', page, def, options, label, ...extra });
const opt = (value, zh, en, extra) => ({ value, label: L(zh, en), ...extra });

export const PAGES = [
  { id: 'aim', label: L('手感', 'Aim') }, { id: 'keys', label: L('按键', 'Keys') },
  { id: 'crosshair', label: L('准星', 'Crosshair') }, { id: 'video', label: L('画面', 'Video') }, { id: 'audio', label: L('声音', 'Audio') },
  { id: 'interface', label: L('界面', 'Interface') },
];

// Bindable actions in display order. Codes are KeyboardEvent.code, 'Mouse0'..'Mouse4', 'WheelUp', 'WheelDown', '' = unbound.
export const ACTIONS = [
  ['forward', 'KeyW', L('前进', 'Move forward')], ['back', 'KeyS', L('后退', 'Move back')], ['left', 'KeyA', L('向左', 'Strafe left')], ['right', 'KeyD', L('向右', 'Strafe right')],
  ['jump', 'Space', L('跳跃', 'Jump')], ['duck', 'ControlLeft', L('下蹲', 'Crouch')], ['walk', 'ShiftLeft', L('静步', 'Walk quietly')],
  ['fire', 'Mouse0', L('开火', 'Fire')], ['alt', 'Mouse2', L('开镜 / 重击', 'Scope / heavy attack')], ['reload', 'KeyR', L('换弹', 'Reload')], ['inspect', 'KeyF', L('检视武器', 'Inspect weapon')], ['use', 'KeyE', L('互动', 'Use')],
  ['primary', 'Digit1', L('主武器', 'Primary weapon')], ['secondary', 'Digit2', L('手枪', 'Pistol')], ['knife', 'Digit3', L('刀', 'Knife')], ['grenade', 'Digit4', L('投掷物', 'Grenade')], ['last', 'KeyQ', L('上一把武器', 'Last weapon')],
  ['mark', 'Mouse1', L('给队友标记', 'Mark for teammates')], ['buy', 'KeyB', L('购买菜单', 'Buy menu')], ['scoreboard', 'Tab', L('计分板', 'Scoreboard')], ['chat', 'Enter', L('聊天', 'Chat')],
].map(([id, def, label]) => ({ id, def, label }));

export const CROSSHAIR_STYLES = [opt('static', '静态', 'Static'), opt('dynamic', '动态', 'Dynamic'), opt('dot', '仅圆点', 'Dot only')];
export const CROSSHAIR_COLORS = ['#4dff7c', '#ffffff', '#ffe14d', '#4de8ff', '#ff5cf0', '#ff5a4a'];
const CROSSHAIR = {
  style: select('crosshair', 'static', CROSSHAIR_STYLES, L('样式', 'Style')),
  size: range('crosshair', 3, 0, 12, 0.5, L('长度', 'Length')),
  gap: range('crosshair', 0, -4, 12, 0.5, L('间距', 'Gap')),
  thick: range('crosshair', 1, 0.5, 6, 0.5, L('粗细', 'Thickness')),
  outline: toggle('crosshair', true, L('描边', 'Outline')),
  outlineThick: range('crosshair', 1, 0.5, 3, 0.5, L('描边粗细', 'Outline thickness')),
  t: toggle('crosshair', false, L('T 形（去掉上方一横）', 'T shape (no top line)')),
  dot: toggle('crosshair', false, L('中心点', 'Centre dot')),
  color: { type: 'color', page: 'crosshair', def: '#4dff7c', label: L('颜色', 'Colour') },
  alpha: range('crosshair', 1, 0.2, 1, 0.05, L('不透明度', 'Opacity')),
  follow: toggle('crosshair', true, L('跟随后坐力', 'Follow recoil'), { hint: L('连射时准星跟着弹着点走', 'The crosshair tracks where the bullets go') }),
};

export const SCHEMA = {
  profile: select('aim', 'casual', [
    opt('casual', '休闲', 'Casual', { hint: L('首发必准、散布更小、后坐力约七成，准星跟随后坐力', 'First shot exact, less random spread, about 70% recoil, crosshair follows recoil') }),
    opt('competitive', '竞技', 'Competitive', { hint: L('数值接近 CS2 公开数据：后坐力和散布完整，需要压枪和急停', 'Close to public CS2 numbers: full recoil and spread, control your spray and counter-strafe') }),
  ], L('手感模式', 'Gunplay profile')),
  sensitivity: range('aim', 1.6, 0.1, 10, 0.01, L('灵敏度', 'Sensitivity'), { hint: L('与 CS 系列同一刻度：每个鼠标计数 0.022 度 × 灵敏度', 'CS-style scale: 0.022 degrees per count x sensitivity') }),
  zoomSens: range('aim', 1, 0.1, 3, 0.01, L('开镜灵敏度倍率', 'Scoped sensitivity multiplier')),
  invertY: toggle('aim', false, L('反转垂直方向', 'Invert vertical look')),
  rawInput: toggle('aim', true, L('原始鼠标输入', 'Raw mouse input'), { hint: L('绕过系统的鼠标加速；浏览器不支持时自动关闭', 'Skips the system mouse acceleration where the browser allows it') }),
  quality: select('video', 'auto', [opt('auto', '自动', 'Auto'), opt('low', '低', 'Low'), opt('medium', '中', 'Medium'), opt('high', '高', 'High')], L('画质', 'Quality')),
  renderScale: range('video', 1, 0.5, 1, 0.05, L('渲染分辨率比例', 'Render scale'), { percent: true }),
  fpsCap: select('video', 0, [opt(0, '不限制', 'Unlimited'), opt(60, '60', '60'), opt(120, '120', '120'), opt(144, '144', '144'), opt(240, '240', '240')], L('帧率上限', 'Frame rate cap')),
  brightness: range('video', 1, 0.7, 1.5, 0.05, L('亮度', 'Brightness'), { percent: true }),
  shake: range('video', 1, 0, 1, 0.05, L('画面晃动', 'Screen shake'), { percent: true, hint: L('受击、爆炸和落地时的镜头晃动，不影响弹道', 'Camera movement from hits, blasts and landing; bullets are not affected') }),
  vmFov: range('video', 60, 54, 68, 1, L('手持武器视野', 'Viewmodel field of view'), { hint: L('只影响手里的枪；世界视野固定为 90', 'Only the weapon in your hands; world FOV is fixed at 90') }),
  vmBob: range('video', 1, 0, 1, 0.05, L('持枪摆动', 'Weapon bob'), { percent: true }),
  volume: range('audio', 0.7, 0, 1, 0.05, L('总音量', 'Master volume'), { percent: true }),
  volumeEffects: range('audio', 1, 0, 1, 0.05, L('游戏音效', 'Effects'), { percent: true }),
  volumeUi: range('audio', 0.8, 0, 1, 0.05, L('界面音效', 'Interface'), { percent: true }),
  volumeMusic: range('audio', 0.5, 0, 1, 0.05, L('音乐', 'Music'), { percent: true }),
  lang: select('interface', 'zh', [opt('zh', '中文', 'Chinese'), opt('en', 'English', 'English')], L('语言', 'Language')),
  uiScale: range('interface', 1, 0.8, 1.25, 0.05, L('界面缩放', 'Interface scale'), { percent: true }),
  showFps: toggle('interface', false, L('显示帧率', 'Show FPS')),
  showPing: toggle('interface', true, L('显示延迟', 'Show ping')),
  showRadar: toggle('interface', true, L('显示小地图', 'Show radar')),
  radarRotate: toggle('interface', true, L('小地图随视角旋转', 'Rotate radar with view')),
  hitMarker: toggle('interface', true, L('命中标记', 'Hit marker')),
  darkFlash: toggle('interface', false, L('柔和闪光', 'Gentle flashbang'), { hint: L('被闪时用暗屏代替白屏', 'Being flashed darkens the screen instead of turning it white') }),
  crosshair: { type: 'group', page: 'crosshair', fields: CROSSHAIR },
  binds: { type: 'binds', page: 'keys' },
};

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const validCode = (c) => typeof c === 'string' && /^([A-Za-z0-9]{0,20})$/.test(c);

function clean(f, v) {
  if (f.type === 'range') { const n = typeof v === 'number' ? v : NaN; return Number.isFinite(n) ? Math.min(f.max, Math.max(f.min, n)) : f.def; }
  if (f.type === 'toggle') return typeof v === 'boolean' ? v : f.def;
  if (f.type === 'select') return f.options.some((o) => o.value === v) ? v : f.def;
  if (f.type === 'color') return typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : f.def;
  if (f.type === 'group') { const s = isObj(v) ? v : {}; return Object.fromEntries(Object.entries(f.fields).map(([k, g]) => [k, clean(g, s[k])])); }
  if (f.type === 'binds') {
    const s = isObj(v) ? v : {}, out = {}, used = new Set();
    for (const a of ACTIONS) if (validCode(s[a.id])) { out[a.id] = s[a.id]; if (s[a.id]) used.add(s[a.id]); }
    // actions missing from stored data get their default unless the player already uses that key elsewhere
    for (const a of ACTIONS) if (out[a.id] === undefined) out[a.id] = used.has(a.def) ? '' : a.def;
    return Object.fromEntries(ACTIONS.map((a) => [a.id, out[a.id]]));
  }
  return v;
}

export const defaultOf = (key) => clean(SCHEMA[key], undefined);

export function createSettings(store) {
  let raw = {};
  try { const p = JSON.parse(store.getItem(KEY) || '{}'); if (isObj(p)) raw = p; } catch {}
  if (isObj(raw.crosshair) && raw.crosshair.thick === undefined && raw.crosshair.thickness !== undefined) raw.crosshair.thick = raw.crosshair.thickness;
  // version 1 stored 'medium' as the untouched default; version 2 picks the quality by itself
  if (raw.v === undefined && raw.quality === 'medium') delete raw.quality;
  const v = { ...raw, v: VERSION };
  for (const [k, f] of Object.entries(SCHEMA)) v[k] = clean(f, raw[k]);
  const listeners = new Set();
  const save = () => { try { store.setItem(KEY, JSON.stringify(v)); } catch {} };
  const emit = (k) => { for (const f of listeners) f(k, v[k]); };

  const S = {
    schema: SCHEMA, pages: PAGES, actions: ACTIONS,
    get(k) { if (k.includes('.')) { const [a, b] = k.split('.'); return v[a] ? v[a][b] : undefined; } return v[k]; },
    all: () => v,
    set(k, x) {
      let top = k;
      if (k.includes('.')) { const [a, b] = k.split('.'); top = a; x = { ...(isObj(v[a]) ? v[a] : {}), [b]: x }; }
      v[top] = SCHEMA[top] ? clean(SCHEMA[top], x) : x;
      save(); emit(top);
    },
    on(f) { listeners.add(f); return () => listeners.delete(f); },
    // put one page (or everything) back to the defaults; the language is left alone
    reset(page) {
      for (const [k, f] of Object.entries(SCHEMA)) if ((!page || f.page === page) && k !== 'lang') { v[k] = clean(f, undefined); emit(k); }
      save();
    },
    // Gives `code` to `action`; whatever used that key before becomes unbound. Returns those action ids.
    bind(action, code) {
      if (!ACTIONS.some((a) => a.id === action) || !validCode(code)) return [];
      const b = { ...v.binds }, displaced = [];
      if (code) for (const a of ACTIONS) if (a.id !== action && b[a.id] === code) { b[a.id] = ''; displaced.push(a.id); }
      b[action] = code;
      S.set('binds', b);
      return displaced;
    },
    // [[code, [actionIds]]] for keys used by more than one action (only possible with hand-edited data)
    conflicts() {
      const m = new Map();
      for (const a of ACTIONS) { const c = v.binds[a.id]; if (c) m.set(c, [...(m.get(c) || []), a.id]); }
      return [...m].filter(([, l]) => l.length > 1);
    },
    actionFor: (code) => (code && ACTIONS.find((a) => v.binds[a.id] === code)?.id) || null,
  };
  return S;
}

const KEY_NAMES = { Space: L('空格', 'Space'), ControlLeft: L('左 Ctrl', 'L Ctrl'), ControlRight: L('右 Ctrl', 'R Ctrl'), ShiftLeft: L('左 Shift', 'L Shift'), ShiftRight: L('右 Shift', 'R Shift'), AltLeft: L('左 Alt', 'L Alt'), AltRight: L('右 Alt', 'R Alt'), Enter: L('回车', 'Enter'), Tab: L('Tab', 'Tab'), CapsLock: L('大写锁定', 'Caps Lock'), Backquote: L('`', '`'), Mouse0: L('鼠标左键', 'Mouse 1'), Mouse1: L('鼠标中键', 'Mouse 3'), Mouse2: L('鼠标右键', 'Mouse 2'), Mouse3: L('侧键 1', 'Mouse 4'), Mouse4: L('侧键 2', 'Mouse 5'), WheelUp: L('滚轮上', 'Wheel up'), WheelDown: L('滚轮下', 'Wheel down') };
// {zh,en} label for a bound code
export function keyName(code) {
  if (!code) return L('未绑定', 'Unbound');
  if (KEY_NAMES[code]) return KEY_NAMES[code];
  const s = code.replace(/^Key|^Digit/, '').replace(/^Numpad/, 'Num ').replace(/^Arrow(\w+)/, '$1');
  return L(s, s);
}

// ---- crosshair share code: FO1-<style><flags>-<size>-<gap>-<thick>-<alpha>-<outline>-<rrggbb> (tenths, base 36) ----
const n36 = (x) => Math.round(x * 10 + 100).toString(36), un36 = (s) => (parseInt(s, 36) - 100) / 10;
export function encodeCrosshair(c) {
  const style = Math.max(0, CROSSHAIR_STYLES.findIndex((o) => o.value === c.style)), flags = (c.outline ? 1 : 0) | (c.dot ? 2 : 0) | (c.follow ? 4 : 0) | (c.t ? 8 : 0);
  return ['FO1', `${style}${flags.toString(16)}`, n36(c.size), n36(c.gap), n36(c.thick), n36(c.alpha * 10), n36(c.outlineThick), c.color.slice(1)].join('-').toUpperCase();
}
export function decodeCrosshair(code) {
  const m = /^FO1-([0-2])([0-9A-F])-([0-9A-Z]+)-([0-9A-Z]+)-([0-9A-Z]+)-([0-9A-Z]+)-([0-9A-Z]+)-([0-9A-F]{6})$/i.exec(String(code || '').trim());
  if (!m) return null;
  const flags = parseInt(m[2], 16);
  return clean(SCHEMA.crosshair, { style: CROSSHAIR_STYLES[+m[1]].value, outline: !!(flags & 1), dot: !!(flags & 2), follow: !!(flags & 4), t: !!(flags & 8), size: un36(m[3]), gap: un36(m[4]), thick: un36(m[5]), alpha: un36(m[6]) / 10, outlineThick: un36(m[7]), color: '#' + m[8] });
}
