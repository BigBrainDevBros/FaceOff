// On-screen touch controls for coarse-pointer devices (iPhone / iPad Safari, where Pointer Lock is unavailable).
// Feeds input.setAction / input.addLook / input.selectSlot directly so simulation and netcode stay unchanged.
import { t } from '../i18n.js';

export function createTouchControls(ui, input, app) {
  const q = new URLSearchParams(location.search);
  const coarse = (() => {
    try { return matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches; } catch { return false; }
  })();
  const enabled = q.get('touch') === '0' ? false : (q.has('touch') || (coarse && (navigator.maxTouchPoints || 0) > 0));
  if (!enabled || !ui || typeof document === 'undefined') {
    return { active: false, setActive() {}, dispose() {} };
  }
  input.touchMode = true;

  const style = document.createElement('style');
  style.id = 'fx-touch-css';
  style.textContent = `
#fx-pad{position:fixed;inset:0;z-index:22;display:none;pointer-events:auto;touch-action:none;user-select:none;-webkit-user-select:none;font:700 12px/1 system-ui,sans-serif;color:#e9ecee}
#fx-pad.on{display:block}
#fx-pad .b{position:absolute;display:grid;place-items:center;min-width:44px;min-height:44px;border-radius:50%;background:rgba(12,15,18,.48);border:1.5px solid rgba(233,236,238,.55);letter-spacing:.04em;touch-action:none}
#fx-pad .b.on{background:rgba(227,179,65,.45);border-color:#e3b341;color:#1b1505}
#fx-pad .b.fire{background:rgba(224,96,79,.46);border-color:rgba(255,205,195,.8)}
#fx-pad .b.fire.on{background:rgba(224,96,79,.82)}
#fx-pad .b.sq{border-radius:6px}
#fx-pad .stick{position:absolute;width:116px;height:116px;border-radius:50%;border:1.5px solid rgba(233,236,238,.35);background:rgba(12,15,18,.28);display:none;pointer-events:none;transform:translate(-50%,-50%)}
#fx-pad .stick i{position:absolute;left:50%;top:50%;width:44px;height:44px;border-radius:50%;background:rgba(233,236,238,.6);transform:translate(-50%,-50%)}
#fx-rot{position:fixed;inset:0;z-index:99;display:none;place-items:center;background:#0b0e11;color:#e9ecee;font:700 18px/1.6 system-ui,sans-serif;text-align:center;padding:max(24px,env(safe-area-inset-top,0px)) max(24px,env(safe-area-inset-right,0px)) max(24px,env(safe-area-inset-bottom,0px)) max(24px,env(safe-area-inset-left,0px))}
@media (orientation:portrait){#fx-pad.on ~ #fx-rot{display:grid}}
`;
  document.head.appendChild(style);

  const pad = document.createElement('div');
  pad.id = 'fx-pad';
  pad.innerHTML = [
    '<div class="stick"><i></i></div>',
    '<div class="b fire" data-k="fire" style="width:78px;height:78px;right:calc(28px + env(safe-area-inset-right,0px));bottom:calc(68px + env(safe-area-inset-bottom,0px))">FIRE</div>',
    '<div class="b" data-k="alt" style="width:52px;height:52px;right:calc(120px + env(safe-area-inset-right,0px));bottom:calc(36px + env(safe-area-inset-bottom,0px))">AIM</div>',
    '<div class="b" data-k="jump" style="width:52px;height:52px;right:calc(16px + env(safe-area-inset-right,0px));bottom:calc(160px + env(safe-area-inset-bottom,0px))">JMP</div>',
    '<div class="b" data-k="duck" style="width:48px;height:48px;right:calc(82px + env(safe-area-inset-right,0px));bottom:calc(162px + env(safe-area-inset-bottom,0px))">DCK</div>',
    '<div class="b" data-k="reload" style="width:48px;height:48px;right:calc(122px + env(safe-area-inset-right,0px));bottom:calc(102px + env(safe-area-inset-bottom,0px))">RLD</div>',
    '<div class="b sq" data-k="slot1" style="width:44px;height:44px;right:calc(154px + env(safe-area-inset-right,0px));top:calc(54px + env(safe-area-inset-top,0px))">1</div>',
    '<div class="b sq" data-k="slot2" style="width:44px;height:44px;right:calc(104px + env(safe-area-inset-right,0px));top:calc(54px + env(safe-area-inset-top,0px))">2</div>',
    '<div class="b sq" data-k="slot3" style="width:44px;height:44px;right:calc(54px + env(safe-area-inset-right,0px));top:calc(54px + env(safe-area-inset-top,0px))">3</div>',
    '<div class="b sq" data-k="slot4" style="width:44px;height:44px;right:calc(4px + env(safe-area-inset-right,0px));top:calc(54px + env(safe-area-inset-top,0px))">4</div>',
    '<div class="b sq" data-k="buy" style="width:58px;height:44px;right:calc(54px + env(safe-area-inset-right,0px));top:calc(6px + env(safe-area-inset-top,0px))">BUY</div>',
    '<div class="b sq" data-k="pause" style="width:44px;height:44px;right:calc(4px + env(safe-area-inset-right,0px));top:calc(6px + env(safe-area-inset-top,0px))">II</div>',
  ].join('');
  ui.appendChild(pad);

  const rot = document.createElement('div');
  rot.id = 'fx-rot';
  rot.textContent = t('请横屏游玩', 'Rotate your phone to landscape');
  ui.appendChild(rot);

  const stickEl = pad.querySelector('.stick');
  const knobEl = stickEl.firstElementChild;
  const active = new Map();
  let stick = null;
  let duckOn = false;
  let adsOn = false;

  const setMove = (dx, dy) => {
    const r = 46, l = Math.hypot(dx, dy), m = Math.min(1, l / r);
    knobEl.style.transform = `translate(calc(-50% + ${l ? (dx / l) * m * r : 0}px), calc(-50% + ${l ? (dy / l) * m * r : 0}px))`;
    let fwd = false, back = false, left = false, right = false, walk = false;
    if (m > 0.22) {
      const oct = (((Math.round(Math.atan2(-dy, dx) / (Math.PI / 4)) % 8) + 8) % 8);
      right = oct === 0 || oct === 1 || oct === 7;
      left = oct === 3 || oct === 4 || oct === 5;
      fwd = oct === 1 || oct === 2 || oct === 3;
      back = oct === 5 || oct === 6 || oct === 7;
      walk = m < 0.6;
    }
    input.setAction('forward', fwd);
    input.setAction('back', back);
    input.setAction('left', left);
    input.setAction('right', right);
    input.setAction('walk', walk);
  };

  const resetAll = () => {
    active.clear();
    stick = null;
    stickEl.style.display = 'none';
    duckOn = false; adsOn = false;
    for (const k of ['forward', 'back', 'left', 'right', 'walk', 'jump', 'duck', 'fire', 'alt', 'reload']) input.setAction(k, false);
    pad.querySelectorAll('.b.on').forEach((el) => el.classList.remove('on'));
  };

  const handleBtn = (k, el, down) => {
    if (k === 'fire') { input.setAction('fire', down); el.classList.toggle('on', down); return; }
    if (k === 'jump' || k === 'reload') { input.setAction(k, down); el.classList.toggle('on', down); return; }
    if (!down) return;
    if (k === 'duck') { duckOn = !duckOn; input.setAction('duck', duckOn); el.classList.toggle('on', duckOn); }
    else if (k === 'alt') { adsOn = !adsOn; input.setAction('alt', adsOn); el.classList.toggle('on', adsOn); }
    else if (/^slot[1-4]$/.test(k)) input.selectSlot(Number(k.slice(4)));
    else if (k === 'buy') { app.buyMenu.toggle(); }
    else if (k === 'pause') { resetAll(); app.pause(); }
  };

  const onTouch = (e) => {
    if (!pad.classList.contains('on')) return;
    e.preventDefault();
    const half = window.innerWidth * 0.45;
    for (const t of e.changedTouches) {
      if (e.type === 'touchstart') {
        const btn = t.target && t.target.closest ? t.target.closest('[data-k]') : null;
        if (btn) {
          const k = btn.dataset.k;
          active.set(t.identifier, { type: k === 'fire' ? 'fire' : 'btn', k, el: btn, x: t.clientX, y: t.clientY });
          handleBtn(k, btn, true);
        } else if (t.clientX < half && !stick) {
          stick = { id: t.identifier, x: t.clientX, y: t.clientY };
          active.set(t.identifier, { type: 'stick' });
          stickEl.style.left = t.clientX + 'px';
          stickEl.style.top = t.clientY + 'px';
          stickEl.style.display = 'block';
          setMove(0, 0);
        } else {
          active.set(t.identifier, { type: 'look', x: t.clientX, y: t.clientY });
        }
      } else if (e.type === 'touchmove') {
        const st = active.get(t.identifier);
        if (!st) continue;
        if (st.type === 'stick' && stick) setMove(t.clientX - stick.x, t.clientY - stick.y);
        else if (st.type === 'look' || st.type === 'fire') {
          input.addLook(t.clientX - st.x, t.clientY - st.y);
          st.x = t.clientX; st.y = t.clientY;
        }
      } else {
        const st = active.get(t.identifier);
        active.delete(t.identifier);
        if (!st) continue;
        if (st.type === 'stick') { stick = null; stickEl.style.display = 'none'; setMove(0, 0); }
        else if (st.type === 'fire' || st.type === 'btn') handleBtn(st.k, st.el, false);
      }
    }
  };

  for (const n of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) pad.addEventListener(n, onTouch, { passive: false });
  let isOn = false;
  return {
    active: true,
    setActive(on) {
      const next = !!on;
      if (next === isOn) return;
      isOn = next;
      pad.classList.toggle('on', isOn);
      if (!isOn) resetAll();
    },
    dispose() {
      resetAll();
      for (const n of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) pad.removeEventListener(n, onTouch);
      pad.remove(); rot.remove(); style.remove();
    },
  };
}
