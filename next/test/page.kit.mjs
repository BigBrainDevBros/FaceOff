// A page without a browser: a small DOM, a graphics card that accepts everything and a clock moved by hand. It runs the real bundle, so a crash while
// loading, in a menu or in a match shows up on a machine without a browser. It cannot tell whether a picture or a shader is right: that needs tools/smoke.mjs.
import vm from 'node:vm'; import { webcrypto } from 'node:crypto';

const VOID = new Set(['input', 'br', 'img', 'hr', 'meta', 'link', 'path', 'circle', 'rect', 'line', 'use', 'ellipse', 'polygon', 'polyline', 'stop']);
const UNESC = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" }, unesc = (s) => s.replace(/&(amp|lt|gt|quot|#39);/g, (m, k) => UNESC[k]);
const camel = (s) => s.replace(/-(\w)/g, (m, c) => c.toUpperCase()), kebab = (s) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

class Target {
  constructor() { this._on = new Map(); }
  addEventListener(n, f, o) { if (!this._on.has(n)) this._on.set(n, []); this._on.get(n).push({ f, capture: !!(o === true || (o && o.capture)), once: !!(o && o.once) }); }
  removeEventListener(n, f) { this._on.set(n, (this._on.get(n) || []).filter((x) => x.f !== f)); }
  _fire(e, capture) { for (const x of [...(this._on.get(e.type) || [])]) if (x.capture === capture && !e._now) { if (x.once) this.removeEventListener(e.type, x.f); (x.f.handleEvent || x.f).call(x.f.handleEvent ? x.f : this, e); } const h = !capture && this[`on${e.type}`]; if (h) h.call(this, e); }
  dispatchEvent(e) {
    e.target ||= this; const path = []; for (let n = this; n; n = n.parentNode || (n._doc && n._doc._win)) path.push(n);
    for (const n of [...path].reverse()) { if (!e._stop) n._fire(e, true); } for (const n of path) { if (!e._stop && (n === this || e.bubbles)) n._fire(e, false); } return !e.defaultPrevented;
  }
}
class Event { constructor(type, o = {}) { Object.assign(this, { bubbles: true, defaultPrevented: false, timeStamp: 0 }, o); this.type = type; } preventDefault() { this.defaultPrevented = true; } stopPropagation() { this._stop = true; } stopImmediatePropagation() { this._stop = this._now = true; } }

