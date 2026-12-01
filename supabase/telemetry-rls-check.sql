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
