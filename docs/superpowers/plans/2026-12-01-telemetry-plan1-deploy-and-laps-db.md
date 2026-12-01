# Telemetry Plan 1 — Vercel Deploy + Laps Database

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Put Fast Stop online on Vercel and add the Supabase `laps` table + `laps` storage bucket with row-level security, verified by an automated RLS check script.

**Architecture:** The site is deployed from the private GitHub repo via Vercel's git integration. Telemetry storage is a new SQL file (`supabase/telemetry.sql`) the user pastes into the Supabase SQL Editor, following the existing `supabase/schema.sql` convention. Access control reuses the existing `is_team_member` / `is_team_manager` SECURITY DEFINER helpers. A second SQL file (`supabase/telemetry-rls-check.sql`) simulates users inside a rolled-back transaction and raises an exception on any policy violation.

**Tech Stack:** Next.js 15, Supabase (Postgres, Storage, RLS), Vercel.

**Spec:** `docs/superpowers/specs/2026-12-01-team-telemetry-desktop-design.md`

## Global Constraints

- Repo stays **private**; audience is the owner + one friend.
- SQL files must be **safe to re-run** (`if not exists`, `create or replace`, `drop policy if exists`), same as `supabase/schema.sql`.
- Storage object path: `{user_id}/{lap_id}.json.gz` in private bucket `laps` (spec refinement — see Task 2 note).
- `laps.user_id` must always equal `auth.uid()` on insert; never trusted from the client.
- Unique `(user_id, session_key, lap_number)` — re-uploads are idempotent.
- Retention (non-best laps > 30 days) is done by the uploader (Plan 3), not in this plan.
- Never commit `.env.local` or any key.

## File Structure

- Create `supabase/telemetry.sql` — laps table, indexes, RLS, bucket, storage policies, `move_lap`.
- Create `supabase/telemetry-rls-check.sql` — self-checking RLS test, always rolls back.
- Modify `docs/superpowers/specs/2026-12-01-team-telemetry-desktop-design.md` — record the two refinements.
- No app code changes in this plan.

---

### Task 1: Deploy the site to Vercel

Mostly manual steps in the user's Vercel and Supabase dashboards — the agent verifies the build locally and pushes; the user clicks through the dashboards.

**Files:** none (git push only)

- [ ] **Step 1: Verify tests, typecheck and production build pass locally**

Run (in `stint-planner/`):
```bash
npm test && npm run typecheck && npm run build
```
Expected: all tests pass, no type errors, `next build` ends with the route table and no errors. If the build fails with `EINVAL` on `.next`, run `rm -rf .next` and retry (known OneDrive quirk).

- [ ] **Step 2: Push main to GitHub**

```bash
git push origin main
```
Expected: `main -> main`.

- [ ] **Step 3 (user): Import the repo in Vercel**

1. vercel.com → sign in with GitHub → **Add New… → Project**.
2. Grant Vercel access to the private repo `Fast-Stop-Stint-Planner` → **Import**.
3. Framework preset: **Next.js** (auto). Root directory: `./`.
4. **Environment Variables** — add both, copying values from local `.env.local`:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
5. **Deploy.** Note the production URL (e.g. `https://fast-stop-stint-planner.vercel.app`).

- [ ] **Step 4 (user): Point Supabase Auth at the production URL**

Supabase dashboard → **Authentication → URL Configuration**:
- Site URL: the Vercel production URL.
- Redirect URLs: add `https://<vercel-url>/**` and keep `http://localhost:3000/**`.

- [ ] **Step 5: Smoke test production**

With the production URL:
```bash
curl -s -o /dev/null -w "%{http_code}\n" https://<vercel-url>/
curl -s -o /dev/null -w "%{http_code}\n" https://<vercel-url>/planner
curl -s -o /dev/null -w "%{http_code} %{redirect_url}\n" https://<vercel-url>/dashboard
```
Expected: `200`, `200`, `307 https://<vercel-url>/login`.
Then (user): log in on the production site, open a team, open a race, save a plan → it appears in the plans list.

- [ ] **Step 6: Record the URL**

Add a line to `README` (create `README.md` if missing):
```markdown
Production: https://<vercel-url>
```
```bash
git add README.md && git commit -m "docs: record production URL"
git push
```

---

### Task 2: Laps table, storage bucket, RLS and `move_lap`

**Files:**
- Create: `supabase/telemetry.sql`
- Modify: `docs/superpowers/specs/2026-12-01-team-telemetry-desktop-design.md`
- Test: `supabase/telemetry-rls-check.sql` (written in Task 3; this task is verified by applying cleanly)

