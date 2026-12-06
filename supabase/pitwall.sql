-- Fast Stop — live pit wall: only team members may listen/send on their team's
-- private Realtime channel "pitwall:<teamId>". Paste into SQL Editor → Run. Safe to re-run.
-- Requires supabase/schema.sql (is_team_member).

create or replace function public.pitwall_team_id(topic text)
returns uuid
language plpgsql
immutable
as $$
begin
  if topic like 'pitwall:%' then
    return substring(topic from 9)::uuid;
  end if;
  return null;
exception when others then
  return null;
end;
$$;

drop policy if exists pitwall_listen on realtime.messages;
create policy pitwall_listen on realtime.messages
  for select to authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and public.is_team_member(public.pitwall_team_id(realtime.topic()))
  );

drop policy if exists pitwall_send on realtime.messages;
create policy pitwall_send on realtime.messages
  for insert to authenticated
  with check (
    realtime.messages.extension = 'broadcast'
    and public.is_team_member(public.pitwall_team_id(realtime.topic()))
  );
