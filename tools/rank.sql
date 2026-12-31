-- tools/rank.sql - the rank is kept by the server.
--
-- Until now the browser worked out rank points and wrote the result into its own row
-- (profiles.data.acct), so a player could give themselves any rank. With this script the
-- rank lives in a table no browser can write. The game tells the server when a ranked
-- match starts and how it ended; the server works out the points with the same rules the
-- game has always used (src/meta/rank.js is the client side, docs/server-rank.md the notes).
--
-- The server cannot watch a match, so it limits what a report can do:
--   - a match against a bot is believed, but bots only take a rank up to 1200 points (the
--     game's own rule), a win needs a believable playing time, and reports are rate limited;
--   - an online match counts only between two signed-in accounts that showed each other a
--     ticket (fo_ticket) and both registered the match, and a win only when the other side
--     says it lost, or said nothing for six hours. Two sides that do not agree get nothing;
--   - meeting the same opponent again and again pays less and then nothing (as before, but
--     now it cannot be edited away);
--   - practice, rooms, the developer auto mode and visits without an account are never
--     reported by the game; a match the anti-cheat marked is reported as thrown out.
-- What it cannot do: tell which of two stories about an online match is true. A player with a
-- modified game can make a loss count for nobody (never into a win); docs/server-rank.md, Limits.
--
-- Run it after tools/accounts.sql (it reads public.profiles and public.tickets). It adds two
-- tables and their functions and changes nothing that exists: no table, row, policy or
-- function from before is touched. It runs as one transaction and can be run again.
-- To take it out again, run the block at the end of this file.

begin;

-- ---- tables ---------------------------------------------------------------------------------
create table if not exists public.ranks (
  user_id uuid primary key references auth.users (id) on delete cascade,
  rp integer not null default 0,
  mmr numeric(6, 1) not null default 1000,
  peak integer not null default 0,
  placed smallint not null default 0,
  shield smallint not null default 0,
  floor_losses smallint not null default 0,
  games integer not null default 0,
  carried jsonb,                                   -- the rank the browser had when this row was made
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ranks_range check (rp between 0 and 5000 and mmr between 400 and 3000 and placed between 0 and 5
    and shield between 0 and 3 and floor_losses between 0 and 2 and games >= 0)
);

-- one row per player and match: a match between two players has two rows with the same key
create table if not exists public.rank_matches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  mode text not null check (mode in ('bot', 'net')),
  difficulty text,
  opp uuid references auth.users (id) on delete set null,
  opp_mmr numeric(6, 1),
  key text,
  started_at timestamptz not null default now(),
  reported_at timestamptz,
  res text check (res in ('win', 'loss', 'draw')),
  mine smallint,
  theirs smallint,
  why text,
  state text not null default 'open' check (state in ('open', 'wait', 'done', 'void')),
  d integer not null default 0,
  dm numeric(5, 1) not null default 0,
  rp integer,
  note text
);
create unique index if not exists rank_matches_own_key on public.rank_matches (user_id, key) where key is not null;
create index if not exists rank_matches_user on public.rank_matches (user_id, started_at desc);
create index if not exists rank_matches_key on public.rank_matches (key) where key is not null;

-- no browser reads or writes these tables: only the functions below do
alter table public.ranks enable row level security;
alter table public.rank_matches enable row level security;
revoke all on public.ranks from anon, authenticated;
revoke all on public.rank_matches from anon, authenticated;

-- ---- the rules, as the game has them (assets/game.js, the account module) --------------------
-- The arithmetic is done in double precision and rounded the way JavaScript rounds, so the
-- server and the game arrive at the same number.
create or replace function public.fo_rank_round(x double precision) returns integer
language sql immutable set search_path = '' as $$ select floor(x + 0.5)::integer $$;

-- the rank points a hidden rating stands for
create or replace function public.fo_rank_yl(m double precision) returns integer
language sql immutable set search_path = '' as $$
  select least(2400, greatest(0, public.fo_rank_round((m - 800) * 1.2::double precision)))
$$;

-- how much the margin of rounds weighs
create or replace function public.fo_rank_margin(p_diff integer, p_forfeit boolean) returns double precision
language sql immutable set search_path = '' as $$
  select case when p_forfeit then 0.85::double precision
    else least(1.25::double precision, greatest(0.85::double precision, 0.8::double precision + 0.05::double precision * abs(coalesce(p_diff, 0)))) end