**Interfaces:**
- Consumes: `public.teams`, `public.is_team_member(uuid)`, `public.is_team_manager(uuid)` from `supabase/schema.sql`.
- Produces (relied on by Plans 2 and 3):
  - Table `public.laps` with columns: `id uuid`, `created_at timestamptz`, `team_id uuid`, `user_id uuid`, `driver_name text`, `car text`, `car_name text`, `track text`, `track_name text`, `session_type text`, `session_key text`, `lap_number int`, `lap_time_ms int`, `sectors_ms int[]`, `is_session_best boolean`, `storage_path text`, `driven_at timestamptz`.
  - Bucket `laps`, object key `{user_id}/{lap_id}.json.gz`.
  - RPC `public.move_lap(p_lap_id uuid, p_team_id uuid) returns void`.

Note on `driver_name`: added beyond the spec so leaderboards can show names without reading `auth.users` (which RLS cannot expose). The uploader fills it from the user's `full_name` metadata, falling back to the iRacing driver name.

- [ ] **Step 1: Write `supabase/telemetry.sql`**

```sql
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
```

- [ ] **Step 2 (user): Apply it**

Supabase dashboard → SQL Editor → New query → paste the whole file → **Run**.
Expected: "Success. No rows returned". (A "destructive operation" warning is just the `drop policy if exists` lines — safe.)
Then **Run again** to prove it's re-runnable. Expected: success again.

- [ ] **Step 3: Verify objects exist**

In SQL Editor run:
```sql
select
  (select count(*) from information_schema.tables where table_schema='public' and table_name='laps') as laps_table,
  (select count(*) from storage.buckets where id='laps') as bucket,
  (select count(*) from pg_policies where tablename='laps') as laps_policies,
  (select count(*) from pg_policies where schemaname='storage' and policyname like 'laps_objects_%') as storage_policies,
  (select count(*) from pg_proc where proname='move_lap') as move_fn;
```
Expected: `1 | 1 | 3 | 3 | 1`.

- [ ] **Step 4: Record the refinements in the spec**

In the spec, §1 "Storage bucket `laps`", replace the path bullet text `{team_id}/{user_id}/{lap_id}.json.gz; first path segment drives storage RLS.` with:
```markdown
  Path `{user_id}/{lap_id}.json.gz`. Write = own folder only; read = own
  files or files referenced by a `laps` row of a team you're in. Moving a
  lap therefore only changes `laps.team_id` — no object move.
```
In the `laps` table, change the `storage_path` row note to `` `{user_id}/{lap_id}.json.gz` `` and add a row:
```markdown
| `driver_name` | text | display name (profile full_name, fallback iRacing name) |
```
Replace the whole "### Retention" body with:
```markdown
Done by the uploader (Plan 3), not a server job: on app start and once a
day, each user's app deletes **their own** laps where `is_session_best =
false and driven_at < now() - 30 days` (storage object first, then row).
Trade-off accepted: laps of someone who stops using the app are not pruned.
```

- [ ] **Step 5: Commit**

```bash
git add supabase/telemetry.sql docs/superpowers/specs/2026-12-01-team-telemetry-desktop-design.md
git commit -m "feat(db): laps table, storage bucket, RLS and move_lap for team telemetry"
```

---

### Task 3: RLS check script

A single SQL script that creates throwaway users/teams **inside a transaction**, impersonates them, asserts every rule, and **always rolls back**. Any failed assertion raises an exception naming the rule.

**Files:**
- Create: `supabase/telemetry-rls-check.sql`

**Interfaces:**
- Consumes: everything produced by Task 2.

- [ ] **Step 1: Write `supabase/telemetry-rls-check.sql`**