/** One compound selector: tag, .class, #id, [attr], [attr=value], :not(...). */
function compound(sel) {
  const tests = []; let m; const re = /^(?:([\w-]+)|\.([\w-]+)|#([\w-]+)|\[([\w-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]|:not\((.*?)\)(?=$|[.#:[]))/;
  for (let s = sel.trim(); s; s = s.slice(m[0].length)) {
    m = re.exec(s); if (!m) throw new Error(`page.kit: selector "${sel}"`); const [, tag, c, id, a, v1, v2, v3, not] = m, v = v1 ?? v2 ?? v3;
    if (tag) tests.push((e) => e.localName === tag.toLowerCase()); else if (c) tests.push((e) => e.classList.contains(c)); else if (id) tests.push((e) => e.id === id);
    else if (a) tests.push((e) => (v === undefined ? e.hasAttribute(a) : e.getAttribute(a) === v)); else { const n = compound(not); tests.push((e) => !n(e)); }
  }
  return (e) => tests.every((t) => t(e));
}
const cache = new Map();
function matcher(sel) {
  if (!cache.has(sel)) cache.set(sel, sel.split(',').map((one) => one.trim().split(/\s+/).map(compound)));
  const all = cache.get(sel); return (e) => all.some((c) => { if (!c.at(-1)(e)) return false; let i = c.length - 2; for (let p = e.parentNode; i >= 0 && p && p.localName; p = p.parentNode) if (c[i](p)) i--; return i < 0; });
}

function makeElement(win) {
  const style = () => { const m = {}; return new Proxy(m, { get: (o, k) => (k === 'setProperty' ? (n, v) => { o[n] = String(v); } : k === 'getPropertyValue' ? (n) => o[n] ?? '' : k === 'removeProperty' ? (n) => { delete o[n]; } : o[k] ?? ''), set: (o, k, v) => { o[k] = String(v); return true; } }); };
  class Element extends Target {
    constructor(tag, doc) {
      super(); this.localName = tag.toLowerCase(); this.tagName = tag.toUpperCase(); this.nodeType = 1; this.childNodes = []; this.parentNode = null; this._a = new Map(); this.ownerDocument = doc; this.style = style(); this.scrollTop = 0;
      const el = this; this.dataset = new Proxy({}, { get: (o, k) => (typeof k === 'string' ? el._a.get(`data-${kebab(k)}`) : undefined), set: (o, k, v) => { el._a.set(`data-${kebab(k)}`, String(v)); return true; }, has: (o, k) => el._a.has(`data-${kebab(k)}`), deleteProperty: (o, k) => el._a.delete(`data-${kebab(k)}`) });
      const list = () => (el._a.get('class') || '').split(/\s+/).filter(Boolean), put = (l) => el._a.set('class', [...new Set(l)].join(' '));
      this.classList = { contains: (c) => list().includes(c), add: (...c) => put([...list(), ...c]), remove: (...c) => put(list().filter((x) => !c.includes(x))), toggle(c, on = !list().includes(c)) { if (on) this.add(c); else this.remove(c); return on; } };
      if (this.localName === 'canvas') { this.width = 300; this.height = 150; }
    }
    get className() { return this._a.get('class') || ''; } set className(v) { this._a.set('class', String(v)); }
    get id() { return this._a.get('id') || ''; } set id(v) { this._a.set('id', v); }
    getAttribute(k) { return this._a.get(k) ?? null; } setAttribute(k, v) { this._a.set(k, String(v)); if (k === 'style') for (const p of String(v).split(';')) { const i = p.indexOf(':'); if (i > 0) this.style[camel(p.slice(0, i).trim()).replace(/^-+\w/, () => p.slice(0, i).trim())] = p.slice(i + 1).trim(); } } removeAttribute(k) { this._a.delete(k); } hasAttribute(k) { return this._a.has(k); } toggleAttribute(k, on = !this._a.has(k)) { if (on) this._a.set(k, ''); else this._a.delete(k); }
    get disabled() { return this._a.has('disabled'); } set disabled(v) { this.toggleAttribute('disabled', !!v); } get hidden() { return this._a.has('hidden'); } set hidden(v) { this.toggleAttribute('hidden', !!v); }
    get value() { return this._value ?? this._a.get('value') ?? ''; } set value(v) { this._value = String(v); } get checked() { return this._checked ?? this._a.has('checked'); } set checked(v) { this._checked = v; } get type() { return this._a.get('type') || ''; } set type(v) { this._a.set('type', v); }
    get children() { return this.childNodes.filter((n) => n.nodeType === 1); } get firstChild() { return this.childNodes[0] || null; } get lastChild() { return this.childNodes.at(-1) || null; } get firstElementChild() { return this.children[0] || null; } get lastElementChild() { return this.children.at(-1) || null; } get parentElement() { return this.parentNode; }
    get nextElementSibling() { const l = this.parentNode ? this.parentNode.children : []; return l[l.indexOf(this) + 1] || null; } get isConnected() { return this.ownerDocument.documentElement.contains(this); }
    appendChild(n) { if (n.parentNode) n.remove(); n.parentNode = this; this.childNodes.push(n); return n; } append(...l) { for (const n of l) this.appendChild(typeof n === 'string' ? { nodeType: 3, data: n, remove() {} } : n); } prepend(n) { n.remove?.(); n.parentNode = this; this.childNodes.unshift(n); } insertBefore(n, b) { n.remove?.(); n.parentNode = this; const i = this.childNodes.indexOf(b); this.childNodes.splice(i < 0 ? this.childNodes.length : i, 0, n); return n; }
    remove() { const p = this.parentNode; if (p) { p.childNodes = p.childNodes.filter((x) => x !== this); this.parentNode = null; } } removeChild(n) { n.remove(); return n; } replaceChildren(...l) { for (const n of [...this.childNodes]) { n.parentNode = null; } this.childNodes = []; this.append(...l); }
    contains(n) { for (; n; n = n.parentNode) if (n === this) return true; return false; }
    get textContent() { return this.childNodes.map((n) => (n.nodeType === 3 ? n.data : n.textContent)).join(''); } set textContent(v) { this.replaceChildren(); if (v !== '') this.childNodes.push({ nodeType: 3, data: String(v), parentNode: this }); }
    get innerHTML() { return this._src ?? ''; }
    set innerHTML(html) {
      this.replaceChildren(); this._src = html; let at = this; const re = /<!--[\s\S]*?-->|<\/([\w-]+)\s*>|<([\w-]+)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>|([^<]+)/g; let m, end = 0;
      while ((m = re.exec(html))) {
        if (m.index !== end) throw new Error(`page.kit: cannot read HTML near ${html.slice(end, end + 120)}`); end = re.lastIndex;
        if (m[1]) { if (at === this || at.localName !== m[1].toLowerCase()) throw new Error(`page.kit: </${m[1]}> does not close <${at.localName}> near ${html.slice(Math.max(0, m.index - 160), end)}`); at = at.parentNode; }
        else if (m[2]) { const e = this.ownerDocument.createElement(m[2]); for (const x of m[3].matchAll(/([^\s=>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) e.setAttribute(x[1], unesc(x[2] ?? x[3] ?? x[4] ?? '')); at.appendChild(e); if (!m[4] && !VOID.has(e.localName)) at = e; }
        else if (m[5]) at.childNodes.push({ nodeType: 3, data: unesc(m[5]), parentNode: at });
      }
      if (end !== html.length || at !== this) throw new Error(`page.kit: <${at.localName}> is not closed in ${html.slice(0, 200)}`);
    }
    insertAdjacentHTML(where, html) { const d = this.ownerDocument.createElement('div'); d.innerHTML = html; for (const n of [...d.childNodes]) this.appendChild(n); }
    *_all() { for (const c of this.children) { yield c; yield* c._all(); } }
    querySelectorAll(s) { const f = matcher(s); return [...this._all()].filter(f); } querySelector(s) { return this.querySelectorAll(s)[0] || null; } matches(s) { return matcher(s)(this); } closest(s) { const f = matcher(s); for (let n = this; n && n.localName; n = n.parentNode) if (f(n)) return n; return null; }
    getBoundingClientRect() { return { left: 0, top: 0, right: 200, bottom: 40, width: 200, height: 40, x: 0, y: 0 }; } get clientWidth() { return 200; } get clientHeight() { return 40; } get offsetWidth() { return 200; } get offsetHeight() { return 40; } get scrollHeight() { return 400; }
    focus() { this.ownerDocument.activeElement = this; } blur() { this.ownerDocument.activeElement = this.ownerDocument.body; } select() {} setSelectionRange() {} scrollIntoView() {} setPointerCapture() {} releasePointerCapture() {}
    animate() { const a = new Target(); return Object.assign(a, { finished: Promise.resolve(a), cancel() {}, finish() {}, play() {}, pause() {} }); } getAnimations() { return []; }
    click() { this.dispatchEvent(new Event('click', { button: 0, clientX: 0, clientY: 0 })); }
    requestPointerLock() { return Promise.resolve().then(() => win.setLock(this)); }
    getContext(kind) { if (kind === '2d') return (this._2d ||= context2d(this)); return /^webgl2$/.test(kind) ? (this._gl ||= win.gl(this)) : null; }
    toDataURL() { return 'data:image/png;base64,AAAA'; } toBlob(f) { f({}); }
  }
  return Element;
}

function context2d(canvas) {
  const o = { canvas, measureText: (s) => ({ width: s.length * 8 }), getImageData: (x, y, w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }), createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray((w.width || w) * (w.height || h) * 4) }) }, gradient = { addColorStop() {} };
  for (const k of ['createLinearGradient', 'createRadialGradient', 'createConicGradient']) o[k] = () => gradient; o.createPattern = () => ({ setTransform() {} });
  return new Proxy(o, { get: (t, k) => (k in t ? t[k] : (...a) => { for (const x of a) if (typeof x === 'number' && Number.isNaN(x)) throw new Error(`2d.${String(k)}(NaN)`); }), set: (t, k, v) => { t[k] = v; return true; } });
}

/** WebGL2 that accepts everything. Counts what is drawn and refuses numbers that are not finite. */
export function fakeGl(canvas, log) {
  const id = new Map(), num = (k) => { if (!id.has(k)) id.set(k, 0x8000 + id.size); return id.get(k); }, ext = {};
  const P = { VERSION: 'WebGL 2.0', SHADING_LANGUAGE_VERSION: 'WebGL GLSL ES 3.00', MAX_TEXTURE_IMAGE_UNITS: 16, MAX_VERTEX_TEXTURE_IMAGE_UNITS: 16, MAX_COMBINED_TEXTURE_IMAGE_UNITS: 32, MAX_TEXTURE_SIZE: 16384, MAX_CUBE_MAP_TEXTURE_SIZE: 16384, MAX_VERTEX_ATTRIBS: 16, MAX_VERTEX_UNIFORM_VECTORS: 1024, MAX_VARYING_VECTORS: 30, MAX_FRAGMENT_UNIFORM_VECTORS: 1024, MAX_SAMPLES: 4, SAMPLES: 4, SCISSOR_BOX: [0, 0, 300, 150], VIEWPORT: [0, 0, 300, 150], MAX_UNIFORM_BUFFER_BINDINGS: 24, UNMASKED_RENDERER_WEBGL: 'page.kit' };
  const G = {
    canvas, drawingBufferWidth: 300, drawingBufferHeight: 150, drawingBufferColorSpace: 'srgb', unpackColorSpace: 'srgb',
    getContextAttributes: () => ({ alpha: true, antialias: true }), isContextLost: () => false, getError: () => 0, NO_ERROR: 0, getParameter: (p) => { for (const k in P) if (num(k) === p) return P[k]; return 0; },
    getExtension: (n) => (/parallel_shader|multisampled|multi_draw|clip_cull/i.test(n) ? null : (ext[n] ||= new Proxy({}, { get: (t, k) => (/^[A-Z0-9_]+$/.test(String(k)) ? num(k) : () => {}) }))), getSupportedExtensions: () => [],
    getShaderPrecisionFormat: () => ({ precision: 23, rangeMin: 127, rangeMax: 127 }), checkFramebufferStatus: () => num('FRAMEBUFFER_COMPLETE'), getShaderInfoLog: () => '', getProgramInfoLog: () => '', getShaderParameter: () => true, getAttribLocation: () => 0, getUniformLocation: () => ({}), getActiveAttrib: () => null, getActiveUniform: () => null,
    getProgramParameter: (p, k) => (k === num('LINK_STATUS') ? true : 0), shaderSource(s, text) { log.shaders.add(text); }, readPixels(...a) { const o = a.at(-1); if (o && o.fill) o.fill(0); },
  };
  const draw = (n, k) => { log.draws++; log.triangles += Math.max(0, n / 3) * k; if (!Number.isFinite(n)) throw new Error('drawing NaN vertices'); };
  G.drawArrays = (m, a, n) => draw(n, 1); G.drawElements = (m, n) => draw(n, 1); G.drawElementsInstanced = (m, n, t, o, k) => draw(n, k); G.drawArraysInstanced = (m, a, n, k) => draw(n, k);
  return new Proxy(G, { get: (t, k) => { if (k in t || typeof k !== 'string') return t[k]; if (/^[A-Z][A-Z0-9_]+$/.test(k)) return num(k); return (t[k] = /^create|^fenceSync/.test(k) ? () => ({}) : () => {}); } });
}

function audio(now) {
  const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime(v) { if (!(v > 0)) throw new Error(`exponentialRamp to ${v}`); }, setTargetAtTime() {}, cancelScheduledValues() {}, cancelAndHoldAtTime() {}, setValueCurveAtTime() {} });
  const node = () => { const n = new Target(), p = {}; return new Proxy(n, { get: (t, k) => (k in t ? t[k] : /^(connect|disconnect|start|stop|setPosition|setOrientation|setPeriodicWave)$/.test(String(k)) ? (x) => x : (p[k] ||= param())), set: (t, k, v) => { t[k] = v; return true; } }); };
  return class AudioContext extends Target { constructor() { super(); this.state = 'running'; this.sampleRate = 48000; this.destination = node(); this.listener = node(); return new Proxy(this, { get: (t, k) => (k === 'currentTime' ? now() / 1000 : k in t ? t[k] : /^create/.test(String(k)) ? (k === 'createBuffer' ? (c, n, r) => { const d = Array.from({ length: c }, () => new Float32Array(n)); return { length: n, sampleRate: r, duration: n / r, numberOfChannels: c, getChannelData: (i) => d[i], copyToChannel() {} }; } : k === 'createPeriodicWave' ? () => ({}) : node) : undefined) }); } resume() { return Promise.resolve(); } suspend() { return Promise.resolve(); } close() { return Promise.resolve(); } };
}