$$;

-- an online match. p_f = what is left for meeting the same opponent often (1, 0.5 or 0)
create or replace function public.fo_rank_net(p_res text, p_diff integer, p_rp integer, p_mmr double precision, p_opp double precision,
  p_placement boolean, p_f double precision, p_forfeit boolean, out d integer, out dm numeric, out friendly boolean)
language plpgsql immutable set search_path = '' as $$
declare
  a double precision := public.fo_rank_margin(p_diff, p_forfeit);
  e double precision := 1 / (1 + power(10::double precision, (p_opp - p_mmr) / 400));
  g double precision := least(0.5::double precision, greatest(-0.3::double precision, (public.fo_rank_yl(p_mmr) - p_rp) / 400::double precision));
  s double precision := case p_res when 'win' then 1 when 'loss' then 0 else 0.5 end;
  k double precision := case when p_placement then 48 else 24 end;
  h double precision;
  x integer;
begin
  friendly := false;
  h := floor(k * a * (s - e) * 10 + 0.5) / 10;
  if p_res = 'win' then
    x := least(50, greatest(8, public.fo_rank_round(24 * a * 2 * (1 - e) * (1 + g) * (case when p_placement then 1.5 else 1 end)::double precision)));
    d := public.fo_rank_round(x * p_f);
    if p_f <= 0 then d := 0; h := 0; friendly := true; end if;
  elsif p_res = 'loss' then
    d := -least(40, greatest(6, public.fo_rank_round(20 * a * 2 * e * (1 - g) * (case when p_placement then 0.5 else 1 end)::double precision)));
  else
    d := least(10, greatest(-10, public.fo_rank_round(20 * (0.5::double precision - e) * 2)));
    if d > 0 then d := public.fo_rank_round(d * p_f); end if;
    if p_f <= 0 then h := least(0, h); friendly := (d = 0); end if;
  end if;
  dm := round(h::numeric, 1);
end;
$$;

-- a match against a bot: a share of the online points, and only up to the bot's ceiling
create or replace function public.fo_rank_bot(p_res text, p_diff integer, p_rp integer, p_difficulty text, p_forfeit boolean,
  out eligible boolean, out d integer, out capped boolean)
language plpgsql immutable set search_path = '' as $$
declare
  pct double precision := case p_difficulty when 'easy' then 0.2 when 'normal' then 0.4 when 'hard' then 0.6 when 'pro' then 0.8 else null end;
  cap integer := case p_difficulty when 'easy' then 300 when 'normal' then 600 when 'hard' then 900 when 'pro' then 1200 else null end;
  a double precision := public.fo_rank_margin(p_diff, p_forfeit);
  fl integer := least(6, greatest(0, p_rp / 300)) * 300;
begin
  d := 0; capped := false;
  eligible := cap is not null and p_rp < cap and p_rp < 1200;
  if not eligible or p_res = 'draw' then return; end if;
  if p_res = 'win' then
    d := greatest(1, public.fo_rank_round(public.fo_rank_round(24 * a) * pct));
    if p_rp + d >= cap then capped := true; d := cap - p_rp; end if;
  else
    d := -greatest(1, public.fo_rank_round(public.fo_rank_round(20 * a) * pct));
    if p_rp + d < fl then d := fl - p_rp; end if;
  end if;
end;
$$;

-- put a change on the rank: tier floors, the shield after a promotion, placement
create or replace function public.fo_rank_apply(p_uid uuid, p_d integer, p_dm numeric, p_mode text) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  r public.ranks;
  o integer; t integer; fl integer; u integer; had boolean; held boolean := false; nt integer;
