-- Fast Stop — team telemetry: laps table, storage bucket, row-level security.
-- Paste into Supabase dashboard → SQL Editor → New query → Run.
-- Requires supabase/schema.sql to have been applied first. Safe to re-run.

-- ---------------------------------------------------------------------------
-- Table
-- ---------------------------------------------------------------------------

create table if not exists public.laps (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  team_id uuid not null references public.teams (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  driver_name text not null,
  car text not null,
  car_name text not null,
  track text not null,
  track_name text not null,
  session_type text not null,
  session_key text not null,
  lap_number int not null,
  lap_time_ms int not null check (lap_time_ms > 0),
  sectors_ms int[] not null default '{}',
  is_session_best boolean not null default false,
  storage_path text not null unique,
  driven_at timestamptz not null,
  unique (user_id, session_key, lap_number)
);

create index if not exists laps_leaderboard_idx
  on public.laps (team_id, car, track, lap_time_ms);
create index if not exists laps_retention_idx
  on public.laps (user_id, is_session_best, driven_at);

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------

alter table public.laps enable row level security;

drop policy if exists laps_select on public.laps;
create policy laps_select on public.laps
  for select using (public.is_team_member(team_id));

drop policy if exists laps_insert on public.laps;
create policy laps_insert on public.laps
  for insert with check (
    user_id = auth.uid()
    and public.is_team_member(team_id)
    and storage_path like auth.uid()::text || '/%'
  );

drop policy if exists laps_delete on public.laps;
create policy laps_delete on public.laps
  for delete using (user_id = auth.uid() or public.is_team_manager(team_id));

-- No update policy: team changes go through move_lap().

-- ---------------------------------------------------------------------------
-- move_lap: owner moves their lap to another team they belong to.
-- The storage object does not move (path is {user_id}/{lap_id}); only team_id changes.
-- ---------------------------------------------------------------------------

create or replace function public.move_lap(p_lap_id uuid, p_team_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  owner uuid;
  old_team uuid;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;
  select user_id, team_id into owner, old_team from public.laps where id = p_lap_id;
  if owner is null then
    raise exception 'Lap not found';
  end if;
  if owner <> auth.uid() then
    raise exception 'Not your lap';
  end if;
  if not public.is_team_member(old_team) or not public.is_team_member(p_team_id) then
    raise exception 'You must be a member of both teams';
  end if;
  update public.laps set team_id = p_team_id where id = p_lap_id;
end;
$$;

grant execute on function public.move_lap(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Storage bucket + policies. Object key: {user_id}/{lap_id}.json.gz
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public)
  values ('laps', 'laps', false)
  on conflict (id) do nothing;

-- Read: your own files, or any file referenced by a lap of a team you're in.
drop policy if exists laps_objects_select on storage.objects;
create policy laps_objects_select on storage.objects
  for select to authenticated using (
    bucket_id = 'laps'
    and (
      (storage.foldername(storage.objects.name))[1] = auth.uid()::text
      or exists (
        select 1 from public.laps l
        where l.storage_path = storage.objects.name
          and public.is_team_member(l.team_id)
      )
    )
  );

-- Write: only into your own folder.
drop policy if exists laps_objects_insert on storage.objects;
create policy laps_objects_insert on storage.objects
  for insert to authenticated with check (
    bucket_id = 'laps'
    and (storage.foldername(storage.objects.name))[1] = auth.uid()::text
  );

-- Delete: your own files, or files of laps in a team you manage.
drop policy if exists laps_objects_delete on storage.objects;
create policy laps_objects_delete on storage.objects
  for delete to authenticated using (
    bucket_id = 'laps'
    and (
      (storage.foldername(storage.objects.name))[1] = auth.uid()::text
      or exists (
        select 1 from public.laps l
        where l.storage_path = storage.objects.name
          and public.is_team_manager(l.team_id)
      )
    )
  );

notify pgrst, 'reload schema';
