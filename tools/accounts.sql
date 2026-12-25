-- FaceOff online accounts: database side (Supabase / Postgres).
-- Paste the whole file into the Supabase SQL Editor and press Run. It can be run again safely.
--
-- One row per registered user. The password is not here: Supabase Auth keeps it (hashed)
-- in its own schema. Row level security lets a signed-in user read their own row and
-- change only its "data" column; is_dev and username can only be changed from the dashboard.

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null,
  is_dev boolean not null default false,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- user names are unique without regard to case
create unique index if not exists profiles_username_lower on public.profiles (lower(username));

alter table public.profiles enable row level security;

drop policy if exists "read own profile" on public.profiles;
create policy "read own profile" on public.profiles
  for select to authenticated using ((select auth.uid()) = id);

drop policy if exists "update own profile" on public.profiles;
create policy "update own profile" on public.profiles
  for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

-- column-level rights: nothing for visitors, and a user cannot make themselves a developer
revoke all on public.profiles from anon, authenticated;
grant select (id, username, is_dev, data, updated_at) on public.profiles to authenticated;
grant update (data, updated_at) on public.profiles to authenticated;

-- keep one account's saved progress small (the game stores a few kilobytes)
alter table public.profiles drop constraint if exists profiles_data_size;
alter table public.profiles add constraint profiles_data_size check (pg_column_size(data) < 65536);

-- a profile row is made when a user registers; the user name comes from the sign-up form.
-- Renaming (function bb_rename) is shared by all games of bbarcade.fun and lives in that repository:
-- supabase/bb-rename.sql replaces this function with one that also keeps a given-up name free for
-- 30 days. After running this file on a project that has it, run that file again.
-- The account named DEV is the developer account (register it first).
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  uname text := nullif(trim(new.raw_user_meta_data ->> 'username'), '');
begin
  if uname is null then
    uname := 'player_' || substr(new.id::text, 1, 8);
  end if;
  insert into public.profiles (id, username, is_dev)
  values (new.id, left(uname, 24), lower(uname) = 'dev');
  return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();


-- =====================================================================================
-- Part 2: server-kept wallet, gifts, verified identity and cheat reports.
--
-- Until this part the shells and the owned paints/knives lived inside profiles.data,
-- which the browser writes: anyone could edit them. From here on the server keeps
-- them in public.wallets and only changes them through the functions below
-- (fo_sign, fo_earn, fo_buy, fo_claim_gift). The browser can read its wallet but
-- cannot write it. Running this file again is safe: nothing is reset.
--
-- Useful queries for the dashboard (SQL Editor):
--   richest accounts      select p.username, w.shells, w.earned from public.wallets w join public.profiles p on p.id = w.user_id order by w.shells desc limit 30;
--   set one balance       update public.wallets set shells = 0 where user_id = (select id from public.profiles where lower(username) = lower('NAME'));
--   who was reported      select * from public.cheat_summary limit 50;
--   ban from verified play update public.profiles set banned = true, ban_reason = 'aimbot' where lower(username) = lower('NAME');
--   warn a player         update public.profiles set warning = 'TEXT', warned_at = now(), warning_seen_at = null where lower(username) = lower('NAME');
--   a new gift            insert into public.gifts (id, amount, registered_before, ends_at, zh, en) values ('2027-01-x', 500, now(), now() + interval '7 days', '标题', 'Title');
-- =====================================================================================

alter table public.profiles add column if not exists banned boolean not null default false;
alter table public.profiles add column if not exists ban_reason text;
-- a warning from the developers: shown to the player once, the next time the game loads their wallet
alter table public.profiles add column if not exists warning text;
alter table public.profiles add column if not exists warned_at timestamptz;
alter table public.profiles add column if not exists warning_seen_at timestamptz;

-- prices: must list the same ids and prices as PAINTS (src/meta/skins.js) and KNIVES
-- (src/meta/knife.js); tools/wallet-test.js checks that they agree.
create table if not exists public.shop_items (
  kind text not null check (kind in ('paint', 'knife')),
  id text not null,
  price integer not null check (price >= 0),
  primary key (kind, id)
);
alter table public.shop_items enable row level security;
revoke all on public.shop_items from anon, authenticated;