begin
  select * into r from public.ranks where user_id = p_uid for update;
  if not found then return null; end if;
  o := r.rp; t := least(6, greatest(0, o / 300)); fl := t * 300; u := o + p_d;
  if p_mode = 'net' then
    r.mmr := least(3000, greatest(400, round((floor((r.mmr + p_dm)::double precision * 10 + 0.5) / 10)::numeric, 1)));
    had := r.shield > 0;
    if had then r.shield := r.shield - 1; end if;
    if p_d < 0 and u < fl then
      if t = 0 then u := greatest(0, u);
      elsif had then u := fl;
      elsif o = fl and r.floor_losses >= 1 then u := fl - 25; r.floor_losses := 0;
      else u := fl; r.floor_losses := r.floor_losses + 1; held := true;
      end if;
    end if;
    if (p_d > 0 or u <> fl) and not held then r.floor_losses := 0; end if;
    if r.placed < 5 then
      r.placed := r.placed + 1;
      if r.placed = 5 then u := greatest(u, least(public.fo_rank_yl(r.mmr::double precision), 900)); end if;
    end if;
  else
    if u < 0 then u := 0; end if;
    if u <> fl then r.floor_losses := 0; end if;
  end if;
  r.rp := least(5000, greatest(0, u));
  nt := least(6, greatest(0, r.rp / 300));
  if nt > t then r.shield := 3; r.floor_losses := 0; elsif nt < t then r.shield := 0; end if;
  update public.ranks set rp = r.rp, mmr = r.mmr, peak = greatest(peak, r.rp), placed = r.placed, shield = r.shield,
    floor_losses = least(2, r.floor_losses), games = games + 1, updated_at = now() where user_id = p_uid;
  return r.rp;
end;
$$;

-- ---- settling a match -----------------------------------------------------------------------
create or replace function public.fo_rank_void(p_id uuid, p_note text) returns void
language sql security definer set search_path = '' as $$
  update public.rank_matches set state = 'void', note = p_note, reported_at = coalesce(reported_at, now()) where id = p_id and state in ('open', 'wait')
$$;

