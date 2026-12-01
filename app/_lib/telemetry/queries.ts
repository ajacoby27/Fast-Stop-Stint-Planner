import { createClient } from "@/lib/supabase/server";
import { LAP_COLUMNS, type LapRow } from "./types";

export async function getMyUserId(): Promise<string | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user?.id ?? null;
}

export async function getTeamLaps(teamId: string): Promise<LapRow[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("laps")
    .select(LAP_COLUMNS)
    .eq("team_id", teamId)
    .order("driven_at", { ascending: false })
    .limit(5000);
  return (data ?? []) as LapRow[];
}

export async function getLapsByIds(ids: string[]): Promise<LapRow[]> {
  if (ids.length === 0) return [];
  const supabase = await createClient();
  const { data } = await supabase.from("laps").select(LAP_COLUMNS).in("id", ids);
  return (data ?? []) as LapRow[];
}
