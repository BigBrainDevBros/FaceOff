/*
 * src/meta/profiles.js - Crosshair & Control Profile Lab.
 * Provides live SVG crosshair preview on toggleable tactical backdrops,
 * 5 pro presets, 3 custom user slots, direct ctx.settings sync, and
 * checksum-verified FOXH: shareable crosshair export/import codes.
 */
(function (root) {
  "use strict";
  var M = root._foM, T = M.T;

  var CSS = [
    ".fm-xh-prev{position:relative;height:142px;border:2px solid #000;margin:8px 0 10px;display:flex;align-items:center;justify-content:center;overflow:hidden}",
    ".fm-xh-prev.dark{background:radial-gradient(circle,#263447,#101824)}",
    ".fm-xh-prev.light{background:radial-gradient(circle,#E6EEF7,#B8C8DC)}",
    ".fm-xh-prev.sand{background:radial-gradient(circle,#DEC9A8,#B2956C)}",
    ".fm-xh-bgs{position:absolute;right:8px;top:8px;display:flex;gap:4px}",
    ".fm-xh-bgs button{padding:3px 7px;border:1.5px solid #000;background:rgba(9,16,28,.82);color:#F2EBDC;font:800 10px/1 system-ui,sans-serif;cursor:pointer}",
    ".fm-xh-bgs button.on{background:#2FE0CF;color:#08121E}",
    ".fm-xh-presets{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0 10px}",
    ".fm-xh-presets button{padding:5px 9px;border:2px solid #000;background:#122036;color:#F2EBDC;font:700 11px/1 system-ui,sans-serif;cursor:pointer}",
    ".fm-xh-presets button:hover{border-color:#2FE0CF}",
    ".fm-xh-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:8px 0}",
    ".fm-xh-ctrl{background:#122036;border:2px solid #000;padding:7px 10px;font:700 12px/1.2 system-ui,sans-serif}",
    ".fm-xh-ctrl label{display:flex;justify-content:space-between;color:#BFD3EA;margin-bottom:4px}",
    ".fm-xh-ctrl input[type=range]{width:100%}",
    ".fm-xh-code{display:flex;gap:6px;margin-top:8px}",
    ".fm-xh-code input{flex:1;padding:6px 8px;background:#091322;color:#2FE0CF;border:1.5px solid rgba(255,255,255,.22);font:700 12px/1 monospace}"
  ].join("");

  var PRESETS = [
    { id: "pro_dyn",  zh: "竞技动态绿", en: "Pro Dynamic",  cfg: { crosshairStyle: "dynamic", crosshairColor: "#3DFF7A", crosshairDot: false, crosshairLen: 6, crosshairThick: 2, crosshairGap: 3, crosshairOutline: true } },
    { id: "static_c", zh: "经典静态青", en: "Crisp Static", cfg: { crosshairStyle: "classic", crosshairColor: "#00E5FF", crosshairDot: false, crosshairLen: 5, crosshairThick: 2, crosshairGap: 2, crosshairOutline: true } },
    { id: "micro_dot",zh: "精准微点",   en: "Micro Dot",    cfg: { crosshairStyle: "classic", crosshairColor: "#FFD21F", crosshairDot: true,  crosshairLen: 0, crosshairThick: 2, crosshairGap: 0, crosshairOutline: true } },
    { id: "sniper_x", zh: "细线十字",   en: "Fine Cross",   cfg: { crosshairStyle: "classic", crosshairColor: "#FFFFFF", crosshairDot: false, crosshairLen: 9, crosshairThick: 1, crosshairGap: 1, crosshairOutline: true } },
    { id: "neon_pk",  zh: "高反差粉",   en: "High-Contrast",cfg: { crosshairStyle: "dynamic", crosshairColor: "#FF4FD8", crosshairDot: true,  crosshairLen: 5, crosshairThick: 2, crosshairGap: 4, crosshairOutline: true } }
  ];

  var COLORS = ["#3DFF7A", "#00E5FF", "#FFD21F", "#FF4FD8", "#FFFFFF", "#FF4B3E"];

  function clamp(v, lo, hi, def) {
    var n = Number(v);
    if (!Number.isFinite(n)) return def;
    return Math.max(lo, Math.min(hi, Math.round(n)));
  }

  function sanitize(raw) {
    var r = raw || {};
    var st = r.crosshairStyle === "classic" || r.crosshairStyle === "dynamic" ? r.crosshairStyle : "dynamic";
    var col = typeof r.crosshairColor === "string" && /^#[0-9A-Fa-f]{6}$/.test(r.crosshairColor) ? r.crosshairColor.toUpperCase() : "#3DFF7A";
    return {
      crosshairStyle: st,
      crosshairColor: col,
      crosshairDot: !!r.crosshairDot,
      crosshairLen: clamp(r.crosshairLen, 0, 20, 6),
      crosshairThick: clamp(r.crosshairThick, 1, 6, 2),
      crosshairGap: clamp(r.crosshairGap, 0, 16, 3),
      crosshairOutline: r.crosshairOutline !== false
    };
  }

  function ensure() {
    if (!M.data.profiles || typeof M.data.profiles !== "object") {
      M.data.profiles = { active: sanitize(PRESETS[0].cfg), slots: [null, null, null] };
    }
    if (!Array.isArray(M.data.profiles.slots)) M.data.profiles.slots = [null, null, null];
    M.data.profiles.active = sanitize(M.data.profiles.active);
    return M.data.profiles;
  }

  function readLive() {
    var s = M.ctx && M.ctx.settings;
    if (!s || !s.get) return ensure().active;
    return sanitize({
      crosshairStyle: s.get("crosshairStyle"),
      crosshairColor: s.get("crosshairColor"),
      crosshairDot: s.get("crosshairDot"),
      crosshairLen: s.get("crosshairLen"),
      crosshairThick: s.get("crosshairThick"),
      crosshairGap: s.get("crosshairGap"),
      crosshairOutline: s.get("crosshairOutline")
    });
  }

  function apply(cfg) {
    var clean = sanitize(cfg);
    ensure().active = clean;
    M.save();
    var s = M.ctx && M.ctx.settings;
    if (s && s.set) {
      var keys = Object.keys(clean);
      for (var i = 0; i < keys.length; i++) s.set(keys[i], clean[keys[i]]);
    }
    return clean;
  }

  function checksum(str) {
    var h = 5381;
    for (var i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) >>> 0;
    return (h >>> 0).toString(36).slice(0, 5);
  }

  function exportCode(cfg) {
    var c = sanitize(cfg || readLive());
    var body = [
      c.crosshairStyle === "classic" ? "C" : "D",
      c.crosshairColor.slice(1),
      c.crosshairDot ? 1 : 0,
      c.crosshairLen,
      c.crosshairThick,
      c.crosshairGap,
      c.crosshairOutline ? 1 : 0
    ].join("-");
    return "FOXH:" + body + ":" + checksum(body);
  }

  function importCode(code) {
    try {
      var s = String(code || "").trim();
      if (s.indexOf("FOXH:") !== 0) return { ok: false, reason: "prefix" };
      var parts = s.split(":");
      if (parts.length !== 3 || checksum(parts[1]) !== parts[2]) return { ok: false, reason: "checksum" };
      var f = parts[1].split("-");
      if (f.length !== 7 || !/^[0-9A-Fa-f]{6}$/.test(f[1])) return { ok: false, reason: "format" };
      var cfg = apply({
        crosshairStyle: f[0] === "C" ? "classic" : "dynamic",
        crosshairColor: "#" + f[1],
        crosshairDot: f[2] === "1",
        crosshairLen: +f[3],
        crosshairThick: +f[4],
        crosshairGap: +f[5],
        crosshairOutline: f[6] === "1"
      });
      return { ok: true, cfg: cfg };
    } catch (e) {
      return { ok: false, reason: "parse" };
    }
  }

  function svgPreview(cfg) {
    var c = sanitize(cfg), cx = 90, cy = 60, g = c.crosshairGap + 2, l = c.crosshairLen * 1.5, t = c.crosshairThick;
    var stroke = c.crosshairOutline ? " stroke='#000' stroke-width='1.4' paint-order='stroke'" : "";
    var rects = "";
    if (l > 0) {
      rects += "<rect x='" + (cx - t / 2) + "' y='" + (cy - g - l) + "' width='" + t + "' height='" + l + "' fill='" + c.crosshairColor + "'" + stroke + "/>";
      rects += "<rect x='" + (cx - t / 2) + "' y='" + (cy + g) + "' width='" + t + "' height='" + l + "' fill='" + c.crosshairColor + "'" + stroke + "/>";
      rects += "<rect x='" + (cx - g - l) + "' y='" + (cy - t / 2) + "' width='" + l + "' height='" + t + "' fill='" + c.crosshairColor + "'" + stroke + "/>";
      rects += "<rect x='" + (cx + g) + "' y='" + (cy - t / 2) + "' width='" + l + "' height='" + t + "' fill='" + c.crosshairColor + "'" + stroke + "/>";
    }
    if (c.crosshairDot) {
      rects += "<rect x='" + (cx - t / 2) + "' y='" + (cy - t / 2) + "' width='" + t + "' height='" + t + "' fill='" + c.crosshairColor + "'" + stroke + "/>";
    }
    return "<svg width='180' height='120' viewBox='0 0 180 120'>" + rects + "</svg>";
  }

  function open() {
    var bg = "dark", cur = readLive();
    var dlg = M.modal("");
    function draw() {
      var code = exportCode(cur);
      var pBtns = PRESETS.map(function (pr) {
        return "<button data-pre='" + pr.id + "'>" + M.esc(T(pr.zh, pr.en)) + "</button>";
      }).join("");
      var cBtns = COLORS.map(function (hex) {
        return "<button data-col='" + hex + "' style='width:22px;height:22px;padding:0;background:" + hex + ";border:2px solid " + (cur.crosshairColor === hex ? "#fff" : "#000") + "'></button>";
      }).join("");

      dlg.box.innerHTML =
        "<h2>" + T("准星与操控实验室", "Crosshair & Profile Lab") + "<small>CROSSHAIR</small></h2>" +
        "<div class='fm-xh-prev " + bg + "'>" +
          svgPreview(cur) +
          "<div class='fm-xh-bgs'>" +
            "<button class='" + (bg === "dark" ? "on" : "") + "' data-bg='dark'>" + T("暗场", "Dark") + "</button>" +
            "<button class='" + (bg === "light" ? "on" : "") + "' data-bg='light'>" + T("亮场", "Light") + "</button>" +
            "<button class='" + (bg === "sand" ? "on" : "") + "' data-bg='sand'>" + T("沙色", "Sand") + "</button>" +
          "</div>" +
        "</div>" +
        "<div class='fm-xh-presets'>" + pBtns + "</div>" +
        "<div class='fm-xh-grid'>" +
          "<div class='fm-xh-ctrl'><label><span>" + T("线长", "Length") + "</span><b>" + cur.crosshairLen + "</b></label><input type='range' min='0' max='20' data-k='crosshairLen' value='" + cur.crosshairLen + "'></div>" +
          "<div class='fm-xh-ctrl'><label><span>" + T("粗细", "Thickness") + "</span><b>" + cur.crosshairThick + "</b></label><input type='range' min='1' max='6' data-k='crosshairThick' value='" + cur.crosshairThick + "'></div>" +
          "<div class='fm-xh-ctrl'><label><span>" + T("中心间距", "Gap") + "</span><b>" + cur.crosshairGap + "</b></label><input type='range' min='0' max='16' data-k='crosshairGap' value='" + cur.crosshairGap + "'></div>" +
          "<div class='fm-xh-ctrl'><label><span>" + T("配色", "Color") + "</span><b>" + cur.crosshairColor + "</b></label><div style='display:flex;gap:5px'>" + cBtns + "</div></div>" +
        "</div>" +
        "<div style='display:flex;gap:14px;flex-wrap:wrap;margin:6px 0;font:700 12px/1 system-ui'>" +
          "<label><input type='checkbox' data-b='crosshairDot'" + (cur.crosshairDot ? " checked" : "") + "> " + T("中心点", "Center Dot") + "</label>" +
          "<label><input type='checkbox' data-b='crosshairOutline'" + (cur.crosshairOutline ? " checked" : "") + "> " + T("黑色描边", "Outline") + "</label>" +
          "<label><input type='checkbox' data-b='dyn'" + (cur.crosshairStyle === "dynamic" ? " checked" : "") + "> " + T("动态扩散", "Dynamic Spread") + "</label>" +
        "</div>" +
        "<div class='fm-xh-code'><input class='fm-xh-in' value='" + M.esc(code) + "'><button class='fm-btn' data-a='copy'>" + T("复制", "Copy") + "</button><button class='fm-btn pri' data-a='import'>" + T("导入", "Import") + "</button></div>" +
        "<div class='fm-row' style='margin-top:10px'><button class='fm-btn' data-a='close'>" + T("关闭", "Close") + "</button></div>";
    }
    dlg.box.addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return;
      if (b.dataset.bg) { bg = b.dataset.bg; draw(); }
      else if (b.dataset.col) { cur = apply(Object.assign({}, cur, { crosshairColor: b.dataset.col })); draw(); }
      else if (b.dataset.pre) {
        for (var i = 0; i < PRESETS.length; i++) if (PRESETS[i].id === b.dataset.pre) { cur = apply(PRESETS[i].cfg); break; }
        M.sfx("select"); draw();
      } else if (b.dataset.a === "copy") {
        var inp = dlg.box.querySelector(".fm-xh-in");
        if (inp) { inp.select(); try { navigator.clipboard.writeText(inp.value); } catch (err) {} }
        M.toast(T("准星分享码已复制", "Crosshair code copied"));
      } else if (b.dataset.a === "import") {
        var inp2 = dlg.box.querySelector(".fm-xh-in");
        var res = importCode(inp2 ? inp2.value : "");
        if (res.ok) { cur = res.cfg; M.sfx("select"); M.toast(T("准星配置已导入", "Crosshair imported")); draw(); }
        else M.toast(T("准星分享码无效", "Invalid crosshair code"));
      } else if (b.dataset.a === "close") dlg.close();
    });
    dlg.box.addEventListener("input", function (e) {
      var t = e.target; if (!t || !t.dataset.k) return;
      var next = Object.assign({}, cur);
      next[t.dataset.k] = +t.value;
      cur = apply(next);
      draw();
    });
    dlg.box.addEventListener("change", function (e) {
      var t = e.target; if (!t || !t.dataset.b) return;
      var next = Object.assign({}, cur);
      if (t.dataset.b === "dyn") next.crosshairStyle = t.checked ? "dynamic" : "classic";
      else next[t.dataset.b] = !!t.checked;
      cur = apply(next);
      draw();
    });
    draw();
  }

  M.profiles = {
    ensure: ensure,
    readLive: readLive,
    apply: apply,
    exportCode: exportCode,
    importCode: importCode,
    open: open,
    PRESETS: PRESETS
  };

  M.register({
    install: function () { M.css(CSS); ensure(); }
  });
})(typeof globalThis !== "undefined" ? globalThis : window);