```sql
-- Fast Stop — telemetry RLS self-check. Paste into SQL Editor → Run.
-- Creates throwaway users/teams inside a transaction and ALWAYS rolls back.
-- Success = final row 'ALL TELEMETRY RLS CHECKS PASSED'. Failure = an error naming the rule.

begin;

-- Fixed ids for the throwaway world.
-- A and B are on team T1 (A manager). C is on team T2 only. A is also on T2.
create temp table ids as select
  '00000000-0000-0000-0000-0000000000a1'::uuid as a,
  '00000000-0000-0000-0000-0000000000b1'::uuid as b,
  '00000000-0000-0000-0000-0000000000c1'::uuid as c,
  '00000000-0000-0000-0000-0000000000f1'::uuid as t1,
  '00000000-0000-0000-0000-0000000000f2'::uuid as t2,
  '00000000-0000-0000-0000-0000000000d1'::uuid as lap_a;
grant select on ids to authenticated;

insert into auth.users (id, email, aud, role)
  select a, 'rls-a@example.test', 'authenticated', 'authenticated' from ids
  union all select b, 'rls-b@example.test', 'authenticated', 'authenticated' from ids
  union all select c, 'rls-c@example.test', 'authenticated', 'authenticated' from ids;

insert into public.teams (id, name, join_code, created_by)
  select t1, 'RLS T1', 'RLST01', a from ids
  union all select t2, 'RLS T2', 'RLST02', c from ids;

insert into public.team_members (team_id, user_id, role)
  select t1, a, 'manager' from ids
  union all select t1, b, 'member' from ids
  union all select t2, c, 'manager' from ids
  union all select t2, a, 'member' from ids;

-- Helpers live in public but are created inside this transaction, so the rollback removes them.
-- (pg_temp functions are not callable after switching to the authenticated role.)
create or replace function public._rls_become(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end $$;

create or replace function public._rls_reset_role() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
end $$;

do $$
declare
  v record;
  n int;
  failed boolean;
begin
  select * into v from ids;

  -- 1. A can insert own lap into T1.
  perform public._rls_become(v.a);
  insert into public.laps (id, team_id, user_id, driver_name, car, car_name, track, track_name,
    session_type, session_key, lap_number, lap_time_ms, storage_path, driven_at)
  values (v.lap_a, v.t1, v.a, 'A', 'car', 'Car', 'trk', 'Track', 'practice', 'sess1', 3, 90000,
    v.a::text || '/' || v.lap_a::text || '.json.gz', now());

  -- 2. A cannot insert a lap claiming to be B.
  failed := false;
  begin
    insert into public.laps (team_id, user_id, driver_name, car, car_name, track, track_name,
      session_type, session_key, lap_number, lap_time_ms, storage_path, driven_at)
    values (v.t1, v.b, 'B', 'car', 'Car', 'trk', 'Track', 'practice', 'sess1', 4, 90000,
      v.b::text || '/x.json.gz', now());
  exception when others then failed := true;
  end;
  if not failed then raise exception 'RULE: cannot insert as another user — VIOLATED'; end if;

  -- 3. A cannot insert with a storage_path outside A's folder.
  failed := false;
  begin
    insert into public.laps (team_id, user_id, driver_name, car, car_name, track, track_name,
      session_type, session_key, lap_number, lap_time_ms, storage_path, driven_at)
    values (v.t1, v.a, 'A', 'car', 'Car', 'trk', 'Track', 'practice', 'sess1', 5, 90000,
      v.b::text || '/y.json.gz', now());
  exception when others then failed := true;
  end;
  if not failed then raise exception 'RULE: storage_path must be in own folder — VIOLATED'; end if;

  -- 4. Duplicate (user, session_key, lap_number) is rejected.
  failed := false;
  begin
    insert into public.laps (team_id, user_id, driver_name, car, car_name, track, track_name,
      session_type, session_key, lap_number, lap_time_ms, storage_path, driven_at)
    values (v.t1, v.a, 'A', 'car', 'Car', 'trk', 'Track', 'practice', 'sess1', 3, 91000,
      v.a::text || '/dup.json.gz', now());
  exception when unique_violation then failed := true;
  end;
  if not failed then raise exception 'RULE: duplicate lap rejected — VIOLATED'; end if;

  -- 5. B (same team) can see A's lap.
  perform public._rls_become(v.b);
  select count(*) into n from public.laps where id = v.lap_a;
  if n <> 1 then raise exception 'RULE: teammate can read lap — VIOLATED (saw %)', n; end if;

  -- 6. C (other team) cannot see it.
  perform public._rls_become(v.c);
  select count(*) into n from public.laps where id = v.lap_a;
  if n <> 0 then raise exception 'RULE: non-member cannot read lap — VIOLATED'; end if;

  -- 7. B cannot delete A's lap (not owner, not manager) — delete silently affects 0 rows.
  perform public._rls_become(v.b);
  delete from public.laps where id = v.lap_a;
  perform public._rls_reset_role();
  select count(*) into n from public.laps where id = v.lap_a;
  if n <> 1 then raise exception 'RULE: member cannot delete others lap — VIOLATED'; end if;

  -- 8. B cannot update (no update policy) — affects 0 rows.
  perform public._rls_become(v.b);
  update public.laps set lap_time_ms = 1 where id = v.lap_a;
  perform public._rls_reset_role();
  select lap_time_ms into n from public.laps where id = v.lap_a;
  if n <> 90000 then raise exception 'RULE: no direct updates — VIOLATED'; end if;

  -- 9. B cannot move A's lap.
  perform public._rls_become(v.b);
  failed := false;
  begin
    perform public.move_lap(v.lap_a, v.t1);
  exception when others then failed := true;
  end;
  if not failed then raise exception 'RULE: only owner can move lap — VIOLATED'; end if;

  -- 10. A can move own lap to T2 (member of both); then C sees it and B does not.
  perform public._rls_become(v.a);
  perform public.move_lap(v.lap_a, v.t2);
  perform public._rls_become(v.c);
  select count(*) into n from public.laps where id = v.lap_a;
  if n <> 1 then raise exception 'RULE: moved lap visible to new team — VIOLATED'; end if;
  perform public._rls_become(v.b);
  select count(*) into n from public.laps where id = v.lap_a;
  if n <> 0 then raise exception 'RULE: moved lap hidden from old team — VIOLATED'; end if;

  -- 11. C cannot move into a team C is not in (T1).
  perform public._rls_reset_role();
  insert into public.laps (team_id, user_id, driver_name, car, car_name, track, track_name,
    session_type, session_key, lap_number, lap_time_ms, storage_path, driven_at)
  select v.t2, v.c, 'C', 'car', 'Car', 'trk', 'Track', 'practice', 'sessC', 1, 92000,
    v.c::text || '/c1.json.gz', now();
  perform public._rls_become(v.c);
  failed := false;
  begin
    perform public.move_lap((select id from public.laps where storage_path = v.c::text || '/c1.json.gz'), v.t1);
  exception when others then failed := true;
  end;
  if not failed then raise exception 'RULE: move requires membership of target team — VIOLATED'; end if;

  -- 12. Manager C (T2) can delete A's lap now in T2.
  perform public._rls_become(v.c);
  delete from public.laps where id = v.lap_a;
  perform public._rls_reset_role();
  select count(*) into n from public.laps where id = v.lap_a;
  if n <> 0 then raise exception 'RULE: manager can delete team lap — VIOLATED'; end if;

  -- 13. Storage: B cannot insert an object into A's folder; A can into own.
  perform public._rls_become(v.b);
  failed := false;
  begin
    insert into storage.objects (bucket_id, name, owner) values ('laps', v.a::text || '/evil.json.gz', v.b);
  exception when others then failed := true;
  end;
  if not failed then raise exception 'RULE: storage write only own folder — VIOLATED'; end if;

  perform public._rls_become(v.a);
  insert into storage.objects (bucket_id, name, owner) values ('laps', v.a::text || '/ok.json.gz', v.a);

  -- 14. Storage read: B (no lap references the object) cannot see A's object; A can.
  perform public._rls_become(v.b);
  select count(*) into n from storage.objects where bucket_id = 'laps' and name = v.a::text || '/ok.json.gz';
  if n <> 0 then raise exception 'RULE: unreferenced object hidden from others — VIOLATED'; end if;
  perform public._rls_become(v.a);
  select count(*) into n from storage.objects where bucket_id = 'laps' and name = v.a::text || '/ok.json.gz';
  if n <> 1 then raise exception 'RULE: owner can read own object — VIOLATED'; end if;

  perform public._rls_reset_role();
end $$;

select 'ALL TELEMETRY RLS CHECKS PASSED' as result;

rollback;
```

