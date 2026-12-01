"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

function back(teamId: string, error?: string): never {
  redirect(`/teams/${teamId}/telemetry` + (error ? `?error=${encodeURIComponent(error)}` : ""));
}

export async function deleteLapAction(formData: FormData) {
  const teamId = String(formData.get("teamId") ?? "");
  const lapId = String(formData.get("lapId") ?? "");
  const supabase = await createClient();
  const { data: lap } = await supabase.from("laps").select("storage_path").eq("id", lapId).maybeSingle();
  if (!lap) back(teamId, "Lap not found.");
  const rm = await supabase.storage.from("laps").remove([lap.storage_path]);
  if (rm.error) back(teamId, rm.error.message);
  const { error } = await supabase.from("laps").delete().eq("id", lapId);
  if (error) back(teamId, error.message);
  revalidatePath(`/teams/${teamId}/telemetry`);
  back(teamId);
}

export async function moveLapAction(formData: FormData) {
  const teamId = String(formData.get("teamId") ?? "");
  const lapId = String(formData.get("lapId") ?? "");
  const targetTeamId = String(formData.get("targetTeamId") ?? "");
  if (!targetTeamId) back(teamId);
  const supabase = await createClient();
  const { error } = await supabase.rpc("move_lap", { p_lap_id: lapId, p_team_id: targetTeamId });
  if (error) back(teamId, error.message);
  revalidatePath(`/teams/${teamId}/telemetry`);
  back(teamId);
}
