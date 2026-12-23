// Round-2 patches to assets/game.js (zombie mode). Base = game.js of main after round 1
// (which already contains P1-P10, documented in docs/bundle-patches.md).
// Every patch is a single unique-string replacement; apply in order with
// `node tools/apply-patches.js`. Every new branch is gated so that, with no zombie
// ModeConfig active, the 1v1 code path is byte-for-byte the old behaviour.
module.exports = [
  {
    id: 'P11', title: 'Enemy lookup by team in zombie mode',
    before: 'function _foEnemy(st,p){return st.players.length===2?',
    after: 'function _foEnemy(st,p){return st.enemies?_foEnemies(st,p)[0]||_FO_NOBODY:st.players.length===2?',
    why: 'M0. `state.enemies` only exists in zombie mode (P10). There, the opponent is the first player of another team, else the dead stub, so a co-op partner is never an enemy. 1v1 states have no `enemies` key, so the old `players[1-id]` path is unchanged.',
  },
  {
    id: 'P11b', title: 'Zombie mode: at most 2 players',
    before: '_foMc?i.length<1||i.length>4:',
    after: '_foMc?i.length<1||i.length>2:',
    why: 'M0. Zombie mode is solo or 2-player co-op (the per-tick player loop only drives slots 0 and 1).',
  },
  {
    id: 'P12', title: 'Zombie data override',
    before: 'function vT({data:n,map:e,seed:t=1,players:i,options:vO={}}){',
    after: 'function vT({data:n,map:e,seed:t=1,players:i,options:vO={}}){{let _zc=_foMode(vO&&vO.gameMode)==="zombie"?_foModeCfg("zombie"):null;_zc&&_zc.data&&(n=_zc.data(n,vO))}',
    why: 'Lets the zombie ModeConfig hand the sim a cloned data table (extra weapons negev/p90, zombie economy, decoy/molotov, zombie head multipliers). The global `Bi` table is never mutated by this path.',
  },
  {
    id: 'P13', title: 'All zombie-mode players on team 0',
    before: 'team:(I.team!=null?I.team:$%2),isBot',
    after: 'team:_foMc?0:(I.team!=null?I.team:$%2),isBot',
    why: 'Co-op: both humans are on the same team, so `_foEnemy` (P11) finds no human enemy and friendly fire by bullets is off. (Anchor updated after the 3v3 mode changed the default team expression from `$` to `I.team!=null?I.team:$%2`.)',
  },
  {
    id: 'P14', title: 'Match state machine hook',
    before: 'Ge(YS($,r,c,D))',
    after: 'Ge(_foMc&&_foMc.match?_foMc.match(Ze,D):YS($,r,c,D))',
    why: 'Zombie waves replace the 1v1 round machine (`YS`), which ended a round instantly with one player. The hook returns the same kind of event list, which `Ge` emits.',
  },
  {
    reworked: true,
    id: 'P15', title: 'Hitscan trace hook',
    before: 'r.hitbox):null;if(Ri&&Ri.t<oc){',
    after: 'r.hitbox):null;if(_foMc&&_foMc.trace&&_foMc.trace(Ze,I,$,Y,ke,We,oc,Ai,Fo,St,rs,Me,Se))break;if(Ri&&Ri.t<oc){',
    why: 'Per ray segment (origin `ke`, dir `We`, free length `oc`, travelled `Ai`, wall-penetration multiplier `Fo`) the hook tests zombies, applies damage and pushes traces into `St`. It returns true when the bullet stopped inside a zombie. AWP zombie penetration is handled entirely inside the hook, so the round-1 flag `bulletContinuesAfterHit` stays unused (its re-hit caveat no longer matters).',
  },
  {
    id: 'P16', title: 'Melee hook',
    before: 'T(I,De),Ll(I.yaw,I.pitch,We);let Se=h.raycast(De,We,V.range)',
    after: 'T(I,De),Ll(I.yaw,I.pitch,We);if(_foMc&&_foMc.melee&&_foMc.melee(Ze,I,$,Y,V,pe,De,We))return;let Se=h.raycast(De,We,V.range)',
    why: 'Knife against zombies. When the hook hits a zombie it does the bookkeeping (`lastShotAt`, `nextFireAt`, `weapon:fire`) itself and returns true; otherwise the normal knife code runs.',
  },
  {
    id: 'P17', title: 'Buy hook',
    before: 'function Rt(I,$){',
    after: 'function Rt(I,$){if(_foMc&&_foMc.buy)return void _foMc.buy(Ze,I,$);',
    why: 'Zombie shop (guns without ammo, magazines, utilities, actions such as picking a mod) goes through the existing command `buy` list, so it works offline, with bots and over the network without new command fields.',
  },
  {
    id: 'P18', title: 'Expose sim internals to the zombie module',
    before: 'useAction:I=>I.alive&&ye(I)>=0?"pickup":null};return Ge($e),Ze}',
    after: 'useAction:I=>I.alive&&ye(I)>=0?"pickup":null};_foMc&&(Ze._fo={give:(p,w,s)=>Rh(p,w,n,s),take:Eh,drop:Ne,pick:Ye,near:ye,sw:te,dmg:Ve,kill:ze,emit:x,pred:()=>!!f,hitbox:tv,eye:T,spread:we,respawn:se});_foMc&&_foMc.init&&_foMc.init(Ze);return Ge($e),Ze}',
    why: 'Internal helpers (give/take weapon, spawn a ground gun, damage, emit with prediction awareness) are closures inside `vT`; the zombie module reaches them through `sim._fo`, which only exists in zombie mode. `init` runs once before the first event is emitted.',
  },
  {
    reworked: true,
    id: 'P19', title: 'Client: zombie loader module',
    before: 'var fu=[GT,Lk,Nk,zk,Gk,PE,cE,ME,oA,CR,PR,e3,nR,eR,cR,bR,wR];',
    after: 'var _foZL={name:"zombie",m:null,async init(b){try{let r=await fetch("assets/zombie/entry.js");if(!r.ok)return;let c=await r.text(),u=URL.createObjectURL(new Blob([c],{type:"text/javascript"}));try{await import(u)}catch(e){let s=document.createElement("script");s.textContent=c;document.head.appendChild(s)}finally{URL.revokeObjectURL(u)}let h=_foH();_foZL.m=h&&h.client||null;_foZL.m&&_foZL.m.init&&await _foZL.m.init(b)}catch(e){console.error("[zombie]",e)}},onMapChange(b){return _foZL.m&&_foZL.m.onMapChange&&_foZL.m.onMapChange(b)},onMatchStart(b){_foZL.m&&_foZL.m.onMatchStart&&_foZL.m.onMatchStart(b)},onMatchEnd(b){_foZL.m&&_foZL.m.onMatchEnd&&_foZL.m.onMatchEnd(b)},update(t,b){_foZL.m&&_foZL.m.update&&_foZL.m.update(t,b)}};var fu=[GT,Lk,Nk,zk,Gk,PE,cE,ME,oA,CR,PR,e3,nR,eR,cR,bR,wR,_foZL];',
    why: 'Only client entry point. Loads the small `assets/zombie/entry.js` (menu entries, lazy loader) and forwards the client module callbacks to `_foHooks.client`. The zombie runtime and its resources sit in a separate pack loaded on first entry into zombie mode. If entry.js is missing the module does nothing.',
  },
  {
    // The guard was rewritten twice inside the bundle after this entry was written
    // (100v100 added, then P26 added 5v5), so neither form below occurs any more.
    reworked: true,
    id: 'P20', title: 'Client: do not persist zombie as the default mode/map',
    before: '!se&&!K&&(i.get("mapId")!==b.mapId',
    after: '!se&&!K&&gm!=="zombie"&&(i.get("mapId")!==b.mapId',
    why: 'Starting a zombie run must not change the saved 1v1 map / difficulty / mode settings.',
  },
  {
    id: 'P21', title: 'Client: zombie player list',
    before: 'sv(Bi,{spectate:se,botName:Bi.bots.names[ze%Bi.bots.names.length]})',
    after: '(gm==="zombie"&&_foModeCfg(gm).players?_foModeCfg(gm).players(J,Bi):sv(Bi,{spectate:se,botName:Bi.bots.names[ze%Bi.bots.names.length]}))',
    why: 'Solo = 1 player, solo + AI teammate = 2. Other modes unchanged.',
  },
  {
    id: 'P22', title: 'Client: zombie bot controller',
    before: 'b.bots=We||!Xe.length?',
    after: 'b.bots=gm==="zombie"&&!We&&_foModeCfg(gm).bots?_foModeCfg(gm).bots(b.sim,J,ue,ze):We||!Xe.length||gm==="zombie"?',
    why: 'Zombie mode never starts the 1v1 duel bot against the player; the AI teammate controller comes from the zombie module.',
  },
  {
    id: 'P23', title: 'Client: zombie runs are not account matches',
    before: 'counts(n){return!n.spectate&&n.localId>=0&&!n.params.has("auto")}',
    after: 'counts(n){return n.gameMode!=="zombie"&&!n.spectate&&n.localId>=0&&!n.params.has("auto")}',
    why: 'The account module records every match against "the opponent" (players[1-id]) for career stats and rank. Zombie runs have no opponent and must not change 1v1 stats; they keep their own records (localStorage, zombie module).',
  },
  {
    id: 'P24', title: 'Client: HUD icons for zombie-only items',
    before: 'function Zs(n,e=""){let t=n+"|"+e;if(bb[t])return bb[t];let i="";if(Ig[n])i=Ig[n];',
    after: 'function Zs(n,e=""){let t=n+"|"+e;if(bb[t])return bb[t];let i="",_zi=!Ig[n]&&!s6[n]&&!i6[n]?_foCall("icon",n):null;_zi&&(_zi.name&&(Aa[n]=_zi.name),_zi.nade?Ig[n]=_zi.nade:(s6[n]={base:n},i6[n]=_zi));if(Ig[n])i=Ig[n];',
    why: 'The inventory strip draws item silhouettes from tables inside the bundle (`Ig` grenades, `s6` / `i6` guns). The Negev, the P90, the decoy and the molotov are not in them, so their slots were blank. Only for ids the tables do not know, the hook `_foHooks.icon(id)` may return `{nade: "<path .../>"}` or `{body: [polygon point strings], cut: "path"}`, plus an optional `name` for the held-utility label table (`Aa`); with no zombie runtime loaded `_foCall` returns undefined and nothing changes.',
  },
  {
    id: 'P25', title: 'Client: thrown-grenade pool accepts new kinds',
    before: 'let M=i[x.kind];if(!M)continue;m=M.find(',
    after: 'let M=i[x.kind];if(!M&&e[x.kind]){M=i[x.kind]=[];for(let _l=0;_l<t;_l++){let _c=e[x.kind].clone();_c.visible=!1,_c.name="utilProj_"+x.kind,n.add(_c),M.push({o:_c,id:-1,axis:new O(1,0,0),spin:0,seen:0})}}if(!M)continue;m=M.find(',
    why: 'The pool of thrown-grenade meshes is built once for smoke / flash / he, so a thrown decoy or molotov was invisible in flight. When a projectile of another kind appears and the utility effects module has a template for it (`utilityFx.models[kind]`, added by `src/zombie/client/guns.js`), the pool for that kind is created on first use exactly like the built-in ones. The base game only ever has the three built-in templates, so nothing changes there.',
  },
  {
    id: 'P26', title: 'Do not remember 5v5 as the menu play mode',
    before: '!se&&!K&&gm!=="zombie"&&gm!=="100v100"&&(i.get("mapId")!==b.mapId&&i.set("mapId",b.mapId),',
    after: '!se&&!K&&gm!=="zombie"&&gm!=="100v100"&&gm!=="5v5"&&(i.get("mapId")!==b.mapId&&i.set("mapId",b.mapId),',
    why: 'Every match start writes the mode and map it ran with back to the settings so the menu remembers them. 5v5 is launched from its own BETA card with an explicit mode and map, so it must not write them: otherwise, after one 5v5 match, settings holds gameMode "5v5" and mapId "airfield", and the next match started from the plain Play Modes button silently turns into another 5v5 on Airfield. Zombie and 100v100 are already excluded for the same reason.',
  },
  {
    id: 'P27', title: 'Menu GO falls back to a 1v1 mode, not to 5v5',
    before: 'gameMode:_foMode(X.pick.gameMode||e.settings.get("gameMode")),',
    after: 'gameMode:(function(m){m=_foMode(X.pick.gameMode||m);return m==="5v5"||m==="100v100"?"classic":m})(e.settings.get("gameMode")),',
    why: 'The mode picker only offers classic / mirror / escalation / 3v3, so `pick.gameMode` is empty until the player touches it and the GO button falls back to the remembered mode. With P26 in place that value can no longer become 5v5, but a save written before P26 already holds it, and 5v5 / 100v100 are not 1v1 modes the picker can show. They fall back to classic instead, which also heals an already polluted save.',
  },
  {
    id: 'P28', title: 'Direct startMatch falls back to a 1v1 mode, not to 5v5',
    before: 'gm=K?_foMode(K.gameMode||J.gameMode):_foMode(J.gameMode||t.get("mode")||i.get("gameMode")),',
    after: 'gm=K?_foMode(K.gameMode||J.gameMode):_foMode(J.gameMode||t.get("mode")||(function(m){return m==="5v5"||m==="100v100"?"classic":m})(i.get("gameMode"))),',
    why: 'Same guard for callers that reach the match starter directly without a mode (restart, console, any future button): a stale 5v5 / 100v100 in the settings must not silently start a team match. 5v5 and 100v100 always pass their mode explicitly, and the URL ?mode= override is untouched.',
  },
  {
    id: 'P29', title: 'Refund a gun bought this round (1v1 buy menu)',
    before: 'function Rt(I,$){if(_foMc&&_foMc.buy)return void _foMc.buy(Ze,I,$);let Y=ZS(I,$,n,J(I));Y.ok?(Y.dropped&&Ne(Y.dropped,I.pos,!0),x("eco:buy",{playerId:I.id,item:$,cost:Y.price,money:I.money}),',
    after: 'function _foRfAdd(I,e){let L=I._fr;(!L||L.r!==y.match.round)&&(L={r:y.match.round,l:[]},Object.defineProperty(I,"_fr",{value:L,writable:!0,configurable:!0,enumerable:!1})),L.l.push(e),L.l.length>8&&L.l.shift()}function _foRfFind(I){if(!I||!I.alive)return{ok:!1,reason:"dead"};if(y.match.phase!=="buy")return{ok:!1,reason:"phase"};if(!_foCanBuy(y.match.gameMode||gm))return{ok:!1,reason:"mode"};if(!C(I))return{ok:!1,reason:"zone"};let L=I._fr;if(L&&L.r===y.match.round)for(let i=L.l.length-1;i>=0;i--){let e=L.l[i],a=I.ammo[e.w],d=n.weapons[e.w];if(I.inv[e.k]===e.w&&a&&d&&a.mag===d.mag&&a.reserve===d.reserve)return{ok:!0,i,item:e.w,slot:e.k,refund:e.p}}return{ok:!1,reason:"nothing"}}function _foRf(I){let f=_foRfFind(I);if(!f.ok)return void x("eco:buyFailed",{playerId:I.id,item:"!refund",reason:f.reason});let e=I._fr.l.splice(f.i,1)[0];Eh(I,e.k),I.money=Math.min(l.maxMoney??1e9,I.money+e.p);let j=e.d>=0?y.drops.findIndex(D=>D.id===e.d):-1;j>=0?Ye(I,j):I.slot===e.k&&te(I,I.inv.primary?"primary":I.inv.secondary?"secondary":"knife",!0),x("eco:refund",{playerId:I.id,item:e.w,refund:e.p,money:I.money,restored:j>=0})}Object.defineProperty(y,"_foRf",{value:_foRfFind,enumerable:!1,configurable:!0});function Rt(I,$){if(_foMc&&_foMc.buy)return void _foMc.buy(Ze,I,$);if($==="!refund")return void _foRf(I);let Y=ZS(I,$,n,J(I)),_od=null;Y.ok?(Y.dropped&&(_od=Ne(Y.dropped,I.pos,!0)),(Y.item.kind==="primary"||Y.item.kind==="secondary")&&_foRfAdd(I,{w:Y.item.id,k:Y.item.kind,p:Y.price,d:_od?_od.id:-1}),x("eco:buy",{playerId:I.id,item:$,cost:Y.price,money:I.money}),',
    why: 'CS2-style refund. Every gun bought through the normal buy path is written to a small per-player ledger for the current round (`I._fr`, a non-enumerable property, so state hashes, snapshots and the regression baseline never see it). The buy id `!refund` gives back the newest gun of that ledger that is still in its slot and has never been fired (magazine and reserve still full), at the price paid, during buy time inside the buy zone. If the purchase had pushed an older gun onto the ground and that gun is still there, it is put back in the hand. Zombie mode keeps its own buy hook (`_foMc.buy`, src/zombie/shop.js), so this only runs in the buying 1v1 / team modes. Nothing changes unless `!refund` is sent. The same check is reachable read-only as `sim.state._foRf(player)` (non-enumerable) so the buy menu (src/meta/refund.js) only shows its button when the command would succeed.',
  },
  {
    id: 'P31', title: 'Bots spray into smoke less often',
    before: 'gn={pro:.78,hard:.55,normal:.15}[t]||0',
    after: 'gn={pro:.4,hard:.25,normal:.1}[t]||0',
    why: 'Hard and pro bots answered almost every lost sight or heard step with a burst into the smoke (55% / 78%), which players read as bots locking on through smoke. Now 25% / 40% (normal 10%).',
  },
  {
    id: 'P32', title: 'Smoke sprays aim at an area, not at you',
    before: 'let qt=t==="pro"?.28:t==="hard"?.38:.65,ys=[D[0]+(h.next()-.5)*2*qt,D[1]+(h.next()-.5)*.35,D[2]+(h.next()-.5)*2*qt]',
    after: 'let qt=t==="pro"?1.1:t==="hard"?1.3:1.6,ys=[D[0]+(h.next()-.5)*2*qt,D[1]+(h.next()-.5)*.8,D[2]+(h.next()-.5)*2*qt]',
    why: 'The point a bot sprays into smoke was within 28 cm (pro) of the last known position, so the burst landed on the player. It is now anywhere within about 1.1 / 1.3 / 1.6 m (pro / hard / normal) sideways and 40 cm up or down: a guess, the way a person sprays a smoke.',
  },
  {
    id: 'P33', title: 'Shorter smoke sprays',
    before: 'shots:Te.auto?Math.round(v([3,t==="pro"?6:5])):1,startShots:g.myShots,smoke:!0',
    after: 'shots:Te.auto?Math.round(v([2,4])):1,startShots:g.myShots,smoke:!0',
    why: 'A smoke spray is 2-4 shots (was 3-6).',
  },
  {
    id: 'P34', title: 'Sounds from inside a smoke are harder to place',
    before: 'R=(U,q=1)=>{let me=h.next()*Math.PI*2,ge=u.hearError*q*h.next();',
    after: 'R=(U,q=1)=>{let me=h.next()*Math.PI*2,ge=(r.smokes.some(S=>(U[0]-S.pos[0])**2+(U[1]+1-S.pos[1])**2+(U[2]-S.pos[2])**2<S.radius*S.radius)?Math.max(u.hearError*3,2.5):u.hearError)*q*h.next();',
    why: "A step or shot heard from inside a smoke is placed with three times the bot's usual hearing error (at least 2.5 m), so a sharp-eared pro bot no longer knows exactly where in the smoke you are.",
  },

  {
    id: 'P35', title: 'Host-side command sanitizer for network input',
    marker: 'function _foAC(sim,c,id){',
    before: 'function vT({data:n,map:e,seed:t=1,players:i,options:vO={}}){',
    after: 'function _foAC(sim,c,id){try{if(!sim||!c||typeof c!="object")return c;let st=sim.state,ac=sim._ac||(sim._ac={tick:0,flags:0,players:{},events:[]}),s=ac.players[id]||(ac.players[id]={yaw:null,pitch:null,turns:0,bad:0,maxTurn:0});ac.tick++;let bad=false,y=+c.yaw,p=+c.pitch;if(!isFinite(y)){y=s.yaw==null?0:s.yaw;bad=true}if(!isFinite(p)){p=0;bad=true}p=Math.max(-1.55,Math.min(1.55,p));if(s.yaw!=null){let d=((y-s.yaw+Math.PI)%(2*Math.PI)+2*Math.PI)%(2*Math.PI)-Math.PI,a=Math.abs(d);if(a>s.maxTurn)s.maxTurn=a;if(a>3){y=s.yaw+(d>0?3:-3);s.turns++;ac.flags++;if(ac.events.length<64)ac.events.push({tick:ac.tick,player:id,kind:"turn",rad:+a.toFixed(3)})}}c.yaw=y;c.pitch=p;s.yaw=y;s.pitch=p;let f=+c.fwd,x=+c.strafe;if(!isFinite(f)||f<-1||f>1){f=Math.max(-1,Math.min(1,isFinite(f)?f:0));bad=true}if(!isFinite(x)||x<-1||x>1){x=Math.max(-1,Math.min(1,isFinite(x)?x:0));bad=true}c.fwd=f;c.strafe=x;let b=+c.buttons;if(!isFinite(b)||(b|0)!==b||(b&~255)!==0){b=Math.max(0,Math.min(255,(isFinite(b)?b:0)|0));bad=true}c.buttons=b;if(c.select!=null&&typeof c.select!="string"){c.select=null;bad=true}if(c.buy!=null&&(!Array.isArray(c.buy)||c.buy.length>8)){c.buy=Array.isArray(c.buy)?c.buy.slice(0,8):null;bad=true}if(bad){s.bad++;ac.flags++;if(ac.events.length<64)ac.events.push({tick:ac.tick,player:id,kind:"input"})}return c}catch(e){return c}}function _foACReport(sim){return sim&&sim._ac?{flags:sim._ac.flags,tick:sim._ac.tick,players:sim._ac.players,events:sim._ac.events.slice(0,64)}:null}function vT({data:n,map:e,seed:t=1,players:i,options:vO={}}){',
    why: 'M0. Network input is untrusted: every remote command goes through _foAC before the host hands it to sim.step. It enforces hard invariants that a real client can never violate: finite yaw/pitch, at most 3 rad of view rotation per 60 Hz tick (i.e. no single-tick 180 degree snap), fwd/strafe in [-1,1], buttons inside the 8 known bits, and a bounded buy list. Violations are clamped, not dropped, and counted in sim._ac (readable with _foACReport) so a host can inspect them. Nothing in the classic bot path changes: bots never pass through this function and sim.step is untouched.',
  },
  {
    id: 'P36', title: 'Sanitize the remote player command on the host',
    before: 'se&&(se.fillCommands?se.fillCommands(A):A[se.remoteId]=se.nextCommand()),J.step(A)',
    after: 'se&&(se.fillCommands?se.fillCommands(A):A[se.remoteId]=_foAC(J,se.nextCommand(),se.remoteId)),J.step(A)',
    why: 'M0. Only the remote (guest) command is sanitized; the host local command and bot commands are produced by this client\'s own code. With no net object (single player, regression harness) the expression is unchanged.',
  },
  {
    id: 'P37', title: 'Wall-track telemetry for 1v1 aim',
    before: 'if(bad){s.bad++;ac.flags++;if(ac.events.length<64)ac.events.push({tick:ac.tick,player:id,kind:"input"})}return c}',
    after: 'if(bad){s.bad++;ac.flags++;if(ac.events.length<64)ac.events.push({tick:ac.tick,player:id,kind:"input"})}if((ac.tick&3)===0&&sim.canSee&&st.players.length===2){let pl=st.players[id],en=st.players[1-id];if(pl&&en&&pl.alive&&en.alive&&pl.team!==en.team){let ex=en.pos[0]-pl.pos[0],ey=en.pos[1]+1.55-pl.pos[1],ez=en.pos[2]-pl.pos[2],ln=Math.sqrt(ex*ex+ey*ey+ez*ez)||1,ax=-Math.sin(y)*Math.cos(p),ay=Math.sin(p),az=-Math.cos(y)*Math.cos(p),dot=(ax*ex+ay*ey+az*ez)/ln;if(dot>Math.cos(.05)){if(sim.canSee(pl,en)){s.onVisible=(s.onVisible||0)+1;s.hiddenRun=0}else{s.hiddenRun=(s.hiddenRun||0)+1;s.onHidden=(s.onHidden||0)+1;if(s.hiddenRun===45){s.wallTracks=(s.wallTracks||0)+1;if(ac.events.length<64)ac.events.push({tick:ac.tick,player:id,kind:"wallTrack",run:s.hiddenRun})}}}else s.hiddenRun=0}}return c}',
    why: 'M0. A cheat that tracks an enemy behind a wall is the signature of ESP plus aimbot. Every fourth tick the host checks whether the guest aim ray points within ~3 degrees of the opponent while sim.canSee is false; 45 consecutive such samples (3 s) are recorded as a wallTrack event and counted in sim._ac. This is telemetry only: it never changes the game, and a short pre-aim at a common angle does not reach the threshold.',
  },
  {
    id: 'P38', title: 'Cap commands per network message',
    before: 'l.onMessage=(M,_)=>{if(!(_.t!=="c"||!Array.isArray(_.c))){for(let g of _.c){',
    after: 'l.onMessage=(M,_)=>{if(!(_.t!=="c"||!Array.isArray(_.c))){if(_.c.length>16)_.c=_.c.slice(-16);for(let g of _.c){',
    why: 'M0. A guest controls the array length in a command message. Keeping the newest 16 entries is far above a normal batch (one command per tick, at most six catch-up ticks per frame) and stops a single message from forcing thousands of queue insertions.',
  },
  {
    id: 'P39', title: 'Cap the pending command queue',
    before: 'l.queue.length>l.stats.maxQueue&&(l.stats.maxQueue=l.queue.length)',
    after: 'l.queue.length>l.stats.maxQueue&&(l.stats.maxQueue=l.queue.length),l.queue.length>240&&(l.stats.dropped=(l.stats.dropped||0)+l.queue.length-240,l.queue.splice(0,l.queue.length-240))',
    why: 'M0. 240 entries is four seconds at 60 Hz; a normal queue is a handful. Beyond that the oldest inputs are stale and are dropped (and counted in stats.dropped) instead of growing without bound. The host still plays every command it keeps, in order.',
  },
  {
    id: 'P40', title: 'Bound lag compensation by measured RTT',
    before: 'let g=Math.max(a.tick-r,Math.min(a.tick,l.curVt)),R=Math.floor(g)',
    after: 'let _r=l.session&&typeof l.session.rtt=="number"&&isFinite(l.session.rtt)?Math.min(r,Math.max(3,Math.ceil(l.session.rtt*.03)+3)):r,g=Math.max(a.tick-_r,Math.min(a.tick,l.curVt)),R=Math.floor(g)',
    why: 'M0. The guest picks the rewind tick: curVt was clamped only to [tick-15, tick], so a modified client could resolve its shots against the host pose 250 ms in the past. The cap is now the measured one-way delay plus three ticks (maxRewind if the session does not expose rtt, which keeps the headless harnesses unchanged). Honest clients report a view tick inside that window, so their aim resolves exactly as before.',
  },
  {
    id: 'P41', title: 'Knife motion hook in the first-person rig',
    before: 'if(this.slashT>=0)if(this.slashT+=e,this.heavy){let ie=ft.heavy',
    after: 'if(this._foKn){let _o=this._foKn(e);_o&&(N+=_o[0],H+=_o[1],j+=_o[2],W+=_o[3],ee+=_o[4],re+=_o[5])}if(this.slashT>=0)if(this.slashT+=e,this.heavy){let ie=ft.heavy',
    why: 'The first-person rig adds up its pose offsets (fist x / y / z, pitch, yaw, roll) inside one function, so nothing outside could move the arm. If the rig carries a `_foKn` function it is now called once a frame with the frame time and its six numbers are added to the pose, just before the old slash code. src/meta/knife.js sets it and plays the knife draw, slashes, stab, hit reactions and inspect through it (and keeps slashT at -1, so the old slash motion never runs for the knife). Without the hook the rig behaves exactly as before. View only: the sim is not touched.',
  },
  {
    id: 'P42', title: 'Result card text for a match voided by the anti-cheat',
    before: 'same:()=>"',
    after: 'cheat:()=>"\\u68C0\\u6D4B\\u5230\\u4F5C\\u5F0A \\xB7 \\u8FD9\\u5C40\\u80DC\\u5229\\u4E0D\\u8BA1\\u6BB5\\u4F4D\\u5206",same:()=>"',
    why: 'The account keeps an "unscored" reason on a match and the result card looks the reason up in a table of texts; an unknown reason only says "this match is not scored". src/meta/anticheat.js enters a tainted win with the reason "cheat" (no rank points), and this adds its text: cheating was detected, a win in this match gives no rank points. View only.',
  },
  {
    id: 'P43', title: 'Mode hooks are taken off the global object',
    before: 'function _foH(){return typeof globalThis!="undefined"&&globalThis._foHooks||null}',
    after: 'var _foDv,_foHk;function _foDev(){if(_foDv===void 0)_foDv=typeof window=="undefined"||typeof location=="undefined"||/^(localhost|127\\.0\\.0\\.1|\\[::1\\])$/.test(location.hostname)&&!/[?&]seal\\b/.test(location.search);return _foDv}function _foPub(o){return _foDev()?o:{ready:!1}}function _foH(){if(typeof globalThis=="undefined")return null;if(_foDev())return globalThis._foHooks||null;if(!_foHk&&globalThis._foHooks){_foHk=globalThis._foHooks;try{delete globalThis._foHooks}catch(e){}}return _foHk||null}',
    why: 'Almost every cheat seen in reports was one line in the browser console: the game kept its whole client context on window. _foDev() is true in Node (tests) and on localhost without ?seal, where everything stays reachable for debugging. On the public site the hooks object of src/zombie/entry.js is read once, right after that script ran, kept in a module variable and removed from the global object.',
  },
  {
    id: 'P44', title: 'window.__game is an empty stub on the public site',
    before: 'window.__game={ctx:n.ctx,',
    after: 'window.__game=_foPub({ctx:n.ctx,',
    why: 'window.__game.ctx gave a console user the simulation, the weapon table and the input state. The loader (boot.js) only needs `ready`, which the stub keeps.',
  },
  {
    id: 'P45', title: 'window.__game stub, closing half',
    before: 'ready:!1},rc.has("auto")',
    after: 'ready:!1}),rc.has("auto")',
    why: 'Closes the call opened by P44.',
  },
  {
    id: 'P46', title: 'window.__net only in development',
    before: 'window.__net={get phase()',
    after: '(_foDev()?window:{}).__net={get phase()',
    why: 'The online session (link, engine, room) was reachable from the console: messages could be forged with one line.',
  },
  {
    id: 'P47', title: 'window.__account only in development',
    before: 'Ee.probe(e),window.__account=t}',
    after: 'Ee.probe(e),(_foDev()?window:{}).__account=t}',
    why: 'The rank account could be edited from the console.',
  },
  {
    id: 'P48', title: 'window.__ranked only in development',
    before: 'window.__ranked=Re}',
    after: '(_foDev()?window:{}).__ranked=Re}',
    why: 'Same for the matchmaking module, which also holds the client context.',
  },
  {
    id: 'P49', title: 'Result card text for a match ended because the other player cheated',
    before: 'cheat:()=>"',
    after: 'peercheat:()=>"\\u5BF9\\u624B\\u4F5C\\u5F0A \\xB7 \\u5BF9\\u5C40\\u4F5C\\u5E9F\\uFF0C\\u4E0D\\u6263\\u6BB5\\u4F4D\\u5206",cheat:()=>"',
    why: 'src/meta/anticheat.js ends a match on hard evidence against the other side and enters it with the reason "peercheat": no points lost. View only.',
  },
];
