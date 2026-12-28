// Layout for the menu and buy menu on top of the shared theme. Prefixes: fxm- (menu), fxb- (buy menu).
import { injectTheme } from '../ui/theme.css.js';

const CSS = `
.fxm{position:absolute;inset:0;z-index:20;user-select:none}
.fxm.is-off{pointer-events:none!important}
.fxm a{color:inherit}
.fxm-main{position:absolute;inset:0;display:grid;grid-template-rows:auto minmax(0,1fr) auto;
  background:linear-gradient(90deg,rgba(8,10,13,.94) 0,rgba(8,10,13,.72) 55%,rgba(8,10,13,.45) 100%)}
.fxm-wrap{width:100%;max-width:calc(1480px*var(--fx-ui));margin:0 auto;padding:0 max(var(--fx-s5),env(safe-area-inset-right,0px)) 0 max(var(--fx-s5),env(safe-area-inset-left,0px));min-width:0;min-height:0}
.fxm-top{border-bottom:1px solid var(--fx-line);background:rgba(10,12,15,.7);padding-top:env(safe-area-inset-top,0px)}
.fxm-top>.fxm-wrap{display:flex;align-items:center;gap:var(--fx-s5);height:calc(56px*var(--fx-ui))}
.fxm-brand{font-weight:700;font-size:var(--fx-t4);white-space:nowrap}.fxm-brand b{color:var(--fx-accent);font-weight:700}
.fxm-top .fx-tabs{flex:1;min-width:0}.fxm-top .fx-tab{font-size:var(--fx-t3);height:calc(56px*var(--fx-ui))}
.fxm-chipbtn{display:flex;align-items:center;gap:var(--fx-s2);white-space:nowrap;min-width:0}
.fxm-chipbtn>span.fxm-who{max-width:calc(150px*var(--fx-ui));overflow:hidden;text-overflow:ellipsis}
.fxm-body{display:grid;grid-template-columns:calc(280px*var(--fx-ui)) minmax(0,1fr);gap:var(--fx-s4);padding-top:var(--fx-s4);padding-bottom:var(--fx-s4);height:100%}
.fxm-side,.fxm-content{min-height:0;display:flex;flex-direction:column;gap:var(--fx-s3);overflow:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;scrollbar-width:thin;scrollbar-color:var(--fx-line-2) transparent}
.fxm-side>*,.fxm-content>*{flex:none}
.fxm-content>.fxm-fill{flex:1 0 auto}
.fxm-avatar{display:grid;place-items:center;flex:none;width:calc(44px*var(--fx-ui));height:calc(44px*var(--fx-ui));border-radius:var(--fx-r);background:rgba(227,179,65,.18);color:var(--fx-accent);font-weight:700;font-size:var(--fx-t4)}
.fxm-name{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fxm-news{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:var(--fx-s3)}
.fxm-news li{display:flex;flex-direction:column;gap:2px}
.fxm-modes{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:var(--fx-s3)}
.fxm-mode{display:flex;flex-direction:column;gap:var(--fx-s3)}
.fxm-mode>.fxm-end{margin-top:auto;display:flex;flex-direction:column;gap:var(--fx-s2)}
.fxm-mode h3{display:flex;align-items:center;gap:var(--fx-s2)}
.fxm-mode h3 .fx-ico{color:var(--fx-accent)}
.fxm-play{display:flex;flex-direction:column;gap:var(--fx-s3);width:100%;max-width:calc(820px*var(--fx-ui));margin:0 auto}
.fxm-hero,.fxm-online{display:flex;flex-direction:column;gap:var(--fx-s3)}
.fxm-hero-head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:var(--fx-s3)}
.fxm-hero-head h2,.fxm-online h3{display:flex;align-items:center;gap:var(--fx-s2);margin:0}
.fxm-hero-head .fx-ico,.fxm-online .fx-ico{color:var(--fx-accent)}
.fxm-hero-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,calc(240px*var(--fx-ui)));gap:var(--fx-s4);align-items:center}
.fxm-online-row{display:flex;flex-wrap:wrap;align-items:center;gap:var(--fx-s3)}
.fxm-join{display:flex;flex:1 1 calc(260px*var(--fx-ui));gap:var(--fx-s2);min-width:0}
.fxm-join .fx-input{flex:1;min-width:0}
.fxm-more{border:1px solid var(--fx-line);border-radius:var(--fx-r);background:rgba(12,15,19,.55)}
.fxm-more>summary{padding:var(--fx-s2) var(--fx-s4);font-size:var(--fx-t2);color:var(--fx-dim);cursor:pointer;list-style:none;display:flex;align-items:center;justify-content:space-between}
.fxm-more>summary::-webkit-details-marker{display:none}
.fxm-more>summary::after{content:'▾';font-size:var(--fx-t1);transition:transform .14s ease}
.fxm-more[open]>summary::after{transform:rotate(180deg)}
.fxm-more>summary:hover,.fxm-more>summary:focus-visible{color:var(--fx-text);outline:2px solid var(--fx-accent);outline-offset:-2px}
.fxm-more-body{padding:0 var(--fx-s4) var(--fx-s3);display:flex;flex-direction:column;gap:var(--fx-s3)}
.fxm-levels{display:grid;grid-template-columns:1fr 1fr;gap:var(--fx-s2)}
.fxm-levels .fx-btn.is-on{border-color:var(--fx-accent);background:rgba(227,179,65,.16)}
.fxm-profile{display:flex;flex-wrap:wrap;align-items:center;gap:var(--fx-s2) var(--fx-s4)}
.fxm-profile p{margin:0;flex:1 1 calc(260px*var(--fx-ui));min-width:0}
.fxm-map{display:flex;align-items:center;gap:var(--fx-s3);min-width:0}
.fxm-map svg{flex:none;width:calc(104px*var(--fx-ui));height:calc(72px*var(--fx-ui));background:rgba(0,0,0,.35);border-radius:var(--fx-r)}
.fxm-chips{display:flex;flex-wrap:wrap;gap:var(--fx-s2)}
@media (max-width:760px){.fxm-hero-grid{grid-template-columns:minmax(0,1fr)}}
.fxm-foot{border-top:1px solid var(--fx-line);background:rgba(10,12,15,.82);font-size:var(--fx-t1);color:var(--fx-faint);padding-bottom:env(safe-area-inset-bottom,0px)}
.fxm-foot>.fxm-wrap{display:flex;align-items:center;justify-content:space-between;gap:var(--fx-s4);padding-top:var(--fx-s2);padding-bottom:var(--fx-s2)}
.fxm-foot span{min-width:0}.fxm-foot a{white-space:nowrap;color:var(--fx-dim)}.fxm-foot a:hover{color:var(--fx-accent)}
.fxm-err{color:#f1a89d;font-size:var(--fx-t1);min-height:1.45em}
.fxm-form{display:flex;flex-direction:column;gap:var(--fx-s3);max-width:calc(380px*var(--fx-ui))}
.fxm-form .fx-input{width:100%}
.fxm-stats{display:grid;grid-template-columns:repeat(auto-fill,minmax(calc(130px*var(--fx-ui)),1fr));gap:var(--fx-s3)}
.fxm-stat{background:var(--fx-raise);border-radius:var(--fx-r);padding:var(--fx-s2) var(--fx-s3)}.fxm-stat b{display:block;font-size:var(--fx-t4);font-weight:600}

.fxm-settings{display:grid;grid-template-columns:calc(150px*var(--fx-ui)) minmax(0,1fr);gap:var(--fx-s4);min-height:0;height:100%}
.fxm-settings>.fx-side{overflow:auto;min-height:0;align-content:start}
.fxm-settings>.fx-panel.fx-panel{display:flex;flex-direction:column;min-height:0;padding:0}
.fxm-rows{overflow:auto;min-height:0;flex:1;padding:var(--fx-s2) var(--fx-s4) var(--fx-s4);scrollbar-width:thin;scrollbar-color:var(--fx-line-2) transparent}
.fxm-val{display:inline-block;flex:none;width:calc(52px*var(--fx-ui));text-align:right}
.fxm-settings .fx-seg{flex-wrap:wrap;justify-content:flex-end}
.fxm-keys{display:grid;grid-template-columns:repeat(auto-fill,minmax(calc(280px*var(--fx-ui)),1fr));column-gap:var(--fx-s5)}
.fxm-keys .fx-field{grid-template-columns:minmax(0,1fr) auto}
.fxm-keys button.fx-key{min-width:calc(96px*var(--fx-ui));cursor:pointer}
.fxm-keys button.fx-key.is-clash{border-color:var(--fx-bad);color:#f1a89d}
.fxm-preview{position:sticky;top:calc(-1 * var(--fx-s2));z-index:1;display:flex;gap:var(--fx-s3);align-items:center;flex-wrap:wrap;padding:var(--fx-s2) 0;background:#14181c}
.fxm-preview canvas{border-radius:var(--fx-r);width:calc(300px*var(--fx-ui));height:calc(130px*var(--fx-ui));flex:none}
.fxm-swatches{display:flex;gap:var(--fx-s2);align-items:center;flex-wrap:wrap;justify-content:flex-end}
.fxm-swatches input[type=color]{width:calc(34px*var(--fx-ui));height:calc(26px*var(--fx-ui));padding:0;border:0;background:none;cursor:pointer}
.fxm-code{display:flex;gap:var(--fx-s2);flex-wrap:wrap;padding-top:var(--fx-s3)}.fxm-code .fx-input{flex:1 1 calc(220px*var(--fx-ui));min-width:0;font-family:var(--fx-mono)}

.fxm-arsenal{display:grid;grid-template-columns:minmax(0,1fr) calc(300px*var(--fx-ui));gap:var(--fx-s3);align-items:start}
.fxm-guns{display:grid;grid-template-columns:repeat(auto-fill,minmax(calc(150px*var(--fx-ui)),1fr));gap:var(--fx-s2)}
.fxm-gun{display:block;height:calc(44px*var(--fx-ui));color:var(--fx-text)}
.fxm-gun svg,.fxm-gun img{display:block;width:100%;height:100%;object-fit:contain}
.fxm-statline{display:grid;grid-template-columns:calc(84px*var(--fx-ui)) minmax(0,1fr) calc(64px*var(--fx-ui));gap:var(--fx-s2);align-items:center}
.fxm-statline .fxm-val{width:auto}

.fxm-shade{position:absolute;inset:0;background:rgba(6,8,10,.72);display:flex;align-items:center;justify-content:center;padding:max(var(--fx-s4),env(safe-area-inset-top,0px)) max(var(--fx-s4),env(safe-area-inset-right,0px)) max(var(--fx-s4),env(safe-area-inset-bottom,0px)) max(var(--fx-s4),env(safe-area-inset-left,0px))}
.fxm-pause{width:min(calc(420px*var(--fx-ui)),100%);max-height:100%;overflow:auto;display:flex;flex-direction:column;gap:var(--fx-s3)}
.fxm-big{width:min(calc(980px*var(--fx-ui)),100%);height:min(calc(640px*var(--fx-ui)),100%);display:flex;flex-direction:column;gap:var(--fx-s3)}
.fxm-big>.fxm-settings{flex:1;min-height:0}
.fxm-head{display:flex;align-items:center;justify-content:space-between;gap:var(--fx-s3)}
.fxm-roomcode{font:700 var(--fx-t6)/1.2 var(--fx-mono);letter-spacing:.2em;text-align:center;user-select:text;-webkit-user-select:text}
.fxm-link{font-size:var(--fx-t1);color:var(--fx-faint);word-break:break-all;text-align:center;user-select:text;-webkit-user-select:text}
.fxm-post{width:min(calc(760px*var(--fx-ui)),100%);max-height:100%;overflow:auto;display:flex;flex-direction:column;gap:var(--fx-s3)}
.fxm-score{display:flex;justify-content:center;align-items:baseline;gap:var(--fx-s4);font-size:var(--fx-t6);font-weight:700;line-height:1.1}
.fxm-btns{display:flex;gap:var(--fx-s3);justify-content:flex-end;flex-wrap:wrap}
.fxm-center{text-align:center}
.fxm-banner{position:absolute;left:50%;bottom:22%;transform:translateX(-50%);max-width:80%;padding:var(--fx-s2) var(--fx-s4);background:rgba(15,18,22,.86);border:1px solid var(--fx-line-2);border-radius:var(--fx-r);text-align:center;pointer-events:none}

.fxb{position:absolute;inset:0;z-index:25;display:flex;align-items:center;justify-content:center;padding:max(var(--fx-s3),env(safe-area-inset-top,0px)) max(var(--fx-s3),env(safe-area-inset-right,0px)) max(var(--fx-s3),env(safe-area-inset-bottom,0px)) max(var(--fx-s3),env(safe-area-inset-left,0px));background:rgba(6,8,10,.42)}
.fxb-box.fxb-box{width:min(calc(1180px*var(--fx-ui)),100%);max-height:100%;display:flex;flex-direction:column;padding:0;background:rgba(15,18,22,.95)}
.fxb-money{font-size:var(--fx-t5);font-weight:700;color:var(--fx-accent);line-height:1.2}
.fxb-cols{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:var(--fx-s2);padding:var(--fx-s3);overflow:auto;min-height:0}
.fxb-col{display:flex;flex-direction:column;gap:var(--fx-s2);min-width:0}
.fxb-colhead{display:flex;align-items:center;gap:var(--fx-s2);font-weight:600;padding-bottom:var(--fx-s1);border-bottom:2px solid var(--fx-line)}
.fxb-col.is-on .fxb-colhead{border-color:var(--fx-accent);color:var(--fx-accent)}
.fxb-item{display:flex;flex-direction:column;gap:var(--fx-s1);min-width:0;width:100%;padding:var(--fx-s2)}
.fxb-item>span{display:flex;align-items:center;justify-content:space-between;gap:var(--fx-s1);min-width:0}
.fxb-item .fxb-name{justify-content:flex-start;line-height:1.3;overflow-wrap:anywhere;text-align:left}
.fxb-item.is-poor .fxb-price{color:#f1a89d}.fxb-item.is-no{opacity:.45}
.fxb-item.is-owned{border-color:rgba(134,192,108,.7);background:rgba(134,192,108,.1)}
.fxb-item .fxm-gun{height:calc(34px*var(--fx-ui))}
.fxb-cell{position:relative}
.fxb-item>span.fx-over{justify-content:flex-start}
.fxb-sell{position:absolute;right:var(--fx-s1);bottom:var(--fx-s1);padding:0 var(--fx-s2);border:1px solid var(--fx-line-2);border-radius:var(--fx-r);background:#20262b;font-size:var(--fx-t1);line-height:1.5}
.fxb-sell:hover{border-color:var(--fx-accent);color:var(--fx-accent)}
.fxb-foot{flex-wrap:wrap;font-size:var(--fx-t1);color:var(--fx-dim)}
.fxb-msg{min-width:0;flex:1 1 calc(160px*var(--fx-ui))}

@media (max-width:1150px){.fxm-body{grid-template-columns:calc(220px*var(--fx-ui)) minmax(0,1fr)}.fxm-wrap{padding:0 var(--fx-s4)}.fxm-top>.fxm-wrap{gap:var(--fx-s4)}
  .fxm-arsenal{grid-template-columns:minmax(0,1fr) calc(250px*var(--fx-ui))}.fxm-settings{grid-template-columns:calc(120px*var(--fx-ui)) minmax(0,1fr);gap:var(--fx-s3)}}
@media (max-height:640px){.fxm-body{padding-top:var(--fx-s3);padding-bottom:var(--fx-s3);gap:var(--fx-s3)}.fxm-top>.fxm-wrap,.fxm-top .fx-tab{height:calc(46px*var(--fx-ui))}
  .fxm-content,.fxm-side{gap:var(--fx-s2)}.fxm-mode{gap:var(--fx-s2)}.fxm-content .fx-panel,.fxm-side .fx-panel{padding:var(--fx-s3)}.fxm-content .fx-panel.is-flat{padding:0}
  .fxm-preview canvas{height:calc(84px*var(--fx-ui))}
  .fxb-item .fxm-gun{height:calc(24px*var(--fx-ui))}.fxb-item{gap:0;padding:var(--fx-s1) var(--fx-s2)}.fxm-banner{bottom:18%}}
`;
export function injectStyles() {
  injectTheme();
  if (document.getElementById('fxm-style')) return;
  const s = document.createElement('style'); s.id = 'fxm-style'; s.textContent = CSS; document.head.appendChild(s);
}
