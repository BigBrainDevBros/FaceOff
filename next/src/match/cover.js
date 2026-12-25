// A plain cover while meshes and textures are made. Owner: lead.
import { t } from '../i18n.js';

const STYLE = 'position:fixed;inset:0;z-index:99999;display:none;place-items:center;background:#0b0e11;color:#e9e4d8;'
  + 'font:500 18px "Inter","Segoe UI","PingFang SC","Microsoft YaHei",system-ui,sans-serif;letter-spacing:.08em';

/** Two frames later the cover is on the screen; the timer covers a hidden tab, which gets no frames. */
const painted = () => new Promise((ok) => { const id = setTimeout(ok, 120); requestAnimationFrame(() => requestAnimationFrame(() => { clearTimeout(id); ok(); })); });

export function createCover(root) {
  const el = document.createElement('div'); el.style.cssText = STYLE; el.setAttribute('role', 'status'); root.appendChild(el);
  return {
    show() { el.textContent = t('正在载入…', 'Loading…'); el.style.display = 'grid'; return painted(); },
    hide() { el.style.display = 'none'; },
  };
}
