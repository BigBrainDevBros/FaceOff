// The settings pages: every row is generated from the schema in settings.js.
import { getLang } from '../i18n.js';
import { keyName, encodeCrosshair, decodeCrosshair, CROSSHAIR_COLORS } from '../settings.js';
import { drawCrosshair } from '../hud/crosshair.js';
import { t, tt, esc, ico, cls } from './dom.js';

const PAGE_ICON = { game: 'home', mouse: 'mouse', keys: 'keyboard', crosshair: 'crosshair', video: 'display', audio: 'sound', interface: 'settings' };
const digits = (step) => (step < 0.1 ? 2 : step < 1 ? 1 : 0);
const show = (f, v) => (f.percent ? `${Math.round(v * 100)}%` : (+v).toFixed(digits(f.step)));
const fill = (f, v) => ((v - f.min) / (f.max - f.min)).toFixed(4);

export function createSettingsView(app, { rerender, toast }) {
  const S = app.settings;
  let page = 'game', listening = null, stop = null, importError = false, phase = 0;

  const field = (label, control, hint) => `<div class="fx-field"><span class="fx-label">${label}</span>${control}${hint ? `<span class="fx-hint">${hint}</span>` : ''}</div>`;
  function row(key, f) {
    const v = S.get(key), label = esc(tt(f.label)), id = `set-${key.replace('.', '-')}`;
    let hint = f.hint ? esc(tt(f.hint)) : '';
    if (f.type === 'range') {
      const box = f.percent ? `<span class="fxm-val fx-num" data-out="${key}">${show(f, v)}</span>`
        : `<input class="fx-input fx-num" type="number" data-set="${key}" data-f="${id}-n" data-out="${key}" min="${f.min}" max="${f.max}" step="${f.step}" value="${show(f, v)}" aria-label="${label}">`;
      return field(label, `<div class="fx-slider-row"><input class="fx-slider" type="range" data-set="${key}" data-f="${id}" min="${f.min}" max="${f.max}" step="${f.step}" value="${v}" style="--v:${fill(f, v)}" aria-label="${label}">${box}</div>`, hint);
    }
    if (f.type === 'toggle') return field(label, `<input class="fx-toggle" type="checkbox" data-set="${key}" data-f="${id}" ${v ? 'checked' : ''} aria-label="${label}">`, hint);
    if (f.type === 'select') {
      const cur = f.options.find((o) => o.value === v);
      if (cur && cur.hint) hint = esc(tt(cur.hint));
      return field(label, `<div class="fx-seg">${f.options.map((o) => `<button type="button" data-act="pick" data-key="${key}" data-val="${esc(o.value)}" data-f="${id}-${o.value}" class="${o.value === v ? 'is-on' : ''}" aria-pressed="${o.value === v}">${esc(tt(o.label))}</button>`).join('')}</div>`, hint);
    }
    if (f.type === 'color') {
      return field(label, `<div class="fxm-swatches">${CROSSHAIR_COLORS.map((c) => `<button type="button" class="${cls('fx-swatch', v === c && 'is-on')}" style="background:${c}" data-act="pick" data-key="${key}" data-val="${c}" data-f="${id}-${c.slice(1)}" aria-label="${c}"></button>`).join('')}<input type="color" data-set="${key}" data-f="${id}" value="${esc(v)}" aria-label="${esc(t('自定义颜色', 'Custom colour'))}"></div>`, hint);
    }
    return '';
  }

  function keys() {
    const b = S.get('binds'), clash = new Set(S.conflicts().flatMap(([, ids]) => ids));
    const rows = S.actions.map((a) => field(esc(tt(a.label)), `<button type="button" class="${cls('fx-key', listening === a.id && 'is-listen', clash.has(a.id) && 'is-clash')}" data-act="listen" data-id="${a.id}" data-f="bind-${a.id}">${listening === a.id ? esc(t('请按键…', 'Press a key…')) : esc(tt(keyName(b[a.id])))}</button>`)).join('');
    return `<p class="fx-hint">${esc(t('点击按键框后按下新按键或鼠标键；Esc 取消，Delete 清除。已被占用的按键会从原来的动作上移走。', 'Click a key, then press a new key or mouse button. Esc cancels, Delete clears. A key already in use moves to the new action.'))}</p>
      ${clash.size ? `<p class="fxm-err">${esc(t('有按键重复绑定（红框）', 'Some keys are bound twice (red)'))}</p>` : ''}<div class="fxm-keys">${rows}</div>`;
  }

  function crosshair(f) {
    const code = encodeCrosshair(S.get('crosshair'));
    return `<div class="fxm-preview"><canvas data-preview="day" style="background:linear-gradient(180deg,#b9c6cf 0 45%,#a99a7e 45%)"></canvas><canvas data-preview="dark" style="background:linear-gradient(90deg,#2c3034 0 50%,#6d5a44 50%)"></canvas></div>
      ${Object.entries(f.fields).map(([k, g]) => row(`crosshair.${k}`, g)).join('')}
      <div class="fxm-code"><input class="fx-input" data-field="chcode" data-f="chcode" spellcheck="false" value="${esc(code)}" aria-label="${esc(t('准星代码', 'Crosshair code'))}">
      <button type="button" class="fx-btn" data-act="chcopy" data-f="chcopy">${ico('copy')}${esc(t('复制代码', 'Copy code'))}</button><button type="button" class="fx-btn" data-act="chimport" data-f="chimport">${esc(t('导入', 'Import'))}</button></div>
      <div class="fxm-err">${importError ? esc(t('代码无法识别，请检查后重试', 'That code is not valid')) : ''}</div>`;
  }

  function body() {
    if (page === 'keys') return keys();
    if (page === 'crosshair') return crosshair(S.schema.crosshair);
    const rows = Object.entries(S.schema).filter(([, f]) => f.page === page).map(([k, f]) => row(k, f)).join('');
    return rows + (page === 'game' ? `<p class="fx-hint">${esc(t('手感模式在下一场对局开始时生效；联机时以房主为准。世界视野固定为 90。', 'The gunplay profile applies from the next match; online, the host decides. World FOV is fixed at 90.'))}</p>` : '');
  }

  function html() {
    const nav = S.pages.map((p) => `<button type="button" class="${cls('fx-side-item', p.id === page && 'is-on')}" data-act="page" data-id="${p.id}" data-f="page-${p.id}">${ico(PAGE_ICON[p.id])}<span>${esc(tt(p.label))}</span></button>`).join('');
    return `<div class="fxm-settings" data-lang="${getLang()}"><nav class="fx-side" data-scroll="setnav">${nav}</nav>
      <div class="fx-panel"><div class="fxm-rows" data-scroll="rows-${page}">${body()}</div>
      <div class="fx-panel-foot"><span class="fx-hint">${esc(t('设置自动保存在本机', 'Saved on this device automatically'))}</span><button type="button" class="fx-btn is-sm is-ghost" data-act="reset" data-f="reset">${esc(page === 'keys' ? t('恢复默认按键', 'Default keys') : t('恢复本页默认', 'Reset this page'))}</button></div></div></div>`;
  }

  // ---- rebinding: the next key or mouse button anywhere goes to the chosen action ----
  function cancelListen() { if (stop) stop(); stop = null; listening = null; }
  function listen(id) {
    cancelListen(); listening = id;
    const done = (code) => {
      cancelListen();
      if (code !== null) {
        const moved = S.bind(id, code);
        if (moved.length) toast(t('「{a}」原来的按键已清除', '"{a}" is now unbound', { a: moved.map((m) => tt(S.actions.find((a) => a.id === m).label)).join(t('、', ', ')) }));
      }
      rerender();
    };
    const eat = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };
    const key = (e) => { eat(e); done(e.code === 'Escape' ? null : e.code === 'Delete' || e.code === 'Backspace' ? '' : e.code); };
    const mouse = (e) => {
      eat(e);
      const swallow = (c) => { c.preventDefault(); c.stopImmediatePropagation(); };
      for (const n of ['click', 'auxclick', 'contextmenu']) { addEventListener(n, swallow, { capture: true }); setTimeout(() => removeEventListener(n, swallow, { capture: true }), 300); }
      done(`Mouse${e.button}`);
    };
    const wheel = (e) => { eat(e); if (e.deltaY) done(e.deltaY < 0 ? 'WheelUp' : 'WheelDown'); };
    addEventListener('keydown', key, true); addEventListener('mousedown', mouse, true); addEventListener('wheel', wheel, { capture: true, passive: false });
    stop = () => { removeEventListener('keydown', key, true); removeEventListener('mousedown', mouse, true); removeEventListener('wheel', wheel, { capture: true }); };
    rerender();
  }

  function draw(root, gap = 0) {
    for (const c of root.querySelectorAll('canvas[data-preview]')) {
      const dpr = devicePixelRatio || 1, w = Math.round(c.clientWidth * dpr), h = Math.round(c.clientHeight * dpr);
      if (!w) continue;
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
      drawCrosshair(c, S.get('crosshair'), { height: innerHeight * dpr, gap });
    }
  }

  return {
    html, draw, cancelListen,
    get page() { return page; }, set page(p) { cancelListen(); page = p; importError = false; },
    get listening() { return listening; },
    act(name, el, root) {
      if (name === 'page') { this.page = el.dataset.id; return true; }
      if (name === 'pick') { const k = el.dataset.key, f = k.startsWith('crosshair.') ? S.schema.crosshair.fields[k.slice(10)] : S.schema[k]; const o = f.options && f.options.find((x) => String(x.value) === el.dataset.val); S.set(k, o ? o.value : el.dataset.val); return true; }
      if (name === 'listen') { listen(el.dataset.id); return true; }
      if (name === 'reset') { cancelListen(); if (page === 'keys') S.reset('keys'); else S.reset(page); return true; }
      if (name === 'chcopy') { const code = encodeCrosshair(S.get('crosshair')); navigator.clipboard?.writeText(code).then(() => toast(t('准星代码已复制', 'Crosshair code copied')), () => toast(t('复制失败，请手动选中复制', 'Copy failed, select the text instead'))); return true; }
      if (name === 'chimport') { const c = decodeCrosshair(root.querySelector('[data-field="chcode"]').value); importError = !c; if (c) { S.set('crosshair', c); toast(t('准星已导入', 'Crosshair imported')); } return true; }
      return false;
    },
    // `input` while dragging, `change` when released
    input(el, root, done) {
      const k = el.dataset.set; if (!k) return false;
      const f = k.startsWith('crosshair.') ? S.schema.crosshair.fields[k.slice(10)] : S.schema[k];
      if (f.type === 'toggle') { if (done) S.set(k, el.checked); return done; }
      if (f.type === 'color') { S.set(k, el.value); if (!done) draw(root); return done; }
      if (el.type === 'number' && (!done && (el.value === '' || +el.value < f.min))) return false; // still typing
      const v = el.value === '' ? f.def : +el.value;
      if (k !== 'uiScale' || done) S.set(k, v); // rescaling under the pointer would fight the drag
      const shown = k === 'uiScale' && !done ? v : S.get(k);
      for (const o of root.querySelectorAll(`[data-out="${k}"]`)) if (o !== el) { if (o.tagName === 'INPUT') o.value = show(f, shown); else o.textContent = show(f, shown); }
      const slider = root.querySelector(`input[type=range][data-set="${k}"]`);
      if (slider) { if (slider !== el) slider.value = shown; slider.style.setProperty('--v', fill(f, shown)); }
      if (k.startsWith('crosshair.')) { draw(root); const code = root.querySelector('[data-field="chcode"]'); if (code) code.value = encodeCrosshair(S.get('crosshair')); }
      return done;
    },
    // the dynamic style breathes so that the preview shows what it does
    tick(dt, root) { if (page === 'crosshair' && S.get('crosshair').style === 'dynamic') { phase += dt * 3; draw(root, Math.max(0, Math.sin(phase)) * 24); } },
  };
}