-- work out one side of a match and write it down
create or replace function public.fo_rank_score(p_id uuid, p_res text, p_diff integer, p_forfeit boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  m public.rank_matches;
  r public.ranks;
  b record; n record;
  f double precision := 1; seen integer; after integer;
begin
  select * into m from public.rank_matches where id = p_id for update;
  if not found or m.state = 'done' or m.state = 'void' then return; end if;
  select * into r from public.ranks where user_id = m.user_id for update;
  if not found then perform public.fo_rank_void(p_id, 'norank'); return; end if;
  if m.mode = 'bot' then
    select * into b from public.fo_rank_bot(p_res, p_diff, r.rp, m.difficulty, p_forfeit);
    if not b.eligible or p_res = 'draw' then
      update public.rank_matches set state = 'done', res = p_res, d = 0, dm = 0, rp = r.rp, note = case when b.eligible then 'draw' else 'bot-cap' end,
        reported_at = coalesce(reported_at, now()) where id = p_id;
      return;
    end if;
    after := public.fo_rank_apply(m.user_id, b.d, 0, 'bot');
    update public.rank_matches set state = 'done', res = p_res, d = after - r.rp, dm = 0, rp = after, note = case when b.capped then 'cap' else null end,
      reported_at = coalesce(reported_at, now()) where id = p_id;
    return;
  end if;
  -- the same opponent again within a day: full points five times, half five times, then nothing
  select count(*) into seen from public.rank_matches where user_id = m.user_id and mode = 'net' and opp = m.opp and state = 'done'
    and id <> p_id and reported_at > now() - interval '1 day';
  f := case when m.opp is null then 0 when seen < 5 then 1 when seen < 10 then 0.5 else 0 end;
  select * into n from public.fo_rank_net(p_res, p_diff, r.rp, r.mmr::double precision, coalesce(m.opp_mmr, 1000)::double precision, r.placed < 5, f, p_forfeit);
  if n.friendly then
    update public.rank_matches set state = 'done', res = p_res, d = 0, dm = 0, rp = r.rp, note = 'friendly', reported_at = coalesce(reported_at, now()) where id = p_id;
    return;
  end if;
  after := public.fo_rank_apply(m.user_id, n.d, n.dm, 'net');
  update public.rank_matches set state = 'done', res = p_res, d = after - r.rp, dm = n.dm, rp = after, reported_at = coalesce(reported_at, now()) where id = p_id;
end;
$$;

-- a result that waits for the other side: settle it if that is possible now
create or replace function public.fo_rank_pair(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  r public.rank_matches;
  q public.rank_matches;
  late boolean; diff integer; forf boolean;
begin
  select * into r from public.rank_matches where id = p_id for update;
  if not found or r.state <> 'wait' then return; end if;
  late := r.reported_at < now() - interval '3 minutes';
  select * into q from public.rank_matches where user_id = r.opp and opp = r.user_id and key = r.key
    and started_at between r.started_at - interval '15 minutes' and r.started_at + interval '15 minutes' for update;
  if not found then                                   -- the other side never told the server about this match
    if late then perform public.fo_rank_void(r.id, 'unpaired'); end if;
    return;
  end if;
  perform 1 from public.ranks k where k.user_id in (r.user_id, q.user_id) order by k.user_id for update;
  diff := abs(r.mine - r.theirs);
  if r.res = 'loss' then                              -- a loss needs no more than a match both sides started
    perform public.fo_rank_score(r.id, 'loss', diff, coalesce(r.why, 'end') <> 'end');
    return;
  end if;
  if q.state = 'open' then
    -- it started the match and said nothing since. Its game keeps a result it could not send
    -- for six hours, so it gets that long to answer
    if not late or q.started_at > now() - interval '6 hours' then return; end if;
    if r.res = 'win' then
      update public.rank_matches set res = 'loss', mine = r.theirs, theirs = r.mine, why = 'left', reported_at = now() where id = q.id;
      perform public.fo_rank_score(q.id, 'loss', diff, true);
      perform public.fo_rank_score(r.id, 'win', diff, true);
    else
      perform public.fo_rank_void(r.id, 'unconfirmed');
    end if;
  elsif q.state = 'wait' then
    if r.res = 'draw' and q.res = 'draw' then
      forf := coalesce(r.why, 'end') <> 'end' or coalesce(q.why, 'end') <> 'end';
      perform public.fo_rank_score(r.id, 'draw', 0, forf);
      perform public.fo_rank_score(q.id, 'draw', 0, forf);
    else                                              -- both say they won (or one says draw)
      perform public.fo_rank_void(r.id, 'dispute');
      perform public.fo_rank_void(q.id, 'dispute');
    end if;
  elsif q.state = 'done' then
    if r.res = 'win' and q.res = 'loss' then
      forf := coalesce(r.why, 'end') <> 'end' or coalesce(q.why, 'end') <> 'end';
      perform public.fo_rank_score(r.id, 'win', least(diff, abs(q.mine - q.theirs)), forf);
    else
      perform public.fo_rank_void(r.id, 'dispute');
    end if;
  else                                                -- the other side's report was thrown out
    perform public.fo_rank_void(r.id, 'other-void');
  end if;
end;
$$;

-- everything of this player that can be settled now, and some housekeeping
create or replace function public.fo_rank_settle(p_uid uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare k record;
begin
  for k in
    select w.key, w.id from public.rank_matches w where w.user_id = p_uid and w.state = 'wait'
    union
    select w.key, w.id from public.rank_matches w join public.rank_matches m on m.key = w.key and m.user_id = w.opp and m.opp = w.user_id
        and m.started_at between w.started_at - interval '15 minutes' and w.started_at + interval '15 minutes'
      where m.user_id = p_uid and m.state = 'open' and w.state = 'wait'
    order by 1, 2
  loop
    perform pg_advisory_xact_lock(hashtextextended(k.key, 0));
    perform public.fo_rank_pair(k.id);
  end loop;
  update public.rank_matches set state = 'void', note = 'expired' where user_id = p_uid and state = 'open' and started_at < now() - interval '6 hours';
  delete from public.rank_matches where user_id = p_uid and started_at < now() - interval '30 days';
end;
$$;

create or replace function public.fo_rank_state(p_uid uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('rp', r.rp, 'mmr', r.mmr, 'peak', r.peak, 'placed', r.placed, 'shield', r.shield, 'floorLosses', r.floor_losses, 'games', r.games,
    'waiting', (select count(*) from public.rank_matches m where m.user_id = p_uid and m.state = 'wait'),
    'last', coalesce((select jsonb_agg(jsonb_build_object('match', x.id, 'key', x.key, 'mode', x.mode, 'state', x.state, 'res', x.res, 'd', x.d, 'rp', x.rp, 'note', x.note) order by x.started_at desc)
      from (select * from public.rank_matches m where m.user_id = p_uid order by m.started_at desc limit 6) x), '[]'::jsonb))
  from public.ranks r where r.user_id = p_uid
$$;

-- ---- what the browser calls ------------------------------------------------------------------
-- The rank of the signed-in player. The first call makes the row and carries over the rank
-- the browser had kept (profiles.data.acct), held to what the number of matches allows.
create or replace function public.fo_rank() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  p public.profiles;
  a jsonb; g integer; top integer; v_rp integer; v_mmr numeric; v_peak integer; swing numeric;
begin
  if uid is null then return jsonb_build_object('ok', false, 'error', 'auth'); end if;
  if not exists (select 1 from public.ranks where user_id = uid) then
    select * into p from public.profiles where id = uid;
    if not found then return jsonb_build_object('ok', false, 'error', 'profile'); end if;
    -- an account made after the old version of the page is long gone has no earlier rank to bring
    a := case when p.created_at < timestamptz '2027-02-01 00:00:00+08' and jsonb_typeof(p.data #> '{acct,rank}') = 'object' then p.data #> '{acct,rank}' else '{}'::jsonb end;
    g := public.fo_num(a -> 'games', 0, 1000000);
    -- nobody can have more than the matches played allow, and nobody was above 1200 when this was written
    top := case when g < 5 then 50 * g else least(1500, 900 + 50 * (g - 5)) end;
    v_rp := least(public.fo_num(a -> 'rp', 0, 5000), top);
    v_peak := greatest(v_rp, least(public.fo_num(a -> 'peak', 0, 5000), top));
    swing := least(600, 60 * least(g, 5) + 30 * greatest(g - 5, 0));     -- a rating moves at most 60 a placement match, 30 after
    v_mmr := case when jsonb_typeof(a -> 'mmr') = 'number' then least(1000 + swing, 1600, greatest(1000 - swing, 700, round((a ->> 'mmr')::numeric, 1))) else 1000 end;
    insert into public.ranks (user_id, rp, mmr, peak, placed, shield, floor_losses, games, carried)
    values (uid, v_rp, v_mmr, v_peak, least(public.fo_num(a -> 'placed', 0, 5), g), public.fo_num(a -> 'shield', 0, 3), public.fo_num(a -> 'floorLosses', 0, 2), g,
      jsonb_build_object('rp', a -> 'rp', 'mmr', a -> 'mmr', 'peak', a -> 'peak', 'placed', a -> 'placed', 'games', a -> 'games'))
    on conflict (user_id) do nothing;
  end if;
  perform public.fo_rank_settle(uid);
  return jsonb_build_object('ok', true, 'rank', public.fo_rank_state(uid));
end;
$$;

-- A ranked match starts. Online: p_ticket is the ticket the other player showed (fo_ticket),
-- p_key the key both sides have for this match.
create or replace function public.fo_rank_begin(p_mode text, p_difficulty text default null, p_ticket uuid default null, p_key text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  p public.profiles;
  other uuid; v_id uuid; paired boolean;
  k public.ranks; eff integer; lvl integer;
begin
  if uid is null then return jsonb_build_object('ok', false, 'error', 'auth'); end if;
  select * into p from public.profiles pr where pr.id = uid;
  if not found then return jsonb_build_object('ok', false, 'error', 'profile'); end if;
  if p.banned then return jsonb_build_object('ok', false, 'error', 'banned'); end if;
  perform pg_advisory_xact_lock(hashtextextended('fo_rank_begin:' || uid::text, 0));     -- one start at a time for a player
  if not exists (select 1 from public.ranks where user_id = uid) then return jsonb_build_object('ok', false, 'error', 'sync'); end if;
  perform public.fo_rank_settle(uid);
  if (select count(*) from public.rank_matches where user_id = uid and started_at > now() - interval '1 hour') >= 40 then
    return jsonb_build_object('ok', false, 'error', 'rate');
  end if;
  if p_mode = 'bot' then
    if p_difficulty is null or p_difficulty not in ('easy', 'normal', 'hard', 'pro') then return jsonb_build_object('ok', false, 'error', 'difficulty'); end if;
    -- the game picks the bot of a ranked match by the player's rank; the server does not take a stronger one on trust
    select * into k from public.ranks where user_id = uid;
    eff := case when k.placed < 5 then greatest(k.rp, public.fo_rank_yl(k.mmr::double precision)) else k.rp end;
    lvl := least(3, eff / 300, array_position(array['easy', 'normal', 'hard', 'pro'], p_difficulty) - 1);
    insert into public.rank_matches (user_id, mode, difficulty) values (uid, 'bot', (array['easy', 'normal', 'hard', 'pro'])[lvl + 1]) returning rank_matches.id into v_id;
    return jsonb_build_object('ok', true, 'match', v_id);
  elsif p_mode = 'net' then
    if p_key is null or p_key !~ '^[A-Za-z0-9:_.-]{4,80}$' then return jsonb_build_object('ok', false, 'error', 'key'); end if;
    if p_ticket is not null then select t.user_id into other from public.tickets t where t.id = p_ticket; end if;
    if other is null or other = uid then return jsonb_build_object('ok', false, 'error', 'ticket'); end if;
    perform pg_advisory_xact_lock(hashtextextended(p_key, 0));
    select m.id into v_id from public.rank_matches m where m.user_id = uid and m.key = p_key;
    if v_id is null then
      insert into public.rank_matches (user_id, mode, opp, opp_mmr, key)
      values (uid, 'net', other, coalesce((select r.mmr from public.ranks r where r.user_id = other), 1000), p_key) returning rank_matches.id into v_id;
    end if;
    paired := exists (select 1 from public.rank_matches m where m.user_id = other and m.opp = uid and m.key = p_key and m.started_at > now() - interval '15 minutes');
    return jsonb_build_object('ok', true, 'match', v_id, 'paired', paired);
  end if;
  return jsonb_build_object('ok', false, 'error', 'mode');
end;
$$;

-- A ranked match is over. p_res: win, loss, draw, or void (the game threw the match out: too
-- few rounds, or the anti-cheat ended it). Against a bot the result counts at once. Online
-- nothing counts unless the other side registered the same match; then a loss counts at once
-- and a win or a draw waits for what the other side says. A win needs a believable playing time.
-- The server cannot tell which of two stories is true: a void, like a second "I won", takes the
-- points from both sides, and the note on the row ('dispute', 'client-late') is there to be counted.
create or replace function public.fo_rank_finish(p_match uuid, p_res text, p_mine integer default 0, p_theirs integer default 0, p_why text default 'end') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  m public.rank_matches;
  q public.rank_matches;
  v_mine integer := least(60, greatest(0, coalesce(p_mine, 0)));
  v_theirs integer := least(60, greatest(0, coalesce(p_theirs, 0)));
  v_why text := case when p_why in ('end', 'forfeit', 'drop', 'peer-left') then p_why else 'end' end;
  spent interval;
begin
  if uid is null then return jsonb_build_object('ok', false, 'error', 'auth'); end if;
  if p_res is null or p_res not in ('win', 'loss', 'draw', 'void') then return jsonb_build_object('ok', false, 'error', 'res'); end if;
  select * into m from public.rank_matches where id = p_match and user_id = uid;
  if not found then return jsonb_build_object('ok', false, 'error', 'match'); end if;
  if m.key is not null then perform pg_advisory_xact_lock(hashtextextended(m.key, 0)); end if;
  perform 1 from public.ranks k where k.user_id in (uid, m.opp) order by k.user_id for update;
  select * into m from public.rank_matches where id = p_match for update;
  if m.state <> 'open' then                            -- told twice, or settled meanwhile: the first answer stands
    return jsonb_build_object('ok', true, 'again', true, 'state', m.state, 'd', m.d, 'note', m.note, 'rank', public.fo_rank_state(uid));
  end if;
  spent := now() - m.started_at;
  if m.mode = 'net' then
    select * into q from public.rank_matches where user_id = m.opp and opp = uid and key = m.key
      and started_at between m.started_at - interval '15 minutes' and m.started_at + interval '15 minutes' for update;
  end if;
  if spent > interval '6 hours' then
    -- too late. A win of the other side that waited all this time is settled first (as a forfeit)
    if q.id is not null and q.state = 'wait' then perform public.fo_rank_pair(q.id); end if;
    perform public.fo_rank_void(m.id, 'expired');      -- does nothing if the line above settled it
  elsif p_res = 'void' then
    -- thrown out by the game: too few rounds, a link that broke at an even score, the anti-cheat
    perform public.fo_rank_void(m.id, case when m.mode = 'net' and spent > interval '150 seconds' then 'client-late' else 'client' end);
  elsif p_res <> 'loss' and (v_mine + v_theirs < 1 or spent < make_interval(secs => greatest(45, 12 * (v_mine + v_theirs)))) then
    perform public.fo_rank_void(m.id, 'fast');         -- nobody wins a match that quickly
  else
    update public.rank_matches set res = p_res, mine = v_mine, theirs = v_theirs, why = v_why, reported_at = now() where id = m.id;
    if m.mode = 'bot' then
      perform public.fo_rank_score(m.id, p_res, abs(v_mine - v_theirs), v_why <> 'end');
    else
      update public.rank_matches set state = 'wait' where id = m.id;
      perform public.fo_rank_pair(m.id);
    end if;
  end if;
  -- the other side may have been waiting for this answer
  if q.id is not null and q.state = 'wait' then perform public.fo_rank_pair(q.id); end if;
  select * into m from public.rank_matches where id = p_match;
  return jsonb_build_object('ok', m.state <> 'void' or p_res = 'void', 'state', m.state, 'd', m.d, 'note', m.note, 'rank', public.fo_rank_state(uid));
end;
$$;

-- ---- who may call what -----------------------------------------------------------------------
revoke all on function public.fo_rank_round(double precision) from public, anon, authenticated;
revoke all on function public.fo_rank_yl(double precision) from public, anon, authenticated;
revoke all on function public.fo_rank_margin(integer, boolean) from public, anon, authenticated;
revoke all on function public.fo_rank_net(text, integer, integer, double precision, double precision, boolean, double precision, boolean) from public, anon, authenticated;
revoke all on function public.fo_rank_bot(text, integer, integer, text, boolean) from public, anon, authenticated;
revoke all on function public.fo_rank_apply(uuid, integer, numeric, text) from public, anon, authenticated;
revoke all on function public.fo_rank_void(uuid, text) from public, anon, authenticated;
revoke all on function public.fo_rank_score(uuid, text, integer, boolean) from public, anon, authenticated;
revoke all on function public.fo_rank_pair(uuid) from public, anon, authenticated;
revoke all on function public.fo_rank_settle(uuid) from public, anon, authenticated;
revoke all on function public.fo_rank_state(uuid) from public, anon, authenticated;
revoke all on function public.fo_rank() from public, anon;
revoke all on function public.fo_rank_begin(text, text, uuid, text) from public, anon;
revoke all on function public.fo_rank_finish(uuid, text, integer, integer, text) from public, anon;
grant execute on function public.fo_rank() to authenticated;
grant execute on function public.fo_rank_begin(text, text, uuid, text) to authenticated;
grant execute on function public.fo_rank_finish(uuid, text, integer, integer, text) to authenticated;

commit;

-- ---- taking it out again ---------------------------------------------------------------------
-- The game notices that fo_rank is gone and goes back to working the rank out in the browser,
-- from the copy it kept in profiles.data.acct all along, which it held equal to the rank here;
-- no player loses anything. Putting the script back later starts every rank from that copy again.
--
--   drop function if exists public.fo_rank(), public.fo_rank_begin(text, text, uuid, text), public.fo_rank_finish(uuid, text, integer, integer, text),
--     public.fo_rank_state(uuid), public.fo_rank_settle(uuid), public.fo_rank_pair(uuid), public.fo_rank_score(uuid, text, integer, boolean),
--     public.fo_rank_void(uuid, text), public.fo_rank_apply(uuid, integer, numeric, text), public.fo_rank_bot(text, integer, integer, text, boolean),
--     public.fo_rank_net(text, integer, integer, double precision, double precision, boolean, double precision, boolean),
--     public.fo_rank_margin(integer, boolean), public.fo_rank_yl(double precision), public.fo_rank_round(double precision);
--   drop table if exists public.rank_matches, public.ranks;
