#!/usr/bin/env node
// Runs tools/accounts.sql in a real Postgres (PGlite, Postgres compiled to WebAssembly)
// with a small stand-in for what Supabase provides (roles, auth.users, auth.uid()),
// then exercises the wallet, gift, ticket and report functions as a browser would.
// Not part of CI (it needs `npm i @electric-sql/pglite`); the script says so and
// exits 0 when the package is missing.
// usage: node tools/wallet-sql-test.mjs [--pglite /path/to/node_modules]
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2), gi = args.indexOf('--pglite');
let PGlite = null;
for (const base of [gi >= 0 ? args[gi + 1] : null, path.join(here, '..', 'node_modules'), '/tmp/pgl/node_modules'].filter(Boolean)) {
  try { const req = createRequire(path.join(base, 'x.js')); PGlite = (await import(pathToFileURL(req.resolve('@electric-sql/pglite')).href)).PGlite; break; } catch (e) { /* next */ }
}
if (!PGlite) { console.log('wallet sql: skipped (npm i @electric-sql/pglite to run it)'); process.exit(0); }

let passes = 0, fails = 0;
const ok = (c, m) => { if (c) passes++; else { fails++; console.error('FAIL ' + m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + ' (got ' + JSON.stringify(a) + ', want ' + JSON.stringify(b) + ')');

const db = new PGlite();
const sql = fs.readFileSync(path.join(here, 'accounts.sql'), 'utf8');
// ---- what Supabase has before our script runs --------------------------------------------
await db.exec(`
  create role anon nologin; create role authenticated nologin;
  create schema auth;
  create table auth.users (id uuid primary key, raw_user_meta_data jsonb not null default '{}', created_at timestamptz not null default now());
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated; grant execute on function auth.uid() to anon, authenticated;
  grant usage on schema public to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant execute on functions to anon, authenticated;
`);
const U = { old: '00000000-0000-0000-0000-00000000000a', rich: '00000000-0000-0000-0000-00000000000b', odd: '00000000-0000-0000-0000-00000000000c', fresh: '00000000-0000-0000-0000-00000000000d', dev: '00000000-0000-0000-0000-00000000000e' };
const one = async (q, p) => (await db.query(q, p)).rows[0];
const admin = async () => { await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false)`); };
const as = async (role, uid) => { await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid || ''}', false); set role ${role}`); };
const rpc = async (fn, ...p) => { const r = await one(`select public.${fn}(${p.map((_, i) => '$' + (i + 1)).join(', ')}) as r`, p); return r.r; };
const denied = async (q) => { try { await db.query(q); return false; } catch (e) { return /permission denied/.test(String(e.message)); } };

await db.exec(sql);                                    // first run: nothing to move yet
ok(true, 'script runs on an empty project');
// accounts from before the wallet existed
const mk = async (id, name, when) => { await db.query(`insert into auth.users (id, raw_user_meta_data, created_at) values ($1, $2, $3)`, [id, JSON.stringify({ username: name }), when]); await db.query(`update public.profiles set created_at = $2 where id = $1`, [id, when]); };
await mk(U.old, 'Old', '2026-11-20T00:00:00Z');
await mk(U.rich, 'Rich', '2026-12-01T00:00:00Z');
await mk(U.odd, 'Odd', '2026-12-10T00:00:00Z');
await mk(U.dev, 'DEV', '2026-11-01T00:00:00Z');
const today = (await one(`select public.fo_today()::text as d`)).d, yest = (await one(`select (public.fo_today() - 1)::text as d`)).d;
await db.query(`update public.profiles set data = $2 where id = $1`, [U.old, JSON.stringify({ shells: 730, earned: 2100, paints: ['stock', 'neon'], knives: ['karambit'], sign: { last: yest, streak: 4, total: 11 } })]);
await db.query(`update public.profiles set data = $2 where id = $1`, [U.rich, JSON.stringify({ shells: 99999999, earned: 1e30, paints: ['stock', 'blackgold', 'made_up'], knives: ['butterfly', 'butterfly'], sign: { last: '2031-01-01', streak: -5 } })]);
await db.query(`update public.profiles set data = $2 where id = $1`, [U.odd, JSON.stringify({ shells: 'lots', paints: 'neon', knives: { a: 1 }, sign: 7 })]);
await db.exec(sql);                                    // the run that moves them
const w = async (id) => one(`select * from public.wallets where user_id = $1`, [id]);
let r = await w(U.old);
eq([r.shells, r.earned, r.paints, r.knives, r.sign_streak, r.sign_total], [730, 2100, ['neon'], ['karambit'], 4, 11], 'an ordinary account moves over as it is');
r = await w(U.rich);
eq([r.shells, r.paints, r.knives, r.sign_streak], [10000, ['blackgold'], ['butterfly'], 0], 'an edited balance is capped and made-up items are dropped');
ok(String((await one(`select sign_last::text as d from public.wallets where user_id = $1`, [U.rich])).d) === today, 'a sign-in date in the future becomes today');
r = await w(U.odd);
eq([r.shells, r.paints, r.knives], [0, [], []], 'nonsense progress becomes an empty wallet');
await db.query(`update public.profiles set data = '{"shells": 5}' where id = $1`, [U.old]);
await db.exec(sql);
eq((await w(U.old)).shells, 730, 'running the script again resets nothing');
ok((await one(`select is_dev from public.profiles where id = $1`, [U.dev])).is_dev === true, 'the DEV account is still the developer');

