#!/usr/bin/env node
// Runs tools/accounts.sql and tools/rank.sql in a real Postgres with a small stand-in for what
// Supabase provides (roles, auth.users, auth.uid()), then plays ranked matches against the
// functions as browsers would: honest ones, and ones that lie.
// The rules are checked against a copy of the game's own arithmetic (the part below marked
// "the game's rules"), over a grid of cases.
// Not part of CI: it needs a Postgres it can reach with psql, where it makes a scratch database
// and drops it again:
//   node tools/rank-sql-test.mjs --psql "-h /tmp/pg -p 5432 -U postgres"     (or FO_PSQL="...")
// Without one it says so and exits 0.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const argv = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };

// ---- a database ----------------------------------------------------------------------------
let run = null, par = null, close = async () => {};
const psqlArgs = argv('--psql') || process.env.FO_PSQL;
if (psqlArgs) {
  const base = psqlArgs.split(/\s+/).filter(Boolean), name = 'fo_rank_test_' + process.pid;
  const psql = (db, input) => {
    const r = spawnSync('psql', [...base, '-d', db, '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-f', '-'], { input, encoding: 'utf8', maxBuffer: 1 << 28 });
    if (r.error) throw r.error;
    if (r.status !== 0) throw new Error((r.stderr || '').trim() || 'psql failed');
    return r.stdout;
  };
  psql('postgres', `drop database if exists ${name}; create database ${name};`);
  psql('postgres', `do $$ begin if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
    if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if; end $$;`);
  run = async (prefix, sql, wantRows) => {
    const out = psql(name, prefix + (wantRows ? `select coalesce(json_agg(row_to_json(t)), '[]'::json) from (${sql}) t;` : sql));
    return wantRows ? JSON.parse(out.trim().split('\n').pop()) : null;
  };
  // several statements at the same moment, each on a connection of its own
  par = (inputs) => Promise.all(inputs.map((input) => new Promise((done) => {
    const c = spawn('psql', [...base, '-d', name, '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-f', '-']); let err = '';
    c.stderr.on('data', (d) => { err += d; }); c.on('close', (code) => done(code === 0 ? '' : err.trim() || 'failed')); c.stdin.end(input);
  })));
  close = async () => { psql('postgres', `drop database if exists ${name};`); };
} else {
  console.log('rank sql: skipped (give it a Postgres to use: --psql "<psql options>")'); process.exit(0);
}

