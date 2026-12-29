// Layout of the pages and the buy menu on top of the shared theme. Prefixes: fxm- (pages), fxb- (buy menu).
// Lengths written as [n] are n pixels at interface scale 1. Sizes follow the box the game is in (container units), not the window.
import { injectTheme } from '../ui/theme.css.js';

// keeps clear of a phone's notch and home bar; the background still reaches the edge
const NOTCH = 'box-sizing:border-box;border:0 solid transparent;border-width:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px);';
const CSS = `
.fxm{position:absolute;inset:0;z-index:20;user-select:none;container-type:size}
.fxm.is-off{pointer-events:none!important}.fxm a{color:inherit;text-decoration:none}
.fxm-pages{position:absolute;inset:0}.fxm-page{position:absolute;inset:0;${NOTCH}overflow:hidden;background:radial-gradient(120% 90% at 50% 45%,rgba(7,10,18,.72),rgba(7,10,18,.93))}
.fxm.is-scene .fxm-page{background:none}
.fxm-back{position:absolute;inset:0;overflow:hidden;background:linear-gradient(115deg,#070a12 20%,#101a33 78%,#0c1428);display:none}.fxm.is-scene .fxm-back{display:block}
.fxm-stage{position:absolute;inset:-3% -22% 3% 20%;transition:transform .5s var(--fx-ease)}
.fxm-stage canvas{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:0;transition:opacity .4s}.fxm-stage canvas.is-on{opacity:1}
.fxm-dusk{position:absolute;inset:0;background:linear-gradient(90deg,#070a12 0,rgba(7,10,18,.96) 24%,rgba(7,10,18,.42) 52%,rgba(7,10,18,0) 74%),linear-gradient(0deg,rgba(7,10,18,.92) 0,rgba(7,10,18,0) 24%);transition:background-color .25s}
.fxm[data-page=loadout] .fxm-dusk,.fxm[data-page=profile] .fxm-dusk,.fxm[data-page=settings] .fxm-dusk,.fxm[data-page=about] .fxm-dusk,.fxm[data-page=ask] .fxm-dusk{background-color:rgba(7,10,18,.93)}
@container (max-width:1250px){.fxm-stage canvas{transform:scale(.84);transform-origin:76% 62%}}
.fxm.is-leaving{pointer-events:none}.fxm.is-leaving .fxm-pages,.fxm.is-leaving .fxm-back{opacity:0;transition:opacity .2s linear}
.is-new .fxm-head,.is-new .fxm-body,.is-new .fxm-icons,.is-new .fxm-foot{animation:fxm-in .22s both}
.is-new .fxm-lead>*,.is-new .fxm-mid>*{animation:fxm-rise .34s var(--fx-ease) both}
.is-new .fxm-lead>:nth-child(2),.is-new .fxm-mid>:nth-child(2){animation-delay:.03s}.is-new .fxm-lead>:nth-child(3),.is-new .fxm-mid>:nth-child(3){animation-delay:.06s}.is-new .fxm-lead>:nth-child(4),.is-new .fxm-mid>:nth-child(4){animation-delay:.09s}.is-new .fxm-lead>:nth-child(n+5),.is-new .fxm-mid>:nth-child(n+5){animation-delay:.12s}
@keyframes fxm-in{from{opacity:0}}@keyframes fxm-rise{from{opacity:0;transform:translateX([-16])}}

.fxm-ib{display:inline-flex;align-items:center;justify-content:center;gap:[8];flex:none;width:[42];height:[42];padding:0;background:none;border:0;border-radius:var(--fx-r);font-size:[17];transition:background var(--fx-fast),color var(--fx-fast)}
.fxm-ib.is-wide{width:auto;padding:0 [12];font-size:[15];letter-spacing:.08em}
.fx-root .fxm-ib{color:var(--fx-dim)}.fx-root .fxm-ib:hover{color:var(--fx-text);background:var(--fx-raise)}
.fxm-go{display:flex;align-items:center;gap:[16];width:100%;min-height:[66];padding:0 [16] 0 [22];border:0;background:var(--fx-accent);clip-path:var(--fx-nick);--fx-cut:[16];text-align:left;transition:background var(--fx-fast)}
.fx-root .fxm-go{color:var(--fx-accent-ink);font-size:[26]}.fxm-go b{font-weight:900;letter-spacing:.04em;-webkit-text-stroke:.015em currentColor;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fxm-go:hover{background:#62b0ff}.fxm-go:active{background:#2c86e6}.fxm-go[disabled]{background:#26406a;pointer-events:none}.fxm .fxm-go:focus-visible{outline:2px solid var(--fx-text);outline-offset:-5px}
.fxm-tri{display:grid;place-items:center;flex:none;margin-left:auto;width:[30];height:[30];padding:0;border:0;border-radius:var(--fx-r);background:none;font-size:[13]}
.fxm-line{display:flex;align-items:center;gap:[14];width:100%;min-height:[50];padding:0 [16] 0 [20];border:0;border-left:2px solid var(--fx-line-2);background:none;text-align:left;font-size:[18];transition:background var(--fx-fast),border-color var(--fx-fast)}
.fxm-line.is-slim{min-height:[42];font-size:[15]}
.fxm-line>.fx-ico{font-size:[17];color:var(--fx-dim)}.fxm-line b{font-weight:700;letter-spacing:.03em}.fxm-line .fxm-tri{background:var(--fx-raise);color:var(--fx-dim)}
.fxm-line:hover,.fxm-line:focus-within{border-color:var(--fx-accent);background:linear-gradient(90deg,rgba(61,155,255,.16),rgba(61,155,255,0))}.fxm-line:hover .fxm-tri{color:var(--fx-text)}
.fxm-line input{flex:1;min-width:0;height:[36];padding:0;border:0;background:none;font-weight:700;letter-spacing:.03em;user-select:text;-webkit-user-select:text}.fxm-line input:focus-visible{outline:none}.fxm-line input::placeholder{color:var(--fx-text);opacity:1}.fxm-line input:focus::placeholder{color:var(--fx-faint)}

.fxm-home,.fxm-load,.fxm-lobby{display:grid;grid-template-rows:auto minmax(0,1fr) auto;padding:[24] clamp([20],5cqw,[92]) [18]}
.fxm-icons [data-id=loadout] svg{transform:scale(1.4)}.fxm-icons{display:flex;gap:[6];justify-self:end;margin-right:[-10]}
.fxm-lead{align-self:center;display:flex;flex-direction:column;width:min([440],100%);min-width:0}
.fxm-brand{margin:0;font-weight:900;font-size:clamp([56],17cqh,[132]);line-height:1;letter-spacing:.02em;white-space:nowrap;color:var(--fx-text);-webkit-text-stroke:.022em currentColor;text-shadow:.028em .028em 0 #3d9bff,.056em .056em 0 #ff5a4a}
.fxm[data-lang=en] .fxm-brand{font-size:clamp([48],14cqh,[104]);letter-spacing:-.02em}
.fxm-under{display:flex;align-items:center;gap:[14];margin:[14] 0 [26];font-weight:700;font-size:[13];letter-spacing:.42em;color:var(--fx-dim)}.fxm-under::after{content:"";height:3px;width:[64];background:var(--fx-accent)}
.fxm-setup{display:flex;align-items:center;gap:[8] [18];flex-wrap:wrap;min-height:[60];margin-bottom:[10]}
.fxm-vs{display:inline-flex;padding:0;border:1px solid var(--fx-line-2);border-radius:var(--fx-r);background:rgba(7,10,18,.5);overflow:hidden}
.fxm-vs>span{display:flex;align-items:center;gap:[7];height:[34];padding:0 [12];font-weight:700;color:var(--fx-faint);transition:background var(--fx-fast),color var(--fx-fast)}.fxm-vs>span.is-on{background:rgba(61,155,255,.24);color:var(--fx-text)}.fxm-vs:hover>span{color:var(--fx-text)}
.fxm-level{display:inline-flex;align-items:center;gap:[9];min-height:[36];color:var(--fx-dim);cursor:pointer}.fxm-level>.fx-ico{font-size:[16]}.fxm-level:hover{color:var(--fx-text)}
.fxm-pips{position:relative;display:flex;align-items:flex-end;gap:[4];height:[20]}.fxm-pips i{width:[9];height:40%;background:rgba(190,208,255,.24)}.fxm-pips i:nth-child(2){height:60%}.fxm-pips i:nth-child(3){height:80%}.fxm-pips i:nth-child(4){height:100%}.fxm-pips i.is-on{background:var(--fx-accent)}
.fxm-pips input{appearance:none;-webkit-appearance:none;position:absolute;left:0;top:[-8];width:100%;height:calc(100% + [16]);margin:0;opacity:0;cursor:pointer}.fxm-pips input::-webkit-slider-thumb{-webkit-appearance:none;width:[12];height:[34]}.fxm-pips input::-moz-range-thumb{width:[12];height:[34];border:0}
.fxm-level:has(:focus-visible){outline:2px solid var(--fx-accent);outline-offset:4px}
.fxm-mapbtn{display:inline-flex;align-items:center;gap:[7];height:[36];padding:0 [4];border:0;background:none}.fx-root .fxm-mapbtn{color:var(--fx-dim)}.fx-root .fxm-mapbtn:hover{color:var(--fx-text)}
.fxm-err{color:#ffb0a4;font-size:var(--fx-t1);line-height:1.45;min-height:1.45em}.fxm-lead>.fxm-err{padding:[6] 0 0 [22]}
.fxm-foot{display:flex;align-items:center;justify-content:space-between;gap:[16];padding-top:[14];border-top:1px solid var(--fx-line)}.fxm-foot .fxm-ib:last-child{margin-right:[-10]}
.fxm-me{display:flex;align-items:center;gap:[12];min-width:0;padding:[4] [10] [4] [4];border:0;background:none;text-align:left}.fxm-me:hover{background:var(--fx-raise)}
.fxm-id{display:flex;flex-direction:column;gap:[6];min-width:[110]}.fxm-name{font-weight:700;max-width:[220];overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fxm-avatar{display:grid;place-items:center;flex:none;width:[42];height:[42];--fx-cut:[9];clip-path:var(--fx-nick);background:#1b2a4d;color:var(--fx-text);font-weight:800;font-size:[19]}
.fxm-lv{font-size:[13];color:var(--fx-gold)}.fxm-lv.is-next{color:var(--fx-faint)}

.fxm-load{grid-template-rows:minmax(0,1fr)}.fxm-loadicon{font-size:[38];color:var(--fx-accent)}.fxm-load .fx-btn{align-self:flex-start;margin:[16] 0 0 [-16]}
.fxm-big{margin:0;font-size:[30];font-weight:900;line-height:1.25;letter-spacing:.02em}
.fxm-run{position:relative;height:3px;margin-top:[18];background:rgba(190,208,255,.16);overflow:hidden}.fxm-run i{position:absolute;inset:0 65% 0 0;background:var(--fx-accent);animation:fxm-run 1.1s infinite var(--fx-ease)}@keyframes fxm-run{from{transform:translateX(-100%)}to{transform:translateX(290%)}}

.fxm-head{display:flex;align-items:center;gap:[8];min-height:[42]}.fxm-head h2{display:flex;align-items:center;gap:[10];margin:0;font-size:[20];font-weight:800}.fxm-head h2 .fx-ico{color:var(--fx-accent)}.fxm-head>.fxm-ib:first-child{margin-left:[-10]}
.fxm-sub{display:grid;grid-template-rows:auto minmax(0,1fr);gap:[16];padding:[20] max([20],calc((100% - [1080])/2)) 0}
.fxm-body{min-height:0;overflow:auto;padding-bottom:[24];scrollbar-width:thin;scrollbar-color:var(--fx-line-2) transparent}
.fxm-nav{display:flex;flex-direction:column;gap:[4]}.fxm-navbtn{display:grid;place-items:center;flex:none;width:[52];height:[46];padding:0;border:0;border-left:2px solid transparent;background:none;font-size:[19];transition:background var(--fx-fast)}
.fx-root .fxm-navbtn{color:var(--fx-faint)}.fx-root .fxm-navbtn:hover{color:var(--fx-text);background:var(--fx-raise)}.fx-root .fxm-navbtn.is-on{color:var(--fx-text);border-color:var(--fx-accent);background:linear-gradient(90deg,rgba(61,155,255,.24),rgba(61,155,255,0))}
.fxm-is-gold,.fxm-gold{color:var(--fx-gold)}.fxm-pair{display:flex;align-items:baseline;gap:[10];min-width:0}.fxm-pair>:first-child{min-width:0}.fxm-pair>.fxm-gold{margin-left:auto}

.is-settings .fxm-body{overflow:hidden;padding:0}
.fxm-settings{display:grid;grid-template-columns:[52] minmax(0,1fr);gap:[28];height:100%;min-height:0}.fxm-settings>.fxm-nav{overflow:auto;scrollbar-width:none}
.fxm-rows{min-height:0;overflow:auto;padding:0 [14] [28] 0;scrollbar-width:thin;scrollbar-color:var(--fx-line-2) transparent}.fxm-rows>h3{margin:0 0 [6];font-size:[24];font-weight:900}
.fxm-val{display:inline-block;flex:none;width:[52];text-align:right}.fxm-settings .fx-seg{flex-wrap:wrap;justify-content:flex-end}.fxm-settings .fx-field{min-height:[50]}
.fxm-keys{display:grid;grid-template-columns:repeat(auto-fill,minmax([280],1fr));column-gap:[28]}.fxm-keys .fx-field{grid-template-columns:minmax(0,1fr) auto}.fxm-keys button.fx-key{min-width:[96];min-height:[30];cursor:pointer}.fxm-keys button.fx-key.is-clash{border-color:var(--fx-bad);color:#ffb0a4}
.fxm-preview{position:sticky;top:0;z-index:1;display:flex;gap:[10];padding:0 0 [10];background:#0a0f1c}.fxm-preview canvas{flex:1 1 0;min-width:0;height:[120]}
.fxm-swatches{display:flex;gap:[8];align-items:center;flex-wrap:wrap;justify-content:flex-end}.fxm-swatches input[type=color]{width:[34];height:[26];padding:0;border:0;background:none;cursor:pointer}
.fxm-code{display:flex;gap:[8];flex-wrap:wrap;padding-top:[12]}.fxm-code .fx-input{flex:1 1 [220];min-width:0;font-family:var(--fx-mono)}

.fxm-gun{display:block;height:[44];color:var(--fx-text)}.fxm-gun svg,.fxm-gun img{display:block;width:100%;height:100%;object-fit:contain}
.fxm-arsenal{display:grid;grid-template-columns:[52] minmax(0,1.05fr) minmax(0,1fr);gap:[28];align-items:start}
.fxm-show{display:flex;flex-direction:column;gap:[14];min-width:0}.fxm-show>.fxm-gun{height:clamp([110],26cqh,[230]);padding:[14];background:radial-gradient(60% 70% at 50% 55%,rgba(61,155,255,.24),rgba(61,155,255,0))}.fxm-show p{margin:0}
.fxm-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax([140],1fr));gap:[8]}
.fxm-card{display:flex;flex-direction:column;gap:[8];min-width:0;padding:[12] [12] [10];border:1px solid var(--fx-line);border-radius:var(--fx-r);background:rgba(13,19,34,.8);text-align:left;transition:background var(--fx-fast)}.fxm-card:hover{background:#17223d}.fxm-card.is-on{border-color:var(--fx-accent);background:rgba(61,155,255,.16)}
.fxm-bars{display:grid;gap:[9]}.fxm-bar{display:grid;grid-template-columns:auto [64] minmax(0,1fr) [36];gap:[9];align-items:center;color:var(--fx-dim)}.fxm-bar b{text-align:right;color:var(--fx-text)}
.fxm-wait{display:inline-flex;align-items:center;gap:[8];color:var(--fx-dim);font-size:var(--fx-t2)}

.is-profile .fxm-body{display:grid;align-content:start}.fxm-profile{display:flex;flex-direction:column;gap:[24]}.fxm-whoami{display:flex;align-items:center;gap:[18]}.fxm-whoami .fxm-avatar{width:[68];height:[68];font-size:[30];--fx-cut:[14]}.fxm-whoami h2{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fxm-xp{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:[12]}.fxm-xp .fx-bar{height:5px}
.fxm-stats{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:[8]}.fxm-stat{display:flex;flex-direction:column;gap:[2];padding:[14];background:rgba(13,19,34,.8);border:1px solid var(--fx-line)}.fxm-stat .fx-ico{color:var(--fx-accent);font-size:[17];margin-bottom:[6]}.fxm-stat b{font-size:[22];font-weight:800;white-space:nowrap}
.fxm-history{display:grid;grid-template-columns:repeat(10,minmax(0,1fr));gap:[6];margin:0;padding:0;list-style:none}.fxm-history li{display:flex;flex-direction:column;align-items:center;gap:[3];padding:[10] 0;border-top:3px solid var(--fx-faint);background:rgba(13,19,34,.8)}.fxm-history li .fx-ico{color:var(--fx-faint)}.fxm-history .is-won{border-color:var(--fx-good)}.fxm-history .is-lost{border-color:var(--fx-bad)}
.fxm-form{display:flex;flex-direction:column;gap:[14];width:min([380],100%);margin:clamp(0px,8cqh,[90]) auto 0}.fxm-form>.fx-seg{align-self:center}.fxm-form .fx-seg>button{min-height:[34];padding:0 [22];font-weight:700}
.fxm-infield{display:flex;align-items:center;gap:[12];height:[50];padding:0 [14];border:1px solid var(--fx-line-2);background:rgba(7,10,18,.6);color:var(--fx-dim)}.fxm-infield:focus-within{border-color:var(--fx-accent)}.fx-root .fxm-infield input{flex:1;min-width:0;height:100%;border:0;background:none;color:var(--fx-text);user-select:text;-webkit-user-select:text}.fxm .fxm-infield input:focus-visible{outline:none}.fxm-infield input::placeholder{color:var(--fx-faint)}
.fxm-form .fxm-go{min-height:[56]}.fx-root .fxm-form .fxm-go{font-size:[20]}
.fxm-about{width:min([560],100%);margin:clamp(0px,7cqh,[80]) auto 0}.fxm-about p{margin:0 0 [24];color:var(--fx-dim);line-height:1.8}

.fxm-lobby{grid-template-rows:auto minmax(0,1fr);padding-top:[20]}.fxm-lobby .fxm-lead{width:min([480],100%);gap:[14]}
.fxm-code5{align-self:flex-start;padding:0;border:0;background:none;font:800 clamp([44],13cqh,[92])/1 var(--fx-mono);letter-spacing:.14em;text-shadow:.03em .03em 0 #3d9bff}.fx-root .fxm-code5{color:var(--fx-text)}.fxm-code5:hover{opacity:.85}
.fxm-benches{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);gap:[12];align-items:center;margin:[6] 0}.fxm-bench{display:grid;gap:[6];min-width:0}.fxm-versus{font-size:[24];color:var(--fx-faint)}
.fxm-seat{display:flex;align-items:center;gap:[10];min-width:0;min-height:[48];padding:0 [12];border:0;border-left:3px solid var(--fx-a);border-radius:0;background:rgba(13,19,34,.86);text-align:left}.fxm-seat.is-b{border-color:var(--fx-b)}.fxm-seat b{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:700}
.fxm-seat>.fx-ico:first-child{color:var(--fx-a)}.fxm-seat.is-b>.fx-ico:first-child{color:var(--fx-b)}.fxm-seat>.fx-ico:last-child:not(:first-child){color:var(--fx-gold)}.fxm-seat.is-me{background:rgba(61,155,255,.2)}.fxm-seat.is-me.is-b{background:rgba(255,176,58,.18)}.fxm-seat.is-free{opacity:.62;border-style:dashed}.fxm-seat.is-lost{opacity:.6}button.fxm-seat:hover{background:#1a2747;opacity:1}
.fxm-lobby .fxm-setup{margin:0}

.fxm-pause,.fxm-ask,.fxm-result{display:grid;place-items:center;padding:[20];overflow:auto}.fxm-mid{display:flex;flex-direction:column;align-items:center;gap:[18];width:min([360],100%)}.fxm-mid.is-wide{width:min([720],100%);gap:[16]}
.fxm-mid .fxm-setup{justify-content:center;margin:0;gap:[6]}.fxm-mid p{margin:0;color:var(--fx-dim)}.fxm-ask .fxm-mid{width:min([460],100%);text-align:center}
.fxm-score{display:flex;align-items:baseline;gap:[18];font-size:[72];font-weight:900;line-height:1}.fxm-score i{font-style:normal;color:var(--fx-faint);font-size:.6em}.fxm-score .is-a{color:var(--fx-a)}.fxm-score .is-b{color:var(--fx-b)}
.fxm-verdict{margin:0;font-size:clamp([44],12cqh,[96]);font-weight:900;line-height:1;letter-spacing:.06em;-webkit-text-stroke:.02em currentColor;text-shadow:.03em .03em 0 #ff5a4a}.is-won .fxm-verdict{text-shadow:.03em .03em 0 #3d9bff,.06em .06em 0 #ff5a4a}.is-lost .fxm-verdict{color:var(--fx-dim)}.fxm-result .fxm-score{font-size:[44]}
.fxm-rounds{display:flex;flex-wrap:wrap;justify-content:center;gap:[4]}.fxm-rounds i{display:grid;place-items:center;width:[28];height:[28];background:rgba(190,208,255,.1);color:var(--fx-faint);font-size:[13]}.fxm-rounds i.is-won{background:rgba(61,155,255,.3);color:#d3e8ff}.fxm-rounds i.is-lost{background:rgba(255,100,80,.22);color:#ffb0a4}
.fxm-table{width:100%;border-collapse:collapse}.fxm-table th{padding:0 [10] [6];color:var(--fx-faint);font-size:[15]}.fxm-table td{padding:[9] [10];text-align:center;font-size:[16]}.fxm-table tr>td:first-child{width:46%;text-align:left}.fxm-table tr.is-a td,.fxm-table tr.is-b td{background:rgba(13,19,34,.86);border-bottom:2px solid transparent;background-clip:padding-box}.fxm-table tr.is-a>td:first-child{box-shadow:inset 3px 0 0 var(--fx-a)}.fxm-table tr.is-b>td:first-child{box-shadow:inset 3px 0 0 var(--fx-b)}.fxm-table tr.is-me td{background-color:rgba(61,155,255,.2)}.fxm-table .is-gap td{padding:[3]}
.fxm-pname{display:flex;align-items:center;gap:[10];min-width:0;padding-left:[4]}.fxm-pname b{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.fxm-pname>.fx-ico{color:var(--fx-dim)}.fxm-star{color:var(--fx-gold)}
.fxm-gain{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:[20];align-items:center;width:100%}.fxm-gain>span{display:inline-flex;align-items:center;gap:[6];font-weight:700}
.fxm-ends{display:flex;align-items:center;justify-content:center;gap:[12];width:100%}.fxm-ends .fxm-go{width:min([320],100%);flex:0 1 auto;min-height:[58]}.fx-root .fxm-ends .fxm-go{font-size:[21]}.fxm-ends .fxm-ib{width:[58];height:[58];font-size:[22];background:var(--fx-raise)}.fxm-ends .fx-btn{min-width:[120]}
.fxm-notes{position:absolute;inset:0;pointer-events:none}.fxm-note{position:absolute;left:50%;bottom:23%;transform:translateX(-50%);display:flex;align-items:center;gap:[10];max-width:80%;padding:[9] [18];background:rgba(7,10,18,.86);--fx-cut:[8];clip-path:var(--fx-nick);font-weight:700;letter-spacing:.03em}.fxm-note.is-top{bottom:auto;top:[22]}.fxm-note>.fx-ico{color:var(--fx-accent)}

.fxb{position:absolute;inset:0;${NOTCH}z-index:25;display:grid;place-items:center;padding:[14];container-type:size;user-select:none}
.fxb-box{display:flex;flex-direction:column;width:min([1120],100%);max-height:100%;background:rgba(7,10,18,.93);--fx-cut:[20];clip-path:var(--fx-nick)}
.fxb-top{display:flex;align-items:center;gap:[20];flex:none;padding:[10] [12] [8] [20]}.fxb-money{font-size:[28];font-weight:900;color:var(--fx-gold);line-height:1.2}.fxb-clock{display:inline-flex;align-items:center;gap:[8];color:var(--fx-dim)}.fxb-clock .fx-bar{width:[120]}.fxb-clock .fx-bar i{transition:transform 1s linear}
.fxb-cols{flex:1 1 auto;display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:[6];min-height:0;padding:0 [14];overflow:auto;scrollbar-width:thin;scrollbar-color:var(--fx-line-2) transparent}
.fxb-col{display:flex;flex-direction:column;gap:[5];min-width:0}.fxb-col h3{position:sticky;top:0;z-index:1;display:flex;align-items:center;gap:[7];margin:0;padding:[7] [2];background:#090d17;border-bottom:2px solid var(--fx-line);font-size:[12];font-weight:600;color:var(--fx-dim);white-space:nowrap;overflow:hidden}.fxb-col.is-on h3{border-color:var(--fx-accent);color:var(--fx-text)}.fxb-col h3 .fx-key{min-width:[20];min-height:[20];padding:0}.fxb-col h3>span:last-child{overflow:hidden;text-overflow:ellipsis}
.fxb-cell{display:flex;gap:2px}.fxb-item{position:relative;flex:1;display:flex;flex-direction:column;gap:[4];width:100%;min-width:0;padding:[8] [9] [7];border:1px solid transparent;border-radius:var(--fx-r);background:rgba(160,190,255,.08);text-align:left;transition:background var(--fx-fast)}.fxb-item:hover{background:rgba(61,155,255,.26)}
.fxb-item .fxm-gun{height:clamp([22],5.4cqh,[42])}.fxb-line{display:flex;align-items:center;gap:[5];min-width:0;font-size:[12]}.fxb-line .fx-key{min-width:[18];min-height:[18];padding:0;border-color:var(--fx-accent);color:var(--fx-accent)}.fxb-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--fx-dim)}.fxb-price{font-weight:700}
.fxb-item.is-poor .fxb-price{color:#ff8a7a}.fxb-item.is-poor .fxm-gun,.fxb-item.is-no .fxm-gun{opacity:.42}.fxb-item.is-no{background:rgba(160,190,255,.04)}.fxb-item.is-owned{border-color:rgba(123,208,138,.75);background:rgba(123,208,138,.12)}
.fxb-mark{position:absolute;left:[6];top:[5];color:var(--fx-good);font-weight:800;font-size:[13]}.fxb-sell{display:grid;place-items:center;flex:none;width:[26];padding:0;border:1px solid rgba(123,208,138,.45);border-radius:var(--fx-r);background:none;font-size:[13]}.fx-root .fxb-sell{color:var(--fx-dim)}.fx-root .fxb-sell:hover{border-color:var(--fx-bad);background:var(--fx-bad);color:#fff}
.fxb-foot{display:flex;align-items:center;gap:[14];flex:none;min-height:[54];padding:[8] [24] [8] [14]}.fxb-msg{flex:1;min-width:0;padding-left:[6]}.fxb-msg.fxm-bars{grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:[16]}.fxb-msg .fxm-bar{grid-template-columns:auto minmax(0,1fr) auto;gap:[7]}.fxb-msg .fxm-bar .fx-over{display:none}
.fxb-mate{display:flex;align-items:center;gap:[9];height:[38];max-width:[320];padding:0 [12];border:1px solid var(--fx-line-2);border-radius:var(--fx-r);background:none}.fxb-mate b{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.fxb-mate .fxm-gun{width:[56];height:[20]}.fxb-mate[disabled]{border-color:transparent;padding-left:[6]}.fxb-mate:not([disabled]):hover,.fxb-mate.is-on{border-color:var(--fx-gold);color:var(--fx-gold)}.fxb-box.is-gift{box-shadow:inset 0 2px 0 var(--fx-gold)}.fxb-box.is-gift .fxb-col h3 .fx-ico{color:var(--fx-gold)}

@container (max-height:640px){.fxm-under{margin:[8] 0 [14]}.fxm-home,.fxm-lobby{padding-top:[12];padding-bottom:[10]}.fxm-go{min-height:[56]}.fxm-line{min-height:[44]}.fxm-setup{min-height:[46];margin-bottom:[6]}.fxm-foot{padding-top:[8]}.fxm-lobby .fxm-lead{gap:[8]}.fxm-seat{min-height:[40]}.fxm-lobby .fxm-setup{min-height:[38]}.fxm-sub{padding-top:[12];gap:[10]}.fxm-mid.is-wide{gap:[10]}.fxm-table td{padding:[6] [10]}.fxm-navbtn{height:[40]}.fxm-ends .fxm-go,.fxm-ends .fxm-ib{min-height:[48];height:[48]}.fxm-form .fxm-go{min-height:[50]}.fxm-preview canvas{height:[80]}.fxb-item{padding:[5] [7]}}
@container (max-width:1000px){.fxm-history{grid-template-columns:repeat(5,minmax(0,1fr))}.fxm-arsenal{grid-template-columns:[52] minmax(0,1fr);gap:[18]}.fxm-cards{grid-column:2}.fxm-settings{gap:[16]}.fxb-col h3>span:last-child{display:none}.fxm-stats{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media (prefers-reduced-motion:reduce){.is-new *{animation:none!important}.fxm-stage,.fxm-stage canvas{transition:none}}
`;
// an attribute selector such as [data-page=home] never starts with a digit
const scaled = CSS.replace(/\[(-?\d+)\]/g, (_, n) => `calc(${n}px*var(--fx-ui))`);
export function injectStyles() {
  injectTheme();
  if (document.getElementById('fxm-style')) return;
  const s = document.createElement('style'); s.id = 'fxm-style'; s.textContent = scaled; document.head.appendChild(s);
}
