import { createClient } from "@/lib/supabase/server";
import { fetchAllPages } from "./paging";
import { LAP_COLUMNS, type LapRow } from "./types";
import { SEGMENT_COLUMNS, type Segment } from "./segments";

export async function getMyUserId(): Promise<string | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user?.id ?? null;
}

export async function getTeamLaps(teamId: string): Promise<LapRow[]> {
  const supabase = await createClient();
  const rows = await fetchAllPages<LapRow>(async (from, to) => {
    const { data, error } = await supabase
      .from("laps")
      .select(LAP_COLUMNS)
      .eq("team_id", teamId)
      .order("driven_at", { ascending: false })
      .order("id", { ascending: true })
      .range(from, to);
    return { data: data as LapRow[] | null, error };
  });
  return rows;
}

export async function getLapsByIds(teamId: string, ids: string[]): Promise<LapRow[]> {
  if (ids.length === 0) return [];
  const supabase = await createClient();
  const { data } = await supabase.from("laps").select(LAP_COLUMNS).eq("team_id", teamId).in("id", ids);
  return (data ?? []) as LapRow[];
}

export async function getTeamSegments(teamId: string, track: string): Promise<Segment[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("segments")
    .select(SEGMENT_COLUMNS)
    .eq("team_id", teamId)
    .eq("track", track)
    .order("start_m", { ascending: true });
  if (error) throw new Error("Could not load segments: " + error.message);
  return (data ?? []) as Segment[];
}