// ---- the browser cannot touch the tables ---------------------------------------------------
await as('authenticated', U.old);
ok(await denied(`select * from public.wallets`), 'a signed-in user cannot read the wallets table');
ok(await denied(`update public.wallets set shells = 999999`), 'a signed-in user cannot write the wallets table');
ok(await denied(`update public.profiles set banned = false`), 'a signed-in user cannot change the ban flag');
ok(await denied(`insert into public.gift_claims (gift_id, user_id, amount) values ('x', '${U.old}', 1)`), 'a signed-in user cannot write gift claims');
ok(await denied(`select * from public.cheat_reports`), 'a signed-in user cannot read reports');
ok(await denied(`select * from public.cheat_summary`), 'a signed-in user cannot read the report summary');
ok(await denied(`select public.fo_state('${U.rich}')`), 'a signed-in user cannot read another wallet through fo_state');
ok(await denied(`update public.shop_items set price = 0`), 'a signed-in user cannot change prices');
await as('anon');
ok(await denied(`select public.fo_wallet(null)`), 'a visitor cannot call fo_wallet');
ok(Array.isArray(await rpc('fo_gifts')), 'a visitor can list the running gifts');

// ---- wallet ---------------------------------------------------------------------------------
await as('authenticated', U.old);
r = await rpc('fo_wallet', null);
eq([r.ok, r.wallet.shells, r.wallet.paints, r.wallet.sign.streak, r.wallet.day_left], [true, 730, ['neon'], 4, 3000], 'fo_wallet shows the wallet');
r = await rpc('fo_wallet', JSON.stringify({ shells: 50000 }));
eq(r.wallet.shells, 730, 'an existing wallet ignores a carry-over');
// sign-in
r = await rpc('fo_sign');
eq([r.ok, r.awarded, r.streak, r.wallet.shells], [true, 90, 5, 820], 'day 5 of a streak pays 90');
r = await rpc('fo_sign');
eq([r.ok, r.error, r.wallet.shells], [false, 'signed', 820], 'one sign-in a day');
// rewards
r = await rpc('fo_earn', 'match', 4000, null);
eq([r.ok, r.awarded, r.wallet.shells], [true, 40, 860], 'a match pays at most 40');
r = await rpc('fo_earn', 'zombie', 400, null);
eq([r.ok, r.error], [false, 'rate'], 'two match payouts within 40 seconds: the second is refused');
r = await rpc('fo_earn', 'rivalry', 15, null);
eq([r.ok, r.awarded], [true, 15], 'small rewards are not rate limited');
r = await rpc('fo_earn', 'jackpot', 100, null);
eq([r.ok, r.error], [false, 'kind'], 'unknown reward kinds pay nothing');
r = await rpc('fo_earn', 'match', -5, null);
eq(r.ok, false, 'negative amounts pay nothing');
r = await rpc('fo_earn', 'tutorial', 150, 'basic');
eq([r.ok, r.awarded], [true, 150], 'a tutorial pays once');
r = await rpc('fo_earn', 'tutorial', 150, 'basic');
eq([r.ok, r.error], [false, 'once'], 'the same tutorial does not pay again');
r = await rpc('fo_earn', 'tutorial', 150, 'made_up');
eq([r.ok, r.error], [false, 'ref'], 'made-up tutorials pay nothing');
let total = 40 + 15 + 150;
for (let i = 0; i < 3; i++) { r = await rpc('fo_earn', 'contract', 1000, 'c' + i); total += r.awarded || 0; }
eq([total, r.awarded, r.wallet.day_left], [3000, 795, 0], 'a day pays 3000 in total, the last reward is cut to fit');
r = await rpc('fo_earn', 'contract', 50, null);
eq([r.ok, r.error], [false, 'daily'], 'after the daily limit nothing more is paid');
const bal = r.wallet.shells;
eq(bal, 820 + 3000, 'balance after a full day');
// shop
r = await rpc('fo_buy', 'paint', 'crimson_carbon');
eq([r.ok, r.wallet.shells, r.wallet.paints.includes('crimson_carbon')], [true, bal - 1100, true], 'buying takes the server price');
r = await rpc('fo_buy', 'paint', 'crimson_carbon');
eq([r.ok, r.owned, r.wallet.shells], [true, true, bal - 1100], 'buying an owned paint costs nothing');
r = await rpc('fo_buy', 'knife', 'gold_knife');
eq([r.ok, r.error], [false, 'item'], 'unknown items cannot be bought');
await as('authenticated', U.odd);
r = await rpc('fo_buy', 'knife', 'butterfly');
eq([r.ok, r.error, r.short], [false, 'short', 900], 'no shells, no knife');
await admin();
eq((await one(`select count(*)::int as n from public.wallet_log where user_id = $1`, [U.old])).n, 8, 'every change is in the log');

