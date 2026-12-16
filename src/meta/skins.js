/*
 * src/meta/skins.js - gun paints (the wardrobe).
 *
 * Every gun geometry marks its signature colour in the per-vertex `pbr` attribute
 * (second component 2 = paint, 3 = a colour paints leave alone, third component 1 = the
 * thin accent strip). A paint
 * recolours exactly those vertices, so it works on the base guns and on the
 * code-built zombie guns alike and changes nothing but colour.
 *
 * A paint is bought once with shells and can then be put on any gun. It is local:
 * the geometry is shared per weapon id, so in this browser every copy of that gun
 * (yours, a bot's, one on the floor) shows your paint; other players do not see it.
 */
(function (root) {
  "use strict";
  var M = root._foM, T = M.T;
  function lin(c) { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
  function rgb(h) { return [lin((h >> 16) & 255), lin((h >> 8) & 255), lin(h & 255)]; }
  // id, names, price, body colour, accent strip colour
  var PAINTS = [
    { id: "stock", zh: "原厂", en: "Factory", price: 0, body: null, accent: null },
    { id: "sand", zh: "沙漠黄", en: "Desert Sand", price: 200, body: 0xcaa35a, accent: 0xfff1c9 },
    { id: "jungle", zh: "丛林绿", en: "Jungle", price: 200, body: 0x4f7a3a, accent: 0xc8f08a },
    { id: "ocean", zh: "深海蓝", en: "Deep Sea", price: 300, body: 0x1f4f9a, accent: 0x6fe3ff },
    { id: "sakura", zh: "樱花粉", en: "Sakura", price: 300, body: 0xf29bb6, accent: 0xffffff },
    { id: "lava", zh: "熔岩橙", en: "Lava", price: 400, body: 0xe2521c, accent: 0xffd166 },
    { id: "snow", zh: "雪地白", en: "Arctic", price: 400, body: 0xe9eef2, accent: 0x2fe0cf },
    { id: "neon", zh: "霓虹紫", en: "Neon", price: 600, body: 0x7b3fe4, accent: 0x39ff9c },
    { id: "blackgold", zh: "黑金", en: "Black Gold", price: 900, body: 0x16161a, accent: 0xffc23a },
    { id: "cyber_prism", zh: "赛博棱镜", en: "Cyber Prism", price: 750, body: 0x16d6e8, body2: 0x8a3ffc, accent: 0x4cffb3, pattern: "gradient" },
    { id: "crimson_carbon", zh: "绯红碳纤", en: "Crimson Carbon", price: 1100, body: 0x1a1d24, body2: 0x2f3644, accent: 0xf03a47, pattern: "carbon" }
  ];
  var byId = {}; PAINTS.forEach(function (p) { byId[p.id] = p; });
  var orig = {}; // weapon id -> { geo, color: Float32Array copy }

  function weapons() { try { return M.ctx.modules.characters.assets.weapons; } catch (e) { return null; } }
  function paintable(g) {
    var p = g && g.attributes && g.attributes.pbr; if (!p) return 0;
    var n = 0; for (var i = 0; i < p.count; i++) if (p.array[i * 3 + 1] > 1.5 && p.array[i * 3 + 1] < 2.5) n++;
    return n;
  }
  function guns() { // weapon ids that have a paint area, in menu order
    var w = weapons(), out = [];
    if (w) Object.keys(w).forEach(function (id) { if (w[id] && w[id].geometry && paintable(w[id].geometry)) out.push(id); });
    return out;
  }
  function gunName(id) {
    var d = M.ctx && M.ctx.DATA && M.ctx.DATA.weapons && M.ctx.DATA.weapons[id], Z = root._foZ;
    if (Z && Z.data && Z.data.ITEM_NAMES && Z.data.ITEM_NAMES[id] && Z.lib) return Z.lib.T(Z.data.ITEM_NAMES[id]);
    return (d && d.name) || id.toUpperCase();
  }
  function applyOne(id) {
    var w = weapons(), e = w && w[id], g = e && e.geometry; if (!g || !g.attributes.color || !g.attributes.pbr) return;
    var col = g.attributes.color, pbr = g.attributes.pbr;
    if (!orig[id] || orig[id].geo !== g) orig[id] = { geo: g, color: new Float32Array(col.array) };
    var p = byId[M.data.equip[id]] || byId.stock, src = orig[id].color, i;
    if (!owned(p.id)) p = byId.stock; // e.g. picked while signed in as the developer, then signed out
    if (!p.body) { col.array.set(src); col.needsUpdate = true; return; }
    var b = rgb(p.body), b2 = p.body2 ? rgb(p.body2) : b, a = rgb(p.accent), pos = g.attributes.position;
    for (i = 0; i < col.count; i++) {
      var paint = pbr.array[i * 3 + 1] > 1.5 && pbr.array[i * 3 + 1] < 2.5, strip = pbr.array[i * 3 + 2] > 0.5;
      if (paint) {
        var mixT = 0;
        if (pos && p.pattern === "gradient") {
          mixT = Math.max(0, Math.min(1, (pos.array[i * 3 + 2] + 0.35) / 0.7));
        } else if (pos && p.pattern === "carbon") {
          var u = Math.floor((pos.array[i * 3] + pos.array[i * 3 + 2]) * 48);
          var v = Math.floor((pos.array[i * 3 + 1] - pos.array[i * 3 + 2]) * 48);
          mixT = ((u ^ v) & 1) ? 0.85 : 0.0;
        }
        col.array[i * 3] = b[0] + (b2[0] - b[0]) * mixT;
        col.array[i * 3 + 1] = b[1] + (b2[1] - b[1]) * mixT;
        col.array[i * 3 + 2] = b[2] + (b2[2] - b[2]) * mixT;
      } else if (strip) {
        col.array[i * 3] = a[0]; col.array[i * 3 + 1] = a[1]; col.array[i * 3 + 2] = a[2];
      } else {
        col.array[i * 3] = src[i * 3]; col.array[i * 3 + 1] = src[i * 3 + 1]; col.array[i * 3 + 2] = src[i * 3 + 2];
      }
    }
    col.needsUpdate = true;
  }
  function refresh() { guns().forEach(applyOne); }
  // put the paint of weapon `id` on any other geometry built with the same attributes
  // (the moving parts of a knife, which are separate meshes in first person)
  function tint(g, id) {
    if (!g || !g.attributes || !g.attributes.color || !g.attributes.pbr) return;
    var col = g.attributes.color, pbr = g.attributes.pbr, p = byId[M.data.equip[id]] || byId.stock;
    if (!owned(p.id)) p = byId.stock;
    if (!g.userData._fmColor) g.userData._fmColor = new Float32Array(col.array);
    var src = g.userData._fmColor, b = p.body ? rgb(p.body) : null, b2 = p.body2 ? rgb(p.body2) : b, a = p.body ? rgb(p.accent) : null, pos = g.attributes.position;
    for (var i = 0; i < col.count; i++) {
      var paint = b && pbr.array[i * 3 + 1] > 1.5 && pbr.array[i * 3 + 1] < 2.5, strip = b && pbr.array[i * 3 + 2] > 0.5;
      if (paint) {
        var mixT = 0;
        if (pos && p.pattern === "gradient") mixT = Math.max(0, Math.min(1, (pos.array[i * 3 + 2] + 0.25) / 0.5));
        else if (pos && p.pattern === "carbon") mixT = (((Math.floor((pos.array[i * 3] + pos.array[i * 3 + 2]) * 48)) ^ (Math.floor((pos.array[i * 3 + 1] - pos.array[i * 3 + 2]) * 48))) & 1) ? 0.85 : 0;
        col.array[i * 3] = b[0] + (b2[0] - b[0]) * mixT; col.array[i * 3 + 1] = b[1] + (b2[1] - b[1]) * mixT; col.array[i * 3 + 2] = b[2] + (b2[2] - b[2]) * mixT;
      } else if (strip) {
        col.array[i * 3] = a[0]; col.array[i * 3 + 1] = a[1]; col.array[i * 3 + 2] = a[2];
      } else {
        col.array[i * 3] = src[i * 3]; col.array[i * 3 + 1] = src[i * 3 + 1]; col.array[i * 3 + 2] = src[i * 3 + 2];
      }
    }
    col.needsUpdate = true;
  }
  function owned(pid) { return (M.dev && M.dev.on()) || M.data.paints.indexOf(pid) >= 0; } // the developer account owns every paint
  // a guest buys at once (true / false). An account's shells are the server's: use purchase().
  function buy(pid) {
    var p = byId[pid]; if (!p || owned(pid)) return false;
    if (!M.wallet.spend(p.price)) { if (!M.wallet.server()) M.toast(M.fmt(T("弹壳不够，还差 {n}", "Not enough shells, {n} short"), { n: p.price - M.data.shells })); return false; }
    M.data.paints.push(pid); M.save(); M.sfx("buy_ok");
    return true;
  }
  // what the wardrobe uses: resolves to true when the paint is owned afterwards
  function purchase(pid) {
    var p = byId[pid]; if (!p) return Promise.resolve(false);
    if (owned(pid)) return Promise.resolve(true);
    if (!M.wallet.server()) return Promise.resolve(buy(pid));
    return M.wallet.buy("paint", pid, p.price).then(function (r) {
      if (!r.ok) { M.toast(r.msg); return false; }
      M.sfx("buy_ok");
      return true;
    });
  }
  function equip(gun, pid) {
    if (!owned(pid)) return;
    if (pid === "stock") delete M.data.equip[gun]; else M.data.equip[gun] = pid;
    M.save(); applyOne(gun);
    if (gun === "knife" && M.knife) M.knife.apply(); // its moving parts carry the paint too
  }
  function equipAll(pid) { guns().forEach(function (g) { equip(g, pid); }); }

  // ---- wardrobe panel -----------------------------------------------------------
  function hex(h) { return "#" + ("000000" + h.toString(16)).slice(-6); }
  function open() {
    var sel = null, busy = false, dlg = M.modal("", function () {});
    var list = guns(); sel = list[0] || null;
    function draw() {
      var html = "<h2>" + T("衣柜", "Wardrobe") + "<small>GUN PAINTS</small></h2>" +
        "<p>" + T("用弹壳换涂装。涂装只改颜色，不改任何数值；买一次就能刷在任意一把枪上。只在你这台设备上显示。", "Trade shells for paints. A paint only changes colour, never stats; buy it once and put it on any gun. Shown on this device only.") +
        " <b style='color:#FFD166'>" + M.data.shells + " " + T("弹壳", "shells") + "</b></p>";
      if (!list.length) html += "<p>" + T("枪械模型还没载入，进一局游戏后再来。", "Gun models are not loaded yet; play a match first.") + "</p>";
      html += "<div class='fm-row'>" + list.map(function (g) {
        var p = byId[M.data.equip[g]] || byId.stock;
        return "<button class='fm-btn" + (g === sel ? " pri" : "") + "' data-gun='" + g + "'>" + M.esc(gunName(g)) + (p.body ? " <span style='display:inline-block;width:10px;height:10px;background:" + hex(p.body) + ";border:1px solid #000;vertical-align:middle'></span>" : "") + "</button>";
      }).join("") + "</div>";
      if (sel) {
        html += "<div class='fm-row' style='margin-top:20px'>" + PAINTS.map(function (p) {
          var have = owned(p.id), on = (M.data.equip[sel] || "stock") === p.id;
          return "<button class='fm-btn' data-paint='" + p.id + "' style='min-width:150px;text-align:left;" + (on ? "outline:3px solid #2FE0CF;" : "") + "'>" +
            "<span style='display:inline-block;width:38px;height:22px;margin-right:10px;vertical-align:middle;border:2px solid #000;background:" + (p.body ? "linear-gradient(90deg," + hex(p.body) + " 72%," + hex(p.accent) + " 72%)" : "repeating-linear-gradient(45deg,#2a3344 0 5px,#16233a 5px 10px)") + "'></span>" +
            M.esc(T(p.zh, p.en)) + "<br><small style='opacity:.7;font-weight:500;letter-spacing:.04em'>" + (on ? T("使用中", "equipped") : have ? T("已拥有 · 点击使用", "owned · click to use") : p.price + " " + T("弹壳", "shells")) + "</small></button>";
        }).join("") + "</div>";
        html += "<div class='fm-row'><button class='fm-btn' data-all='1'>" + T("把这款涂装刷到所有枪上", "Use this paint on every gun") + "</button><button class='fm-btn' data-close='1'>" + T("关闭", "Close") + "</button></div>";
      } else html += "<div class='fm-row'><button class='fm-btn' data-close='1'>" + T("关闭", "Close") + "</button></div>";
      if (M.knife) html += M.knife.panel();
      dlg.box.innerHTML = html;
    }
    dlg.box.addEventListener("click", function (e) {
      var t = e.target.closest("button"); if (!t) return;
      if (t.dataset.close) return dlg.close();
      if (t.dataset.gun) { sel = t.dataset.gun; return draw(); }
      if (t.dataset.knife && M.knife) { M.knife.click(t.dataset.knife).then(function () { list = guns(); draw(); }); return; }
      if (t.dataset.all && sel) { equipAll(M.data.equip[sel] || "stock"); M.toast(T("已刷到所有枪上", "Applied to every gun")); return draw(); }
      if (t.dataset.paint && sel) {
        var pid = t.dataset.paint, gun = sel;
        if (busy) return;
        busy = true;
        purchase(pid).then(function (got) { busy = false; if (got) equip(gun, pid); draw(); });
      }
    });
    draw();
  }

  M.skins = { PAINTS: PAINTS, guns: guns, refresh: refresh, tint: tint, open: open, buy: buy, purchase: purchase, equip: equip, owned: owned };
  // weapon geometries exist once the first match has loaded its assets; re-apply on every match start
  M.register({ install: function () { setTimeout(refresh, 0); }, onMatchStart: refresh });
})(typeof globalThis !== "undefined" ? globalThis : window);
