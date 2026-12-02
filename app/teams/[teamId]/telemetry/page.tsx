import Link from "next/link";
import { redirect } from "next/navigation";
import { getTeam, getMyRole, getMyTeams } from "@/app/_lib/db";
import { getTeamLaps, getMyUserId } from "@/app/_lib/telemetry/queries";
import { getLang } from "@/app/_lib/lang-server";
import { tr } from "@/app/_lib/i18n";
import UploadSettingsCard from "@/app/_components/desktop/UploadSettingsCard";
import TelemetryBrowser from "@/app/_components/telemetry/TelemetryBrowser";

export default async function TelemetryPage({
  params,
  searchParams,
}: {
  params: Promise<{ teamId: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { teamId } = await params;
  const { error } = await searchParams;
  const team = await getTeam(teamId);
  if (!team) redirect("/dashboard");
  const role = await getMyRole(teamId);
  if (!role) redirect("/dashboard");
  const [rows, myTeams, myUserId] = await Promise.all([getTeamLaps(teamId), getMyTeams(), getMyUserId()]);
  if (!myUserId) redirect("/login");
  const lang = await getLang();
  const t = (k: string) => tr(lang, k);

  return (
    <main className="mx-auto max-w-6xl p-6 sm:p-8">
      <Link href={`/teams/${teamId}`} className="text-xs text-neutral-500 hover:text-emerald-400">
        {t("backTeam")}
      </Link>
      <h1 className="mb-6 mt-1 text-2xl font-bold text-emerald-400">
        {team.name} · {t("telemetry")}
      </h1>
      {error && <p className="mb-4 rounded bg-red-950/50 px-3 py-2 text-sm text-red-300">{error}</p>}
      <UploadSettingsCard teams={myTeams.map(({ id, name }) => ({ id, name }))} />
      <TelemetryBrowser
        teamId={teamId}
        rows={rows}
        myUserId={myUserId}
        otherTeams={myTeams.filter((tm) => tm.id !== teamId).map(({ id, name }) => ({ id, name }))}
      />
    </main>
  );
}
