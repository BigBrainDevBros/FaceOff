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
  values (new.id, left(uname, 16), lower(uname) = 'dev');
  return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
