// HUD styles. Everything inside .h-z is authored for 1280x720 and scaled with `zoom`. Owner: ui.
// The same family as the menus: near-black blue, cream text, gold for money, blue and amber for the two teams.
export const HUD_CSS = `
.hud{position:absolute;inset:0;overflow:hidden;pointer-events:none!important;color:var(--fx-text);font:500 14px/1.3 var(--fx-font);font-variant-numeric:tabular-nums;contain:strict}
.hud *{box-sizing:border-box;pointer-events:none}.hud svg{display:block;width:100%;height:100%}
.hud .h-full{position:absolute;inset:0;opacity:0;visibility:hidden}
.h-z{position:absolute;top:0;bottom:0;left:0;right:0;margin:0 auto;text-shadow:0 0 1px rgba(0,0,0,.7),0 1px 3px rgba(0,0,0,.75)}
.hud .h-off{display:none!important}
.h-ico{display:inline-block;flex:none;width:18px;height:18px;filter:drop-shadow(0 0 1px rgba(0,0,0,.75)) drop-shadow(0 1px 2px rgba(0,0,0,.45))}
.h-gun{display:inline-flex;align-items:center;justify-content:flex-end;flex:none;height:20px;filter:drop-shadow(0 0 1px rgba(0,0,0,.75)) drop-shadow(0 1px 2px rgba(0,0,0,.45))}
.h-gun svg,.h-gun img,.h-gun canvas{height:100%;width:auto;max-width:86px;object-fit:contain}
.h-dim{color:var(--fx-dim)}
.h-gun img,.h-gun canvas{filter:brightness(1.75)}
/* under layer */
.h-vig{background:radial-gradient(ellipse at center,transparent 52%,rgba(150,18,8,.62) 112%)}
.h-low{background:radial-gradient(ellipse at center,transparent 60%,rgba(120,14,8,.5) 118%)}
.h-tint{background:#8d9296}
.h-white{background:#fff}.h-white.is-dark{background:#101214}
.h-after{width:100%;height:100%;mix-blend-mode:multiply;filter:blur(3px) contrast(.8) saturate(.4)}
.h-arcs{position:absolute;left:50%;top:50%;width:0;height:0}
.h-arcs>i{position:absolute;left:-150px;top:-150px;width:300px;height:300px;opacity:0}
.h-cross{position:absolute;left:0;top:0;will-change:transform}
.h-hit{position:absolute;left:50%;top:50%;width:0;height:0;opacity:0}
.h-hit>b{position:absolute;left:-1px;top:-14px;width:2px;height:7px;background:#fff;box-shadow:0 0 0 1px rgba(0,0,0,.45);transform-origin:1px 14px}
.h-hit>b:nth-child(1){transform:rotate(45deg)}.h-hit>b:nth-child(2){transform:rotate(135deg)}.h-hit>b:nth-child(3){transform:rotate(225deg)}.h-hit>b:nth-child(4){transform:rotate(315deg)}
.h-hit.is-head>b{background:#ffd166;height:9px;top:-16px;transform-origin:1px 16px}.h-hit.is-kill>b{background:#ff6450;height:10px;top:-18px;transform-origin:1px 18px}
/* sniper scope */
.h-scope{visibility:hidden;position:absolute;inset:0}
.h-scope .s-mask{position:absolute;inset:0;background:radial-gradient(circle at center,transparent 0,transparent calc(46vh - 14px),rgba(0,0,0,.55) calc(46vh - 6px),#000 46vh)}
.h-scope .s-soft{position:absolute;inset:0;background:radial-gradient(circle at center,transparent 16vh,rgba(0,0,0,.35) 30vh,rgba(0,0,0,.94) 45vh);opacity:0}
.h-scope svg{position:absolute;left:50%;top:50%;width:92vh;height:92vh;margin:-46vh 0 0 -46vh}
.h-scope .s-blur{opacity:0}
/* signs in the world */
.h-signs{position:absolute;inset:0;transition:opacity .15s}
.m-sign{position:absolute;left:0;top:0;width:0;height:0;will-change:transform}.m-sign>svg{position:absolute;left:-15px;top:-15px;width:30px;height:30px;filter:drop-shadow(0 0 1px #070a12) drop-shadow(0 1px 3px rgba(7,10,18,.8))}
.m-sign.is-a{color:var(--fx-a)}.m-sign.is-b{color:var(--fx-b)}.m-zone.is-free{color:#f2ebdc}.m-zone.is-fight{color:#fff;animation:h-beat .7s ease-in-out infinite alternate}.m-zone.is-shut>svg{opacity:.75}
.m-mark{color:var(--fx-gold)}.m-mark>svg{top:-27px}
.m-mate>i{position:absolute;left:-6px;top:-8px;border:6px solid transparent;border-top:8px solid currentColor;filter:drop-shadow(0 0 1px #070a12)}
.m-mate>b{position:absolute;bottom:10px;left:0;transform:translateX(-50%);font-size:12px;font-weight:700;white-space:nowrap;color:#f2ebdc;text-shadow:0 0 2px #070a12,0 1px 3px #070a12;opacity:0;transition:opacity .15s}.m-mate.is-named>b{opacity:1}
@keyframes h-beat{to{filter:brightness(1.4)}}
/* the shop has its own clock and money, and covers the rest */
.is-buying .h-z,.is-buying .h-signs,.is-buying .h-cross{visibility:hidden}
/* top: score, clock, who is alive, the zone */
.h-top{position:absolute;top:10px;left:50%;transform:translateX(-50%);display:grid;grid-template-columns:1fr auto 1fr;align-items:start;justify-items:center;--h:44px}
.h-top .is-a{--c:var(--fx-a)}.h-top .is-b{--c:var(--fx-b)}
.t-side{display:flex;gap:4px;justify-self:end}.t-side.is-r{justify-self:start;flex-direction:row-reverse}
.t-main{display:grid;grid-template-columns:52px 92px 52px;height:var(--h);line-height:var(--h);text-align:center;margin:0 4px;background:rgba(7,10,18,.66);clip-path:polygon(8px 0,calc(100% - 8px) 0,100% 8px,100% 100%,0 100%,0 8px)}
.t-score{font-size:26px;font-weight:800;color:var(--c)}.t-clock{font-size:24px;font-weight:700;background:rgba(7,10,18,.4)}.t-clock.is-hot{color:#ff6450}.t-clock.is-wait{color:var(--fx-gold)}
.t-face{position:relative;width:44px;height:44px;background:rgba(7,10,18,.66);display:grid;place-items:center;font-size:15px;font-weight:700;overflow:hidden}
.t-face>i{position:absolute;left:0;bottom:0;width:100%;height:4px;background:var(--c);transform-origin:0 50%}.t-face.is-low>i{background:#ff6450}
.t-face .h-ico{display:none;width:22px;height:22px}.t-face.is-dead{color:#7f8698}.t-face.is-dead>span:first-child,.t-face.is-lost>span:first-child{display:none}.t-face.is-dead .is-skull,.t-face.is-lost:not(.is-dead) .is-cut{display:block}.t-face.is-dead>i{display:none}.t-face.is-lost{color:#ff9a3d}
.t-pips{grid-column:2;display:grid;grid-template-columns:1fr 1fr;gap:92px;width:196px;margin-top:4px}.t-pips>span{display:flex;gap:2px}.t-pips>span:first-child{justify-content:flex-end}
.t-pips i{flex:1;max-width:8px;height:3px;background:rgba(242,235,220,.25)}.t-pips i.is-on{background:var(--c)}
.t-zone{grid-column:2;display:grid;grid-template-columns:62px 26px 62px;align-items:center;gap:7px;margin-top:-3px}.t-zone .h-ico{width:26px;height:26px;color:var(--c,#f2ebdc)}.t-zone.is-fight .h-ico{color:#fff}
.t-zone .z-bar{height:5px;background:rgba(7,10,18,.6);overflow:hidden}.t-zone .z-bar>i{display:block;height:100%;background:var(--c)}.t-zone .z-bar.is-l>i{transform-origin:100% 50%}.t-zone .z-bar.is-r>i{transform-origin:0 50%}
.t-zone.is-shut{grid-template-columns:26px auto}.t-zone.is-shut .z-bar{display:none}.t-zone .z-wait{display:none;font-size:15px;font-weight:700}.t-zone.is-shut .z-wait{display:block}
.t-note{grid-column:1/4;margin-top:6px;padding:3px 12px;background:rgba(7,10,18,.6);font-size:14px;font-weight:600;white-space:nowrap}
/* corners */
.h-tl{position:absolute;left:14px;top:12px;width:180px}.h-radar{display:block;width:156px;height:156px;margin:0 0 6px 2px}
.p-info{display:flex;flex-direction:column;gap:3px;align-items:flex-start;width:max-content;max-width:180px;padding-left:4px}
.p-place{font-size:13px;font-weight:600;color:var(--fx-text);max-width:172px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.p-cash{display:flex;align-items:center;gap:10px;font-size:22px;font-weight:800;color:var(--fx-gold);line-height:28px}.p-cash small{font-size:14px;font-weight:700}.p-cash .is-plus{color:#7bd08a}.p-cash .is-minus{color:#ff8a7a}
.p-buy{display:flex;align-items:center;gap:7px;font-size:14px;font-weight:600}.p-net{display:flex;align-items:center;gap:6px;font-size:12px;font-weight:600;color:var(--fx-text);opacity:.8;white-space:pre}.p-net.is-uneven{color:#ffb03a}.p-net.is-bad{color:#ff6450}
.h-key{display:inline-grid;place-items:center;min-width:22px;height:22px;padding:0 5px;border:1.5px solid currentColor;border-radius:4px;font-size:13px;font-weight:700;line-height:1}
.h-feed{position:absolute;right:14px;top:12px;display:flex;flex-direction:column;align-items:flex-end;gap:4px;max-width:340px}
.f-row{display:flex;align-items:center;gap:7px;height:28px;padding:0 10px;background:rgba(7,10,18,.62);font-size:13px;font-weight:700;white-space:nowrap;max-width:100%}
.f-row.is-mine{box-shadow:inset -3px 0 var(--fx-gold)}.f-row.is-dead{background:rgba(92,20,14,.78)}
.f-row .n{overflow:hidden;text-overflow:ellipsis;max-width:104px}.f-row .is-a{color:var(--fx-a)}.f-row .is-b{color:var(--fx-b)}.f-row .h-gun{height:17px}.f-row .h-gun img,.f-row .h-gun svg,.f-row .h-gun canvas{max-width:62px}.f-row .h-ico{width:17px;height:17px}
.h-bl{position:absolute;left:18px;bottom:16px;width:196px;padding:8px 14px 10px;background:linear-gradient(90deg,rgba(7,10,18,.66),rgba(7,10,18,.34) 75%,transparent)}
.v-line{display:flex;align-items:center;gap:8px}.v-line .h-ico{width:22px;height:22px}.v-num{font-size:36px;font-weight:800;line-height:38px;min-width:66px}
.v-ar{display:flex;align-items:center;gap:5px;font-size:20px;font-weight:700;color:var(--fx-dim)}.v-ar .h-ico{width:18px;height:18px}
.v-bar{height:4px;background:rgba(242,235,220,.22);margin-top:4px;overflow:hidden}.v-bar i{display:block;height:100%;background:#f2ebdc;transform-origin:0 50%}
.h-bl.is-low .v-num,.h-bl.is-low .v-line>.h-ico{color:#ff6450}.h-bl.is-low .v-bar i{background:#ff6450}
.h-br{position:absolute;right:18px;bottom:16px;display:flex;flex-direction:column;align-items:flex-end;gap:4px;padding:6px 14px 10px 40px;background:linear-gradient(270deg,rgba(7,10,18,.66),rgba(7,10,18,.34) 75%,transparent)}
.w-list{display:flex;align-items:flex-end;gap:14px}
.w-row{display:flex;flex-direction:column;align-items:center;gap:3px;opacity:.5;transition:opacity .15s}.w-row.is-on{opacity:1}.w-row .h-gun{height:22px}.w-row .k{font-size:10px;font-weight:700;line-height:12px}.w-row.is-on .k{color:var(--fx-gold)}
.w-row .g{display:inline-flex;gap:4px;height:22px;align-items:center}.w-row .g .h-ico{width:20px;height:20px}.w-row.is-on .g .h-ico:not(.is-on){opacity:.5}
.a-line{display:flex;justify-content:flex-end;align-items:baseline;gap:8px;height:38px}.a-name{font-size:13px;font-weight:600;color:var(--fx-dim);margin-right:6px;transition:opacity .4s}.a-name.is-idle{opacity:0}
.a-mag{font-size:36px;font-weight:800;line-height:38px}.a-res{font-size:18px;font-weight:600;color:var(--fx-dim)}
.a-bar{width:150px;height:4px;background:rgba(242,235,220,.22);overflow:hidden}.a-bar i{display:block;height:100%;background:#f2ebdc;transform-origin:100% 50%}
.h-br.is-low .a-mag{color:#ff6450}.h-br.is-reload .a-bar i{background:var(--fx-gold);transform-origin:0 50%}
.h-chatbox{position:absolute;left:18px;bottom:104px;width:300px;display:flex;flex-direction:column;gap:6px}.h-say{width:100%;text-shadow:none}.h-chat{display:flex;flex-direction:column;justify-content:flex-end;gap:3px;font-size:13px;max-height:150px;overflow:hidden}.h-chat div{overflow-wrap:anywhere}.h-chat b{font-weight:700;margin-right:6px}.h-chat .is-a{color:var(--fx-a)}.h-chat .is-b{color:var(--fx-b)}
/* centre */
.h-hint{position:absolute;left:50%;top:60%;transform:translateX(-50%);display:flex;align-items:center;gap:7px;font-size:14px;font-weight:600;white-space:nowrap}.h-hint .h-ico{width:22px;height:22px}
.h-banner{position:absolute;left:50%;top:132px;transform:translateX(-50%);display:grid;justify-items:center;gap:4px;padding:10px 34px 12px;background:linear-gradient(90deg,transparent,rgba(7,10,18,.78) 18%,rgba(7,10,18,.78) 82%,transparent);white-space:nowrap;--c:#f2ebdc}
.h-banner.is-win{--c:#7bd08a}.h-banner.is-lose{--c:#ff6450}.b-title{display:flex;align-items:center;gap:10px;font-size:28px;font-weight:800;line-height:34px;color:var(--c)}.b-title .h-ico{width:30px;height:30px}
.b-row{display:flex;align-items:center;gap:16px;font-size:15px;font-weight:600;color:var(--fx-dim)}.b-row span{display:inline-flex;align-items:center;gap:5px}.b-row b{color:var(--fx-text);font-weight:700}.b-row .h-ico{width:17px;height:17px}.b-row .is-star{color:var(--fx-gold)}
.h-death{position:absolute;left:50%;bottom:84px;transform:translateX(-50%);display:flex;align-items:center;gap:14px;max-width:560px;padding:9px 18px;background:rgba(7,10,18,.78);box-shadow:inset 3px 0 #ff6450;white-space:nowrap}
.d-name{display:flex;align-items:center;gap:8px;font-size:17px;font-weight:700;min-width:0}.d-name>b{overflow:hidden;text-overflow:ellipsis;max-width:180px}.d-name .is-a,.d-name.is-a>b{color:var(--fx-a)}.d-name.is-b>b{color:var(--fx-b)}.d-name .h-ico{width:18px;height:18px}
.d-num{display:inline-flex;align-items:center;gap:5px;font-size:17px;font-weight:700}.d-num .h-ico{width:18px;height:18px;color:var(--fx-dim)}
.h-spec{position:absolute;left:50%;bottom:24px;transform:translateX(-50%);display:flex;align-items:center;gap:10px;height:44px;padding:0 18px;background:rgba(7,10,18,.72);font-size:17px;font-weight:700;white-space:nowrap}.h-spec .h-ico{width:20px;height:20px}.h-spec .is-a{color:var(--fx-a)}.h-spec .is-b{color:var(--fx-b)}
/* score table */
.h-board{position:absolute;left:50%;top:150px;width:740px;margin-left:-370px;background:rgba(7,10,18,.92);text-shadow:none;clip-path:polygon(0 0,calc(100% - 16px) 0,100% 16px,100% 100%,0 100%)}.h-board .h-ico,.h-board .h-gun{filter:none}
.o-head{display:flex;justify-content:space-between;align-items:center;padding:12px 20px 6px;font-size:17px}.o-head b{font-weight:800}.o-goal{display:inline-flex;align-items:center;gap:6px;color:var(--fx-dim);font-weight:700}
.o-team{display:grid;grid-template-columns:56px 1fr;margin-top:3px}.o-team.is-a{--c:var(--fx-a)}.o-team.is-b{--c:var(--fx-b)}
.o-num{display:grid;place-items:center;font-size:28px;font-weight:800;color:var(--c);box-shadow:inset 3px 0 var(--c)}
.o-row{display:grid;grid-template-columns:minmax(0,1fr) 78px repeat(4,54px) 58px 58px;align-items:center;height:36px;padding-right:18px;font-size:15px;font-weight:600;background:rgba(160,190,255,.05);box-shadow:inset 0 -1px rgba(190,208,255,.08)}.o-row>*{display:flex;justify-content:flex-end;align-items:center}
.o-row .n{justify-content:flex-start;gap:7px;padding-left:12px;min-width:0}.o-row .n b{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:700}.o-row .h-ico{width:17px;height:17px;color:var(--fx-dim)}
.o-row.is-h{height:28px;background:none;box-shadow:none}.o-row.is-me{background:rgba(61,155,255,.2)}.o-row.is-dead{color:#7f8698}.o-row .m{color:var(--fx-gold)}
.o-cols{padding-left:56px}.o-rounds{display:flex;align-items:center;gap:4px;padding:10px 20px 14px}
.o-rounds i{display:grid;place-items:center;width:28px;height:28px;background:rgba(160,190,255,.08);color:var(--fx-dim)}.o-rounds i.is-a{background:rgba(90,170,255,.2);color:var(--fx-a)}.o-rounds i.is-b{background:rgba(255,176,58,.2);color:var(--fx-b)}.o-rounds .h-ico{width:17px;height:17px}
@media (prefers-reduced-motion:reduce){.m-zone.is-fight{animation:none}}
`;
