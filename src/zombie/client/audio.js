/*
 * src/zombie/client/audio.js - zombie mode sound effects.
 *
 * Everything is synthesized with the Web Audio API (oscillators, generated
 * noise buffers, filters, envelopes); no sample files. Output goes to the
 * game's own SFX bus (ctx.audio.engine.bus.sfx on ctx.audio.engine.ac) so the
 * player's volume settings apply. If that is missing a private AudioContext is
 * created lazily and scaled by the "volume" / "sfxVolume" settings.
 *
 * Cost control: a global cap on live one-shot voices, a cap on simultaneous
 * groans (nearest first), per-sound rate limits, and a hard distance cutoff.
 */
(function (Z) {
  "use strict";
  var A = {
    ctx: null, ac: null, dest: null, own: false, gen: 0, active: false, noise: null, brown: null,
    voices: 0, last: {}, groanT: 2, groans: [], loops: { fire: {}, decoy: {} }, train: null,
    alarm: null, heart: null, L: { x: 0, y: 0, z: 0, rx: 1, rz: 0 }, t: 0
  };
  var MAX_VOICES = 28, MAX_GROANS = 6, MAX_FIRE = 4, MAX_DECOY = 3, FAR = 60;

  function rnd(a, b) { return a + Math.random() * (b - a); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  // ---------- context / routing ----------
  function getAC() {
    try {
      var c = A.ctx, eng = c && c.audio && c.audio.engine;
      if (eng && eng.ac && eng.bus && eng.bus.sfx) {
        if (A.ac !== eng.ac) { A.ac = eng.ac; A.dest = eng.bus.sfx; A.own = false; A.noise = A.brown = null; }
      } else if (!A.ac || !A.own) {
        var AC = (typeof window !== "undefined" && (window.AudioContext || window.webkitAudioContext)) || (typeof globalThis !== "undefined" && globalThis.AudioContext);
        if (!AC) return null;
        A.ac = new AC(); A.own = true; A.noise = A.brown = null;
        A.dest = A.ac.createGain(); A.dest.connect(A.ac.destination);
      }
      if (A.own) {
        var s = c && c.settings, v = 1;
        try { var a = s && s.get("volume"), b = s && s.get("sfxVolume"); v = (typeof a === "number" ? a : 1) * (typeof b === "number" ? b : 1); } catch (e) {}
        A.dest.gain.value = v;
      }
      if (A.ac.state === "suspended" && A.ac.resume) { try { A.ac.resume(); } catch (e2) {} }
      return A.ac.state === "running" ? A.ac : null;
    } catch (e) { return null; }
  }

  function makeNoise(ac, brown) {
    var n = ac.sampleRate * 2, buf = ac.createBuffer(1, n, ac.sampleRate), d = buf.getChannelData(0), last = 0, i;
    for (i = 0; i < n; i++) {
      var w = Math.random() * 2 - 1;
      if (brown) { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; } else d[i] = w;
    }
    return buf;
  }
  function noiseBuf(ac, brown) {
    if (brown) return A.brown || (A.brown = makeNoise(ac, true));
    return A.noise || (A.noise = makeNoise(ac, false));
  }

  // ---------- listener / spatialisation ----------
  function updateListener() {
    var c = A.ctx, L = A.L, cam = c && c.camera, m;
    try {
      if (cam && cam.matrixWorld && cam.matrixWorld.elements) {
        m = cam.matrixWorld.elements; L.x = m[12]; L.y = m[13]; L.z = m[14];
        var l = Math.sqrt(m[0] * m[0] + m[2] * m[2]) || 1; L.rx = m[0] / l; L.rz = m[2] / l; return;
      }
      var st = c.sim.state, p = st.players[c.localId >= 0 ? c.localId : 0];
      if (p && p.pos) { L.x = p.pos[0]; L.y = p.pos[1]; L.z = p.pos[2]; L.rx = Math.cos(p.yaw || 0); L.rz = -Math.sin(p.yaw || 0); }
    } catch (e) {}
  }
  // Returns {g, p} gain factor and pan for a world position, or null if inaudible.
  function spat(pos, ref) {
    if (!pos) return { g: 1, p: 0 };
    var L = A.L, dx = pos[0] - L.x, dz = pos[2] - L.z, dy = (pos[1] || 0) - L.y;
    var d = Math.sqrt(dx * dx + dy * dy * 0.25 + dz * dz);
    if (d > FAR) return null;
    var g = (ref || 4) / ((ref || 4) + d * 0.9); g *= 1 - d / (FAR * 1.1);
    if (g < 0.01) return null;
    return { g: g, p: d < 0.5 ? 0 : clamp((dx * L.rx + dz * L.rz) / d, -1, 1) * 0.85, d: d };
  }
  function localId() { var c = A.ctx; return c && c.localId >= 0 ? c.localId : 0; }

  // ---------- voice building blocks ----------
  // A voice output: gain (+ optional stereo pan) into the sfx bus.
  function outNode(ac, pos, vol, ref) {
    var s = spat(pos, ref);
    if (!s || A.voices >= MAX_VOICES) return null;
    var g = ac.createGain(); g.gain.value = vol * s.g;
    var tail = g;
    if (ac.createStereoPanner && pos) { var p = ac.createStereoPanner(); p.pan.value = s.p; g.connect(p); tail = p; }
    tail.connect(A.dest);
    return { in: g, out: tail, spat: s };
  }
  function done(o, src, t1) {
    A.voices++;
    var gen = A.gen;
    src.onended = function () { A.voices = Math.max(0, A.voices - 1); try { o.out.disconnect(); o.in.disconnect(); } catch (e) {} };
    try { src.stop(t1 + 0.05); } catch (e2) {}
    void gen;
  }
  function env(g, t0, atk, dur, peak) {
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(peak, t0 + atk);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  }
  // Oscillator with pitch glide, optional filter and vibrato.
  function tone(ac, o, type, f0, f1, dur, peak, t0, opt) {
    opt = opt || {};
    var osc = ac.createOscillator(), g = ac.createGain(), n = osc;
    osc.type = type; osc.frequency.setValueAtTime(f0, t0);
    if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
    if (opt.lp) { var f = ac.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = opt.lp; f.Q.value = opt.q || 1; n.connect(f); n = f; }
    if (opt.vib) {
      var lfo = ac.createOscillator(), lg = ac.createGain();
      lfo.frequency.value = opt.vib; lg.gain.value = f0 * 0.06; lfo.connect(lg); lg.connect(osc.frequency);
      lfo.start(t0); lfo.stop(t0 + dur + 0.05);
    }
    n.connect(g); g.connect(o.in); env(g, t0, opt.atk || 0.01, dur, peak);
    osc.start(t0); done(o, osc, t0 + dur);
  }
  // Filtered noise burst.
  function burst(ac, o, ftype, f0, f1, q, dur, peak, t0, brown) {
    var src = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    src.buffer = noiseBuf(ac, brown); src.loop = true;
    f.type = ftype; f.Q.value = q; f.frequency.setValueAtTime(f0, t0);
    if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
    src.connect(f); f.connect(g); g.connect(o.in); env(g, t0, 0.004, dur, peak);
    src.start(t0, Math.random() * 1.5); done(o, src, t0 + dur);
  }
  function limited(key, gap) {
    var t = A.t;
    if (A.last[key] != null && t - A.last[key] < gap) return false;
    A.last[key] = t; return true;
  }
  function begin(pos, vol, ref) { // returns {ac,o,t} or null
    if (!A.active) return null;
    var ac = getAC(); if (!ac) return null;
    var o = outNode(ac, pos, vol, ref); if (!o) return null;
    return { ac: ac, o: o, t: ac.currentTime + 0.005 };
  }

  // ---------- sound recipes ----------
  function groan(pos, kind, vol) {
    var b = begin(pos, (vol || 1) * 0.5, kind === "boss" ? 14 : 5); if (!b) return;
    var ac = b.ac, o = b.o, t = b.t, base, dur, lp = 700;
    if (kind === "boss") { base = rnd(48, 62); dur = rnd(1.4, 1.9); lp = 420; }
    else if (kind === "runner") { base = rnd(120, 170); dur = rnd(0.5, 0.8); lp = 1500; }
    else { base = rnd(70, 105); dur = rnd(0.9, 1.5); }
    tone(ac, o, "sawtooth", base * 1.15, base * 0.75, dur, 0.9, t, { lp: lp, q: 3, vib: rnd(5, 9), atk: 0.12 });
    tone(ac, o, "square", base * 0.5, base * 0.4, dur, 0.4, t, { lp: lp * 0.5, atk: 0.15 });
    burst(ac, o, "bandpass", kind === "runner" ? 1800 : 600, 400, 2.5, dur, kind === "runner" ? 0.5 : 0.25, t); // rasp
  }
  function claw(pos, kind) {
    var b = begin(pos, 0.5, 4); if (!b) return;
    burst(b.ac, b.o, "bandpass", 3000, 900, 1.2, 0.18, 0.7, b.t);
    tone(b.ac, b.o, "sawtooth", kind === "boss" ? 90 : 190, 90, 0.25, 0.5, b.t + 0.04, { lp: 900, q: 4 });
  }
  function deathSnd(pos, kind, head) {
    var b = begin(pos, head ? 0.9 : 0.75, 5); if (!b) return;
    burst(b.ac, b.o, "lowpass", 600, 120, 0.8, 0.2, 1.2, b.t, true);
    tone(b.ac, b.o, "sine", 140, 45, 0.22, 1.0, b.t);
    // short gurgle
    tone(b.ac, b.o, "sawtooth", 150, 70, 0.5, 0.45, b.t + 0.05, { lp: 500, vib: 22, q: 6 });
    if (kind === "boss") tone(b.ac, b.o, "sine", 60, 28, 1.0, 1.0, b.t + 0.1);
  }
  function hitTick(pos, head) {
    var b = begin(pos, head ? 0.45 : 0.3, 6); if (!b) return;
    burst(b.ac, b.o, "bandpass", head ? 2200 : 1200, 500, 2, 0.05, 0.8, b.t);
    tone(b.ac, b.o, "sine", head ? 900 : 300, 120, 0.05, 0.4, b.t);
  }
  function roar(far, big) { // distant roar, no positional source
    var b = begin(null, (big ? 0.6 : 0.4) * (far ? 0.7 : 1), 4); if (!b) return;
    var d = big ? 2.4 : 1.6, f = big ? 55 : 80;
    tone(b.ac, b.o, "sawtooth", f * 1.5, f * 0.7, d, 0.9, b.t, { lp: 500, q: 2, vib: 7, atk: 0.35 });
    tone(b.ac, b.o, "sawtooth", f * 2.1, f, d, 0.5, b.t + 0.1, { lp: 700, vib: 9, atk: 0.4 });
    burst(b.ac, b.o, "bandpass", 450, 250, 1.5, d, 0.4, b.t, true);
  }
  function alarm(ac) { // warning klaxon: a few pulses, red-light feel
    var b = begin(null, 0.45, 4); if (!b) return;
    for (var i = 0; i < 4; i++) {
      var t = b.t + i * 0.7;
      tone(ac, b.o, "square", 520, 520, 0.28, 0.5, t, { lp: 1600, atk: 0.02 });
      tone(ac, b.o, "square", 780, 780, 0.28, 0.35, t + 0.3, { lp: 1600, atk: 0.02 });
    }
    roar(true, false);
  }
  function chime() {
    var b = begin(null, 0.35, 4); if (!b) return;
    var f = [523, 659, 784];
    for (var i = 0; i < f.length; i++) tone(b.ac, b.o, "sine", f[i], f[i], 0.7, 0.6, b.t + i * 0.09);
  }
  function boom(pos) {
    var b = begin(pos, 1.3, 10); if (!b) return;
    burst(b.ac, b.o, "lowpass", 900, 80, 0.7, 1.1, 1.3, b.t, true);
    tone(b.ac, b.o, "sine", 95, 28, 0.9, 1.4, b.t);
  }
  function fuse(pos) {
    var b = begin(pos, 0.5, 4); if (!b) return;
    burst(b.ac, b.o, "highpass", 5000, 5000, 0.7, 1.0, 0.35, b.t);
    for (var i = 0; i < 6; i++) tone(b.ac, b.o, "square", 1400, 1400, 0.05, 0.25, b.t + i * 0.16, { lp: 3000 });
  }
  function bellow(pos) {
    var b = begin(pos, 1.0, 14); if (!b) return;
    tone(b.ac, b.o, "sawtooth", 110, 45, 1.5, 1.0, b.t, { lp: 500, q: 3, vib: 6, atk: 0.2 });
    tone(b.ac, b.o, "square", 55, 38, 1.5, 0.6, b.t, { lp: 300, atk: 0.2 });
    burst(b.ac, b.o, "bandpass", 300, 200, 1.5, 1.4, 0.4, b.t, true);
  }
  function stomp(pos) {
    var b = begin(pos, 1.0, 12); if (!b) return;
    for (var i = 0; i < 5; i++) {
      tone(b.ac, b.o, "sine", 85, 30, 0.2, 1.0, b.t + i * 0.22);
      burst(b.ac, b.o, "lowpass", 400, 100, 0.7, 0.12, 0.7, b.t + i * 0.22, true);
    }
  }
  function heartbeat(count, vol) {
    var b = begin(null, vol, 4); if (!b) return;
    for (var i = 0; i < count; i++) {
      var t = b.t + i * 0.85;
      tone(b.ac, b.o, "sine", 70, 40, 0.16, 1.0, t);
      tone(b.ac, b.o, "sine", 62, 38, 0.18, 0.7, t + 0.2);
    }
  }
  function relief() {
    var b = begin(null, 0.3, 4); if (!b) return;
    tone(b.ac, b.o, "sine", 392, 392, 0.8, 0.5, b.t);
    tone(b.ac, b.o, "sine", 587, 587, 0.9, 0.5, b.t + 0.12);
    burst(b.ac, b.o, "highpass", 4000, 4000, 0.5, 0.5, 0.15, b.t);
  }
  function horn() { // two-tone diesel horn
    var b = begin(null, 0.7, 4); if (!b) return;
    tone(b.ac, b.o, "sawtooth", 311, 311, 1.8, 0.5, b.t, { lp: 1100, atk: 0.08 });
    tone(b.ac, b.o, "sawtooth", 392, 392, 1.8, 0.5, b.t, { lp: 1100, atk: 0.08 });
    tone(b.ac, b.o, "sawtooth", 156, 156, 1.8, 0.3, b.t, { lp: 500, atk: 0.1 });
  }
  function clank(pos, heavy, hiss) {
    var b = begin(pos, heavy ? 1.0 : 0.7, 8); if (!b) return;
    var f = heavy ? 180 : 260;
    tone(b.ac, b.o, "square", f, f * 0.9, 0.3, 0.45, b.t, { lp: 2400, q: 5 });
    tone(b.ac, b.o, "sine", f * 2.7, f * 2.5, 0.4, 0.3, b.t);
    burst(b.ac, b.o, "bandpass", 2500, 1500, 3, 0.08, 0.8, b.t);
    if (hiss) burst(b.ac, b.o, "highpass", 4500, 3000, 0.7, 1.2, 0.35, b.t + 0.15);
  }
  function glass(pos) {
    var b = begin(pos, 0.9, 8); if (!b) return;
    burst(b.ac, b.o, "highpass", 3500, 6000, 1, 0.35, 0.9, b.t);
    for (var i = 0; i < 7; i++) tone(b.ac, b.o, "sine", rnd(2500, 6000), rnd(2000, 4000), 0.1, 0.25, b.t + rnd(0, 0.35));
  }
  function crackle(pos, vol) { // one fire pop
    var b = begin(pos, vol, 5); if (!b) return;
    burst(b.ac, b.o, "bandpass", rnd(1500, 4500), 800, 2, rnd(0.015, 0.05), rnd(0.3, 0.9), b.t);
  }
  function decoyPop(pos) { // fake gunshot pop, or a beep
    var b = begin(pos, 0.6, 6); if (!b) return;
    if (Math.random() < 0.6) {
      burst(b.ac, b.o, "bandpass", 1800, 300, 0.8, 0.12, 1.0, b.t);
      tone(b.ac, b.o, "sine", 160, 60, 0.1, 0.7, b.t);
    } else tone(b.ac, b.o, "square", 1800, 1800, 0.08, 0.4, b.t, { lp: 3000 });
  }

  // ---------- hit / kill feedback ----------
  // body thud, head crack, armour clank; `vol` scales (other players' hits are quieter), `force` adds weight
  function hitBody(pos, vol, force) {
    var b = begin(pos, 0.62 * vol, 6); if (!b) return;
    var w = clamp(0.8 + (force || 0) * 0.05, 0.8, 1.3);
    burst(b.ac, b.o, "lowpass", 750, 140, 0.8, 0.1, 1.2 * w, b.t, true);
    tone(b.ac, b.o, "sine", 200, 52, 0.13, 1.1 * w, b.t);
    burst(b.ac, b.o, "bandpass", 1500, 500, 1.8, 0.045, 0.55, b.t + 0.004); // wet slap
  }
  function hitHead(pos, vol) {
    var b = begin(pos, 0.78 * vol, 8); if (!b) return;
    burst(b.ac, b.o, "highpass", 2600, 7500, 0.9, 0.07, 1.1, b.t);
    tone(b.ac, b.o, "triangle", 2300, 900, 0.09, 0.7, b.t);
    tone(b.ac, b.o, "sine", 720, 170, 0.12, 0.9, b.t);
    tone(b.ac, b.o, "sine", 3500, 3300, 0.2, 0.28, b.t + 0.005); // ping
  }
  function hitArmor(pos, vol) {
    var b = begin(pos, 0.7 * vol, 7); if (!b) return;
    tone(b.ac, b.o, "square", 930, 880, 0.14, 0.4, b.t, { lp: 2800, q: 6 });
    tone(b.ac, b.o, "sine", 2450, 2380, 0.26, 0.3, b.t);
    burst(b.ac, b.o, "bandpass", 3600, 2000, 3, 0.05, 0.9, b.t);
    tone(b.ac, b.o, "sine", 150, 70, 0.1, 0.5, b.t);
  }
  function hitSnd(kind, pos, vol, force) {
    if (!A.active) return;
    if (kind === "head") { if (limited("hh", 0.022)) hitHead(pos, vol); }
    else if (kind === "armor") { if (limited("ha", 0.06)) hitArmor(pos, vol); }
    else if (limited("hb", 0.055)) hitBody(pos, vol, force);
  }
  // local player's kill confirm: a bell whose pitch rises a step with every kill of the streak
  function killSnd(step, head, force) {
    if (!A.active) return;
    var b = begin(null, head ? 0.5 : 0.4, 4); if (!b) return;
    var f = 880 * Math.pow(2, clamp(step, 0, 9) * 2 / 12);
    tone(b.ac, b.o, "sine", f, f, head ? 0.5 : 0.32, 0.55, b.t);
    tone(b.ac, b.o, "triangle", f * 2, f * 2, 0.2, 0.22, b.t);
    if (head) tone(b.ac, b.o, "sine", f * 3, f * 3, 0.6, 0.2, b.t + 0.03);
    if (force > 5) tone(b.ac, b.o, "sine", 75, 30, 0.38, 1.0, b.t);
  }
  // headshot kill: the head pops. Louder and different from everything else
  function headPop(pos, vol) {
    if (!A.active) return;
    var b = begin(pos, 1.25 * (vol || 1), 12); if (!b) return;
    burst(b.ac, b.o, "highpass", 1500, 9000, 0.8, 0.14, 1.1, b.t);
    tone(b.ac, b.o, "sine", 520, 60, 0.2, 1.3, b.t);
    tone(b.ac, b.o, "square", 1300, 260, 0.1, 0.35, b.t, { lp: 3500 });
    tone(b.ac, b.o, "sine", 2700, 2600, 0.45, 0.3, b.t + 0.02);
    tone(b.ac, b.o, "sine", 4050, 3900, 0.35, 0.18, b.t + 0.04);
    burst(b.ac, b.o, "bandpass", 700, 300, 1.2, 0.18, 0.7, b.t + 0.04, true); // wet splat
  }
  function multikillSnd(count, blast) {
    if (!A.active) return;
    var b = begin(null, 0.6, 4); if (!b) return;
    var n = clamp(count, 2, 6), i, f0 = blast ? 330 : 440, ratio = [1, 1.25, 1.5, 1.875, 2, 2.5];
    for (i = 0; i < n; i++) tone(b.ac, b.o, "triangle", f0 * ratio[i], f0 * ratio[i], 0.22, 0.5, b.t + i * 0.065);
    var t1 = b.t + n * 0.065;
    tone(b.ac, b.o, "sawtooth", f0 * 2, f0 * 2, 0.55, 0.35, t1, { lp: 2400 });
    tone(b.ac, b.o, "sine", f0 * 3, f0 * 3, 0.7, 0.25, t1);
    tone(b.ac, b.o, "sine", 90, 38, 0.5, 1.1, b.t);
  }

  // ---------- loops (fire, train) ----------
  function mkLoop(ac, ftype, freq, q, brown) {
    var src = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(), p = ac.createStereoPanner ? ac.createStereoPanner() : null;
    src.buffer = noiseBuf(ac, brown); src.loop = true; f.type = ftype; f.frequency.value = freq; f.Q.value = q;
    g.gain.value = 0; src.connect(f); f.connect(g);
    if (p) { g.connect(p); p.connect(A.dest); } else g.connect(A.dest);
    src.start(0, Math.random() * 1.5);
    return { src: src, g: g, p: p, f: f };
  }
  function killLoop(l) {
    if (!l) return;
    try { l.g.gain.setTargetAtTime(0, A.ac.currentTime, 0.1); l.src.stop(A.ac.currentTime + 0.6); } catch (e) {}
    setTimeout(function () { try { l.g.disconnect(); if (l.p) l.p.disconnect(); } catch (e) {} }, 800);
  }
  function setLoopSpat(l, pos, vol, ref) {
    var s = spat(pos, ref), t = A.ac.currentTime;
    l.g.gain.setTargetAtTime(s ? vol * s.g : 0, t, 0.08);
    if (l.p && s) l.p.pan.setTargetAtTime(s.p, t, 0.08);
    return s;
  }
  function startFire(id, pos) {
    var ac = getAC(); if (!ac || !A.active) return;
    var n = 0, k; for (k in A.loops.fire) n++;
    var rec = { pos: pos, loop: null, next: 0 };
    if (n < MAX_FIRE) rec.loop = mkLoop(ac, "lowpass", 500, 0.7, true);
    A.loops.fire[id] = rec;
  }
  function startDecoy(id, pos) {
    var n = 0, k; for (k in A.loops.decoy) n++;
    if (n < MAX_DECOY) A.loops.decoy[id] = { pos: pos, next: 0 };
  }
  function endLoop(kind, id) {
    var r = A.loops[kind][id];
    if (r && r.loop) killLoop(r.loop);
    delete A.loops[kind][id];
  }

  // ---------- per-frame work ----------
  var _nearE = new Array(16), _nearD = new Float64Array(16);
  function nearestZombiePick(maxN) {
    var en = A.ctx.sim.state.enemies, L = A.L, i, e, d, k = 0, cap = Math.min(maxN, 16), maxD2 = FAR * FAR * 0.5;
    if (!en) return null;
    for (i = 0; i < en.length; i++) {
      e = en[i]; if (!e || e.st === "dead" || !e.pos) continue;
      d = (e.pos[0] - L.x) * (e.pos[0] - L.x) + (e.pos[2] - L.z) * (e.pos[2] - L.z);
      if (d > maxD2) continue;
      if (k < cap) {
        var j = k++;
        while (j > 0 && _nearD[j - 1] > d) { _nearD[j] = _nearD[j - 1]; _nearE[j] = _nearE[j - 1]; j--; }
        _nearD[j] = d; _nearE[j] = e;
      } else if (d < _nearD[cap - 1]) {
        var m = cap - 1;
        while (m > 0 && _nearD[m - 1] > d) { _nearD[m] = _nearD[m - 1]; _nearE[m] = _nearE[m - 1]; m--; }
        _nearD[m] = d; _nearE[m] = e;
      }
    }
    if (!k) return null;
    var pick = _nearE[Math.floor(Math.random() * Math.min(k, 8))];
    for (i = 0; i < k; i++) _nearE[i] = null;
    return pick;
  }
  function ambient(dt) {
    A.groanT -= dt;
    if (A.groanT > 0) return;
    A.groanT = rnd(1.8, 4.5);
    var pick = nearestZombiePick(12); if (!pick) return;
    var now = A.t; A.groans = A.groans.filter(function (t) { return now - t < 1.2; });
    if (A.groans.length >= MAX_GROANS) return;
    A.groans.push(now);
    groan(pick.pos, pick.type, 1);
  }
  function updateLoops(dt) {
    var k, r, ac = A.ac;
    for (k in A.loops.fire) {
      r = A.loops.fire[k];
      if (r.loop) setLoopSpat(r.loop, r.pos, 0.35, 5);
      r.next -= dt;
      if (r.next <= 0) { r.next = rnd(0.08, 0.35); if (Math.random() < 0.7) crackle(r.pos, 0.5); }
    }
    for (k in A.loops.decoy) {
      r = A.loops.decoy[k]; r.next -= dt;
      if (r.next <= 0) { r.next = rnd(0.35, 0.9); decoyPop(r.pos); }
    }
    // train: continuous rumble + rhythmic wheel clatter
    var zm = A.ctx.sim.state.zm, moving = !!(zm && zm.train && zm.train.moving);
    if (moving && !A.train && ac) A.train = { rumble: mkLoop(ac, "lowpass", 140, 0.7, true), next: 0, beat: 0, amp: 0 };
    var tr = A.train;
    if (tr) {
      tr.amp += ((moving ? 1 : 0) - tr.amp) * Math.min(1, dt * 0.8);
      tr.rumble.g.gain.setTargetAtTime(tr.amp * 0.5, ac.currentTime, 0.2);
      tr.next -= dt;
      if (tr.next <= 0 && tr.amp > 0.05) {
        tr.next = 0.19; tr.beat++;
        var b = begin(null, 0.22 * tr.amp, 4);
        if (b) {
          var accent = tr.beat % 4 === 0 ? 1.0 : 0.6;
          burst(ac, b.o, "bandpass", 900, 500, 1.5, 0.06, accent, b.t);
          tone(ac, b.o, "sine", 95, 55, 0.08, 0.6 * accent, b.t);
        }
      }
      if (!moving && tr.amp < 0.03) { killLoop(tr.rumble); A.train = null; }
    }
  }

  // ---------- borrowed gun recordings ----------
  var GUNS = {
    negev: { shot: "gun_ak47", rate: 0.80, db: 1.5, thump: true, rl: "ak47", rlRate: 0.86, tail: "gun_tail_rifle", shellEvery: 2, gap: 0.2 },
    p90: { shot: "gun_mac10", rate: 1.16, db: -1, thump: false, rl: "mac10", rlRate: 1.06, tail: "gun_tail_smg", shellEvery: 2, gap: 0.18 },
    elite: { shot: "gun_tec9", rate: 1.04, db: 0.5, thump: false, rl: "tec9", rlRate: 0.85, tail: "gun_tail_smg", shellEvery: 1, gap: 0.2 },
    nova: { shot: "gun_awp", rate: 0.82, db: 1.8, thump: true, rl: "ak47", rlRate: 0.96, tail: "gun_tail_rifle", shellEvery: 1, gap: 0.35 }
  };
  function engine() { var c = A.ctx; return c && c.audio && c.audio.engine && c.audio.engine.ready ? c.audio.engine : null; }
  function clearReload(who) {
    var l = A.reload && A.reload[who];
    if (l) { l.forEach(clearTimeout); A.reload[who] = []; }
  }
  function gunTail() { // called every frame: play the tail once the burst has stopped
    var st = A.gun; if (!st || !st.w) return;
    if (A.t - st.last < st.gap) return;
    if (st.n >= 4) { var eng = engine(); if (eng && eng.play) eng.play(st.tail, { db: -2 }); }
    st.w = null; st.n = 0;
  }

  // ---------- events ----------
  function bind(ctx) {
    var ev = ctx.sim && ctx.sim.events; if (!ev || !ev.on) return;
    var gen = A.gen;
    function on(name, fn) {
      ev.on(name, function (e) {
        if (gen !== A.gen || !A.active) return; // stale listener after stop
        try { fn(e || {}); } catch (err) {}
      });
    }
    // --- gunshots of the zombie-only guns ---
    // The base audio looks a shot up by weapon id ("gun_" + id) and has no recording for the
    // Negev or the P90, so both were silent. Borrow the closest recording through the game's
    // own engine (same mix, distance curve and occlusion as every other gun) and re-pitch it:
    // the Negev is the AK-47 pitched down with a synthesised low thump under it, the P90 the
    // MAC-10 pitched up. Reload sounds are borrowed the same way.
    on("weapon:fire", function (e) {
      var g = GUNS[e.weapon]; if (!g || e.melee) return;
      var eng = engine(); if (!eng || !eng.play) return;
      var self = e.playerId === localId(), n = e.shotIndex || 0;
      var rate = g.rate * (1 + ((n * 7) % 5 - 2) * 0.006); // a little movement so a long burst is not one note
      if (self) eng.play(g.shot, { rate: rate, db: g.db, tag: "self" });
      else eng.play(g.shot, { rate: rate, db: g.db, pos: e.origin });
      if (g.thump) {
        var b = begin(self ? null : e.origin, self ? 0.34 : 0.22, 6);
        if (b) { tone(b.ac, b.o, "sine", 118, 46, 0.10, 0.9, b.t); burst(b.ac, b.o, "lowpass", 700, 220, 0.7, 0.05, 0.45, b.t, true); }
      }
      if (self) {
        if (n % g.shellEvery === 0) eng.play("shell", { delay: 0.30 + Math.random() * 0.2 });
        // tail when a burst of 4+ ends, like the base automatic guns
        var st = A.gun || (A.gun = {}), now = A.t;
        st.n = st.w === e.weapon && now - st.last < g.gap ? st.n + 1 : 1; st.w = e.weapon; st.last = now; st.tail = g.tail; st.gap = g.gap;
      }
    });
    on("weapon:reloadStart", function (e) {
      var g = GUNS[e.weapon]; if (!g) return;
      var eng = engine(); if (!eng || !eng.play) return;
      var self = e.playerId === localId(), T = e.time || 3, who = e.playerId;
      clearReload(who);
      [["out", 0.14], ["in", 0.76], ["bolt", 0.90]].forEach(function (s) {
        var name = "rl_" + g.rl + "_" + s[0];
        if (eng.has && !eng.has(name)) return;
        var h = setTimeout(function () {
          if (gen !== A.gen || !A.active) return;
          var pl = null; try { pl = A.ctx.sim.state.players[who]; } catch (err) {}
          if (!pl || !pl.alive) return;
          if (self) eng.play(name, { rate: g.rlRate }); else eng.play(name, { rate: g.rlRate, pos: [pl.pos[0], pl.pos[1] + 1.1, pl.pos[2]], range: 14 });
        }, T * s[1] * 1000);
        (A.reload[who] || (A.reload[who] = [])).push(h);
      });
    });
    on("weapon:switch", function (e) { clearReload(e.playerId); });
    on("zombie:spawn", function (e) { if (Math.random() < 0.25 && limited("spawn", 0.6)) groan(e.pos, e.type, 0.8); });
    on("zombie:attack", function (e) {
      if (!limited("atk", 0.12)) return;
      var z = findEnemy(e.id); claw(z && z.pos, z && z.type);
    });
    on("zombie:death", function (e) { if (limited("death", 0.05)) deathSnd(e.pos, e.type, e.headshot); });
    // hit sounds / kill confirms come from Z.fx (it knows the hit position, force and streak)
    on("zombie:wave", function (e) { roar(true, !!(e.boss || e.horde)); });
    on("zombie:warn", function () { var ac = getAC(); if (ac) alarm(ac); });
    on("zombie:clear", function () { chime(); });
    on("zombie:explode", function (e) { boom(e.pos); });
    on("zombie:fuse", function (e) { if (limited("fuse", 0.3)) fuse(e.pos); });
    on("zombie:windup", function (e) { bellow(e.pos); });
    on("zombie:charge", function (e) { stomp(e.pos); });
    on("zombie:fire", function (e) { startFire(e.id, e.pos); });
    on("zombie:fireEnd", function (e) { endLoop("fire", e.id); });
    on("zombie:decoy", function (e) { startDecoy(e.id, e.pos); });
    on("zombie:decoyEnd", function (e) { endLoop("decoy", e.id); });
    on("zombie:down", function (e) { if (e.playerId === localId()) heartbeat(4, 0.6); else if (limited("down", 1)) heartbeat(2, 0.25); });
    on("zombie:revive", function () { relief(); });
    on("train:horn", horn);
    on("train:depart", function () { clank(null, true, true); });
    on("train:arrive", function () { clank(null, true, true); });
    on("train:decouple", function () { clank(null, true, true); });
    on("train:window", function (e) { glass(e.pos); });
    on("train:car", function () { clank(null, false, false); });
  }
  function findEnemy(id) {
    try {
      var en = A.ctx.sim.state.enemies, i;
      for (i = 0; i < en.length; i++) if (en[i] && en[i].id === id) return en[i];
    } catch (e) {}
    return null;
  }

  // ---------- public interface ----------
  function install(ctx) { A.ctx = ctx; }
  function start(ctx) {
    try {
      A.ctx = ctx; A.gen++; A.active = true; A.groanT = 2; A.groans = []; A.t = 0; A.last = {};
      A.loops = { fire: {}, decoy: {} }; A.train = null; A.gun = null; A.reload = {};
      updateListener(); bind(ctx);
    } catch (e) {}
  }
  function update(dt, ctx) {
    try {
      if (!A.active) return;
      if (ctx) A.ctx = ctx;
      A.t += dt;
      updateListener();
      if (!getAC()) return;
      ambient(dt); updateLoops(dt); gunTail();
    } catch (e) {}
  }
  function stop(ctx) {
    try {
      A.active = false; A.gen++;
      var k;
      for (k in A.loops.fire) endLoop("fire", k);
      for (k in A.loops.decoy) endLoop("decoy", k);
      if (A.train) { killLoop(A.train.rumble); A.train = null; }
      for (k in A.reload) clearReload(k);
      A.gun = null;
      A.loops = { fire: {}, decoy: {} };
    } catch (e) {}
    void ctx;
  }

  Z.audio = { install: install, start: start, update: update, stop: stop, state: A,
    hit: hitSnd, kill: killSnd, headPop: headPop, multikill: multikillSnd };
})(typeof globalThis !== "undefined" ? (globalThis._foZ = globalThis._foZ || {}) : {});
