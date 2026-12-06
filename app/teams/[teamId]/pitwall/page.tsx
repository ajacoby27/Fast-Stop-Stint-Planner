import Link from "next/link";
import { redirect } from "next/navigation";
import { getTeam, getMyRole } from "@/app/_lib/db";
import { createClient } from "@/lib/supabase/server";
import { getLang } from "@/app/_lib/lang-server";
import { tr } from "@/app/_lib/i18n";
import type { PlannerState } from "@/app/_lib/plannerState";
import PitWall from "@/app/_components/pitwall/PitWall";

interface PlanRow {
  id: string;
  name: string;
  data: PlannerState;
  races: { name: string; team_id: string } | null;
}

export default async function PitWallPage({ params }: { params: Promise<{ teamId: string }> }) {
  const { teamId } = await params;
  const team = await getTeam(teamId);
  if (!team) redirect("/dashboard");
  const role = await getMyRole(teamId);
  if (!role) redirect("/dashboard");
  const lang = await getLang();
  const t = (k: string) => tr(lang, k);

  const supabase = await createClient();
  const { data } = await supabase
    .from("plans")
    .select("id, name, data, races!inner(name, team_id)")
    .eq("races.team_id", teamId)
    .order("updated_at", { ascending: false });
  const rows = (data ?? []) as unknown as PlanRow[];
  const plans = rows.map((p) => ({ id: p.id, name: p.name, raceName: p.races?.name ?? "", data: p.data }));

  return (
    <main className="mx-auto max-w-6xl p-6 sm:p-8">
      <Link href={`/teams/${teamId}`} className="text-xs text-neutral-500 hover:text-emerald-400">
        {t("backTeam")}
      </Link>
      <h1 className="mb-6 mt-1 text-2xl font-bold text-emerald-400">
        {team.name} · {t("pwTitle")}
      </h1>
      <PitWall teamId={teamId} plans={plans} />
    </main>
  );
}
