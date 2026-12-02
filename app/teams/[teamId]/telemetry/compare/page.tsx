import Link from "next/link";
import { redirect } from "next/navigation";
import { getTeam, getMyRole } from "@/app/_lib/db";
import { getLapsByIds, getTeamSegments } from "@/app/_lib/telemetry/queries";
import { parseLapIds } from "@/app/_lib/telemetry/compareUrl";
import type { LapRow } from "@/app/_lib/telemetry/types";
import { getLang } from "@/app/_lib/lang-server";
import { tr } from "@/app/_lib/i18n";
import CompareView from "@/app/_components/telemetry/CompareView";

export default async function ComparePage({
  params,
  searchParams,
}: {
  params: Promise<{ teamId: string }>;
  searchParams: Promise<{ laps?: string }>;
}) {
  const { teamId } = await params;
  const { laps } = await searchParams;
  const team = await getTeam(teamId);
  if (!team) redirect("/dashboard");
  const role = await getMyRole(teamId);
  if (!role) redirect("/dashboard");
  const ids = parseLapIds(laps);
  const found = await getLapsByIds(teamId, ids);
  const rows = ids.map((id) => found.find((r) => r.id === id)).filter((r): r is LapRow => r !== undefined);
  const lang = await getLang();
  const t = (k: string) => tr(lang, k);
  const first = rows[0];
  let segments: Awaited<ReturnType<typeof getTeamSegments>> = [];
  if (first) {
    try {
      segments = await getTeamSegments(teamId, first.track);
    } catch (e) {
      console.error("segments unavailable", e);
    }
  }

  return (
    <main className="mx-auto max-w-7xl p-6 sm:p-8">
      <Link href={`/teams/${teamId}/telemetry`} className="text-xs text-neutral-500 hover:text-emerald-400">
        {t("backTelemetry")}
      </Link>
      <h1 className="mb-6 mt-1 text-2xl font-bold text-emerald-400">
        {first ? `${first.car_name} · ${first.track_name}` : t("telemetry")}
      </h1>
      {rows.length === 0 ? <p className="text-neutral-500">{t("noLapsSelected")}</p> : <CompareView rows={rows} teamId={teamId} track={first?.track ?? ""} isManager={role === "manager"} initialSegments={segments} />}
    </main>
  );
}
