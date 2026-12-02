// Browser-side segment changes. RLS decides what is allowed: members may create,
// only the team manager may rename/delete (a blocked change affects 0 rows).
import { createClient } from "@/lib/supabase/client";
import { SEGMENT_COLUMNS, type Segment } from "./segments";

export async function createSegment(input: { teamId: string; track: string; name: string; start_m: number; end_m: number }): Promise<Segment> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("segments")
    .insert({ team_id: input.teamId, track: input.track, name: input.name.trim(), start_m: input.start_m, end_m: input.end_m })
    .select(SEGMENT_COLUMNS)
    .single();
  if (error || !data) throw new Error(error?.message ?? "Insert failed");
  return data as Segment;
}

export async function renameSegment(id: string, name: string): Promise<Segment> {
  const supabase = createClient();
  const { data, error } = await supabase.from("segments").update({ name: name.trim() }).eq("id", id).select(SEGMENT_COLUMNS).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("segNotAllowed");
  return data as Segment;
}

export async function deleteSegment(id: string): Promise<void> {
  const supabase = createClient();
  const { data, error } = await supabase.from("segments").delete().eq("id", id).select("id");
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) throw new Error("segNotAllowed");
}