- [ ] **Step 2 (user): Run it and confirm it passes**

SQL Editor → New query → paste → **Run**.
Expected: one row `ALL TELEMETRY RLS CHECKS PASSED`.
If it errors with `RULE: … — VIOLATED`, the named policy in `telemetry.sql` is wrong: fix it, re-apply `telemetry.sql`, re-run the check. If it errors on the `insert into auth.users` line (schema differences), report the error text — do not weaken the checks.

- [ ] **Step 3: Prove the check can fail (sanity)**

Temporarily, in a scratch SQL Editor tab, run:
```sql
drop policy laps_select on public.laps;
create policy laps_select on public.laps for select using (true);
```
Re-run the check. Expected: `RULE: non-member cannot read lap — VIOLATED`.
Then restore by re-running all of `supabase/telemetry.sql`, and re-run the check → passes again.

- [ ] **Step 4: Confirm the rollback left no data**

```sql
select count(*) from public.laps;
select count(*) from public.teams where name like 'RLS T%';
```
Expected: `0` and `0`.

- [ ] **Step 5: Commit**

```bash
git add supabase/telemetry-rls-check.sql
git commit -m "test(db): self-checking RLS script for laps table and storage"
git push
```

---

## Next plans (not part of this plan)

- **Plan 2 — Web telemetry pages:** `app/_lib/telemetry/*` (alignment, delta, leaderboard rows) + `/teams/[teamId]/telemetry` + compare viewer, developed against laps uploaded by a dev seed script.
- **Plan 3 — Desktop app + uploader:** Electron shell, session hand-off, version banner, watcher/converter/uploader, retention, installer.
