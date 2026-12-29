// Design system for every DOM screen (menu, buy menu, settings, HUD). Owner: ui+audio.
//
//   import { injectTheme } from '../ui/theme.css.js'; injectTheme();   // idempotent; createHud also calls it
//
// Put `fx-root` on the outermost element of a screen: it sets font, colour, box sizing and the scale.
//
// TOKENS (CSS variables on :root)
//   colour   --fx-bg --fx-bg-2 --fx-panel --fx-panel-2 --fx-raise --fx-line --fx-line-2 --fx-text --fx-dim --fx-faint
//            --fx-accent --fx-accent-ink --fx-a (team A) --fx-b (team B) --fx-good --fx-bad --fx-warn --fx-gold (money, stars)
//   type     --fx-font --fx-mono; sizes --fx-t0 (11) --fx-t1 (12) --fx-t2 (14) --fx-t3 (16) --fx-t4 (20) --fx-t5 (28) --fx-t6 (44)
//   space    --fx-s1 (4) --fx-s2 (8) --fx-s3 (12) --fx-s4 (16) --fx-s5 (24) --fx-s6 (32) --fx-s7 (48)
//   other    --fx-nick (clip-path: one cut corner, size --fx-cut) --fx-r (radius) --fx-shadow --fx-fast --fx-ease; --fx-ui = user UI scale (all sizes multiply by it)
//
// CLASSES
//   fx-root        base of a screen                    fx-screen     full-size dark layer (absolute, inset 0)
//   fx-row fx-col  flex helpers (gap 8)                fx-grow       flex 1       fx-gap4 fx-gap5  larger gaps
//   fx-between fx-center  justify / centre             fx-scroll     scroll area with a slim bar
//   fx-title fx-h2 fx-h3 fx-text fx-dim fx-num (tabular) fx-accent-t fx-good-t fx-bad-t   text
//   fx-over        small label above a value
//   fx-panel       translucent panel (+ is-flat no padding, is-raised); fx-panel-head / fx-panel-body / fx-panel-foot
//   fx-card        clickable tile (+ is-on selected, is-off unavailable; also [disabled])
//   fx-btn         button (+ is-primary, is-ghost, is-danger, is-lg, is-sm, is-block, is-icon); works with fx-ico inside
//   fx-tabs > fx-tab (is-on)      top tabs             fx-side > fx-side-item (is-on)  vertical navigation
//   fx-seg > button (is-on)       segmented choice     fx-toggle (input[type=checkbox])  switch
//   fx-field > label.fx-label + control (+ fx-hint)    one settings row: label left, control right
//   fx-input fx-select fx-textarea   text controls (+ is-code: large spaced code entry)
//   fx-slider      input[type=range]; set style="--v:0..1" for the filled part       fx-slider-row  slider + value box
//   fx-key         key cap (+ is-listen while waiting for a key)                      fx-swatch (is-on) colour dot
//   fx-table       table (th / td.fx-num, tr.is-me)    fx-chip (+ is-accent is-a is-b is-good is-bad)   small tag
//   fx-badge       count bubble                        fx-bar > i    thin progress bar, i: style="--v:0..1"
//   fx-tip         put data-tip="text" on an element with this class: tooltip above it (+ is-below)
//   fx-modal > fx-modal-box        centred dialog      fx-toast      message line at the top
//   fx-ico         wrapper of icon(name) from ./icons.js: 1.25em, currentColor        fx-sep  hairline
//   fx-spin        busy ring                           fx-in         short fade-in when added
export const THEME_CSS = `
:root{
--fx-bg:#070a12;--fx-bg-2:#0d1322;--fx-panel:rgba(9,13,24,.84);--fx-panel-2:rgba(15,21,37,.94);--fx-raise:rgba(160,190,255,.07);
--fx-line:rgba(190,208,255,.13);--fx-line-2:rgba(190,208,255,.28);--fx-text:#f2ebdc;--fx-dim:#a8adbb;--fx-faint:#7f8698;
--fx-accent:#3d9bff;--fx-accent-ink:#04101f;--fx-gold:#ffd166;--fx-a:#5aaaff;--fx-b:#ffb03a;--fx-good:#7bd08a;--fx-bad:#ff6450;--fx-warn:#ff9a3d;
--fx-font:"Inter","Segoe UI","PingFang SC","Microsoft YaHei",system-ui,sans-serif;--fx-mono:ui-monospace,"SF Mono",Consolas,"Microsoft YaHei",monospace;
--fx-ui:1;--fx-t0:calc(11px*var(--fx-ui));--fx-t1:calc(12px*var(--fx-ui));--fx-t2:calc(14px*var(--fx-ui));--fx-t3:calc(16px*var(--fx-ui));--fx-t4:calc(20px*var(--fx-ui));--fx-t5:calc(28px*var(--fx-ui));--fx-t6:calc(44px*var(--fx-ui));--fx-cut:calc(12px*var(--fx-ui));--fx-nick:polygon(0 0,100% 0,100% calc(100% - var(--fx-cut)),calc(100% - var(--fx-cut)) 100%,0 100%);
--fx-s1:calc(4px*var(--fx-ui));--fx-s2:calc(8px*var(--fx-ui));--fx-s3:calc(12px*var(--fx-ui));--fx-s4:calc(16px*var(--fx-ui));--fx-s5:calc(24px*var(--fx-ui));--fx-s6:calc(32px*var(--fx-ui));--fx-s7:calc(48px*var(--fx-ui));
--fx-r:2px;--fx-shadow:0 12px 40px rgba(0,0,0,.45);--fx-fast:.12s;--fx-ease:cubic-bezier(.2,.7,.2,1)}
.fx-root,.fx-root *{box-sizing:border-box}
.fx-root{font:400 var(--fx-t2)/1.45 var(--fx-font);color:var(--fx-text);-webkit-font-smoothing:antialiased;font-variant-numeric:tabular-nums}
:where(.fx-root) :is(button,input,select,textarea){font:inherit;color:inherit;letter-spacing:inherit}
.fx-root button{cursor:pointer}.fx-root [disabled]{cursor:not-allowed}
.fx-root :focus{outline:none}.fx-root :focus-visible{outline:2px solid var(--fx-accent);outline-offset:2px}
.fx-screen{position:absolute;inset:0;background:var(--fx-bg);overflow:hidden}
.fx-row{display:flex;align-items:center;gap:var(--fx-s2);min-width:0}.fx-col{display:flex;flex-direction:column;gap:var(--fx-s2);min-width:0}
.fx-grow{flex:1 1 0;min-width:0}.fx-gap4{gap:var(--fx-s4)}.fx-gap5{gap:var(--fx-s5)}.fx-between{justify-content:space-between}.fx-center{align-items:center;justify-content:center}
.fx-scroll{overflow:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;scrollbar-width:thin;scrollbar-color:var(--fx-line-2) transparent}
.fx-title{font-size:var(--fx-t5);font-weight:600;line-height:1.2;margin:0}.fx-h2{font-size:var(--fx-t4);font-weight:600;line-height:1.3;margin:0}.fx-h3{font-size:var(--fx-t3);font-weight:600;line-height:1.35;margin:0}
.fx-text{font-size:var(--fx-t2)}.fx-dim{color:var(--fx-dim)}.fx-over{font-size:var(--fx-t1);color:var(--fx-dim);line-height:1.3}
.fx-num{font-variant-numeric:tabular-nums}.fx-accent-t{color:var(--fx-accent)}.fx-good-t{color:var(--fx-good)}.fx-bad-t{color:var(--fx-bad)}
.fx-ico{display:inline-flex;flex:none;width:1.25em;height:1.25em;vertical-align:-.25em}.fx-ico svg{width:100%;height:100%;display:block}
.fx-sep{height:1px;border:0;margin:var(--fx-s2) 0;background:var(--fx-line)}
.fx-panel{background:var(--fx-panel);border:1px solid var(--fx-line);border-radius:var(--fx-r);padding:var(--fx-s4)}
.fx-panel.is-flat{padding:0}.fx-panel.is-raised{background:var(--fx-panel-2);box-shadow:var(--fx-shadow)}
.fx-panel-head,.fx-panel-foot{display:flex;align-items:center;justify-content:space-between;gap:var(--fx-s3);padding:var(--fx-s3) var(--fx-s4)}
.fx-panel-head{border-bottom:1px solid var(--fx-line);font-weight:600}.fx-panel-foot{border-top:1px solid var(--fx-line)}.fx-panel-body{padding:var(--fx-s4)}
.fx-card{display:block;text-align:left;background:var(--fx-raise);border:1px solid transparent;border-radius:var(--fx-r);padding:var(--fx-s3);transition:background var(--fx-fast),border-color var(--fx-fast)}
.fx-card:hover{background:rgba(255,255,255,.1)}.fx-card.is-on{border-color:var(--fx-accent);background:rgba(61,155,255,.16)}
.fx-card.is-off,.fx-card[disabled]{opacity:.42}.fx-card.is-off:hover,.fx-card[disabled]:hover{background:var(--fx-raise)}
.fx-btn{display:inline-flex;align-items:center;justify-content:center;gap:var(--fx-s2);min-height:calc(36px*var(--fx-ui));padding:0 var(--fx-s4);border:1px solid var(--fx-line);border-radius:var(--fx-r);background:rgba(255,255,255,.07);font-weight:500;white-space:nowrap;transition:background var(--fx-fast),border-color var(--fx-fast),color var(--fx-fast)}
.fx-btn:hover{background:rgba(255,255,255,.14);border-color:var(--fx-line-2)}.fx-btn:active{background:rgba(255,255,255,.05)}
.fx-btn[disabled]{opacity:.4;pointer-events:none}
.fx-root .fx-btn.is-primary{background:var(--fx-accent);border-color:transparent;color:var(--fx-accent-ink);font-weight:800;clip-path:var(--fx-nick)}.fx-root .fx-btn.is-primary:focus-visible{outline-color:var(--fx-text);outline-offset:-4px}.fx-root .fx-btn.is-primary:hover{background:#5cacff}.fx-root .fx-btn.is-primary:active{background:#2c86e6}
.fx-btn.is-ghost{background:transparent;border-color:transparent}.fx-btn.is-ghost:hover{background:var(--fx-raise)}
.fx-root .fx-btn.is-danger{color:#ffb0a4;border-color:rgba(255,100,80,.45)}.fx-root .fx-btn.is-danger:hover{background:rgba(255,100,80,.22)}
.fx-btn.is-lg{min-height:calc(48px*var(--fx-ui));padding:0 var(--fx-s5);font-size:var(--fx-t3)}.fx-btn.is-sm{min-height:calc(28px*var(--fx-ui));padding:0 var(--fx-s3);font-size:var(--fx-t1)}
.fx-btn.is-block{display:flex;width:100%}.fx-btn.is-icon{padding:0;width:calc(36px*var(--fx-ui))}.fx-btn.is-icon.is-sm{width:calc(28px*var(--fx-ui))}
.fx-tabs{display:flex;gap:var(--fx-s5)}
.fx-tab{position:relative;background:none;border:0;padding:var(--fx-s3) 0;white-space:nowrap}.fx-root .fx-tab{color:var(--fx-dim)}
.fx-root .fx-tab:hover,.fx-root .fx-tab.is-on{color:var(--fx-text)}.fx-tab.is-on::after{content:"";position:absolute;left:0;right:0;bottom:0;height:2px;background:var(--fx-accent)}
.fx-side{display:flex;flex-direction:column;gap:2px}
.fx-side-item{display:flex;align-items:center;gap:var(--fx-s3);width:100%;min-height:calc(38px*var(--fx-ui));padding:0 var(--fx-s3);background:none;border:0;border-radius:var(--fx-r);text-align:left}
.fx-root .fx-side-item{color:var(--fx-dim)}.fx-root .fx-side-item:hover{color:var(--fx-text);background:var(--fx-raise)}.fx-root .fx-side-item.is-on{color:var(--fx-text);background:rgba(255,255,255,.1)}.fx-side-item.is-on .fx-ico{color:var(--fx-accent)}
.fx-seg{display:inline-flex;background:rgba(0,0,0,.3);border:1px solid var(--fx-line);border-radius:var(--fx-r);padding:2px;gap:2px;max-width:100%}
.fx-seg>button{background:none;border:0;border-radius:2px;padding:0 var(--fx-s3);min-height:calc(28px*var(--fx-ui));white-space:nowrap}.fx-root .fx-seg>button{color:var(--fx-dim)}
.fx-root .fx-seg>button:hover{color:var(--fx-text)}.fx-root .fx-seg>button.is-on{background:rgba(255,255,255,.15);color:var(--fx-text)}
.fx-toggle{appearance:none;-webkit-appearance:none;position:relative;flex:none;margin:0;width:calc(38px*var(--fx-ui));height:calc(20px*var(--fx-ui));border-radius:99px;background:rgba(255,255,255,.16);cursor:pointer;transition:background var(--fx-fast)}
.fx-toggle::after{content:"";position:absolute;top:calc(3px*var(--fx-ui));left:calc(3px*var(--fx-ui));width:calc(14px*var(--fx-ui));height:calc(14px*var(--fx-ui));border-radius:50%;background:#f2ebdc;transition:transform var(--fx-fast) var(--fx-ease)}
.fx-toggle:checked{background:var(--fx-accent)}.fx-toggle:checked::after{transform:translateX(calc(18px*var(--fx-ui)));background:var(--fx-accent-ink)}
.fx-field{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.3fr);align-items:center;gap:var(--fx-s1) var(--fx-s4);min-height:calc(44px*var(--fx-ui));padding:var(--fx-s1) 0;border-bottom:1px solid var(--fx-line)}
.fx-field>:nth-child(2){justify-self:end;max-width:100%}.fx-field>.fx-slider-row{justify-self:stretch}.fx-field>.fx-hint{grid-column:1/-1}
.fx-label{color:var(--fx-text)}.fx-hint{font-size:var(--fx-t1);color:var(--fx-faint)}
.fx-input,.fx-select,.fx-textarea{min-height:calc(34px*var(--fx-ui));padding:0 var(--fx-s3);background:rgba(0,0,0,.32);border:1px solid var(--fx-line);border-radius:var(--fx-r);max-width:100%;user-select:text;-webkit-user-select:text}
.fx-textarea{padding:var(--fx-s2) var(--fx-s3);resize:vertical}.fx-input:hover,.fx-select:hover{border-color:var(--fx-line-2)}.fx-input:focus,.fx-select:focus,.fx-textarea:focus{border-color:var(--fx-accent);outline:none}
.fx-input::placeholder,.fx-textarea::placeholder{color:var(--fx-faint)}.fx-select option{background:#0f1628}
.fx-input.is-code{font:600 var(--fx-t5)/1 var(--fx-mono);letter-spacing:.28em;text-align:center;text-transform:uppercase;min-height:calc(56px*var(--fx-ui))}
.fx-slider-row{display:flex;align-items:center;gap:var(--fx-s3)}.fx-slider-row .fx-input{width:calc(64px*var(--fx-ui));flex:none;text-align:right;padding:0 var(--fx-s2)}
.fx-slider{appearance:none;-webkit-appearance:none;flex:1;min-width:0;width:100%;height:calc(20px*var(--fx-ui));margin:0;background:none;cursor:pointer;--v:0}
.fx-slider::-webkit-slider-runnable-track{height:3px;border-radius:2px;background:linear-gradient(90deg,var(--fx-accent) calc(var(--v)*100%),rgba(255,255,255,.18) 0)}
.fx-slider::-moz-range-track{height:3px;border-radius:2px;background:linear-gradient(90deg,var(--fx-accent) calc(var(--v)*100%),rgba(255,255,255,.18) 0)}
.fx-slider::-webkit-slider-thumb{appearance:none;-webkit-appearance:none;width:calc(14px*var(--fx-ui));height:calc(14px*var(--fx-ui));margin-top:calc(1.5px - 7px*var(--fx-ui));border-radius:50%;background:#f2ebdc;border:0}
.fx-slider::-moz-range-thumb{width:calc(14px*var(--fx-ui));height:calc(14px*var(--fx-ui));border-radius:50%;background:#f2ebdc;border:0}
.fx-key{display:inline-flex;align-items:center;justify-content:center;min-width:calc(28px*var(--fx-ui));min-height:calc(26px*var(--fx-ui));padding:0 var(--fx-s2);border:1px solid var(--fx-line-2);border-radius:var(--fx-r);background:rgba(255,255,255,.06);font-size:var(--fx-t1);font-weight:600;white-space:nowrap}
.fx-key.is-listen{border-color:var(--fx-accent);color:var(--fx-accent)}
.fx-swatch{width:calc(22px*var(--fx-ui));height:calc(22px*var(--fx-ui));border-radius:50%;border:2px solid transparent;background-clip:padding-box;padding:0}.fx-swatch.is-on{box-shadow:0 0 0 2px var(--fx-text)}
.fx-table{width:100%;border-collapse:collapse;font-size:var(--fx-t2)}.fx-table th{font-size:var(--fx-t1);font-weight:500;color:var(--fx-dim);text-align:left;padding:var(--fx-s2) var(--fx-s3);border-bottom:1px solid var(--fx-line)}
.fx-table td{padding:var(--fx-s2) var(--fx-s3);border-bottom:1px solid rgba(255,255,255,.05)}.fx-table .fx-num{text-align:right}.fx-table tr.is-me td{background:rgba(61,155,255,.13)}
.fx-chip{display:inline-flex;align-items:center;gap:var(--fx-s1);height:calc(22px*var(--fx-ui));padding:0 var(--fx-s2);border-radius:var(--fx-r);background:rgba(255,255,255,.09);font-size:var(--fx-t1);color:var(--fx-dim);white-space:nowrap}
.fx-chip.is-accent{background:rgba(61,155,255,.2);color:#a9d2ff}.fx-chip.is-a{background:rgba(90,170,255,.2);color:#b4d8ff}.fx-chip.is-b{background:rgba(255,176,58,.2);color:#ffd08a}.fx-chip.is-good{background:rgba(123,208,138,.2);color:#b0e6b9}.fx-chip.is-bad{background:rgba(255,100,80,.22);color:#ffb0a4}
.fx-badge{display:inline-flex;align-items:center;justify-content:center;min-width:calc(18px*var(--fx-ui));height:calc(18px*var(--fx-ui));padding:0 5px;border-radius:99px;background:var(--fx-accent);color:var(--fx-accent-ink);font-size:var(--fx-t0);font-weight:700}
.fx-bar{position:relative;height:3px;border-radius:2px;background:rgba(255,255,255,.16);overflow:hidden}.fx-bar>i{position:absolute;inset:0;background:var(--fx-accent);transform-origin:0 50%;transform:scaleX(var(--v,0))}
.fx-tip{position:relative}.fx-tip::after{content:attr(data-tip);position:absolute;z-index:50;left:50%;bottom:calc(100% + 8px);transform:translateX(-50%);width:max-content;max-width:260px;padding:var(--fx-s2) var(--fx-s3);background:#141c31;border:1px solid var(--fx-line-2);border-radius:var(--fx-r);font-size:var(--fx-t1);font-weight:400;line-height:1.4;color:var(--fx-text);white-space:normal;pointer-events:none;opacity:0;visibility:hidden;transition:opacity var(--fx-fast) .25s}
.fx-tip.is-below::after{bottom:auto;top:calc(100% + 8px)}.fx-tip:hover::after,.fx-tip:focus-visible::after{opacity:1;visibility:visible}
.fx-modal{position:absolute;inset:0;z-index:40;display:grid;place-items:center;padding:var(--fx-s4);background:rgba(4,6,12,.74)}
.fx-modal-box{width:min(460px,100%);max-height:100%;overflow:auto;background:#0f1628;border:1px solid var(--fx-line-2);border-radius:var(--fx-r);box-shadow:var(--fx-shadow);padding:var(--fx-s5)}
.fx-toast{position:absolute;z-index:60;top:var(--fx-s5);left:50%;transform:translateX(-50%);padding:var(--fx-s2) var(--fx-s4);max-width:90%;background:#141c31;border:1px solid var(--fx-line-2);border-radius:var(--fx-r);box-shadow:var(--fx-shadow)}
.fx-spin{display:inline-block;width:1.2em;height:1.2em;border-radius:50%;border:2px solid rgba(255,255,255,.18);border-top-color:var(--fx-accent);animation:fx-spin .8s linear infinite}
.fx-in{animation:fx-in .18s var(--fx-ease)}
@keyframes fx-spin{to{transform:rotate(1turn)}}@keyframes fx-in{from{opacity:0;transform:translateY(6px)}}
@media (prefers-reduced-motion:reduce){.fx-in{animation:none}.fx-root *{transition-duration:.01ms!important}}
.fx-btn,.fx-tab,.fx-side-item,.fx-card,.fx-seg>button{touch-action:manipulation}
@media (pointer:coarse){.fx-btn,.fx-tab,.fx-side-item,.fx-seg>button{min-height:44px}.fx-btn.is-icon{min-width:44px}.fx-input,.fx-select,.fx-textarea{font-size:max(16px,var(--fx-t3))}}
`;
export function injectTheme(doc = globalThis.document) {
  if (!doc || doc.getElementById('fx-theme')) return;
  const s = doc.createElement('style'); s.id = 'fx-theme'; s.textContent = THEME_CSS; doc.head.appendChild(s);
}