insert into public.shop_items (kind, id, price) values
  ('paint', 'sand', 200),
  ('paint', 'jungle', 200),
  ('paint', 'ocean', 300),
  ('paint', 'sakura', 300),
  ('paint', 'lava', 400),
  ('paint', 'snow', 400),
  ('paint', 'neon', 600),
  ('paint', 'blackgold', 900),
  ('paint', 'cyber_prism', 750),
  ('paint', 'crimson_carbon', 1100),
  ('knife', 'karambit', 600),
  ('knife', 'butterfly', 900)
on conflict (kind, id) do update set price = excluded.price;

create table if not exists public.wallets (
  user_id uuid primary key references auth.users (id) on delete cascade,
  shells integer not null default 0 check (shells >= 0),
  earned integer not null default 0,
  paints text[] not null default '{}',
  knives text[] not null default '{}',
  sign_last date,
  sign_streak integer not null default 0,
  sign_total integer not null default 0,
  day date,                               -- the day day_earned counts for (Asia/Shanghai)
  day_earned integer not null default 0,  -- shells from fo_earn on that day
  last_match_at timestamptz,              -- the last match / zombie payout
  once text[] not null default '{}',      -- one-time rewards already paid (tut:basic ...)
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.wallets enable row level security;
revoke all on public.wallets from anon, authenticated;

-- every change of a balance, for answering "where did my shells go"
create table if not exists public.wallet_log (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  at timestamptz not null default now(),
  kind text not null,
  ref text,
  delta integer not null,
  balance integer not null
);
create index if not exists wallet_log_user on public.wallet_log (user_id, at desc);
alter table public.wallet_log enable row level security;
revoke all on public.wallet_log from anon, authenticated;

create table if not exists public.gifts (
  id text primary key,
  amount integer not null check (amount > 0),
  registered_before timestamptz not null,   -- only accounts made before this moment
  starts_at timestamptz not null default now(),
  ends_at timestamptz not null,
  zh text not null default '',
  en text not null default ''
);
alter table public.gifts enable row level security;
revoke all on public.gifts from anon, authenticated;

create table if not exists public.gift_claims (
  gift_id text not null references public.gifts (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  amount integer not null,
  claimed_at timestamptz not null default now(),
  primary key (gift_id, user_id)
);
alter table public.gift_claims enable row level security;
revoke all on public.gift_claims from anon, authenticated;

-- December 2026: 1000 shells for every account registered before the announcement,
-- claimable until the end of 23 December (Beijing time). Accounts made later get nothing.
insert into public.gifts (id, amount, registered_before, starts_at, ends_at, zh, en) values
  ('2026-12-veterans', 1000, '2026-12-16 12:00:00+08', '2026-12-16 00:00:00+08', '2026-12-23 23:59:59+08', '老玩家礼物', 'Veteran gift')
on conflict (id) do nothing;

-- one-use proofs of identity for an online match (see fo_ticket)
create table if not exists public.tickets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  nonce text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index if not exists tickets_user on public.tickets (user_id);
alter table public.tickets enable row level security;
revoke all on public.tickets from anon, authenticated;

create table if not exists public.cheat_reports (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  reporter uuid references auth.users (id) on delete set null,
  suspect uuid references auth.users (id) on delete set null,   -- set when the suspect proved who they are
  suspect_name text not null default '',
  kind text not null,
  score integer not null default 0,
  room text not null default '',
  detail jsonb not null default '{}'::jsonb
);
create index if not exists cheat_reports_suspect on public.cheat_reports (suspect, created_at desc);
alter table public.cheat_reports enable row level security;
revoke all on public.cheat_reports from anon, authenticated;

create or replace view public.cheat_summary with (security_invoker = true) as
  select coalesce(p.username, r.suspect_name) as suspect,
         r.suspect is not null as verified,
         count(*) as reports,
         count(distinct r.reporter) as reporters,
         max(r.score) as top_score,
         string_agg(distinct r.kind, ', ') as kinds,
         max(r.created_at) as last_report,
         bool_or(coalesce(p.banned, false)) as banned
  from public.cheat_reports r left join public.profiles p on p.id = r.suspect
  group by 1, 2
  order by count(distinct r.reporter) desc, count(*) desc;
revoke all on public.cheat_summary from anon, authenticated;

-- ---- small helpers (not callable from the browser) ------------------------------------
create or replace function public.fo_today() returns date
language sql stable set search_path = '' as $$ select (now() at time zone 'Asia/Shanghai')::date $$;

-- a JSON number as an integer between lo and hi; anything else is lo
create or replace function public.fo_num(v jsonb, lo integer, hi integer) returns integer
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(v) = 'number' then least(greatest(floor((v #>> '{}')::numeric), lo::numeric), hi::numeric)::integer else lo end
$$;

-- the ids of a JSON array that are real shop items of that kind
create or replace function public.fo_items(v jsonb, k text) returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(s.id order by s.price, s.id), '{}')
  from public.shop_items s
  where s.kind = k and jsonb_typeof(v) = 'array' and v ? s.id
$$;

create or replace function public.fo_date(t text) returns date
language plpgsql stable set search_path = '' as $$
begin
  if t is null or t !~ '^\d{4}-\d{2}-\d{2}$' then return null; end if;
  return least(t::date, public.fo_today());
exception when others then return null;
end;
$$;

-- what the browser is shown of a wallet
create or replace function public.fo_state(p_uid uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'shells', w.shells,
    'earned', w.earned,
    'paints', to_jsonb(w.paints),
    'knives', to_jsonb(w.knives),
    'sign', jsonb_build_object('last', w.sign_last, 'streak', w.sign_streak, 'total', w.sign_total),
    'today', public.fo_today(),
    'day_left', greatest(0, 3000 - case when w.day = public.fo_today() then w.day_earned else 0 end),
    'once', to_jsonb(w.once),
    'banned', p.banned,
    'warning', case when p.warning is not null and p.warning_seen_at is null then p.warning end,
    'gifts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', g.id, 'amount', g.amount, 'ends_at', g.ends_at, 'zh', g.zh, 'en', g.en,
        'eligible', p.created_at < g.registered_before,
        'claimed', exists (select 1 from public.gift_claims c where c.gift_id = g.id and c.user_id = w.user_id)
      ) order by g.ends_at)
      from public.gifts g where now() >= g.starts_at and now() < g.ends_at), '[]'::jsonb)
  )
  from public.wallets w join public.profiles p on p.id = w.user_id
  where w.user_id = p_uid
$$;

-- ---- one-time move of the old client-side balances (accounts that exist right now) ------
-- Shells are capped at 10000 (everything in the shop costs 6650 together); owned paints
-- and knives are kept; a sign-in streak is kept if it is still running.
insert into public.wallets (user_id, shells, earned, paints, knives, sign_last, sign_streak, sign_total)
select p.id,
       public.fo_num(p.data -> 'shells', 0, 10000),
       public.fo_num(p.data -> 'earned', 0, 100000000),
       public.fo_items(p.data -> 'paints', 'paint'),
       public.fo_items(p.data -> 'knives', 'knife'),
       public.fo_date(p.data #>> '{sign,last}'),
       public.fo_num(p.data #> '{sign,streak}', 0, 100000),
       public.fo_num(p.data #> '{sign,total}', 0, 100000)
from public.profiles p
on conflict (user_id) do nothing;

-- ---- functions the browser calls (signed-in users only) ---------------------------------

-- The wallet. An account that has none yet is new (made after this script ran): it may
-- carry over what the player had as a guest, up to a total worth of 3000 shells.
create or replace function public.fo_wallet(p_carry jsonb default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  budget integer := 3000;
  it record;
  c_paints text[] := '{}';
  c_knives text[] := '{}';
  c_shells integer := 0;
begin
  if uid is null then return jsonb_build_object('ok', false, 'error', 'auth'); end if;
  if not exists (select 1 from public.profiles where id = uid) then return jsonb_build_object('ok', false, 'error', 'profile'); end if;
  if not exists (select 1 from public.wallets where user_id = uid) then
    if p_carry is not null and jsonb_typeof(p_carry) = 'object' then
      for it in
        select s.kind, s.id, s.price from public.shop_items s
        where (s.kind = 'paint' and jsonb_typeof(p_carry -> 'paints') = 'array' and (p_carry -> 'paints') ? s.id)
           or (s.kind = 'knife' and jsonb_typeof(p_carry -> 'knives') = 'array' and (p_carry -> 'knives') ? s.id)
        order by s.price, s.id
      loop
        if it.price <= budget then
          budget := budget - it.price;
          if it.kind = 'paint' then c_paints := c_paints || it.id; else c_knives := c_knives || it.id; end if;
        end if;
      end loop;
      c_shells := public.fo_num(p_carry -> 'shells', 0, budget);
    end if;
    insert into public.wallets (user_id, shells, earned, paints, knives) values (uid, c_shells, c_shells, c_paints, c_knives)
    on conflict (user_id) do nothing;
    if c_shells > 0 then
      insert into public.wallet_log (user_id, kind, delta, balance) values (uid, 'carry', c_shells, c_shells);
    end if;
  end if;
  return jsonb_build_object('ok', true, 'wallet', public.fo_state(uid));
end;
$$;

-- daily sign-in: 50 shells, +10 for each day in a row, at most 120. The day is the server's.
create or replace function public.fo_sign() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  w public.wallets;
  today date := public.fo_today();
  streak integer;
  amount integer;
begin
  if uid is null then return jsonb_build_object('ok', false, 'error', 'auth'); end if;
  select * into w from public.wallets where user_id = uid for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'wallet'); end if;
  if w.sign_last = today then
    return jsonb_build_object('ok', false, 'error', 'signed', 'wallet', public.fo_state(uid));
  end if;
  streak := case when w.sign_last = today - 1 then w.sign_streak + 1 else 1 end;
  amount := least(120, 50 + 10 * (streak - 1));
  update public.wallets set shells = shells + amount, earned = earned + amount, sign_last = today, sign_streak = streak,
    sign_total = sign_total + 1, updated_at = now() where user_id = uid;
  insert into public.wallet_log (user_id, kind, delta, balance) values (uid, 'sign', amount, w.shells + amount);
  return jsonb_build_object('ok', true, 'awarded', amount, 'streak', streak, 'wallet', public.fo_state(uid));
end;
$$;

-- a reward from play. The server cannot watch a match, so it limits what a kind can pay,
-- how often, and how much a day can pay in total (3000).
create or replace function public.fo_earn(p_kind text, p_amount integer, p_ref text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  w public.wallets;
  today date := public.fo_today();
  cap integer;
  amt integer;
  used integer;
  once_key text;
begin
  if uid is null then return jsonb_build_object('ok', false, 'error', 'auth'); end if;
  cap := case p_kind when 'match' then 40 when 'zombie' then 400 when 'tutorial' then 150
                     when 'contract' then 1000 when 'rivalry' then 15 when 'other' then 60 else null end;
  if cap is null or p_amount is null or p_amount <= 0 then return jsonb_build_object('ok', false, 'error', 'kind'); end if;
  select * into w from public.wallets where user_id = uid for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'wallet'); end if;
  amt := least(p_amount, cap);
  if p_kind = 'tutorial' then
    if p_ref is null or p_ref not in ('basic', 'zombie') then return jsonb_build_object('ok', false, 'error', 'ref'); end if;
    once_key := 'tut:' || p_ref;
    if once_key = any (w.once) then return jsonb_build_object('ok', false, 'error', 'once', 'wallet', public.fo_state(uid)); end if;
  end if;
  if p_kind in ('match', 'zombie') and w.last_match_at is not null and now() - w.last_match_at < interval '40 seconds' then
    return jsonb_build_object('ok', false, 'error', 'rate', 'wallet', public.fo_state(uid));
  end if;
  used := case when w.day = today then w.day_earned else 0 end;
  amt := least(amt, 3000 - used);
  if amt <= 0 then return jsonb_build_object('ok', false, 'error', 'daily', 'wallet', public.fo_state(uid)); end if;
  update public.wallets set shells = shells + amt, earned = earned + amt, day = today, day_earned = used + amt,
    last_match_at = case when p_kind in ('match', 'zombie') then now() else last_match_at end,
    once = case when once_key is not null then once || once_key else once end, updated_at = now()
  where user_id = uid;
  insert into public.wallet_log (user_id, kind, ref, delta, balance) values (uid, p_kind, left(p_ref, 40), amt, w.shells + amt);
  return jsonb_build_object('ok', true, 'awarded', amt, 'wallet', public.fo_state(uid));
end;
$$;

-- buy a paint or a knife at the server's price
create or replace function public.fo_buy(p_kind text, p_id text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  w public.wallets;
  cost integer;
begin
  if uid is null then return jsonb_build_object('ok', false, 'error', 'auth'); end if;
  select price into cost from public.shop_items where kind = p_kind and id = p_id;
  if cost is null then return jsonb_build_object('ok', false, 'error', 'item'); end if;
  select * into w from public.wallets where user_id = uid for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'wallet'); end if;
  if (p_kind = 'paint' and p_id = any (w.paints)) or (p_kind = 'knife' and p_id = any (w.knives)) then
    return jsonb_build_object('ok', true, 'owned', true, 'wallet', public.fo_state(uid));
  end if;
  if w.shells < cost then return jsonb_build_object('ok', false, 'error', 'short', 'short', cost - w.shells, 'wallet', public.fo_state(uid)); end if;
  update public.wallets set shells = shells - cost,
    paints = case when p_kind = 'paint' then paints || p_id else paints end,
    knives = case when p_kind = 'knife' then knives || p_id else knives end, updated_at = now()
  where user_id = uid;
  insert into public.wallet_log (user_id, kind, ref, delta, balance) values (uid, 'buy', p_kind || ':' || p_id, -cost, w.shells - cost);
  return jsonb_build_object('ok', true, 'wallet', public.fo_state(uid));
end;
$$;

-- take a gift: once per account, only while it runs, only for accounts old enough
create or replace function public.fo_claim_gift(p_id text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  g public.gifts;
  w public.wallets;
  made timestamptz;
begin
  if uid is null then return jsonb_build_object('ok', false, 'error', 'auth'); end if;
  select * into g from public.gifts where id = p_id;
  if not found or now() < g.starts_at then return jsonb_build_object('ok', false, 'error', 'gift'); end if;
  if now() >= g.ends_at then return jsonb_build_object('ok', false, 'error', 'ended'); end if;
  select created_at into made from public.profiles where id = uid;
  if made is null or made >= g.registered_before then return jsonb_build_object('ok', false, 'error', 'new'); end if;
  select * into w from public.wallets where user_id = uid for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'wallet'); end if;
  insert into public.gift_claims (gift_id, user_id, amount) values (g.id, uid, g.amount) on conflict do nothing;
  if not found then return jsonb_build_object('ok', false, 'error', 'claimed', 'wallet', public.fo_state(uid)); end if;
  update public.wallets set shells = shells + g.amount, earned = earned + g.amount, updated_at = now() where user_id = uid;
  insert into public.wallet_log (user_id, kind, ref, delta, balance) values (uid, 'gift', g.id, g.amount, w.shells + g.amount);
  return jsonb_build_object('ok', true, 'awarded', g.amount, 'wallet', public.fo_state(uid));
end;
$$;

-- the gifts that run now, for the menu of a player who is not signed in
create or replace function public.fo_gifts() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'amount', g.amount, 'ends_at', g.ends_at, 'zh', g.zh, 'en', g.en) order by g.ends_at), '[]'::jsonb)
  from public.gifts g where now() >= g.starts_at and now() < g.ends_at
$$;

-- ---- verified identity for online matches -------------------------------------------------
-- Before a match each side sends the other a random nonce. A signed-in player answers
-- with a ticket made for that nonce; the other side asks the server whose ticket it is.
-- A ticket only fits the nonce it was made for, so it cannot be shown to a third player.
-- A banned account gets no ticket.
create or replace function public.fo_ticket(p_nonce text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  p public.profiles;
  t uuid;
begin
  if uid is null then return jsonb_build_object('ok', false, 'error', 'auth'); end if;
  if p_nonce is null or p_nonce !~ '^[A-Za-z0-9_-]{8,64}$' then return jsonb_build_object('ok', false, 'error', 'nonce'); end if;
  select * into p from public.profiles where id = uid;
  if not found then return jsonb_build_object('ok', false, 'error', 'profile'); end if;
  if p.banned then return jsonb_build_object('ok', false, 'error', 'banned', 'reason', coalesce(p.ban_reason, '')); end if;
  delete from public.tickets where user_id = uid and (expires_at < now() or created_at < now() - interval '1 day');
  if (select count(*) from public.tickets where user_id = uid) >= 40 then return jsonb_build_object('ok', false, 'error', 'rate'); end if;
  insert into public.tickets (user_id, nonce, expires_at) values (uid, p_nonce, now() + interval '15 minutes') returning id into t;
  return jsonb_build_object('ok', true, 'ticket', t, 'name', p.username);
end;
$$;

create or replace function public.fo_ticket_check(p_ticket uuid, p_nonce text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select jsonb_build_object('ok', true, 'name', p.username, 'dev', p.is_dev,
                              'days', greatest(0, floor(extract(epoch from now() - p.created_at) / 86400))::integer)
    from public.tickets t join public.profiles p on p.id = t.user_id
    where t.id = p_ticket and t.nonce = p_nonce and t.expires_at > now() and not p.banned
  ), jsonb_build_object('ok', false))
$$;

-- a report about the other player of an online match (or about one's own client).
-- p_ticket is the ticket the suspect showed, if any: it names the account for certain.
create or replace function public.fo_report(p_ticket uuid, p_name text, p_kind text, p_score integer, p_room text, p_detail jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  who uuid;
begin
  if uid is null then return jsonb_build_object('ok', false, 'error', 'auth'); end if;
  if p_kind is null or p_kind !~ '^[a-z_]{2,24}$' then return jsonb_build_object('ok', false, 'error', 'kind'); end if;
  if (select count(*) from public.cheat_reports where reporter = uid and created_at > now() - interval '1 day') >= 30 then
    return jsonb_build_object('ok', false, 'error', 'rate');
  end if;
  if p_ticket is not null then select user_id into who from public.tickets where id = p_ticket; end if;
  insert into public.cheat_reports (reporter, suspect, suspect_name, kind, score, room, detail)
  values (uid, who, left(coalesce(p_name, ''), 24), p_kind, least(greatest(coalesce(p_score, 0), 0), 100), left(coalesce(p_room, ''), 64),
          case when p_detail is not null and pg_column_size(p_detail) < 8192 then p_detail else '{}'::jsonb end);
  return jsonb_build_object('ok', true);
end;
$$;

-- ---- who may call what --------------------------------------------------------------------
revoke all on function public.fo_today() from public, anon, authenticated;
revoke all on function public.fo_num(jsonb, integer, integer) from public, anon, authenticated;
revoke all on function public.fo_items(jsonb, text) from public, anon, authenticated;
revoke all on function public.fo_date(text) from public, anon, authenticated;
-- the player has read the warning: it is not shown again (the text stays, for the record)
create or replace function public.fo_ack_warning() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then return jsonb_build_object('ok', false, 'error', 'auth'); end if;
  update public.profiles set warning_seen_at = now() where id = uid and warning is not null and warning_seen_at is null;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.fo_state(uuid) from public, anon, authenticated;
revoke all on function public.fo_wallet(jsonb) from public, anon;
revoke all on function public.fo_sign() from public, anon;
revoke all on function public.fo_earn(text, integer, text) from public, anon;
revoke all on function public.fo_buy(text, text) from public, anon;
revoke all on function public.fo_claim_gift(text) from public, anon;
revoke all on function public.fo_ack_warning() from public, anon;
revoke all on function public.fo_ticket(text) from public, anon;
revoke all on function public.fo_report(uuid, text, text, integer, text, jsonb) from public, anon;
revoke all on function public.fo_gifts() from public;
revoke all on function public.fo_ticket_check(uuid, text) from public;
grant execute on function public.fo_wallet(jsonb) to authenticated;
grant execute on function public.fo_sign() to authenticated;
grant execute on function public.fo_earn(text, integer, text) to authenticated;
grant execute on function public.fo_buy(text, text) to authenticated;
grant execute on function public.fo_claim_gift(text) to authenticated;
grant execute on function public.fo_ack_warning() to authenticated;
grant execute on function public.fo_ticket(text) to authenticated;
grant execute on function public.fo_report(uuid, text, text, integer, text, jsonb) to authenticated;
grant execute on function public.fo_gifts() to anon, authenticated;
grant execute on function public.fo_ticket_check(uuid, text) to anon, authenticated;

-- make the API see the new functions at once
notify pgrst, 'reload schema';
