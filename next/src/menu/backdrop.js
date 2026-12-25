// The picture behind the home pages, the room and the loading page: the chosen map as a small model with the players on it. Drawn once per
// map, team size and window size, away from the click that asked for it, and kept. It is drawn larger than shown: the browser shrinks it, which smooths the edges.
import { dioramaPicture } from '../ui/diorama.js';

export function createBackdrop() {
  const box = document.createElement('div'); box.className = 'fxm-back'; box.setAttribute('aria-hidden', 'true');
  box.innerHTML = '<div class="fxm-stage"></div><div class="fxm-dusk"></div>';
  const stage = box.firstChild, kept = new Map();
  let shown = '', timer = 0;
  function draw(map, figures, w, h, key) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    c.getContext('2d').putImageData(new ImageData(dioramaPicture(map, w, h, { figures }), w, h), 0, 0);
    kept.set(key, c); if (kept.size > 4) kept.delete(kept.keys().next().value);
    return c;
  }
  function put(c) {
    for (const o of [...stage.children]) if (o !== c) { o.classList.remove('is-on'); setTimeout(() => { if (!o.classList.contains('is-on')) o.remove(); }, 450); }
    if (!c.isConnected) stage.appendChild(c);
    void c.offsetWidth; c.classList.add('is-on');
  }
  return {
    el: box,
    show(map, figures) {
      const W = box.clientWidth, H = box.clientHeight; if (!map || !W || !H) return;
      const k = Math.min(1.8, 2600 / W), w = Math.max(2, Math.round(W * k)), h = Math.max(2, Math.round(H * k)), key = `${map.id}|${figures}|${w}x${h}`;
      if (key === shown) return;
      shown = key; clearTimeout(timer);
      if (kept.has(key)) { put(kept.get(key)); return; }
      timer = setTimeout(() => { try { put(draw(map, figures, w, h, key)); } catch (e) { console.warn('menu picture', e); } }, 30);
    },
    // the model leans a little towards the pointer
    lean(x, y) { stage.style.transform = `translate3d(${(-x * 14).toFixed(1)}px,${(-y * 9).toFixed(1)}px,0)`; },
  };
}
