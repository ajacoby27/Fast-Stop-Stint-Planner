-- Fast Stop — segments RLS self-check. Paste into SQL Editor → Run (as postgres / "without RLS").
-- Creates throwaway users/teams inside a transaction and ALWAYS rolls back.
-- Success = final row 'ALL SEGMENT RLS CHECKS PASSED'. Failure = an error naming the rule.

begin;

create temp table ids as select
  '00000000-0000-0000-0000-0000000000a2'::uuid as a,   -- manager of T1
  '00000000-0000-0000-0000-0000000000b2'::uuid as b,   -- member of T1
  '00000000-0000-0000-0000-0000000000c2'::uuid as c,   -- outsider (T2 only)
  '00000000-0000-0000-0000-0000000000e1'::uuid as t1,
  '00000000-0000-0000-0000-0000000000e2'::uuid as t2,
  '00000000-0000-0000-0000-0000000000d2'::uuid as seg;

insert into auth.users (id, email, aud, role)
  select a, 'seg-a@example.test', 'authenticated', 'authenticated' from ids
  union all select b, 'seg-b@example.test', 'authenticated', 'authenticated' from ids
  union all select c, 'seg-c@example.test', 'authenticated', 'authenticated' from ids;

insert into public.teams (id, name, join_code, created_by)
  select t1, 'SEG T1', 'SEGT01', a from ids
  union all select t2, 'SEG T2', 'SEGT02', c from ids;

insert into public.team_members (team_id, user_id, role)
  select t1, a, 'manager' from ids
  union all select t1, b, 'member' from ids
  union all select t2, c, 'manager' from ids;

-- Helpers are created inside this transaction, so the rollback removes them.
create or replace function public._seg_become(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end $$;

create or replace function public._seg_reset() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
end $$;

do $$
declare
  v record;
  n int;
  nm text;
  failed boolean;
begin
  select * into v from ids;

  -- 1. Member B can create a segment in T1.
  perform public._seg_become(v.b);
  insert into public.segments (id, team_id, track, name, start_m, end_m)
    values (v.seg, v.t1, 'monza|Full', 'T1–T2', 600, 1100);

  -- 2. B cannot create one claiming to be A.
  failed := false;
  begin
    insert into public.segments (team_id, track, name, start_m, end_m, created_by)
      values (v.t1, 'monza|Full', 'X', 10, 20, v.a);
  exception when others then failed := true;
  end;
  if not failed then raise exception 'RULE: cannot create as another user — VIOLATED'; end if;

  -- 3. end_m must be greater than start_m.
  failed := false;
  begin
    insert into public.segments (team_id, track, name, start_m, end_m) values (v.t1, 'monza|Full', 'Bad', 500, 500);
  exception when others then failed := true;
  end;
  if not failed then raise exception 'RULE: end_m > start_m — VIOLATED'; end if;

  -- 4. Empty name rejected.
  failed := false;
  begin
    insert into public.segments (team_id, track, name, start_m, end_m) values (v.t1, 'monza|Full', '   ', 1, 2);
  exception when others then failed := true;
  end;
  if not failed then raise exception 'RULE: name 1–40 chars — VIOLATED'; end if;

  -- 5. Outsider C cannot see it, and cannot create in T1.
  perform public._seg_become(v.c);
  select count(*) into n from public.segments where id = v.seg;
  if n <> 0 then raise exception 'RULE: non-member cannot read segment — VIOLATED'; end if;
  failed := false;
  begin
    insert into public.segments (team_id, track, name, start_m, end_m) values (v.t1, 'monza|Full', 'C', 1, 2);
  exception when others then failed := true;
  end;
  if not failed then raise exception 'RULE: non-member cannot create segment — VIOLATED'; end if;

  -- 6. Member B can read but not rename or delete (0 rows affected).
  perform public._seg_become(v.b);
  select count(*) into n from public.segments where id = v.seg;
  if n <> 1 then raise exception 'RULE: member can read segment — VIOLATED'; end if;
  update public.segments set name = 'Hacked' where id = v.seg;
  delete from public.segments where id = v.seg;
  perform public._seg_reset();
  select name into nm from public.segments where id = v.seg;
  if nm is distinct from 'T1–T2' then raise exception 'RULE: only manager can rename/delete — VIOLATED (name=%)', nm; end if;

  -- 7. Manager A can rename, then delete.
  perform public._seg_become(v.a);
  update public.segments set name = 'Variante del Rettifilo' where id = v.seg;
  perform public._seg_reset();
  select name into nm from public.segments where id = v.seg;
  if nm is distinct from 'Variante del Rettifilo' then raise exception 'RULE: manager can rename — VIOLATED'; end if;
  perform public._seg_become(v.a);
  delete from public.segments where id = v.seg;
  perform public._seg_reset();
  select count(*) into n from public.segments where id = v.seg;
  if n <> 0 then raise exception 'RULE: manager can delete — VIOLATED'; end if;
end $$;

select 'ALL SEGMENT RLS CHECKS PASSED' as result;

rollback;