/** Loads one HTML page with its scripts inline. Returns { win, document, step(seconds), click(selector), key(code), errors, log }. */
export async function openPage(html, { url = 'https://example.test/game/', userAgent = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/140', platform = 'MacIntel', touch = false } = {}) {
  let time = 1000, seq = 0; const timers = new Map(), frames = new Map(), errors = [], requests = [], log = { draws: 0, triangles: 0, shaders: new Set() }, u = new URL(url), win = new Target();
  const Element = makeElement(win), doc = new Target(); doc._win = win; doc._doc = null;
  Object.assign(doc, { nodeType: 9, createElement: (t) => new Element(t, doc), createElementNS: (n, t) => new Element(t, doc), createTextNode: (s) => ({ nodeType: 3, data: s, remove() {} }), hidden: false, visibilityState: 'visible', hasFocus: () => true, pointerLockElement: null, fullscreenElement: null, exitPointerLock: () => { Promise.resolve().then(() => win.setLock(null)); }, exitFullscreen: async () => {}, fonts: { ready: Promise.resolve(), load: async () => [] } });
  doc.documentElement = doc.createElement('html'); doc.documentElement.parentNode = null; doc.documentElement._doc = doc; doc.head = doc.createElement('head'); doc.body = doc.createElement('body'); doc.documentElement.append(doc.head, doc.body); doc.activeElement = doc.body;
  doc.querySelectorAll = (s) => doc.documentElement.querySelectorAll(s); doc.querySelector = (s) => doc.documentElement.querySelector(s); doc.getElementById = (i) => doc.querySelector(`#${i}`);
  const store = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); }, m }; }, ask = (kind) => (...a) => { requests.push(`${kind} ${a[0] && a[0].url ? a[0].url : a[0]}`); return Promise.reject(new TypeError('no network')); };
  const later = (f, ms, every, a) => { timers.set(++seq, { f: () => f(...a), at: time + Math.max(0, ms || 0), every }); return seq; };
  Object.assign(win, {
    document: doc, location: { href: u.href, origin: u.protocol === 'file:' ? 'null' : u.origin, protocol: u.protocol, host: u.host, hostname: u.hostname, pathname: u.pathname, search: u.search, hash: '', reload() {} }, localStorage: store(), sessionStorage: store(),
    navigator: { userAgent, platform, language: 'zh-CN', languages: ['zh-CN'], maxTouchPoints: touch ? 5 : 0, hardwareConcurrency: 8, clipboard: { writeText: async (s) => { win.copied = s; } }, userActivation: { isActive: true, hasBeenActive: true }, getGamepads: () => [] }, screen: { width: 1440, height: 900 }, innerWidth: 1440, innerHeight: 810, devicePixelRatio: 2,
    history: { state: null, length: 1, pushState(s) { this.state = s; this.length++; }, replaceState(s) { this.state = s; }, back() {}, go() {} }, matchMedia: (q) => Object.assign(new Target(), { matches: touch ? /coarse|hover: none/.test(q) : /pointer: fine|hover: hover/.test(q), media: q }), getComputedStyle: (e) => e.style,
    performance: { now: () => time, mark() {}, measure() {} }, requestAnimationFrame: (f) => { frames.set(++seq, f); return seq; }, cancelAnimationFrame: (i) => frames.delete(i), requestIdleCallback: (f) => later(f, 1, 0, [{ timeRemaining: () => 10 }]),
    setTimeout: (f, ms, ...a) => later(f, ms, 0, a), setInterval: (f, ms, ...a) => later(f, ms, Math.max(1, ms), a), clearTimeout: (i) => timers.delete(i), clearInterval: (i) => timers.delete(i), queueMicrotask, structuredClone, fetch: ask('fetch'), WebSocket: class { constructor(a) { requests.push(`socket ${a}`); } close() {} },
    crypto: webcrypto, TextEncoder, TextDecoder, URL, URLSearchParams, Blob, AbortController, atob, btoa, Event, CustomEvent: Event, MouseEvent: Event, KeyboardEvent: Event, PointerEvent: Event, HTMLElement: Element, HTMLCanvasElement: Element, HTMLImageElement: class {}, ImageData: class { constructor(d, w, h) { Object.assign(this, typeof d === 'number' ? { data: new Uint8ClampedArray(d * w * 4), width: d, height: w } : { data: d, width: w, height: h ?? d.length / 4 / w }); } }, ResizeObserver: class { observe() {} disconnect() {} unobserve() {} }, console: { ...console, warn: (...a) => errors.push(`warn: ${a.join(' ')}`), error: (...a) => errors.push(`error: ${a.map((x) => (x && x.stack) || x).join(' ')}`), log() {}, info() {} },
    gl: (c) => fakeGl(c, log), setLock(el) { if (doc.pointerLockElement === el) return; doc.pointerLockElement = el; doc.dispatchEvent(new Event('pointerlockchange')); },
  });
  win.Image = class extends Element { constructor() { super('img', doc); this.width = this.height = this.naturalWidth = this.naturalHeight = 4; } set src(v) { this._srcUrl = v; win.setTimeout(() => this.dispatchEvent(new Event('load', { bubbles: false })), 1); } get src() { return this._srcUrl; } decode() { return Promise.resolve(); } };
  win.AudioContext = audio(() => time); win.OfflineAudioContext = undefined; for (const k of ['addEventListener', 'removeEventListener', 'dispatchEvent']) win[k] = win[k].bind(win); win.window = win.self = win.top = win.parent = win.globalThis = win;
  // microtasks and node's own async work get their turn between frames
  const breathe = () => new Promise((r) => { setImmediate(r); }), guard = (f) => { try { f(); } catch (e) { errors.push(`thrown: ${e.stack || e}`); } };
  const caught = (e) => errors.push(`rejected: ${(e && e.stack) || e}`); process.on('unhandledRejection', caught);
  async function step(seconds, dt = 1 / 60) {
    for (let t = 0; t < seconds - 1e-9; t += dt) {
      time += dt * 1000; for (const [i, x] of [...timers]) if (x.at <= time && timers.has(i)) { if (x.every) x.at = time + x.every; else timers.delete(i); guard(x.f); }
      const now = [...frames.values()]; frames.clear(); for (const f of now) guard(() => f(time)); await breathe();
    }
  }
  const send = (type, o, at = doc.activeElement || doc.body) => guard(() => at.dispatchEvent(new Event(type, { timeStamp: time, ...o })));
  const page = {
    win, document: doc, errors, requests, log, step, send, close() { process.off('unhandledRejection', caught); frames.clear(); timers.clear(); },
    async click(sel) { const e = doc.querySelector(sel); if (!e) throw new Error(`nothing to click: ${sel} on ${doc.querySelector('.fxm')?.dataset.page}`); guard(() => e.click()); await step(0.05); },
    async key(code, down = 0.05) { send('keydown', { code, key: code }); await step(down); send('keyup', { code, key: code }); },
  };
  const context = vm.createContext(win), body = /<body>([\s\S]*)<\/body>/.exec(html)[1], scripts = []; doc.body.innerHTML = body.replace(/<script>([\s\S]*?)<\/script>/g, (m, code) => { scripts.push(code); return ''; }).replace(/<noscript>[\s\S]*?<\/noscript>/g, '').trim();
  // built-ins as locals: looked up on the global object of a vm context they are many times slower than in a browser
  const locals = ['Math', 'Map', 'Set', 'Array', 'Object', 'Number', 'Float32Array', 'Uint8Array', 'Uint8ClampedArray', 'Uint16Array', 'Uint32Array', 'Int32Array'].map((k) => `${k} = globalThis.${k}`).join(', ');
  for (const s of scripts) { try { vm.runInContext(`{ const ${locals}; ${s}\n}`, context, { filename: 'page.js' }); } catch (e) { errors.push(`thrown: ${e.stack || e}`); } } await step(0.1); return page;
}
