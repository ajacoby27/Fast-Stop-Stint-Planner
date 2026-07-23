import { createClient } from "@/lib/supabase/server";

export interface TeamSummary {
  id: string;
  name: string;
  join_code: string;
  role: string;
}
export interface Team {
  id: string;
  name: string;
  join_code: string;
}
export interface Race {
  id: string;
  name: string;
  team_id: string;
  created_at: string;
  race_date: string | null;
  start_time: string | null;
}

interface MembershipRow {
  role: string;
  teams: { id: string; name: string; join_code: string } | null;
}

export async function getMyTeams(): Promise<TeamSummary[]> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return [];
  const { data } = await supabase
    .from("team_members")
    .select("role, teams(id, name, join_code)")
    .eq("user_id", user.id);
  const rows = (data ?? []) as unknown as MembershipRow[];
  return rows
    .filter((r) => r.teams !== null)
    .map((r) => ({ id: r.teams!.id, name: r.teams!.name, join_code: r.teams!.join_code, role: r.role }));
}

export async function getTeam(teamId: string): Promise<Team | null> {
  const supabase = await createClient();
  const { data } = await supabase.from("teams").select("id, name, join_code").eq("id", teamId).maybeSingle();
  return data ?? null;
}

export async function getMyRole(teamId: string): Promise<string | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data } = await supabase
    .from("team_members")
    .select("role")
    .eq("team_id", teamId)
    .eq("user_id", user.id)
    .maybeSingle();
  return data?.role ?? null;
}

export async function getRaces(teamId: string): Promise<Race[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("races")
    .select("id, name, team_id, created_at, race_date, start_time")
    .eq("team_id", teamId)
    .order("created_at", { ascending: false });
  return (data ?? []) as Race[];
}

export async function getRace(raceId: string): Promise<Race | null> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("races")
    .select("id, name, team_id, created_at, race_date, start_time")
    .eq("id", raceId)
    .maybeSingle();
  return (data as Race | null) ?? null;
}
