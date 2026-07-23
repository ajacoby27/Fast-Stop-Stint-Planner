-- Fast Stop Stint Planner — teams & races schema + row-level security.
-- Paste this whole file into the Supabase dashboard → SQL Editor → New query → Run.
-- Safe to re-run (uses IF NOT EXISTS / CREATE OR REPLACE and drops policies first).

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table if not exists public.teams (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  join_code text not null unique,
  created_by uuid not null default auth.uid() references auth.users (id),
  created_at timestamptz not null default now()
);

create table if not exists public.team_members (
  team_id uuid not null references public.teams (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null default 'member' check (role in ('manager', 'member')),
  created_at timestamptz not null default now(),
  primary key (team_id, user_id)
);

create table if not exists public.races (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams (id) on delete cascade,
  name text not null,
  race_date date,
  start_time text,
  created_by uuid not null default auth.uid() references auth.users (id),
  created_at timestamptz not null default now()
);

-- For databases created before these columns existed:
alter table public.races add column if not exists race_date date;
alter table public.races add column if not exists start_time text;

-- ---------------------------------------------------------------------------
-- Membership helpers (SECURITY DEFINER so policies don't recurse on team_members)
-- ---------------------------------------------------------------------------

create or replace function public.is_team_member(tid uuid)
returns boolean
language sql
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.team_members
    where team_id = tid and user_id = auth.uid()
  );
$$;

create or replace function public.is_team_manager(tid uuid)
returns boolean
language sql
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.team_members
    where team_id = tid and user_id = auth.uid() and role = 'manager'
  );
$$;

-- ---------------------------------------------------------------------------
-- Create / join RPCs (SECURITY DEFINER so writes bypass RLS safely)
-- ---------------------------------------------------------------------------

create or replace function public.create_team(team_name text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  new_id uuid;
  code text;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;
  code := upper(substr(md5(random()::text), 1, 6));
  insert into public.teams (name, join_code, created_by)
    values (team_name, code, auth.uid())
    returning id into new_id;
  insert into public.team_members (team_id, user_id, role)
    values (new_id, auth.uid(), 'manager');
  return new_id;
end;
$$;

create or replace function public.join_team(code text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  tid uuid;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;
  select id into tid from public.teams where join_code = upper(code);
  if tid is null then
    raise exception 'Invalid join code';
  end if;
  insert into public.team_members (team_id, user_id, role)
    values (tid, auth.uid(), 'member')
    on conflict (team_id, user_id) do nothing;
  return tid;
end;
$$;

grant execute on function public.create_team(text) to authenticated;
grant execute on function public.join_team(text) to authenticated;

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------

alter table public.teams enable row level security;
alter table public.team_members enable row level security;
alter table public.races enable row level security;

drop policy if exists teams_select on public.teams;
create policy teams_select on public.teams
  for select using (public.is_team_member(id));

drop policy if exists teams_update on public.teams;
create policy teams_update on public.teams
  for update using (public.is_team_manager(id));

drop policy if exists teams_delete on public.teams;
create policy teams_delete on public.teams
  for delete using (public.is_team_manager(id));

drop policy if exists members_select on public.team_members;
create policy members_select on public.team_members
  for select using (public.is_team_member(team_id));

drop policy if exists races_select on public.races;
create policy races_select on public.races
  for select using (public.is_team_member(team_id));

drop policy if exists races_insert on public.races;
create policy races_insert on public.races
  for insert with check (public.is_team_manager(team_id));

drop policy if exists races_delete on public.races;
create policy races_delete on public.races
  for delete using (public.is_team_manager(team_id));

-- ---------------------------------------------------------------------------
-- Saved plans (multiple named plans per race; any team member can CRUD)
-- ---------------------------------------------------------------------------

create table if not exists public.plans (
  id uuid primary key default gen_random_uuid(),
  race_id uuid not null references public.races (id) on delete cascade,
  name text not null,
  data jsonb not null,
  created_by uuid not null default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.is_race_member(rid uuid)
returns boolean
language sql
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.races r
    join public.team_members m on m.team_id = r.team_id
    where r.id = rid and m.user_id = auth.uid()
  );
$$;

alter table public.plans enable row level security;

drop policy if exists plans_select on public.plans;
create policy plans_select on public.plans
  for select using (public.is_race_member(race_id));

drop policy if exists plans_insert on public.plans;
create policy plans_insert on public.plans
  for insert with check (public.is_race_member(race_id));

drop policy if exists plans_update on public.plans;
create policy plans_update on public.plans
  for update using (public.is_race_member(race_id));

drop policy if exists plans_delete on public.plans;
create policy plans_delete on public.plans
  for delete using (public.is_race_member(race_id));

notify pgrst, 'reload schema';
