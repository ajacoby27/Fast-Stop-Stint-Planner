-- Fast Stop — team track segments (e.g. Monza "T1–T2") + row-level security.
-- Paste into Supabase dashboard → SQL Editor → New query → Run. Safe to re-run.
-- Requires supabase/schema.sql (teams + is_team_member/is_team_manager).

create table if not exists public.segments (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams (id) on delete cascade,
  track text not null,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  start_m real not null check (start_m >= 0),
  end_m real not null,
  created_by uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint segments_range_check check (end_m > start_m)
);

create index if not exists segments_team_track_idx on public.segments (team_id, track);

alter table public.segments enable row level security;

drop policy if exists segments_select on public.segments;
create policy segments_select on public.segments
  for select using (public.is_team_member(team_id));

drop policy if exists segments_insert on public.segments;
create policy segments_insert on public.segments
  for insert with check (public.is_team_member(team_id) and created_by = auth.uid());

drop policy if exists segments_update on public.segments;
create policy segments_update on public.segments
  for update using (public.is_team_manager(team_id)) with check (public.is_team_manager(team_id));

drop policy if exists segments_delete on public.segments;
create policy segments_delete on public.segments
  for delete using (public.is_team_manager(team_id));

notify pgrst, 'reload schema';
