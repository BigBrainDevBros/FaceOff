// HUD styles. Everything inside .h-z is authored for 1280x720 and scaled with `zoom`. Owner: ui+audio.
export const HUD_CSS = `
.hud{position:absolute;inset:0;overflow:hidden;pointer-events:none!important;color:#eef1f3;font:500 14px/1.3 var(--fx-font);font-variant-numeric:tabular-nums;contain:strict}
.hud *{box-sizing:border-box;pointer-events:none}.hud svg{display:block;width:100%;height:100%}
.hud .h-full{position:absolute;inset:0;opacity:0;visibility:hidden}
.h-z{position:absolute;top:0;bottom:0;left:0;right:0;margin:0 auto;text-shadow:0 0 1px rgba(0,0,0,.7),0 1px 3px rgba(0,0,0,.75)}
.hud .h-off{display:none!important}
.h-ico{display:inline-block;flex:none;width:18px;height:18px;filter:drop-shadow(0 0 1px rgba(0,0,0,.75)) drop-shadow(0 1px 2px rgba(0,0,0,.45))}
.h-gun{display:inline-flex;align-items:center;justify-content:flex-end;flex:none;height:20px;filter:drop-shadow(0 0 1px rgba(0,0,0,.75)) drop-shadow(0 1px 2px rgba(0,0,0,.45))}
.h-gun svg,.h-gun img,.h-gun canvas{height:100%;width:auto;max-width:86px;object-fit:contain}
.h-dim{color:#b4bbc1}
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
.h-hit.is-head>b{background:#ffd36b;height:9px;top:-16px;transform-origin:1px 16px}.h-hit.is-kill>b{background:#ff6a55;height:10px;top:-18px;transform-origin:1px 18px}
/* sniper scope */
.h-scope{visibility:hidden;position:absolute;inset:0}
.h-scope .s-mask{position:absolute;inset:0;background:radial-gradient(circle at center,transparent 0,transparent calc(46vh - 14px),rgba(0,0,0,.55) calc(46vh - 6px),#000 46vh)}
.h-scope .s-soft{position:absolute;inset:0;background:radial-gradient(circle at center,transparent 16vh,rgba(0,0,0,.35) 30vh,rgba(0,0,0,.94) 45vh);opacity:0}
.h-scope svg{position:absolute;left:50%;top:50%;width:92vh;height:92vh;margin:-46vh 0 0 -46vh}
.h-scope .s-blur{opacity:0}
/* top bar */
.h-top{position:absolute;top:calc(10px + env(safe-area-inset-top, 0px));left:50%;transform:translateX(-50%);display:grid;grid-template-columns:auto 58px 92px 58px auto;align-items:stretch;justify-items:stretch}
.h-top .t-clock{background:rgba(12,15,18,.72);text-align:center;font-size:24px;font-weight:600;line-height:42px;height:42px}.h-top .t-clock.is-hot{color:#ff7a66}
.h-top .t-score{height:42px;background:rgba(12,15,18,.62);text-align:center;font-size:24px;font-weight:600;line-height:42px}
.h-top .is-a{--c:var(--fx-a)}.h-top .is-b{--c:var(--fx-b)}.h-top .t-score{color:var(--c)}
.t-faces{display:flex;gap:3px}.t-faces.is-l{justify-content:flex-end}
.t-face{position:relative;width:42px;height:42px;background:linear-gradient(180deg,rgba(40,47,54,.86),rgba(20,24,28,.86));border-bottom:3px solid var(--c);display:grid;place-items:center;font-size:15px;font-weight:600}
.t-face .h-ico{display:none;width:22px;height:22px;color:#9aa2a8}.t-face.is-dead{border-bottom-color:rgba(255,255,255,.2);opacity:.75}.t-face.is-dead>span{display:none}.t-face.is-dead .h-ico{display:block}
.t-pips{grid-row:2;display:flex;gap:2px;margin-top:4px}.t-pips.is-l{grid-column:1/3;justify-content:flex-end;padding-right:4px}.t-pips.is-r{grid-column:4/6;padding-left:4px}
.t-pips i{width:7px;height:3px;background:rgba(255,255,255,.22)}.t-pips i.is-on{background:var(--c)}
.t-phase{grid-row:2;grid-column:3;text-align:center;font-size:12px;line-height:15px;margin:3px -40px 0;color:#d9dee2;white-space:nowrap}
.hud .h-auto{position:absolute;top:calc(12px + env(safe-area-inset-top, 0px));right:calc(16px + env(safe-area-inset-right, 0px));min-width:52px;min-height:36px;padding:0 11px;border:1px solid rgba(255,255,255,.32);border-radius:4px;background:rgba(12,15,18,.78);color:#eef1f3;font:700 12px/1 var(--fx-font);letter-spacing:.08em;cursor:pointer;pointer-events:auto;touch-action:manipulation;z-index:2}
.hud .h-auto[hidden]{display:none}
.hud .h-auto.on{border-color:#e6b85c;background:rgba(66,44,14,.92);color:#ffd980;box-shadow:0 0 10px rgba(230,184,92,.35)}
/* corners */
.h-tl{position:absolute;left:calc(14px + env(safe-area-inset-left, 0px));top:calc(12px + env(safe-area-inset-top, 0px));width:180px}.h-radar{display:block;width:156px;height:156px;margin:0 0 5px 2px}
.p-info{display:flex;flex-direction:column;gap:3px;align-items:flex-start;width:max-content;max-width:180px;padding:4px 16px 5px 8px;background:linear-gradient(90deg,rgba(10,13,16,.54),rgba(10,13,16,.36) 75%,transparent)}.p-info .p-buy{white-space:nowrap}
.h-tl .p-place{font-size:14px;color:#dfe4e7}.h-tl .p-money{display:flex;align-items:center;gap:8px;font-size:21px;font-weight:600;color:#c6e6a6}.h-tl .p-buy{display:flex;align-items:center;gap:7px;font-size:12px;color:#d9dee2}
.h-tl .p-net{display:flex;gap:12px;font-size:12px;color:#c3c9ce}.h-key{display:inline-block;min-width:19px;padding:0 5px;line-height:18px;text-align:center;border:1px solid rgba(255,255,255,.5);border-radius:3px;font-size:12px;font-weight:600}
.h-feed{position:absolute;right:calc(16px + env(safe-area-inset-right, 0px));top:calc(14px + env(safe-area-inset-top, 0px));display:flex;flex-direction:column;align-items:flex-end;gap:4px;max-width:330px}
.f-row{display:flex;align-items:center;gap:7px;height:28px;padding:0 9px;background:rgba(12,15,18,.68);border:1px solid transparent;border-radius:3px;font-size:13px;font-weight:600;white-space:nowrap;max-width:100%}
.f-row.is-mine{border-color:#d0503f}.f-row.is-dead{background:rgba(70,18,14,.72)}
.f-row .n{overflow:hidden;text-overflow:ellipsis;max-width:104px}.f-row .is-a{color:#a9c8ea}.f-row .is-b{color:#ecc06c}.f-row .h-gun{height:17px}.f-row .h-gun img,.f-row .h-gun svg,.f-row .h-gun canvas{max-width:62px}.f-row .h-ico{width:16px;height:16px}
.h-bl{position:absolute;left:calc(18px + env(safe-area-inset-left, 0px));bottom:calc(16px + env(safe-area-inset-bottom, 0px));display:flex;align-items:flex-end;gap:20px;padding:7px 26px 7px 11px;background:linear-gradient(90deg,rgba(10,13,16,.62),rgba(10,13,16,.38) 70%,transparent)}
.v-box{display:grid;grid-template-columns:20px 58px;column-gap:8px;align-items:center}.v-box .h-ico{width:20px;height:20px;color:#cfd5d9}
.v-num{font-size:31px;font-weight:600;line-height:34px}.v-box.is-ar .v-num{font-size:23px}.v-bar{grid-column:1/3;height:3px;background:rgba(255,255,255,.2);margin-top:3px;overflow:hidden}.v-bar i{display:block;height:100%;background:#e9edf0;transform-origin:0 50%}
.is-low .v-num,.is-low .h-ico{color:#ff6f5c}.is-low .v-bar i{background:#ff5a45}
.h-br{position:absolute;right:calc(18px + env(safe-area-inset-right, 0px));bottom:calc(16px + env(safe-area-inset-bottom, 0px));display:flex;flex-direction:column;align-items:flex-end;gap:10px}
.w-list{display:flex;flex-direction:column;align-items:flex-end;gap:3px;transition:opacity .5s}.w-list.is-idle{opacity:.88}
.w-row{display:flex;align-items:center;justify-content:flex-end;gap:9px;height:29px;padding:0 5px 0 10px;border-right:2px solid transparent;color:#e4e8eb;background:linear-gradient(270deg,rgba(12,15,18,.42),transparent)}
.w-row .h-gun{height:19px}.w-row .k{width:10px;font-size:11px;text-align:right;color:#d0d6da}
.w-row.is-on{opacity:1;color:#fff;border-right-color:var(--fx-accent);background:linear-gradient(270deg,rgba(12,15,18,.78),transparent)}.w-row.is-on .h-gun{height:24px}
.w-row .g{display:inline-flex;gap:7px}.w-row .g .h-ico{opacity:.7;width:19px;height:19px}.w-row .g .h-ico.is-on{opacity:1;color:var(--fx-accent)}
.a-box{padding:6px 11px 7px 34px;background:linear-gradient(270deg,rgba(10,13,16,.62),rgba(10,13,16,.38) 70%,transparent);text-align:right;min-width:190px}
.a-name{font-size:13px;color:#d3d8dc}.a-line{display:flex;justify-content:flex-end;align-items:baseline;gap:7px;height:36px}.a-mag{font-size:34px;font-weight:600;line-height:36px}.a-res{font-size:18px;color:#c1c8cd}
.a-box.is-low .a-mag{color:#ff6f5c}.a-bar{height:3px;background:rgba(255,255,255,.18);margin-top:3px;overflow:hidden}.a-bar i{display:block;height:100%;background:#dfe4e7;transform-origin:100% 50%}.a-box.is-reload .a-bar i{background:var(--fx-accent);transform-origin:0 50%}
.h-chatbox{position:absolute;left:18px;bottom:96px;width:300px;display:flex;flex-direction:column;gap:6px}.h-say{width:100%;text-shadow:none}.h-chat{display:flex;flex-direction:column;justify-content:flex-end;gap:3px;font-size:13px;max-height:170px;overflow:hidden}.h-chat div{overflow-wrap:anywhere}.h-chat b{font-weight:600}
/* centre messages */
.h-hint{position:absolute;left:50%;top:60%;transform:translateX(-50%);font-size:13px;white-space:nowrap;padding:3px 9px;background:rgba(12,15,18,.5);border-radius:3px}
.h-banner{position:absolute;left:50%;top:88px;width:400px;margin-left:-200px;background:rgba(12,15,18,.8);border-top:3px solid var(--c,#8c959c);text-align:center;padding:9px 14px 10px}
.h-banner.is-win{--c:#86c06c}.h-banner.is-lose{--c:#d0604f}.b-title{font-size:23px;font-weight:600;line-height:29px}.b-why{display:flex;justify-content:center;align-items:center;gap:6px;color:#d0d6da;font-size:13px}.b-why .h-ico{width:16px;height:16px}
.b-row{display:flex;justify-content:center;gap:18px;margin-top:6px;padding-top:6px;border-top:1px solid rgba(255,255,255,.12);font-size:13px;color:#cbd1d6}.b-row b{color:#fff;font-weight:600}
.h-death{position:absolute;left:50%;bottom:92px;width:400px;margin-left:-200px;background:rgba(12,15,18,.8);border-left:3px solid #d0604f;padding:10px 14px;display:grid;grid-template-columns:42px 1fr auto;gap:2px 12px;align-items:center}
.h-death .t-face{grid-row:1/3}.d-name{display:flex;align-items:center;gap:8px;font-size:16px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.d-sub{font-size:12.5px;color:#c3cace}.d-hp{grid-row:1/3;grid-column:3;text-align:right;font-size:12px;color:#c3cace}.d-hp b{display:block;font-size:22px;color:#fff;line-height:25px}
.d-name span{overflow:hidden;text-overflow:ellipsis}.d-name .h-gun,.d-name .h-ico{overflow:visible}.d-name .h-ico{width:17px;height:17px}
.h-spec{position:absolute;left:50%;bottom:24px;transform:translateX(-50%);font-size:14px;padding:5px 14px;background:rgba(12,15,18,.7)}
/* scoreboard and match summary */
.h-board{position:absolute;left:50%;top:192px;width:760px;margin-left:-380px;background:rgba(13,16,19,.92);border:1px solid rgba(255,255,255,.1);border-radius:3px;text-shadow:none}
.o-head{display:flex;justify-content:space-between;align-items:center;gap:16px;padding:10px 16px;border-bottom:1px solid rgba(255,255,255,.1);font-size:13px;color:#b4bbc1}.o-head b{font-size:16px;font-weight:600;color:#fff}
.o-res{display:none;align-items:center;justify-content:space-between;padding:14px 16px 12px;border-bottom:1px solid rgba(255,255,255,.1)}.is-end .o-res{display:flex}.is-end .o-head{display:none}.h-board.is-end{top:88px}
.o-res .r-t{font-size:32px;font-weight:600;line-height:36px}.is-win .r-t{color:#a6d790}.is-lose .r-t{color:#ec8a7a}.o-res .r-s{font-size:36px;font-weight:600;line-height:40px}
.o-team{display:grid;grid-template-columns:52px 1fr;border-bottom:1px solid rgba(255,255,255,.08)}.o-team.is-a{--c:var(--fx-a)}.o-team.is-b{--c:var(--fx-b)}
.o-num{display:grid;place-items:center;font-size:26px;font-weight:600;color:var(--c);background:rgba(255,255,255,.04);border-left:3px solid var(--c)}
.o-row{display:grid;grid-template-columns:minmax(0,1fr) 78px repeat(5,54px) 62px;align-items:center;height:34px;padding-right:12px;font-size:14px}.o-row>*{text-align:right}.o-row>:first-child{text-align:left;padding-left:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.o-row.is-h{height:28px;font-size:12px;color:#99a2a9}.o-row.is-me{background:rgba(227,179,65,.12)}.o-row.is-dead>:first-child{color:#8f979d}.o-row .m{color:#b9d99a}
.o-cols{padding-left:52px}.o-rounds{display:flex;align-items:center;gap:3px;height:46px;padding:0 16px;font-size:12px;color:#99a2a9}
.o-rounds i{display:grid;place-items:center;width:28px;height:30px;background:rgba(255,255,255,.05);border-bottom:2px solid transparent}.o-rounds i.is-a{border-color:var(--fx-a);color:#a9c8ea}.o-rounds i.is-b{border-color:var(--fx-b);color:#ecc06c}.o-rounds .h-ico{width:15px;height:15px}.o-rounds>span{margin-right:8px}
.o-foot{padding:9px 16px;font-size:12.5px;color:#b4bbc1}
`;