// ---- a new account carries over a bounded part of the guest progress ---------------------------
await mk(U.fresh, 'Fresh', new Date().toISOString());
ok(!(await w(U.fresh)), 'a new account has no wallet until it asks');
await as('authenticated', U.fresh);
r = await rpc('fo_wallet', JSON.stringify({ shells: 99999, paints: ['stock', 'sand', 'jungle', 'ocean', 'sakura', 'lava', 'snow', 'neon', 'blackgold', 'cyber_prism', 'crimson_carbon'], knives: ['karambit', 'butterfly'] }));
const worth = (x) => x.paints.concat(x.knives).length;
ok(r.ok && r.wallet.shells === 0 && worth(r.wallet) === 8, 'carry-over stops at a worth of 3000 (' + r.wallet.shells + ' shells, ' + JSON.stringify(r.wallet.paints.concat(r.wallet.knives)) + ')');
await admin(); await db.query(`delete from public.wallets where user_id = $1`, [U.fresh]); await as('authenticated', U.fresh);
r = await rpc('fo_wallet', JSON.stringify({ shells: 420, paints: ['stock', 'sand'], knives: [] }));
eq([r.wallet.shells, r.wallet.paints], [420, ['sand']], 'an honest guest keeps everything');

// ---- gifts ---------------------------------------------------------------------------------
await admin();
const real = await one(`select * from public.gifts where id = '2026-12-veterans'`);
eq([real.amount, new Date(real.registered_before).toISOString(), new Date(real.ends_at).toISOString()], [1000, '2026-12-16T04:00:00.000Z', '2026-12-23T15:59:59.000Z'], 'the December gift: 1000 shells, accounts before 16 Dec 10:10, until 23 Dec 23:59:59 (UTC+8)');
await db.exec(`
  delete from public.gifts;
  insert into public.gifts (id, amount, registered_before, starts_at, ends_at, zh, en) values
    ('run', 1000, '2026-12-16 10:10:00+08', now() - interval '1 hour', now() + interval '7 days', '老玩家礼物', 'Veteran gift'),
    ('over', 500, now(), now() - interval '9 days', now() - interval '1 day', '', ''),
    ('soon', 500, now(), now() + interval '1 day', now() + interval '9 days', '', '');`);
await as('authenticated', U.odd);
r = await rpc('fo_wallet', null);
eq(r.wallet.gifts.map((g) => [g.id, g.eligible, g.claimed]), [['run', true, false]], 'only the running gift is offered');
r = await rpc('fo_claim_gift', 'run');
eq([r.ok, r.awarded, r.wallet.shells, r.wallet.gifts[0].claimed], [true, 1000, 1000, true], 'an old account takes the gift');
r = await rpc('fo_claim_gift', 'run');
eq([r.ok, r.error, r.wallet.shells], [false, 'claimed', 1000], 'only once');
eq((await rpc('fo_claim_gift', 'over')).error, 'ended', 'not after it ended');
eq((await rpc('fo_claim_gift', 'soon')).error, 'gift', 'not before it starts');
eq((await rpc('fo_claim_gift', 'nope')).error, 'gift', 'not a gift that does not exist');
await as('authenticated', U.fresh);
r = await rpc('fo_wallet', null);
eq(r.wallet.gifts.map((g) => [g.id, g.eligible]), [['run', false]], 'a new account sees that it is not eligible');
r = await rpc('fo_claim_gift', 'run');
eq([r.ok, r.error], [false, 'new'], 'an account registered after the announcement gets nothing');
eq((await rpc('fo_wallet', null)).wallet.shells, 420, 'and its balance is unchanged');

