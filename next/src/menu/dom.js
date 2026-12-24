// Small DOM helpers for the menu screens. Screens are HTML strings; clicks and inputs are delegated by data-* attributes.
import { t, tt } from '../i18n.js';
import { icon } from '../ui/icons.js';

export { t, tt, icon };
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
export const ico = (name) => `<span class="fx-ico">${icon(name)}</span>`;
export const cls = (...a) => a.filter(Boolean).join(' ');
export const num = (n) => Math.round(n).toLocaleString('en-US');

// Replaces an element's content, keeping keyboard focus (by data-f) and scroll positions (by data-scroll).
export function paint(box, html) {
  if (box._html === html) return false;
  const a = document.activeElement, key = a && box.contains(a) ? a.dataset.f : null, sel = key && a.selectionStart != null ? [a.selectionStart, a.selectionEnd] : null;
  const scroll = [...box.querySelectorAll('[data-scroll]')].map((e) => [e.dataset.scroll, e.scrollTop]);
  box.innerHTML = html; box._html = html;
  for (const [k, y] of scroll) { const e = box.querySelector(`[data-scroll="${k}"]`); if (e) e.scrollTop = y; }
  if (key) { const e = box.querySelector(`[data-f="${key}"]`); if (e) { e.focus({ preventScroll: true }); if (sel) { try { e.setSelectionRange(...sel); } catch {} } } }
  return true;
}
