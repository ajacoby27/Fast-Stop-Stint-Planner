"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export async function createTeamAction(formData: FormData) {
  const name = String(formData.get("name") ?? "").trim();
  if (!name) redirect("/dashboard?error=" + encodeURIComponent("Enter a team name."));
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_team", { team_name: name });
  if (error) redirect("/dashboard?error=" + encodeURIComponent(error.message));
  redirect(`/teams/${data}`);
}

export async function joinTeamAction(formData: FormData) {
  const code = String(formData.get("code") ?? "").trim();
  if (!code) redirect("/dashboard?error=" + encodeURIComponent("Enter a join code."));
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("join_team", { code });
  if (error) redirect("/dashboard?error=" + encodeURIComponent(error.message));
  redirect(`/teams/${data}`);
}

export async function renameTeamAction(formData: FormData) {
  const teamId = String(formData.get("teamId") ?? "");
  const name = String(formData.get("name") ?? "").trim();
  if (!name) redirect(`/teams/${teamId}?error=` + encodeURIComponent("Enter a team name."));
  const supabase = await createClient();
  const { error } = await supabase.from("teams").update({ name }).eq("id", teamId);
  if (error) redirect(`/teams/${teamId}?error=` + encodeURIComponent(error.message));
  revalidatePath(`/teams/${teamId}`);
  redirect(`/teams/${teamId}`);
}

export async function deleteTeamAction(formData: FormData) {
  const teamId = String(formData.get("teamId") ?? "");
  const supabase = await createClient();
  const { error } = await supabase.from("teams").delete().eq("id", teamId);
  if (error) redirect(`/teams/${teamId}?error=` + encodeURIComponent(error.message));
  redirect("/dashboard");
}

export async function createRaceAction(formData: FormData) {
  const teamId = String(formData.get("teamId") ?? "");
  const name = String(formData.get("name") ?? "").trim();
  const raceDate = String(formData.get("raceDate") ?? "").trim();
  const startTime = String(formData.get("startTime") ?? "").trim();
  if (!name) redirect(`/teams/${teamId}?error=` + encodeURIComponent("Enter a race name."));
  const supabase = await createClient();
  const { error } = await supabase.from("races").insert({
    team_id: teamId,
    name,
    race_date: raceDate || null,
    start_time: startTime || null,
  });
  if (error) redirect(`/teams/${teamId}?error=` + encodeURIComponent(error.message));
  revalidatePath(`/teams/${teamId}`);
  redirect(`/teams/${teamId}`);
}
