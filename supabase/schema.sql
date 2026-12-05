-- Anchor database. Run once in Supabase: SQL Editor > New query > paste > Run.
--
-- Access model: every request carries the family code in an `x-household`
-- header, and row-level security only shows rows of that household. The code
-- (8 random characters) is the shared secret a family uses to link devices.

create table if not exists public.households (
  id text primary key,
  elder_name text not null,
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.people (
  id uuid primary key,
  household_id text not null references public.households(id) on delete cascade,
  name text not null,
  relation text not null default '',
  phone text not null default '',
  photo text not null default '',
  about text not null default '',
  talking_points jsonb not null default '[]'::jsonb,
  color text,
  sort int not null default 0,
  updated_at timestamptz not null default now()
);
create index if not exists people_household on public.people(household_id);

create table if not exists public.calls (
  id uuid primary key,
  household_id text not null references public.households(id) on delete cascade,
  person_id uuid,
  direction text not null,
  kind text not null,
  started_at timestamptz not null,
  ended_at timestamptz,
  answered boolean not null default false,
  transcript jsonb not null default '[]'::jsonb,
  summary text,
  helps int not null default 0
);
create index if not exists calls_household on public.calls(household_id, started_at desc);

create table if not exists public.memories (
  id uuid primary key,
  household_id text not null references public.households(id) on delete cascade,
  person_id uuid,
  text text not null,
  created_at timestamptz not null default now()
);
create index if not exists memories_household on public.memories(household_id, created_at desc);

-- The household code sent by the app on every request.
create or replace function public.request_household() returns text
language sql stable as $$
  select coalesce(current_setting('request.headers', true)::json->>'x-household', '')
$$;

alter table public.households enable row level security;
alter table public.people enable row level security;
alter table public.calls enable row level security;
alter table public.memories enable row level security;

drop policy if exists households_rw on public.households;
create policy households_rw on public.households
  for all to anon, authenticated
  using (id = public.request_household())
  with check (id = public.request_household());

drop policy if exists people_rw on public.people;
create policy people_rw on public.people
  for all to anon, authenticated
  using (household_id = public.request_household())
  with check (household_id = public.request_household());

drop policy if exists calls_rw on public.calls;
create policy calls_rw on public.calls
  for all to anon, authenticated
  using (household_id = public.request_household())
  with check (household_id = public.request_household());

drop policy if exists memories_rw on public.memories;
create policy memories_rw on public.memories
  for all to anon, authenticated
  using (household_id = public.request_household())
  with check (household_id = public.request_household());

grant select, insert, update, delete on public.households, public.people, public.calls, public.memories to anon, authenticated;

-- Web Push subscriptions (so the elder's phone rings when Anchor is closed).
-- Safe to run on its own if the tables above already exist.
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  household_id text not null references public.households(id) on delete cascade,
  device_id text not null,
  subscription jsonb not null,
  endpoint text not null,
  created_at timestamptz not null default now(),
  unique (household_id, endpoint)
);
alter table public.push_subscriptions enable row level security;
drop policy if exists push_rw on public.push_subscriptions;
create policy push_rw on public.push_subscriptions
  for all to anon, authenticated
  using (household_id = public.request_household())
  with check (household_id = public.request_household());
grant select, insert, update, delete on public.push_subscriptions to anon, authenticated;