let passes = 0, fails = 0;
const ok = (c, m) => { if (c) passes++; else { fails++; console.error('FAIL ' + m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + ' (got ' + JSON.stringify(a) + ', want ' + JSON.stringify(b) + ')');
const lit = (v) => v === null || v === undefined ? 'null' : typeof v === 'number' || typeof v === 'boolean' ? String(v) : "'" + String(typeof v === 'object' ? JSON.stringify(v) : v).replace(/'/g, "''") + "'";

let who = { role: '', uid: '' };
const prefix = () => `do $$ begin perform set_config('request.jwt.claim.sub', '${who.uid}', false); end $$;` + (who.role ? ` set role ${who.role};` : '') + '\n';
const admin = () => { who = { role: '', uid: '' }; };
const as = (uid, role) => { who = { role: role || 'authenticated', uid: uid || '' }; };
const exec = (sql) => run(prefix(), sql, false);
const rows = (sql) => run(prefix(), sql, true);
const one = async (sql) => (await rows(sql))[0];
const rpc = async (fn, ...p) => (await one(`select public.${fn}(${p.map(lit).join(', ')}) as r`)).r;
const denied = async (sql) => { try { await exec(sql); return false; } catch (e) { return /permission denied/.test(String(e.message)); } };
const sudo = async (f) => { const w = who; admin(); try { return await f(); } finally { who = w; } };

// ---- the game's rules (assets/game.js, the account module), to hold the SQL against -------------
const Lo = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const Wg = (n) => Math.round(n * 10) / 10;
const U6 = (m, o) => 1 / (1 + Math.pow(10, (o - m) / 400));
const MA = (d) => Lo(0.8 + 0.05 * Math.abs(d || 0), 0.85, 1.25);
const Yl = (m) => Lo(Math.round((m - 800) * 1.2), 0, 2400);
const tier = (rp) => Math.max(0, Math.min(6, Math.floor(Math.max(0, rp | 0) / 300)));
const BOT = { easy: { pct: 0.2, cap: 300 }, normal: { pct: 0.4, cap: 600 }, hard: { pct: 0.6, cap: 900 }, pro: { pct: 0.8, cap: 1200 } };
function netRule({ res, d = 0, me, oppMmr, placement = false, f = 1, forfeit = false }) {
  const a = forfeit ? 0.85 : MA(d), l = U6(me.mmr, oppMmr), c = Lo((Yl(me.mmr) - me.rp) / 400, -0.3, 0.5), s = res === 'win' ? 1 : res === 'loss' ? 0 : 0.5;
  let p, h = Wg((placement ? 48 : 24) * a * (s - l)), fr = false;
  if (res === 'win') { const x = Lo(Math.round(24 * a * 2 * (1 - l) * (1 + c) * (placement ? 1.5 : 1)), 8, 50); p = Math.round(x * f); if (f <= 0) { p = 0; h = 0; fr = true; } }
  else if (res === 'loss') p = -Lo(Math.round(20 * a * 2 * l * (1 - c) * (placement ? 0.5 : 1)), 6, 40);
  else { p = Lo(Math.round(20 * (0.5 - l) * 2), -10, 10); if (p > 0) p = Math.round(p * f); if (f <= 0) { h = Math.min(0, h); fr = p === 0; } }
  return { d: p || 0, dm: h || 0, friendly: fr };
}
function botRule({ res, d = 0, rp, difficulty, forfeit = false }) {
  const r = BOT[difficulty];
  if (!r) return { d: 0, eligible: false, capped: false };
  const o = rp < r.cap && rp < 1200;
  if (!o || res === 'draw') return { d: 0, eligible: o, capped: false };
  const a = forfeit ? 0.85 : MA(d);
  let l = false, c;
  if (res === 'win') { c = Math.max(1, Math.round(Math.round(24 * a) * r.pct)); if (rp + c >= r.cap) { l = true; c = r.cap - rp; } }
  else { c = -Math.max(1, Math.round(Math.round(20 * a) * r.pct)); const fl = tier(rp) * 300; if (rp + c < fl) c = fl - rp; }
  return { d: c, eligible: o, capped: l };
}
function applyRule(n, { d = 0, dm = 0, mode = 'net' }) {
  const r = { ...n }, o = r.rp, a = tier(o), c = a * 300;
  let u = o + d, held = false;
  if (mode === 'net') {
    r.mmr = Lo(Wg(r.mmr + dm), 400, 3000);
    const had = r.shield > 0;
    if (r.shield > 0) r.shield -= 1;
    if (d < 0 && u < c) {
      if (a === 0) u = Math.max(0, u);
      else if (had) u = c;
      else if (o === c && r.floorLosses >= 1) { u = c - 25; r.floorLosses = 0; }
      else { u = c; r.floorLosses = (r.floorLosses || 0) + 1; held = true; }
    }
    if ((d > 0 || u !== c) && !held) r.floorLosses = 0;
    if (r.placed < 5) { r.placed += 1; if (r.placed === 5) u = Math.max(u, Math.min(Yl(r.mmr), 900)); }
  } else { if (u < 0) u = 0; if (u !== c) r.floorLosses = 0; }
  r.rp = Math.max(0, Math.round(u));
  const p = tier(r.rp);
  if (p > a) { r.shield = 3; r.floorLosses = 0; } else if (p < a) r.shield = 0;
  r.peak = Math.max(r.peak || 0, r.rp);
  r.games = (r.games || 0) + 1;
  return r;
}

try {
  // ---- what Supabase has before our scripts run ----------------------------------------------
  admin();
  await exec(`
    create schema auth;
    create table auth.users (id uuid primary key, raw_user_meta_data jsonb not null default '{}', created_at timestamptz not null default now());
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to anon, authenticated; grant execute on function auth.uid() to anon, authenticated;
    grant usage on schema public to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant execute on functions to anon, authenticated;
    -- the two helpers the new-user trigger of accounts.sql looks for (bbarcade's scripts add the real ones)
    create function public.bb_name_kept(text, uuid) returns boolean language sql stable as $$ select false $$;
    create function public.bb_name_key(text) returns text language sql immutable as $$ select lower($1) $$;
  `);
  const accounts = fs.readFileSync(path.join(here, 'accounts.sql'), 'utf8'), rank = fs.readFileSync(path.join(here, 'rank.sql'), 'utf8');
  await exec(accounts);
  const before = await rows(`select c.relname, c.relkind from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind in ('r', 'v') order by 1`);
  const beforeFns = await rows(`select p.oid::regprocedure::text as f, md5(p.prosrc) as h from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' order by 1`);
  await exec(rank);
  await exec(rank);
  ok(true, 'the script runs, and runs again');
  const after = await rows(`select c.relname, c.relkind from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind in ('r', 'v') order by 1`);
  eq(after.filter((t) => !before.some((b) => b.relname === t.relname)).map((t) => t.relname), ['rank_matches', 'ranks'], 'it adds two tables and no more');
  const afterFns = await rows(`select p.oid::regprocedure::text as f, md5(p.prosrc) as h from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' order by 1`);
  ok(beforeFns.every((b) => afterFns.some((x) => x.f === b.f && x.h === b.h)), 'no function from before is changed');
  ok(afterFns.filter((x) => !beforeFns.some((b) => b.f === x.f)).every((x) => /^fo_rank/.test(x.f)), 'every new function is named fo_rank…');

  // ---- the arithmetic is the game's ------------------------------------------------------------
  {
    const cases = [];
    for (const res of ['win', 'loss', 'draw']) for (const d of [0, 1, 2, 4, 6, 9]) for (const rp of [0, 37, 299, 300, 655, 900, 1210, 1799, 2400])
      for (const mmr of [400, 812.3, 1000, 1337.7, 1850.5, 3000]) for (const opp of [400, 950.5, 1000, 1499.9, 3000]) for (const pl of [false, true])
        for (const f of [1, 0.5, 0]) for (const ff of [false, true]) cases.push({ res, d, rp, mmr, opp, pl, f, ff });
    const got = await rows(`select (c.n).d as d, (c.n).dm::float8 as dm, (c.n).friendly as fr from (select x.o, public.fo_rank_net(x.p->>'res', (x.p->>'d')::int, (x.p->>'rp')::int, (x.p->>'mmr')::float8,
      (x.p->>'opp')::float8, (x.p->>'pl')::boolean, (x.p->>'f')::float8, (x.p->>'ff')::boolean) as n from jsonb_array_elements(${lit(cases)}::jsonb) with ordinality as x(p, o)) c order by c.o`);
    let bad = 0, first = '';
    cases.forEach((c, i) => { const w = netRule({ res: c.res, d: c.d, me: { rp: c.rp, mmr: c.mmr }, oppMmr: c.opp, placement: c.pl, f: c.f, forfeit: c.ff }), g = got[i];
      if (g.d !== w.d || Math.abs(g.dm - w.dm) > 1e-9 || g.fr !== w.friendly) { bad++; if (!first) first = JSON.stringify([c, g, w]); } });
    ok(got.length === cases.length && bad === 0, 'online points match the game in ' + cases.length + ' cases (' + bad + ' differ) ' + first);
  }
  {
    const cases = [];
    for (const res of ['win', 'loss', 'draw']) for (let d = 0; d <= 9; d++) for (let rp = 0; rp <= 1260; rp += 7) for (const diff of ['easy', 'normal', 'hard', 'pro', 'god']) for (const ff of [false, true]) cases.push({ res, d, rp, diff, ff });
    const got = await rows(`select (c.b).d as d, (c.b).eligible as el, (c.b).capped as cap from (select x.o, public.fo_rank_bot(x.p->>'res', (x.p->>'d')::int, (x.p->>'rp')::int, x.p->>'diff', (x.p->>'ff')::boolean) as b
      from jsonb_array_elements(${lit(cases)}::jsonb) with ordinality as x(p, o)) c order by c.o`);
    let bad = 0, first = '';
    cases.forEach((c, i) => { const w = botRule({ res: c.res, d: c.d, rp: c.rp, difficulty: c.diff, forfeit: c.ff }), g = got[i];
      if (g.d !== w.d || g.el !== w.eligible || g.cap !== w.capped) { bad++; if (!first) first = JSON.stringify([c, g, w]); } });
    ok(got.length === cases.length && bad === 0, 'bot points match the game in ' + cases.length + ' cases (' + bad + ' differ) ' + first);
  }
  const Z = '00000000-0000-0000-0000-0000000000f0';
  await exec(`insert into auth.users (id, raw_user_meta_data) values ('${Z}', '{"username":"Grid"}'); insert into public.ranks (user_id) values ('${Z}');
    create function public.t_apply(p jsonb) returns jsonb language plpgsql as $$ begin
      update public.ranks set rp = (p->>'rp')::int, mmr = (p->>'mmr')::numeric, shield = (p->>'shield')::int, floor_losses = (p->>'floorLosses')::int, placed = (p->>'placed')::int,
        peak = (p->>'peak')::int, games = (p->>'games')::int where user_id = '${Z}';
      perform public.fo_rank_apply('${Z}', (p->>'d')::int, (p->>'dm')::numeric, p->>'mode');
      return (select jsonb_build_object('rp', rp, 'mmr', mmr::float8, 'shield', shield, 'floorLosses', floor_losses, 'placed', placed, 'peak', peak, 'games', games) from public.ranks where user_id = '${Z}');
    end $$;`);
  {
    const cases = [];
    for (const rp of [0, 10, 299, 300, 301, 320, 599, 600, 900, 905, 1200, 1795, 1800, 1830, 2400]) for (const d of [-40, -25, -6, -1, 0, 1, 8, 50]) for (const shield of [0, 1, 3])
      for (const floorLosses of [0, 1]) for (const placed of [0, 3, 4, 5]) for (const [mmr, dm] of [[1000, 0], [1000, 12.3], [1450.5, -28.8], [400, -5], [2999, 30]]) for (const mode of ['net', 'bot'])
        cases.push({ rp, d, shield, floorLosses, placed, mmr, dm, mode, peak: Math.max(rp, 500), games: 7 });
    const got = await rows(`select public.t_apply(x.p) as r from jsonb_array_elements(${lit(cases)}::jsonb) with ordinality as x(p, o) order by x.o`);
    let bad = 0, first = '';
    cases.forEach((c, i) => { const w = applyRule({ rp: c.rp, mmr: c.mmr, shield: c.shield, floorLosses: c.floorLosses, placed: c.placed, peak: c.peak, games: c.games }, c), g = got[i].r;
      if (['rp', 'shield', 'floorLosses', 'placed', 'peak', 'games'].some((k) => g[k] !== w[k]) || Math.abs(g.mmr - w.mmr) > 1e-9) { bad++; if (!first) first = JSON.stringify([c, g, w]); } });
    ok(got.length === cases.length && bad === 0, 'floors, shields and placement match the game in ' + cases.length + ' cases (' + bad + ' differ) ' + first);
  }
  await exec(`drop function public.t_apply(jsonb); delete from auth.users where id = '${Z}';`);

  // ---- players -----------------------------------------------------------------------------------
  const U = {}; let un = 0;
  const mk = async (name, acct) => sudo(async () => {
    const id = '00000000-0000-0000-0000-' + String(++un).padStart(12, '0'); U[name] = id;
    await exec(`insert into auth.users (id, raw_user_meta_data) values ('${id}', ${lit({ username: name })});`);
    if (acct !== undefined) await exec(`update public.profiles set data = ${lit({ shells: 5, acct })}::jsonb where id = '${id}';`);
    return id;
  });
  const row = (name) => sudo(async () => one(`select rp, mmr::float8 as mmr, peak, placed, shield, floor_losses as "floorLosses", games from public.ranks where user_id = '${U[name]}'`));
  const set = (name, v) => sudo(async () => exec(`update public.ranks set ${Object.entries(v).map(([k, x]) => k + ' = ' + lit(x)).join(', ')} where user_id = '${U[name]}';`));
  const ago = (id, secs) => sudo(async () => exec(`update public.rank_matches set started_at = started_at - interval '${secs} seconds', reported_at = reported_at - interval '${secs} seconds' where id = '${id}';`));
  const match = (id) => sudo(async () => one(`select state, res, d, dm::float8 as dm, rp, note, mine, theirs from public.rank_matches where id = '${id}'`));
  const call = async (name, fn, ...p) => { as(U[name]); return rpc(fn, ...p); };
  let nonce = 0, keys = 0;
  const ticket = async (from) => (await call(from, 'fo_ticket', 'nonce-' + String(++nonce).padStart(6, '0'))).ticket;
  // two players start an online match the way the game does: each shows the other a ticket
  const pairUp = async (a, b, key) => {
    key = key || 'k' + (++keys) + ':dust:abc';
    const tb = await ticket(b), ta = await ticket(a);
    const ra = await call(a, 'fo_rank_begin', 'net', null, tb, key), rb = await call(b, 'fo_rank_begin', 'net', null, ta, key);
    return { key, a: ra.match, b: rb.match, ra, rb };
  };
  const played = async (m, secs = 600) => { for (const id of [m.a, m.b]) if (id) await ago(id, secs); };

  await mk('new');
  await mk('old', { name: 'Old', rank: { rp: 1200, mmr: 1010.5, peak: 1200, placed: 5, shield: 1, floorLosses: 1, games: 150, base: { rp: 900, seq: 3 } }, history: [], stats: { matches: 150 } });
  await mk('liar', { rank: { rp: 99999, mmr: 9999, peak: 123456, placed: 5, shield: 77, floorLosses: -4, games: 3 } });
  await mk('liar2', { rank: { rp: 4000, mmr: 12, peak: 100, placed: 5, shield: 0, floorLosses: 0, games: 100000 } });
  await mk('junk', { rank: { rp: 'lots', mmr: 'x', peak: null, placed: {}, games: [] } });
  await mk('junk2', { rank: 7 });
  await mk('late', { rank: { rp: 1200, mmr: 1010.5, peak: 1200, placed: 5, shield: 1, floorLosses: 1, games: 150 } });
  await sudo(() => exec(`update public.profiles set created_at = timestamptz '2027-03-01 12:00:00+08' where id = '${U.late}';`));
  await mk('swing', { rank: { rp: 500, mmr: 1600, peak: 500, placed: 5, shield: 0, floorLosses: 0, games: 12 } });

  // ---- nobody gets at the tables ---------------------------------------------------------------
  as(U.new);
  ok(await denied(`select * from public.ranks`), 'a signed-in user cannot read the ranks table');
  ok(await denied(`update public.ranks set rp = 5000`), 'a signed-in user cannot write the ranks table');
  ok(await denied(`insert into public.ranks (user_id, rp) values ('${U.new}', 5000)`), 'a signed-in user cannot add a ranks row');
  ok(await denied(`select * from public.rank_matches`), 'a signed-in user cannot read the matches table');
  ok(await denied(`update public.rank_matches set state = 'done', d = 50`), 'a signed-in user cannot write the matches table');
  ok(await denied(`select public.fo_rank_apply('${U.new}', 50, 0, 'net')`), 'a signed-in user cannot call the function that adds points');
  ok(await denied(`select public.fo_rank_score('${U.new}', 'win', 9, false)`), 'a signed-in user cannot call the scoring function');
  ok(await denied(`select public.fo_rank_settle('${U.old}')`), 'a signed-in user cannot settle someone else');
  ok(await denied(`select public.fo_rank_state('${U.old}')`), 'a signed-in user cannot read someone else\'s rank row');
  as('', 'anon');
  ok(await denied(`select public.fo_rank()`), 'a visitor without an account cannot call fo_rank');
  ok(await denied(`select public.fo_rank_begin('bot', 'easy')`), 'a visitor without an account cannot start a ranked match');
  as('', 'authenticated');
  eq((await rpc('fo_rank')).error, 'auth', 'no account, no rank');

  // ---- the rank a player had comes along, once -------------------------------------------------
  eq((await call('new', 'fo_rank_begin', 'bot', 'easy')).error, 'sync', 'a match cannot start before the rank has been fetched');
  let r = await call('new', 'fo_rank');
  eq([r.ok, r.rank.rp, r.rank.mmr, r.rank.games, r.rank.placed, r.rank.waiting], [true, 0, 1000, 0, 0, 0], 'a new player starts at zero');
  r = await call('old', 'fo_rank');
  eq([r.rank.rp, r.rank.mmr, r.rank.peak, r.rank.placed, r.rank.shield, r.rank.floorLosses, r.rank.games], [1200, 1010.5, 1200, 5, 1, 1, 150], 'an ordinary rank comes along as it is');
  r = await call('liar', 'fo_rank');
  eq([r.rank.rp, r.rank.mmr, r.rank.peak, r.rank.placed, r.rank.shield, r.rank.floorLosses, r.rank.games], [150, 1180, 150, 3, 3, 0, 3], 'an edited rank is held to what three matches allow');
  r = await call('liar2', 'fo_rank');
  eq([r.rank.rp, r.rank.mmr, r.rank.peak], [1500, 700, 1500], 'and to the ceiling for a rank that is carried over');
  r = await call('swing', 'fo_rank');
  eq([r.rank.rp, r.rank.mmr], [500, 1510], 'a rating is held to what the matches played can have moved it');
  r = await call('late', 'fo_rank');
  eq([r.rank.rp, r.rank.mmr, r.rank.games], [0, 1000, 0], 'an account made after the changeover brings no rank along');
  r = await call('junk', 'fo_rank');
  eq([r.rank.rp, r.rank.mmr, r.rank.games], [0, 1000, 0], 'nonsense becomes a fresh rank');
  r = await call('junk2', 'fo_rank');
  eq([r.rank.rp, r.rank.mmr], [0, 1000], 'a rank that is not an object becomes a fresh rank');
  await sudo(() => exec(`update public.profiles set data = jsonb_set(data, '{acct,rank,rp}', '1499') where id = '${U.old}';`));
  eq((await call('old', 'fo_rank')).rank.rp, 1200, 'what the browser writes afterwards changes nothing');
  eq(await sudo(async () => (await one(`select data #>> '{acct,rank,rp}' as v, data ->> 'shells' as s from public.profiles where id = '${U.liar}'`))), { v: '99999', s: '5' }, 'the profile row itself is left as it was');
  eq(await sudo(async () => (await one(`select carried ->> 'rp' as v from public.ranks where user_id = '${U.liar}'`)).v), '99999', 'what was claimed is kept for the record');

  // ---- matches against bots ------------------------------------------------------------------------
  await mk('bot'); await call('bot', 'fo_rank');
  eq((await call('bot', 'fo_rank_begin', 'bot', 'god')).error, 'difficulty', 'a made-up difficulty is refused');
  eq((await call('bot', 'fo_rank_begin', 'bot')).error, 'difficulty', 'a bot match needs a difficulty');
  eq((await call('bot', 'fo_rank_begin', 'duel', 'easy')).error, 'mode', 'a made-up mode is refused');
  let b = await call('bot', 'fo_rank_begin', 'bot', 'hard');
  ok(b.ok && /^[0-9a-f-]{36}$/.test(b.match), 'a bot match starts');
  r = await call('bot', 'fo_rank_finish', b.match, 'win', 9, 0, 'end');
  eq([r.ok, r.state, r.note, r.rank.rp, r.rank.games], [false, 'void', 'fast', 0, 0], 'a win reported seconds after the start is thrown out');
  b = await call('bot', 'fo_rank_begin', 'bot', 'hard');
  await ago(b.match, 100);
  r = await call('bot', 'fo_rank_finish', b.match, 'win', 9, 0, 'end');
  eq([r.state, r.note], ['void', 'fast'], 'nine rounds in 100 seconds is not believed either');
  b = await call('bot', 'fo_rank_begin', 'bot', 'hard');
  await ago(b.match, 240);
  r = await call('bot', 'fo_rank_finish', b.match, 'win', 9, 3, 'end');
  let w = botRule({ res: 'win', d: 6, rp: 0, difficulty: 'easy' });
  eq([r.ok, r.state, r.d, r.rank.rp, r.rank.games, r.rank.mmr], [true, 'done', w.d, w.d, 1, 1000], 'a new player who names a hard bot is paid for the easy one the game gives a new player');
  ok(w.d < botRule({ res: 'win', d: 6, rp: 0, difficulty: 'hard' }).d, 'which is less than the hard bot would pay');
  const again = await call('bot', 'fo_rank_finish', b.match, 'win', 9, 0, 'end');
  eq([again.again, again.d, again.rank.rp, again.rank.games], [true, w.d, w.d, 1], 'reporting the same match twice pays once');
  eq((await call('old', 'fo_rank_finish', b.match, 'win', 9, 0, 'end')).error, 'match', 'nobody can finish someone else\'s match');
  eq((await call('bot', 'fo_rank_finish', b.match, 'won', 9, 0, 'end')).error, 'res', 'a made-up result is refused');
  // the bot the server counts is the one the game gives that rank
  const level = async (rank, named) => { await set('bot', { peak: 2000, ...rank }); const x = await call('bot', 'fo_rank_begin', 'bot', named); return sudo(async () => (await one(`select difficulty as v from public.rank_matches where id = '${x.match}'`)).v); };
  eq([await level({ rp: 299, placed: 5 }, 'pro'), await level({ rp: 300, placed: 5 }, 'pro'), await level({ rp: 650, placed: 5 }, 'pro'), await level({ rp: 900, placed: 5 }, 'pro'), await level({ rp: 2000, peak: 2000, placed: 5 }, 'pro')],
    ['easy', 'normal', 'hard', 'pro', 'pro'], 'the bot is the one the game gives that rank, whatever the page names');
  eq(await level({ rp: 900, peak: 2000, placed: 5 }, 'easy'), 'easy', 'a weaker bot than the rank allows is taken as named');
  eq([await level({ rp: 0, mmr: 1300, placed: 2 }, 'pro'), await level({ rp: 0, mmr: 1300, placed: 5 }, 'pro')], ['hard', 'easy'], 'during placement the rating counts too, as in the game');
  await set('bot', { rp: 650, peak: 2000, mmr: 1000, placed: 5 });
  b = await call('bot', 'fo_rank_begin', 'bot', 'hard'); await ago(b.match, 240);
  r = await call('bot', 'fo_rank_finish', b.match, 'win', 9, 3, 'end');
  eq(r.d, botRule({ res: 'win', d: 6, rp: 650, difficulty: 'hard' }).d, 'a real win against a hard bot pays what the game pays');
  await sudo(() => exec(`delete from public.rank_matches where user_id = '${U.bot}' and state = 'open';`));
  // a loss counts at once, and not below the tier floor
  await set('bot', { rp: 302, peak: 302 });
  b = await call('bot', 'fo_rank_begin', 'bot', 'pro');
  r = await call('bot', 'fo_rank_finish', b.match, 'loss', 2, 9, 'end');
  eq([r.state, r.d, r.rank.rp], ['done', -2, 300], 'a loss counts at once and stops at the tier floor');
  // ceilings
  await set('bot', { rp: 1195, peak: 1195 });
  b = await call('bot', 'fo_rank_begin', 'bot', 'pro'); await ago(b.match, 300);
  r = await call('bot', 'fo_rank_finish', b.match, 'win', 9, 0, 'end');
  eq([r.d, r.rank.rp, r.note], [5, 1200, 'cap'], 'bots take a rank to 1200 and no further');
  b = await call('bot', 'fo_rank_begin', 'bot', 'pro'); await ago(b.match, 300);
  r = await call('bot', 'fo_rank_finish', b.match, 'win', 9, 0, 'end');
  eq([r.state, r.d, r.rank.rp, r.note], ['done', 0, 1200, 'bot-cap'], 'at 1200 a bot win pays nothing');
  eq(r.rank.games, (await row('bot')).games, 'and is not counted as a match');
  await set('bot', { rp: 350, peak: 1200 });
  b = await call('bot', 'fo_rank_begin', 'bot', 'easy'); await ago(b.match, 300);
  r = await call('bot', 'fo_rank_finish', b.match, 'win', 9, 0, 'end');
  eq([r.d, r.note], [0, 'bot-cap'], 'an easy bot pays nothing above 300');
  b = await call('bot', 'fo_rank_begin', 'bot', 'normal'); await ago(b.match, 300);
  r = await call('bot', 'fo_rank_finish', b.match, 'draw', 9, 9, 'end');
  eq([r.state, r.d, r.note], ['done', 0, 'draw'], 'a draw against a bot pays nothing');
  // leaving one open and starting the next
  const left = await call('bot', 'fo_rank_begin', 'bot', 'normal');
  b = await call('bot', 'fo_rank_begin', 'bot', 'normal');
  eq((await match(left.match)).state, 'open', 'starting the next bot match leaves the one before open');
  await ago(left.match, 300);
  r = await call('bot', 'fo_rank_finish', left.match, 'win', 9, 0, 'end');
  ok(r.state === 'done' && r.d > 0, 'so a result that arrives a little late still counts');
  await ago(b.match, 7 * 3600);
  r = await call('bot', 'fo_rank_finish', b.match, 'win', 9, 0, 'end');
  eq([r.state, r.note], ['void', 'expired'], 'a match reported seven hours later is thrown out');
  // forfeit and abandon
  await set('bot', { rp: 400 });
  b = await call('bot', 'fo_rank_begin', 'bot', 'hard');
  r = await call('bot', 'fo_rank_finish', b.match, 'loss', 1, 4, 'forfeit');
  eq(r.d, botRule({ res: 'loss', d: 3, rp: 400, difficulty: 'normal', forfeit: true }).d, 'walking out of a bot match costs the forfeit loss');
  b = await call('bot', 'fo_rank_begin', 'bot', 'hard');
  r = await call('bot', 'fo_rank_finish', b.match, 'void', 0, 0, 'forfeit');
  eq([r.ok, r.state, r.d], [true, 'void', 0], 'a bot match the game threw out counts for nothing');
  // banned
  await mk('ban'); await call('ban', 'fo_rank');
  await sudo(() => exec(`update public.profiles set banned = true where id = '${U.ban}';`));
  eq((await call('ban', 'fo_rank_begin', 'bot', 'easy')).error, 'banned', 'a banned account cannot start a ranked match');
  // too many
  await mk('fast'); await call('fast', 'fo_rank');
  let last = null;
  for (let i = 0; i < 41; i++) last = await call('fast', 'fo_rank_begin', 'bot', 'easy');
  eq(last.error, 'rate', 'the 41st ranked match in an hour is refused');

  // ---- online matches ----------------------------------------------------------------------------
  await mk('a'); await mk('b'); await mk('c'); await mk('d');
  for (const n of ['a', 'b', 'c', 'd']) await call(n, 'fo_rank');
  eq((await call('a', 'fo_rank_begin', 'net', null, null, 'k:1:abc')).error, 'ticket', 'an online match needs the other player\'s ticket');
  eq((await call('a', 'fo_rank_begin', 'net', null, await ticket('a'), 'k:1:abc')).error, 'ticket', 'a player\'s own ticket does not count');
  eq((await call('a', 'fo_rank_begin', 'net', null, '00000000-0000-0000-0000-00000000dead', 'k:1:abc')).error, 'ticket', 'a made-up ticket does not count');
  eq((await call('a', 'fo_rank_begin', 'net', null, await ticket('b'), 'x y')).error, 'key', 'an online match needs a proper key');
  eq((await call('a', 'fo_rank_begin', 'net', null, await ticket('b'), null)).error, 'key', 'an online match needs a key');

  // an honest match: the loser reports first
  let m = await pairUp('a', 'b');
  eq([m.ra.ok, m.ra.paired, m.rb.ok, m.rb.paired], [true, false, true, true], 'both sides register and the second sees the first');
  eq((await call('a', 'fo_rank_begin', 'net', null, await ticket('b'), m.key)).match, m.a, 'registering the same match again gives the same match');
  await played(m);
  let lose = netRule({ res: 'loss', d: 5, me: { rp: 0, mmr: 1000 }, oppMmr: 1000, placement: true });
  let win = netRule({ res: 'win', d: 5, me: { rp: 0, mmr: 1000 }, oppMmr: 1000, placement: true });
  r = await call('b', 'fo_rank_finish', m.b, 'loss', 4, 9, 'end');
  eq([r.state, r.d, r.rank.rp, r.rank.mmr, r.rank.placed], ['done', 0, 0, applyRule({ rp: 0, mmr: 1000, shield: 0, floorLosses: 0, placed: 0 }, { d: lose.d, dm: lose.dm }).mmr, 1], 'the loser is settled at once');
  r = await call('a', 'fo_rank_finish', m.a, 'win', 9, 4, 'end');
  eq([r.ok, r.state, r.d, r.rank.rp, r.rank.mmr, r.rank.games, r.rank.waiting], [true, 'done', win.d, win.d, 1000 + win.dm, 1, 0], 'the winner is paid what the game pays, once the loser has said so');

  // an honest match: the winner reports first and waits
  m = await pairUp('c', 'd'); await played(m);
  r = await call('c', 'fo_rank_finish', m.a, 'win', 9, 7, 'end');
  eq([r.ok, r.state, r.d, r.rank.rp, r.rank.waiting], [true, 'wait', 0, 0, 1], 'a win waits for the other side');
  r = await call('d', 'fo_rank_finish', m.b, 'loss', 7, 9, 'end');
  eq(r.state, 'done', 'the loser reports');
  win = netRule({ res: 'win', d: 2, me: { rp: 0, mmr: 1000 }, oppMmr: 1000, placement: true });
  r = await call('c', 'fo_rank');
  eq([r.rank.rp, r.rank.waiting, r.rank.last[0].state, r.rank.last[0].d], [win.d, 0, 'done', win.d], 'and the waiting win is paid, as the winner sees on the next look');

  // the margin is the smaller of the two reports
  m = await pairUp('c', 'd'); await played(m);
  let cBefore = await row('c'), dBefore = await row('d');
  await call('d', 'fo_rank_finish', m.b, 'loss', 8, 9, 'end');
  r = await call('c', 'fo_rank_finish', m.a, 'win', 9, 0, 'end');
  win = netRule({ res: 'win', d: 1, me: cBefore, oppMmr: dBefore.mmr, placement: true });
  eq(r.d, applyRule(cBefore, { d: win.d, dm: win.dm }).rp - cBefore.rp, 'a winner who claims a bigger margin than the loser admits gets the smaller one');

  // both say they won
  m = await pairUp('a', 'b'); await played(m);
  let aBefore = await row('a'), bBefore = await row('b');
  r = await call('a', 'fo_rank_finish', m.a, 'win', 9, 2, 'end');
  eq(r.state, 'wait', 'the first claim waits');
  r = await call('b', 'fo_rank_finish', m.b, 'win', 9, 2, 'end');
  eq([r.ok, r.state, r.note], [false, 'void', 'dispute'], 'two winners: nobody is paid');
  eq([(await match(m.a)).state, await row('a'), await row('b')], ['void', aBefore, bBefore], 'and both ranks stay as they were');

  // a draw both agree on
  m = await pairUp('a', 'b'); await played(m);
  await call('a', 'fo_rank_finish', m.a, 'draw', 12, 12, 'end');
  r = await call('b', 'fo_rank_finish', m.b, 'draw', 12, 12, 'end');
  eq([r.state, (await match(m.a)).state], ['done', 'done'], 'a draw both sides report is settled for both');
  ok((await row('a')).games === aBefore.games + 1 && (await row('b')).games === bBefore.games + 1, 'and counts as a match for both');
  // a draw against a claimed win
  m = await pairUp('a', 'b'); await played(m);
  await call('a', 'fo_rank_finish', m.a, 'draw', 12, 12, 'end');
  r = await call('b', 'fo_rank_finish', m.b, 'win', 13, 12, 'end');
  eq([r.state, (await match(m.a)).state], ['void', 'void'], 'a draw against a claimed win is a dispute');
  // a win claimed after the other side already lost... twice
  m = await pairUp('a', 'b'); await played(m);
  await call('a', 'fo_rank_finish', m.a, 'loss', 3, 9, 'end');
  r = await call('b', 'fo_rank_finish', m.b, 'loss', 3, 9, 'end');
  eq([r.state, (await match(m.a)).state], ['done', 'done'], 'two losers both lose (nobody gains by it)');
  // a draw claimed against a loss
  m = await pairUp('a', 'b'); await played(m);
  await call('a', 'fo_rank_finish', m.a, 'loss', 3, 9, 'end');
  r = await call('b', 'fo_rank_finish', m.b, 'draw', 9, 9, 'end');
  eq([r.state, r.note], ['void', 'dispute'], 'a draw against an admitted loss is thrown out');

  // the other side never registered the match
  await mk('e'); await mk('f'); await call('e', 'fo_rank'); await call('f', 'fo_rank');
  const tf = await ticket('f');
  let solo = await call('e', 'fo_rank_begin', 'net', null, tf, 'solo:1:abc');
  eq([solo.ok, solo.paired], [true, false], 'one side can register alone');
  await ago(solo.match, 600);
  r = await call('e', 'fo_rank_finish', solo.match, 'win', 9, 0, 'end');
  eq([r.state, r.rank.rp], ['wait', 0], 'its win waits');
  await ago(solo.match, 200);
  r = await call('e', 'fo_rank');
  eq([r.rank.rp, r.rank.waiting, r.rank.last[0].state, r.rank.last[0].note], [0, 0, 'void', 'unpaired'], 'and is thrown out when the other side never shows up');
  eq((await row('f')).games, 0, 'the player who was named loses nothing');
  // a loss against a player who never registered (an old page, say) does not count either
  solo = await call('e', 'fo_rank_begin', 'net', null, tf, 'solo:2:abc');
  r = await call('e', 'fo_rank_finish', solo.match, 'loss', 0, 9, 'end');
  eq([r.state, r.rank.games, r.rank.waiting], ['wait', 0, 1], 'a loss reported alone waits too');
  await ago(solo.match, 200);
  r = await call('e', 'fo_rank');
  eq([(await match(solo.match)).note, r.rank.games, r.rank.mmr], ['unpaired', 0, 1000], 'and is thrown out: a match only one side registered counts for nobody');

  // the other side started the match and then went away
  m = await pairUp('e', 'f'); await played(m, 600);
  let eBefore = await row('e'), fBefore = await row('f');
  r = await call('e', 'fo_rank_finish', m.a, 'win', 6, 2, 'peer-left');
  eq(r.state, 'wait', 'a win against a player who left waits');
  await ago(m.a, 200);
  eq((await call('e', 'fo_rank')).rank.waiting, 1, 'it keeps waiting while the other side could still be playing');
  await played(m, 3 * 3600);
  eq((await call('e', 'fo_rank')).rank.waiting, 1, 'and for hours after: the other side may only be offline');
  await played(m, 3 * 3600);
  r = await call('e', 'fo_rank');
  win = netRule({ res: 'win', d: 4, me: eBefore, oppMmr: fBefore.mmr, placement: true, forfeit: true });
  lose = netRule({ res: 'loss', d: 4, me: fBefore, oppMmr: eBefore.mmr, placement: true, forfeit: true });
  eq([r.rank.waiting, r.rank.rp], [0, applyRule(eBefore, { d: win.d, dm: win.dm }).rp], 'after six hours of silence the win counts, as a forfeit');
  eq([(await match(m.b)).state, (await match(m.b)).res, (await row('f')).mmr], ['done', 'loss', applyRule(fBefore, { d: lose.d, dm: lose.dm }).mmr], 'and the player who left takes the forfeit loss');
  r = await call('f', 'fo_rank_finish', m.b, 'win', 9, 0, 'end');
  eq([r.again, r.state], [true, 'done'], 'coming back later with another story changes nothing');
  // ... unless it came back in time
  m = await pairUp('e', 'f'); await played(m, 600);
  await call('e', 'fo_rank_finish', m.a, 'win', 6, 2, 'peer-left');
  await ago(m.a, 200);
  r = await call('f', 'fo_rank_finish', m.b, 'loss', 2, 6, 'forfeit');
  eq([r.state, (await match(m.a)).state], ['done', 'done'], 'a player who comes back and admits the loss settles both at once');
  // a short lone claim against an open match
  m = await pairUp('e', 'f'); await played(m, 3000);
  await call('e', 'fo_rank_finish', m.a, 'draw', 5, 5, 'drop');
  await played(m, 6 * 3600);
  await call('e', 'fo_rank');
  eq([(await match(m.a)).state, (await match(m.a)).note, (await match(m.b)).state], ['void', 'unconfirmed', 'open'], 'a lone draw is never confirmed by silence');
  // settling happens from the other side's calls too
  m = await pairUp('e', 'f'); await played(m, 600);
  await call('e', 'fo_rank_finish', m.a, 'win', 9, 1, 'end');
  await played(m, 6 * 3600 + 60);
  eBefore = await row('e');
  await call('f', 'fo_rank');
  ok((await row('e')).rp > eBefore.rp && (await match(m.b)).state === 'done', 'the player who left settles the waiting win on its own next visit');
  // ... and a story that arrives after the six hours does not undo it
  m = await pairUp('e', 'f'); await played(m, 600);
  await call('e', 'fo_rank_finish', m.a, 'win', 9, 1, 'end');
  await played(m, 6 * 3600 + 60);
  eBefore = await row('e');
  r = await call('f', 'fo_rank_finish', m.b, 'win', 9, 1, 'end');
  eq([r.state, (await match(m.b)).res, (await match(m.a)).state, (await row('e')).rp > eBefore.rp], ['done', 'loss', 'done', true], 'a claim that comes after the six hours loses to the win that waited');
  // the two halves of a match start within minutes of each other
  m = await pairUp('e', 'f'); await ago(m.b, 2400); await ago(m.a, 600);
  await call('e', 'fo_rank_finish', m.a, 'win', 9, 1, 'end');
  await ago(m.a, 200);
  await call('e', 'fo_rank');
  eq((await match(m.a)).note, 'unpaired', 'a match the other side registered long before is not the same match');

  // the same opponent again and again
  await mk('g'); await mk('h'); await call('g', 'fo_rank'); await call('h', 'fo_rank');
  const gains = [];
  for (let i = 0; i < 12; i++) {
    m = await pairUp('g', 'h'); await played(m);
    await call('h', 'fo_rank_finish', m.b, 'loss', 0, 9, 'end');
    r = await call('g', 'fo_rank_finish', m.a, 'win', 9, 0, 'end');
    gains.push([r.d, (await match(m.a)).note]);
  }
  ok(gains.slice(0, 5).every((x) => x[0] >= 8) && gains.slice(5, 10).every((x, i) => x[0] > 0) && gains[10][0] === 0 && gains[11][0] === 0 && gains[10][1] === 'friendly',
    'beating the same player pays in full five times, half five times, then nothing: ' + JSON.stringify(gains.map((x) => x[0])));
  const gRow = await row('g');
  eq(gRow.games, 10, 'matches that pay nothing are not counted');
  // the cap cannot be reset from the browser: the history is the server's
  await set('g', { rp: 1000, mmr: 1400, placed: 5 }); await set('h', { rp: 1000, mmr: 1400, placed: 5 });
  await sudo(() => exec(`update public.rank_matches set reported_at = reported_at - interval '25 hours', started_at = started_at - interval '25 hours' where user_id in ('${U.g}', '${U.h}');`));
  m = await pairUp('g', 'h'); await played(m);
  await call('h', 'fo_rank_finish', m.b, 'loss', 0, 9, 'end');
  r = await call('g', 'fo_rank_finish', m.a, 'win', 9, 0, 'end');
  win = netRule({ res: 'win', d: 9, me: { rp: 1000, mmr: 1400 }, oppMmr: 1400 });
  eq(r.d, win.d, 'a day later the same pair pays in full again');

  // the opponent's strength is the server's number
  await mk('s'); await mk('t'); await call('s', 'fo_rank'); await call('t', 'fo_rank');
  await set('s', { rp: 600, mmr: 1300, placed: 5 }); await set('t', { rp: 900, mmr: 1550.5, placed: 5 });
  m = await pairUp('s', 't'); await played(m);
  await call('t', 'fo_rank_finish', m.b, 'loss', 5, 9, 'end');
  r = await call('s', 'fo_rank_finish', m.a, 'win', 9, 5, 'end');
  win = netRule({ res: 'win', d: 4, me: { rp: 600, mmr: 1300 }, oppMmr: 1550.5 });
  lose = netRule({ res: 'loss', d: 4, me: { rp: 900, mmr: 1550.5 }, oppMmr: 1300 });
  eq([r.d, r.rank.mmr, (await row('t')).mmr], [win.d, Wg(1300 + win.dm), Wg(1550.5 + lose.dm)], 'both sides are scored against the rating the server holds for the other');
  // floors and shields over a run of losses
  await set('t', { rp: 900, mmr: 1550.5, placed: 5, shield: 0, floor_losses: 0 });
  const seen = [];
  for (let i = 0; i < 3; i++) { m = await pairUp('s', 't'); r = await call('t', 'fo_rank_finish', m.b, 'loss', 0, 9, 'end'); seen.push(r.rank.rp); }
  eq(seen.slice(0, 2), [900, 875], 'at a tier floor the first loss is held and the second drops 25');
  ok(seen[2] < 875, 'and below the floor losses count in full');

  // the game threw the match out
  m = await pairUp('s', 't');
  r = await call('s', 'fo_rank_finish', m.a, 'void', 1, 0, 'drop');
  eq([r.ok, r.state, r.note], [true, 'void', 'client'], 'a match that broke off in the first rounds counts for nothing');
  m = await pairUp('s', 't'); await played(m, 140);
  r = await call('s', 'fo_rank_finish', m.a, 'void', 1, 1, 'drop');
  eq([r.ok, r.state], [true, 'void'], 'also a little over two minutes in');
  m = await pairUp('s', 't'); await played(m, 400);
  let sBefore = await row('s'), tBefore = await row('t');
  r = await call('s', 'fo_rank_finish', m.a, 'void', 2, 8, 'end');
  eq([r.ok, r.state, r.note], [true, 'void', 'client-late'], 'late in a match "throw it out" is taken too, and marked as late');
  r = await call('t', 'fo_rank_finish', m.b, 'win', 9, 2, 'end');
  eq([r.state, r.note], ['void', 'other-void'], 'the other side\'s win is then not paid');
  eq([await row('s'), await row('t')], [sBefore, tBefore], 'and neither rank moves: a player who was silent or thrown out is never charged for it');

  // a win that comes too quickly online
  m = await pairUp('s', 't'); await played(m, 30);
  r = await call('s', 'fo_rank_finish', m.a, 'win', 9, 0, 'end');
  eq([r.state, r.note], ['void', 'fast'], 'an online win after half a minute is thrown out');
  r = await call('t', 'fo_rank_finish', m.b, 'loss', 0, 9, 'end');
  eq(r.state, 'done', 'the other side\'s loss still stands on its own word');
  m = await pairUp('s', 't'); await played(m, 600);
  r = await call('s', 'fo_rank_finish', m.a, 'win', 0, 0, 'peer-left');
  eq([r.state, r.note], ['void', 'fast'], 'a win without a round is not a match');

  // somebody else's key
  m = await pairUp('s', 't');
  const tu = await ticket('t');
  r = await call('a', 'fo_rank_begin', 'net', null, tu, m.key);
  eq([r.ok, r.paired], [true, false], 'a third player can use the key, but is paired with nobody');
  await ago(r.match, 600);
  const third = r.match;
  await call('a', 'fo_rank_finish', third, 'win', 9, 0, 'end');
  await ago(third, 4000);
  aBefore = await row('a');
  await call('a', 'fo_rank');
  eq([(await match(third)).note, (await row('a')).rp], ['unpaired', aBefore.rp], 'and gets nothing from it');

  // numbers out of range do no harm
  m = await pairUp('s', 't'); await played(m, 900);
  await call('t', 'fo_rank_finish', m.b, 'loss', -5, 100000, 'whatever');
  r = await call('s', 'fo_rank_finish', m.a, 'win', 100000, -5, null);
  ok(r.state === 'done' && r.d <= 50 && r.d >= 8, 'absurd scores are clamped: ' + r.d);
  const all = await sudo(() => one(`select count(*)::int as n, coalesce(max(d), 0) as hi, coalesce(min(d), 0) as lo from public.rank_matches`));
  const big = await sudo(() => one(`select count(*)::int as n from public.rank_matches m where m.d > 50 and not exists (select 1 from public.ranks r where r.user_id = m.user_id and r.placed = 5)`));
  ok(all.hi <= 900 && all.lo >= -40 && big.n === 0, 'no match moved a rank by more than the rules allow; only the fifth placement match pays more than 50 (' + all.lo + ' to ' + all.hi + ')');
  const sums = await sudo(() => rows(`select r.user_id, r.rp, r.games, r.peak from public.ranks r where r.rp < 0 or r.rp > 5000 or r.peak < r.rp or r.games < 0`));
  eq(sums.length, 0, 'every rank row is within range and no peak is below the rank');

  // an account that goes away takes its rank along
  await sudo(() => exec(`delete from auth.users where id = '${U.h}';`));
  eq(await sudo(async () => (await one(`select (select count(*) from public.ranks where user_id = '${U.h}')::int as r, (select count(*) from public.rank_matches where user_id = '${U.h}')::int as m, (select count(*) from public.rank_matches where user_id = '${U.g}')::int as g`))),
    { r: 0, m: 0, g: 13 }, 'deleting an account deletes its rank and its matches, and nobody else\'s');
  ok((await call('g', 'fo_rank')).ok, 'and the rest keeps working');

  // ---- many reports at the same moment --------------------------------------------------------
  {
    await mk('x'); await mk('y'); await call('x', 'fo_rank'); await call('y', 'fo_rank');
    const ms = []; for (let i = 0; i < 8; i++) { const mm = await pairUp('x', 'y'); await played(mm, 600); ms.push(mm); }
    const say = (uid, id, res, mine, theirs) => `do $$ begin perform set_config('request.jwt.claim.sub', '${uid}', false); end $$; set role authenticated;\nselect public.fo_rank_finish('${id}', '${res}', ${mine}, ${theirs}, 'end');\nselect public.fo_rank();\n`;
    let errs = await par(ms.flatMap((mm) => [say(U.x, mm.a, 'win', 9, 4), say(U.y, mm.b, 'loss', 4, 9)]));
    const dead = errs.filter((e) => /deadlock detected/.test(e)).length, other = errs.filter((e) => e && !/deadlock detected/.test(e));
    eq(other, [], 'sixteen reports at the same moment: none fails for a reason of its own (' + dead + ' were told to try again)');
    // the game sends again what did not get through
    for (const mm of ms) { await call('x', 'fo_rank_finish', mm.a, 'win', 9, 4, 'end'); await call('y', 'fo_rank_finish', mm.b, 'loss', 4, 9, 'end'); }
    await call('x', 'fo_rank'); await call('y', 'fo_rank');
    const sum = await sudo(async () => one(`select (select count(*) from public.rank_matches where user_id in ('${U.x}', '${U.y}') and state <> 'done')::int as open,
      (select coalesce(sum(d), 0) from public.rank_matches where user_id = '${U.x}')::int as dx, (select rp from public.ranks where user_id = '${U.x}') as rx, (select games from public.ranks where user_id = '${U.x}') as gx,
      (select count(*) from public.rank_matches where user_id = '${U.x}' and state = 'done' and note is distinct from 'friendly')::int as nx, (select games from public.ranks where user_id = '${U.y}') as gy`));
    eq([sum.open, sum.rx === sum.dx, sum.gx === sum.nx, sum.gy], [0, true, true, 8], 'afterwards every match is settled exactly once and the rank is the sum of its matches');
  }

  // ---- taking it out again -----------------------------------------------------------------------
  admin();
  const undo = rank.slice(rank.indexOf('-- ---- taking it out again')).split('\n').filter((l) => /^--   /.test(l)).map((l) => l.slice(5)).join('\n');
  ok(/drop function/.test(undo) && /drop table/.test(undo), 'the file says how to take it out');
  await exec(undo);
  const gone = await rows(`select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind in ('r', 'v') order by 1`);
  eq(gone.map((t) => t.relname), before.map((t) => t.relname), 'after the undo the tables are exactly the ones from before');
  const goneFns = await rows(`select p.oid::regprocedure::text as f, md5(p.prosrc) as h from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' order by 1`);
  eq(goneFns, beforeFns, 'and so are the functions');
  eq(await one(`select data #>> '{acct,rank,rp}' as v from public.profiles where id = '${U.old}'`), { v: '1499' }, 'the profiles keep what they had');
  await exec(rank);
  ok((await call('old', 'fo_rank')).ok, 'and it can be put back');
} catch (e) {
  fails++; console.error('FAIL (stopped) ' + (e && e.stack || e));
} finally {
  admin();
  await close();
}
console.log('rank sql: ' + passes + ' passed, ' + fails + ' failed');
process.exit(fails ? 1 : 0);