// ---- tickets -------------------------------------------------------------------------------
await as('authenticated', U.old);
r = await rpc('fo_ticket', 'short');
eq(r.error, 'nonce', 'a nonce has to look like one');
const t1 = await rpc('fo_ticket', 'nonce-from-peer-B-0001');
ok(t1.ok && /^[0-9a-f-]{36}$/.test(t1.ticket) && t1.name === 'Old', 'a signed-in player gets a ticket');
await as('anon');
r = await rpc('fo_ticket_check', t1.ticket, 'nonce-from-peer-B-0001');
ok(r.ok && r.name === 'Old' && r.days >= 20 && r.dev === false, 'the other side learns who it is and how old the account is ' + JSON.stringify(r));
eq((await rpc('fo_ticket_check', t1.ticket, 'nonce-from-peer-C-0002')).ok, false, 'the ticket does not fit another player\'s nonce (no replay)');
eq((await rpc('fo_ticket_check', '00000000-0000-0000-0000-000000000000', 'nonce-from-peer-B-0001')).ok, false, 'a made-up ticket is nobody');
await admin(); await db.query(`update public.tickets set expires_at = now() - interval '1 minute' where id = $1`, [t1.ticket]);
await as('anon');
eq((await rpc('fo_ticket_check', t1.ticket, 'nonce-from-peer-B-0001')).ok, false, 'an expired ticket is nobody');
await admin(); await db.query(`update public.profiles set banned = true, ban_reason = 'aimbot' where id = $1`, [U.rich]);
await as('authenticated', U.rich);
r = await rpc('fo_ticket', 'nonce-from-peer-B-0003');
eq([r.ok, r.error, r.reason], [false, 'banned', 'aimbot'], 'a banned account gets no ticket');
eq((await rpc('fo_wallet', null)).wallet.banned, true, 'and is told so');

// ---- reports ---------------------------------------------------------------------------------
await as('authenticated', U.odd);
r = await rpc('fo_report', t1.ticket, 'Old', 'aim_lock', 250, 'ROOM1', JSON.stringify({ locks: 9 }));
eq(r.ok, true, 'a report is taken');
eq((await rpc('fo_report', null, 'Somebody', 'DROP TABLE', 10, '', '{}')).error, 'kind', 'a report kind has to be a plain word');
await admin();
r = await one(`select * from public.cheat_reports`);
eq([r.suspect, r.suspect_name, r.kind, r.score, r.reporter], [U.old, 'Old', 'aim_lock', 100, U.odd], 'the ticket names the account, the score is clamped');
r = await one(`select * from public.cheat_summary`);
eq([r.suspect, r.verified, Number(r.reports), Number(r.reporters)], ['Old', true, 1, 1], 'the summary lists it');
await as('authenticated', U.odd);
for (let i = 0; i < 29; i++) await rpc('fo_report', null, 'X', 'aim_lock', 1, '', '{}');
eq((await rpc('fo_report', null, 'X', 'aim_lock', 1, '', '{}')).error, 'rate', 'thirty reports a day at most');

// ---- a warning from the developers -----------------------------------------------------------------
await admin();
await db.query(`update public.profiles set warning = $2, warned_at = now(), warning_seen_at = null where id = $1`, [U.old, 'edited shells: balance set to 3000']);
await as('authenticated', U.old);
eq((await rpc('fo_wallet', null)).wallet.warning, 'edited shells: balance set to 3000', 'a warned account receives the text with its wallet');
ok(await denied(`update public.profiles set warning = null`), 'and cannot erase it');
ok(await denied(`update public.profiles set warning_seen_at = now()`), 'nor mark it read by hand');
await as('authenticated', U.odd);
eq((await rpc('fo_wallet', null)).wallet.warning, null, 'another account sees no warning');
eq((await rpc('fo_ack_warning')).ok, true, 'acknowledging without a warning does nothing');
await as('authenticated', U.old);
eq((await rpc('fo_ack_warning')).ok, true, 'the player acknowledges it');
eq((await rpc('fo_wallet', null)).wallet.warning, null, 'after that it is not sent again');
await as('anon');
ok(await denied(`select public.fo_ack_warning()`), 'a visitor cannot call fo_ack_warning');
await admin();
r = await one(`select warning, warning_seen_at is not null as seen from public.profiles where id = $1`, [U.old]);
eq([r.warning, r.seen], ['edited shells: balance set to 3000', true], 'the text stays on record, marked as read');
await db.exec(sql);
r = await one(`select warning, warning_seen_at is not null as seen from public.profiles where id = $1`, [U.old]);
eq([r.warning, r.seen], ['edited shells: balance set to 3000', true], 'running the script again keeps it');

console.log('wallet sql: ' + passes + ' passed, ' + fails + ' failed');
process.exit(fails ? 1 : 0);
