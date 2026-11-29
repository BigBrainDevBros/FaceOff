#!/usr/bin/env node
/**
 * FaceOff automated physics/collision regression & headless AI benchmark suite.
 *
 * Usage:
 *   node tools/regression.mjs                  # Static checks + 4-tier AI benchmark (20 matches/matchup)
 *   node tools/regression.mjs --static         # Fast static geometry/navmesh/collision/boot checks (CI)
 *   node tools/regression.mjs --matches 20     # Override matches per pairwise matchup
 *   node tools/regression.mjs --workers 6      # Override worker thread count
 *   node tools/regression.mjs --json out.json  # Save structured JSON report
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import zlib from "node:zlib";
import { performance } from "node:perf_hooks";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "..");

const PACK_PREFIX = "(window.__FO_B=window.__FO_B||[]).push(";
const PACK_SUFFIX = ");";
const MAPS = ["depot", "patio", "range", "skyline"];
const TIERS = ["easy", "normal", "hard", "pro"];
const KNOWN_SURFACES = new Set(["concrete", "metal", "wood", "glass", "dirt", "sand", "grass", "water"]);

function loadPacks(repoRoot = REPO_ROOT) {
  const assetsDir = path.join(repoRoot, "assets");
  const packFiles = fs
    .readdirSync(assetsDir)
    .filter((f) => /^pack-\d+\.js$/.test(f))
    .sort();
  if (!packFiles.length) {
    throw new Error(`No pack-*.js files found in ${assetsDir}`);
  }
  const mem = Object.create(null);
  let totalRaw = 0;
  let assetCount = 0;
  for (const fname of packFiles) {
    const txt = fs.readFileSync(path.join(assetsDir, fname), "utf8").trim();
    if (!txt.startsWith(PACK_PREFIX) || !txt.endsWith(PACK_SUFFIX)) {
      throw new Error(`Invalid pack wrapper format in ${fname}`);
    }
    const inner = txt.slice(PACK_PREFIX.length, -PACK_SUFFIX.length);
    const entries = JSON.parse("[" + inner + "]");
    for (const [relPath, _mime, zFlag, rawN, b64] of entries) {
      if (mem[relPath]) {
        throw new Error(`Duplicate asset path across packs: ${relPath}`);
      }
      const buf = Buffer.from(b64, "base64");
      const data = zFlag === 1 ? zlib.inflateRawSync(buf) : buf;
      if (data.length !== rawN) {
        throw new Error(`Byte length mismatch for ${relPath}: expected ${rawN}, got ${data.length}`);
      }
      mem[relPath] = data;
      totalRaw += rawN;
      assetCount++;
    }
  }
  return { mem, packFiles, totalRaw, assetCount };
}

function loadHeadlessSim(mem) {
  let gameSrc = mem["assets/game.js"].toString("utf8");
  const bootIdx = gameSrc.lastIndexOf("VR({canvas:");
  if (bootIdx < 0) {
    throw new Error("Could not locate VR({canvas:...}) bootstrap in assets/game.js");
  }
  const stmtStart = gameSrc.lastIndexOf(";", bootIdx);
  gameSrc = gameSrc.slice(0, stmtStart + 1) + "\nglobalThis.__FO_SIM = { Bi, Td, vT, IT, sv3v3 };\n";

  const noop = () => {};
  const fakeEl = () => ({
    style: {},
    classList: { add: noop, remove: noop, toggle: noop, contains: () => false },
    appendChild: noop,
    remove: noop,
    addEventListener: noop,
    querySelector: () => null,
    querySelectorAll: () => [],
    getContext: () => null,
    setAttribute: noop,
  });

  const sandbox = {
    console,
    Math,
    Date,
    JSON,
    Object,
    Array,
    Map,
    Set,
    WeakMap,
    WeakSet,
    Promise,
    Error,
    TypeError,
    RangeError,
    RegExp,
    Number,
    String,
    Boolean,
    Symbol,
    BigInt,
    Int8Array,
    Uint8Array,
    Uint8ClampedArray,
    Int16Array,
    Uint16Array,
    Int32Array,
    Uint32Array,
    Float32Array,
    Float64Array,
    ArrayBuffer,
    DataView,
    TextEncoder,
    TextDecoder,
    URL,
    URLSearchParams,
    structuredClone,
    performance,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    queueMicrotask,
    window: null,
    self: null,
    globalThis: null,
    document: {
      getElementById: () => fakeEl(),
      createElement: () => fakeEl(),
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: noop,
      head: fakeEl(),
      body: fakeEl(),
      documentElement: fakeEl(),
    },
    navigator: { userAgent: "node-headless", hardwareConcurrency: 4 },
    location: { href: "http://localhost/", search: "", pathname: "/", origin: "http://localhost" },
    localStorage: { getItem: () => null, setItem: noop, removeItem: noop },
    addEventListener: noop,
    removeEventListener: noop,
    dispatchEvent: noop,
    requestAnimationFrame: noop,
    cancelAnimationFrame: noop,
    devicePixelRatio: 1,
    innerWidth: 1280,
    innerHeight: 720,
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.globalThis = sandbox;

  vm.runInNewContext(gameSrc, sandbox, { filename: "assets/game.js" });
  return sandbox.__FO_SIM;
}

function runStaticChecks(repoRoot = REPO_ROOT) {
  const results = [];
  const record = (name, ok, detail) => {
    results.push({ name, ok, detail });
  };

  // 1. Pack integrity & boot.js TOTAL sync
  const { mem, packFiles, totalRaw, assetCount } = loadPacks(repoRoot);
  const bootTxt = fs.readFileSync(path.join(repoRoot, "assets/boot.js"), "utf8");
  const totalMatch = bootTxt.match(/\bTOTAL\s*=\s*(\d+)/);
  const bootTotal = totalMatch ? Number(totalMatch[1]) : -1;
  record(
    "boot.js TOTAL byte sync",
    bootTotal === totalRaw,
    `boot.js TOTAL=${bootTotal}, packs sum=${totalRaw} (${assetCount} assets across ${packFiles.length} packs)`
  );

  // 2. Load simulation constants from packed game.js
  const simMod = loadHeadlessSim(mem);
  const { Bi } = simMod;

  // 3. Hitbox continuity check (standing & crouched)
  const hb = Bi?.match?.hitbox;
  let hbOk = !!hb;
  const hbDetails = [];
  for (const stance of ["stand", "crouch"]) {
    const s = hb?.[stance];
    if (!s || !s.legs || !s.body || !s.head) {
      hbOk = false;
      hbDetails.push(`${stance}: missing`);
      continue;
    }
    const [lBot, lTop, lRad] = s.legs;
    const [bBot, bTop, bRad] = s.body;
    const [hY, hRad] = s.head;
    const headBot = hY - hRad;
    const waistGap = +(bBot - lTop).toFixed(4);
    const neckGap = +(headBot - bTop).toFixed(4);
    const valid =
      lRad > 0 &&
      bRad > 0 &&
      hRad > 0 &&
      lBot === 0 &&
      lTop > lBot &&
      bTop > bBot &&
      waistGap <= 1e-6 &&
      neckGap <= 1e-6 &&
      hY > bTop;
    if (!valid) hbOk = false;
    hbDetails.push(`${stance}(waistGap=${waistGap}m, neckGap=${neckGap}m, headTop=${(hY + hRad).toFixed(2)}m)`);
  }
  record("Hitbox continuity (stand & crouch)", hbOk, hbDetails.join("; "));

  // 4. Four-map navmesh connectivity & collision material/flag validation
  for (const mapId of MAPS) {
    const key = `assets/maps/${mapId}/map.json`;
    if (!mem[key]) {
      record(`Map ${mapId} navmesh`, false, `Missing ${key} in packs`);
      record(`Map ${mapId} collision`, false, `Missing ${key} in packs`);
      continue;
    }
    const mj = JSON.parse(mem[key].toString("utf8"));

    // 4a. Navmesh validation
    const nodes = mj.nav?.nodes || [];
    const edges = mj.nav?.edges || [];
    const nodeIds = new Set(nodes.map((n) => n.id));
    const adj = new Map();
    for (const n of nodes) adj.set(n.id, new Set());

    let badEdges = 0;
    for (const e of edges) {
      if (!nodeIds.has(e.a) || !nodeIds.has(e.b)) {
        badEdges++;
        continue;
      }
      adj.get(e.a).add(e.b);
      adj.get(e.b).add(e.a);
    }

    const isolated = [];
    for (const [id, nbrs] of adj.entries()) {
      if (nbrs.size === 0) isolated.push(id);
    }

    // BFS connected components
    const visited = new Set();
    let components = 0;
    for (const id of nodeIds) {
      if (visited.has(id)) continue;
      components++;
      const q = [id];
      visited.add(id);
      while (q.length) {
        const cur = q.shift();
        for (const nxt of adj.get(cur)) {
          if (!visited.has(nxt)) {
            visited.add(nxt);
            q.push(nxt);
          }
        }
      }
    }

    // Spawns presence check
    const attSpawns = mj.spawns?.attack?.length || 0;
    const defSpawns = mj.spawns?.defend?.length || 0;
    const navOk =
      nodes.length > 0 &&
      edges.length > 0 &&
      badEdges === 0 &&
      isolated.length === 0 &&
      components === 1 &&
      attSpawns > 0 &&
      defSpawns > 0;
    record(
      `Map ${mapId} navmesh`,
      navOk,
      `nodes=${nodes.length}, edges=${edges.length}, isolated=${isolated.length}, components=${components}, badEdges=${badEdges}, spawns=${attSpawns}/${defSpawns}`
    );

    // 4b. Collision geometry, flags, and materials validation
    const col = mj.collision || {};
    const verts = col.vertices || [];
    const idxs = col.indices || [];
    const triSurf = col.triSurface || [];
    const triFlags = col.triFlags || [];
    const surfaces = col.surfaces || [];
    const vertCount = verts.length / 3;
    const triCount = idxs.length / 3;

    let nanVerts = 0;
    for (let i = 0; i < verts.length; i++) {
      if (!Number.isFinite(verts[i])) nanVerts++;
    }
    let badIdx = 0;
    for (let i = 0; i < idxs.length; i++) {
      if (idxs[i] < 0 || idxs[i] >= vertCount) badIdx++;
    }
    let badSurf = 0;
    for (let i = 0; i < triSurf.length; i++) {
      if (triSurf[i] < 0 || triSurf[i] >= surfaces.length) badSurf++;
    }
    let badFlags = 0;
    for (let i = 0; i < triFlags.length; i++) {
      if (!Number.isInteger(triFlags[i]) || triFlags[i] < 0 || triFlags[i] > 7) badFlags++;
    }
    const unknownSurfaces = surfaces.filter((s) => !KNOWN_SURFACES.has(s));

    // Verify skyline glass triangles have penetrable flag (bit 2)
    let badGlass = 0;
    const glassIdx = surfaces.indexOf("glass");
    if (glassIdx >= 0) {
      for (let i = 0; i < triSurf.length; i++) {
        if (triSurf[i] === glassIdx && (triFlags[i] & 2) === 0) badGlass++;
      }
    }

    const colOk =
      verts.length > 0 &&
      verts.length % 3 === 0 &&
      idxs.length > 0 &&
      idxs.length % 3 === 0 &&
      triSurf.length === triCount &&
      triFlags.length === triCount &&
      nanVerts === 0 &&
      badIdx === 0 &&
      badSurf === 0 &&
      badFlags === 0 &&
      unknownSurfaces.length === 0 &&
      badGlass === 0;
    record(
      `Map ${mapId} collision`,
      colOk,
      `verts=${vertCount}, tris=${triCount}, surfaces=[${surfaces.join(",")}], badIdx=${badIdx}, badFlags=${badFlags}, badGlass=${badGlass}`
    );
  }

  // 5. AI difficulty differentiation config check
  const diffs = Bi?.bots?.difficulties || {};
  const allTiersPresent = TIERS.every((t) => !!diffs[t]);
  let diffDetail = "missing tiers";
  let diffOk = false;
  if (allTiersPresent) {
    const reacts = TIERS.map((t) => diffs[t].aim?.reaction ?? diffs[t].reaction ?? 0);
    // Higher tier should react faster (smaller or equal reaction time) than easy
    diffOk = reacts[3] < reacts[0];
    diffDetail = TIERS.map((t, i) => `${t}(react=${reacts[i]})`).join(", ");
  }
  record("AI 4-tier difficulty config", allTiersPresent && diffOk, diffDetail);

  return { results, mem, simMod };
}

function runOneMatch(simMod, mapJson, diff0, diff1, seed) {
  const { Bi, Td, vT, IT } = simMod;
  const map = Td(structuredClone(mapJson));
  const sim = vT({
    data: Bi,
    map,
    seed,
    players: [
      { name: diff0, team: 0, isBot: true },
      { name: diff1, team: 1, isBot: true },
    ],
  });
  const bots = IT(sim, { botIds: [0, 1], difficulty: [diff0, diff1], seed });

  const utilThrown = [0, 0];
  const dmgEvents = [0, 0];
  const returnFireEvents = [0, 0];
  const pendingSuppress = [null, null]; // timestamp of most recent unanswered damage while alive

  sim.events.on("util:throw", (ev) => {
    if (ev.playerId === 0 || ev.playerId === 1) utilThrown[ev.playerId]++;
  });

  sim.events.on("player:damage", (ev) => {
    const v = ev.victim;
    if ((v === 0 || v === 1) && ev.amount > 0 && sim.state.players[v].alive) {
      dmgEvents[v]++;
      pendingSuppress[v] = sim.state.time;
    }
  });

  sim.events.on("weapon:fire", (ev) => {
    const p = ev.playerId;
    if ((p === 0 || p === 1) && pendingSuppress[p] !== null) {
      if (sim.state.time - pendingSuppress[p] <= 1.2) {
        returnFireEvents[p]++;
        pendingSuppress[p] = null;
      }
    }
  });

  sim.events.on("round:start", () => {
    pendingSuppress[0] = null;
    pendingSuppress[1] = null;
  });

  const cmds = {};
  let ticks = 0;
  let buyElapsed = 0;
  let lastPhase = sim.state.match.phase;
  const MAX_TICKS = 220000;

  while (sim.state.match.phase !== "matchEnd" && ticks < MAX_TICKS) {
    const m = sim.state.match;
    if (m.phase !== lastPhase) {
      lastPhase = m.phase;
      buyElapsed = 0;
    }
    // Fast-forward idle remaining buy/end countdown ticks once bots have finished buying
    if (m.phase === "buy") {
      buyElapsed += sim.dt;
      if (buyElapsed >= 2.2 && m.timeLeft > 0.05) {
        m.timeLeft = 0.02;
      }
    } else if (m.phase === "end" && m.timeLeft > 0.05) {
      m.timeLeft = 0.02;
    }

    bots.commands(cmds);
    sim.step(cmds);
    ticks++;
  }

  const dbg = bots.debug();
  const p0 = sim.state.players[0];
  const p1 = sim.state.players[1];
  const rounds = sim.state.match.round || 1;
  return {
    diff0,
    diff1,
    winner: sim.state.match.winner,
    score: sim.state.match.score.slice(),
    rounds,
    ticks,
    stats: [
      {
        kills: p0.stats.kills,
        headshots: p0.stats.headshots,
        utilThrown: utilThrown[0],
        dmgEvents: dmgEvents[0],
        returnFire: returnFireEvents[0],
        stuck: dbg[0]?.stats?.stuck || 0,
      },
      {
        kills: p1.stats.kills,
        headshots: p1.stats.headshots,
        utilThrown: utilThrown[1],
        dmgEvents: dmgEvents[1],
        returnFire: returnFireEvents[1],
        stuck: dbg[1]?.stats?.stuck || 0,
      },
    ],
  };
}

// Worker thread entrypoint
if (!isMainThread) {
  const { tasks, repoRoot } = workerData;
  const { mem } = loadPacks(repoRoot);
  const simMod = loadHeadlessSim(mem);
  const mapCache = Object.create(null);
  for (const m of MAPS) {
    mapCache[m] = JSON.parse(mem[`assets/maps/${m}/map.json`].toString("utf8"));
  }
  const out = [];
  for (const task of tasks) {
    if (task.is3v3) {
      const { Bi, Td, vT, IT, sv3v3 } = simMod;
      const map = Td(structuredClone(mapCache[task.mapId]));
      const players = sv3v3(Bi, { spectate: true, seed: task.seed });
      const sim = vT({ data: Bi, map, seed: task.seed, players, options: { gameMode: "3v3" } });
      const bots = IT(sim, {
        botIds: [0, 1, 2, 3, 4, 5],
        difficulty: [task.diff0, task.diff0, task.diff0, task.diff1, task.diff1, task.diff1],
        seed: task.seed,
      });
      let ffHe = 0, utilThrown = 0;
      sim.events.on("util:throw", () => utilThrown++);
      sim.events.on("player:damage", (ev) => {
        if (ev.weapon === "he" && ev.attacker != null && ev.attacker !== ev.victim &&
            sim.state.players[ev.attacker].team === sim.state.players[ev.victim].team) ffHe++;
      });
      const tStart = performance.now();
      const cmds = {};
      let ticks = 0, buyElapsed = 0, lastPhase = sim.state.match.phase;
      while (sim.state.match.phase !== "matchEnd" && ticks < 180000) {
        const m = sim.state.match;
        if (m.phase !== lastPhase) { lastPhase = m.phase; buyElapsed = 0; }
        if (m.phase === "buy") { buyElapsed += sim.dt; if (buyElapsed >= 2.2 && m.timeLeft > 0.05) m.timeLeft = 0.02; }
        else if (m.phase === "end" && m.timeLeft > 0.05) m.timeLeft = 0.02;
        bots.commands(cmds);
        sim.step(cmds);
        ticks++;
      }
      const ms = performance.now() - tStart;
      const stuck = bots.debug().reduce((s, d) => s + (d.stats?.stuck || 0), 0);
      out.push({ is3v3: true, mapId: task.mapId, swapped: task.swapped, winner: sim.state.match.winner, score: sim.state.match.score.slice(), utilThrown, ffHe, stuck, ms, ticks });
    } else {
      const res = runOneMatch(simMod, mapCache[task.mapId], task.diff0, task.diff1, task.seed);
      out.push({ matchupKey: task.matchupKey, swapped: task.swapped, ...res });
    }
  }
  parentPort.postMessage(out);
} else {
  // Main thread CLI
  const args = process.argv.slice(2);
  const staticOnly = args.includes("--static");
  const getArg = (flag, fallback) => {
    const idx = args.indexOf(flag);
    return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : fallback;
  };
  const benchMode = getArg("--mode", "1v1");
  const matchesPerMatchup = Math.max(1, parseInt(getArg("--matches", benchMode === "3v3" ? "8" : "20"), 10) || 20);
  const workerCount = Math.max(
    1,
    Math.min(
      parseInt(getArg("--workers", String(Math.min(os.cpus().length || 4, 8))), 10) || 4,
      16
    )
  );
  const jsonOutPath = getArg("--json", null);

  const t0 = performance.now();
  const { results: staticResults } = runStaticChecks(REPO_ROOT);

  console.log("=== STATIC GEOMETRY, NAVMESH, COLLISION & BOOT VALIDATION ===");
  let allPassed = true;
  for (const r of staticResults) {
    const tag = r.ok ? "PASS" : "FAIL";
    if (!r.ok) allPassed = false;
    console.log(`[${tag}] ${r.name}: ${r.detail}`);
  }
  const staticMs = performance.now() - t0;
  console.log(`Static validation completed in ${staticMs.toFixed(1)} ms.\n`);

  if (staticOnly) {
    if (jsonOutPath) {
      fs.writeFileSync(jsonOutPath, JSON.stringify({ staticResults, staticMs, passed: allPassed }, null, 2));
    }
    process.exit(allPassed ? 0 : 1);
  }

  if (benchMode === "3v3") {
    const tasks3v3 = [];
    for (let k = 0; k < matchesPerMatchup; k++) {
      const swapped = k % 2 === 1;
      tasks3v3.push({ is3v3: true, mapId: MAPS[k % MAPS.length], diff0: swapped ? "hard" : "normal", diff1: swapped ? "normal" : "hard", swapped, seed: 3001 + k });
    }
    console.log(`=== HEADLESS 3v3 TEAM BENCHMARK (${tasks3v3.length} matches: 3x normal vs 3x hard, ${workerCount} workers) ===`);
    const t3 = performance.now();
    const buckets3 = Array.from({ length: Math.min(workerCount, tasks3v3.length) }, () => []);
    tasks3v3.forEach((t, idx) => buckets3[idx % buckets3.length].push(t));
    const res3 = (await Promise.all(buckets3.map((tasks) => new Promise((resolve, reject) => {
      const w = new Worker(__filename, { workerData: { tasks, repoRoot: REPO_ROOT } });
      w.on("message", resolve);
      w.on("error", reject);
      w.on("exit", (code) => { if (code !== 0) reject(new Error(`Worker exited with code ${code}`)); });
    })))).flat();
    let hardWins = 0, normWins = 0, totalStuck = 0, totalFf = 0, totalUtil = 0, totalMs = 0, totalTicks = 0;
    for (const r of res3) {
      const hardSlot = r.swapped ? 0 : 1;
      if (r.winner === hardSlot) hardWins++; else if (r.winner !== null) normWins++;
      totalStuck += r.stuck; totalFf += r.ffHe; totalUtil += r.utilThrown; totalMs += r.ms; totalTicks += r.ticks;
      console.log(`  [${r.mapId.padEnd(7)}] score=${r.score.join("-")} hardWon=${r.winner === hardSlot} util=${r.utilThrown} stuck=${r.stuck} ffHE=${r.ffHe} ${(r.ms / r.ticks).toFixed(2)}ms/tick`);
    }
    const ok3 = hardWins > normWins && totalFf === 0 && totalStuck / res3.length <= 1.0;
    if (!ok3) allPassed = false;
    console.log(`\n[3v3 SUMMARY] hard ${hardWins}-${normWins} normal | util=${totalUtil} | stuck=${totalStuck} | ffHE=${totalFf} | avg ${(totalMs / totalTicks).toFixed(2)}ms/tick | ${((performance.now() - t3) / 1000).toFixed(2)}s | ${allPassed ? "PASS" : "FAIL"}`);
    process.exit(allPassed ? 0 : 1);
  }

  // Build all 6 pairwise matchups across the 4 difficulty tiers
  const matchups = [];
  for (let i = 0; i < TIERS.length; i++) {
    for (let j = i + 1; j < TIERS.length; j++) {
      matchups.push([TIERS[i], TIERS[j]]);
    }
  }

  const allTasks = [];
  let seedCounter = 1001;
  for (const [low, high] of matchups) {
    const matchupKey = `${low}_vs_${high}`;
    for (let k = 0; k < matchesPerMatchup; k++) {
      const mapId = MAPS[k % MAPS.length];
      const swapped = k % 2 === 1;
      allTasks.push({
        matchupKey,
        mapId,
        diff0: swapped ? high : low,
        diff1: swapped ? low : high,
        swapped,
        seed: seedCounter++,
      });
    }
  }

  console.log(
    `=== HEADLESS AI BENCHMARK (${allTasks.length} matches: ${matchesPerMatchup}/matchup x ${matchups.length} matchups, ${workerCount} workers) ===`
  );

  const tBench = performance.now();
  const buckets = Array.from({ length: Math.min(workerCount, allTasks.length) }, () => []);
  allTasks.forEach((task, idx) => buckets[idx % buckets.length].push(task));

  const matchResults = (
    await Promise.all(
      buckets.map(
        (tasks) =>
          new Promise((resolve, reject) => {
            const w = new Worker(__filename, { workerData: { tasks, repoRoot: REPO_ROOT } });
            w.on("message", resolve);
            w.on("error", reject);
            w.on("exit", (code) => {
              if (code !== 0) reject(new Error(`Worker exited with code ${code}`));
            });
          })
      )
    )
  ).flat();

  const benchMs = performance.now() - tBench;

  // Aggregate per-tier and per-matchup stats
  const tierAgg = Object.fromEntries(
    TIERS.map((t) => [
      t,
      { matches: 0, wins: 0, rounds: 0, kills: 0, headshots: 0, utilThrown: 0, dmgEvents: 0, returnFire: 0, stuck: 0 },
    ])
  );
  const matchupAgg = Object.fromEntries(
    matchups.map(([a, b]) => [
      `${a}_vs_${b}`,
      { low: a, high: b, matches: 0, lowWins: 0, highWins: 0, draws: 0, stuck: 0 },
    ])
  );

  for (const m of matchResults) {
    const ma = matchupAgg[m.matchupKey];
    ma.matches++;
    ma.stuck += m.stats[0].stuck + m.stats[1].stuck;
    const lowSlot = m.swapped ? 1 : 0;
    const highSlot = m.swapped ? 0 : 1;
    if (m.winner === lowSlot) ma.lowWins++;
    else if (m.winner === highSlot) ma.highWins++;
    else ma.draws++;

    for (let slot = 0; slot < 2; slot++) {
      const tier = slot === 0 ? m.diff0 : m.diff1;
      const ta = tierAgg[tier];
      const st = m.stats[slot];
      ta.matches++;
      if (m.winner === slot) ta.wins++;
      ta.rounds += m.rounds;
      ta.kills += st.kills;
      ta.headshots += st.headshots;
      ta.utilThrown += st.utilThrown;
      ta.dmgEvents += st.dmgEvents;
      ta.returnFire += st.returnFire;
      ta.stuck += st.stuck;
    }
  }

  console.log("\n--- Pairwise Matchup Win Rates ---");
  console.log("Matchup            | Matches | Low Win% | High Win% | Draws | S.stuck");
  for (const [key, ma] of Object.entries(matchupAgg)) {
    const lowPct = ((ma.lowWins / ma.matches) * 100).toFixed(1).padStart(6);
    const highPct = ((ma.highWins / ma.matches) * 100).toFixed(1).padStart(7);
    console.log(
      `${(ma.low + " vs " + ma.high).padEnd(18)} | ${String(ma.matches).padStart(7)} | ${lowPct}% | ${highPct}% | ${String(ma.draws).padStart(5)} | ${String(ma.stuck).padStart(7)}`
    );
  }

  console.log("\n--- Per-Difficulty Aggregate Metrics ---");
  console.log("Tier   | Win%   | HS%    | RetFire% | Util/Rd | S.stuck (total / per-match)");
  const tierSummary = {};
  for (const t of TIERS) {
    const ta = tierAgg[t];
    const winRate = (ta.wins / ta.matches) * 100;
    const hsRate = ta.kills > 0 ? (ta.headshots / ta.kills) * 100 : 0;
    const retFireRate = ta.dmgEvents > 0 ? (ta.returnFire / ta.dmgEvents) * 100 : 0;
    const utilPerRd = ta.rounds > 0 ? ta.utilThrown / ta.rounds : 0;
    const stuckPerMatch = ta.stuck / ta.matches;
    tierSummary[t] = {
      matches: ta.matches,
      winRate: +winRate.toFixed(1),
      hsRate: +hsRate.toFixed(1),
      retFireRate: +retFireRate.toFixed(1),
      utilPerRd: +utilPerRd.toFixed(3),
      stuckTotal: ta.stuck,
      stuckPerMatch: +stuckPerMatch.toFixed(3),
    };
    console.log(
      `${t.padEnd(6)} | ${winRate.toFixed(1).padStart(5)}% | ${hsRate.toFixed(1).padStart(5)}% | ${retFireRate.toFixed(1).padStart(7)}% | ${utilPerRd.toFixed(3).padStart(7)} | ${String(ta.stuck).padStart(5)} (${stuckPerMatch.toFixed(3)}/m)`
    );
  }

  // Regression assertions
  const benchChecks = [];
  const check = (name, ok, detail) => {
    benchChecks.push({ name, ok, detail });
    if (!ok) allPassed = false;
  };

  // 1. Strict monotonic aggregate win-rate progression: pro > hard > normal > easy
  const monotonic =
    tierSummary.pro.winRate > tierSummary.hard.winRate &&
    tierSummary.hard.winRate > tierSummary.normal.winRate &&
    tierSummary.normal.winRate > tierSummary.easy.winRate;
  check(
    "Monotonic 4-tier win-rate hierarchy (pro > hard > normal > easy)",
    monotonic,
    TIERS.map((t) => `${t}=${tierSummary[t].winRate}%`).join(" < ")
  );

  // 2. Meaningful combat separation: pro vs easy >= 75%
  const evp = matchupAgg.easy_vs_pro;
  const proVsEasyPct = (evp.highWins / evp.matches) * 100;
  check(
    "Pro vs Easy decisive separation (>= 75%)",
    proVsEasyPct >= 75,
    `pro won ${evp.highWins}/${evp.matches} (${proVsEasyPct.toFixed(1)}%)`
  );

  // 3. Adjacent tier superiority (normal > easy, hard > normal, pro > hard)
  for (const [lo, hi] of [
    ["easy", "normal"],
    ["normal", "hard"],
    ["hard", "pro"],
  ]) {
    const ma = matchupAgg[`${lo}_vs_${hi}`];
    check(
      `Adjacent tier superiority (${hi} > ${lo})`,
      ma.highWins > ma.lowWins,
      `${hi} ${ma.highWins} - ${ma.lowWins} ${lo} (${ma.draws} draws)`
    );
  }

  // 4. Return fire under suppression >= 15% for active tiers (Issue #1 regression guard)
  const minRetFire = Math.min(...TIERS.map((t) => tierSummary[t].retFireRate));
  check(
    "Return-fire rate under suppression (>= 15%)",
    minRetFire >= 15,
    TIERS.map((t) => `${t}=${tierSummary[t].retFireRate}%`).join(", ")
  );

  // 5. Tactical equipment usage > 0 on normal/hard/pro
  const tacUtilOk = ["normal", "hard", "pro"].every((t) => tierSummary[t].utilPerRd > 0);
  check(
    "Tactical utility usage (> 0/round on normal/hard/pro)",
    tacUtilOk,
    TIERS.map((t) => `${t}=${tierSummary[t].utilPerRd}`).join(", ")
  );

  // 6. Stuck-bot regression guard (<= 0.50 S.stuck per match average)
  const maxStuckPerMatch = Math.max(...TIERS.map((t) => tierSummary[t].stuckPerMatch));
  check(
    "Navigation S.stuck rate (<= 0.50/match)",
    maxStuckPerMatch <= 0.5,
    TIERS.map((t) => `${t}=${tierSummary[t].stuckTotal} (${tierSummary[t].stuckPerMatch}/m)`).join(", ")
  );

  console.log("\n=== REGRESSION GATE SUMMARY ===");
  for (const c of benchChecks) {
    console.log(`[${c.ok ? "PASS" : "FAIL"}] ${c.name}: ${c.detail}`);
  }
  console.log(
    `\nCompleted ${allTasks.length} headless matches in ${(benchMs / 1000).toFixed(2)}s. Overall status: ${allPassed ? "PASS" : "FAIL"}`
  );

  if (jsonOutPath) {
    fs.writeFileSync(
      jsonOutPath,
      JSON.stringify(
        {
          staticResults,
          matchupAgg,
          tierSummary,
          benchChecks,
          staticMs: +staticMs.toFixed(1),
          benchMs: +benchMs.toFixed(1),
          passed: allPassed,
        },
        null,
        2
      )
    );
  }

  process.exit(allPassed ? 0 : 1);
}
