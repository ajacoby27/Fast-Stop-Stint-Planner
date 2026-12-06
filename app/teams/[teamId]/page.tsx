import Link from "next/link";
import { redirect } from "next/navigation";
import { getTeam, getMyRole, getRaces } from "@/app/_lib/db";
import { createRaceAction, renameTeamAction, deleteTeamAction } from "@/app/teams/actions";
import { getLang } from "@/app/_lib/lang-server";
import { tr } from "@/app/_lib/i18n";
import ConfirmButton from "@/app/_components/ConfirmButton";

export default async function TeamPage({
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
  const races = await getRaces(teamId);
  const isManager = role === "manager";
  const lang = await getLang();
  const t = (k: string) => tr(lang, k);

  return (
    <main className="mx-auto max-w-3xl p-6 sm:p-8">
      <Link href="/dashboard" className="text-xs text-neutral-500 hover:text-emerald-400">
        {t("backDashboard")}
      </Link>
      <header className="mb-6 mt-1 flex items-center justify-between">
        <h1 className="text-2xl font-bold text-emerald-400">{team.name}</h1>
        <div className="text-right text-sm">
          <div className="text-neutral-500">{t("joinCodeLabel")}</div>
          <div className="font-mono text-lg tracking-widest text-neutral-100">{team.join_code}</div>
        </div>
      </header>

      {error && <p className="mb-4 rounded bg-red-950/50 px-3 py-2 text-sm text-red-300">{error}</p>}

      <div className="mb-8 grid gap-3 sm:grid-cols-2">
        <Link
          href={`/teams/${teamId}/telemetry`}
          className="block rounded-lg border border-neutral-800 bg-neutral-900/40 px-4 py-3 hover:border-emerald-600"
        >
          <span className="font-medium text-neutral-100">{t("telemetry")} →</span>
          <span className="ml-2 text-xs text-neutral-500">{t("telemetryTagline")}</span>
        </Link>
        <Link
          href={`/teams/${teamId}/pitwall`}
          className="block rounded-lg border border-neutral-800 bg-neutral-900/40 px-4 py-3 hover:border-emerald-600"
        >
          <span className="font-medium text-neutral-100">{t("pwTitle")} →</span>
          <span className="ml-2 text-xs text-neutral-500">{t("pwTagline")}</span>
        </Link>
      </div>

      <section className="mb-8">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-neutral-400">{t("races")}</h2>
        {races.length === 0 ? (
          <p className="text-neutral-500">{isManager ? t("noRacesMgr") : t("noRaces")}</p>
        ) : (
          <ul className="space-y-2">
            {races.map((r) => (
              <li key={r.id}>
                <Link
                  href={`/races/${r.id}`}
                  className="block rounded-lg border border-neutral-800 bg-neutral-900/40 px-4 py-3 hover:border-emerald-600"
                >
                  <span className="font-medium text-neutral-100">{r.name}</span>
                  {(r.race_date || r.start_time) && (
                    <span className="ml-2 text-xs text-neutral-500">
                      {[r.race_date, r.start_time].filter(Boolean).join(" · ")}
                    </span>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {isManager && (
        <section className="rounded-lg border border-neutral-800 bg-neutral-900/40 p-4">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-neutral-400">{t("createRace")}</h2>
          <form action={createRaceAction} className="flex flex-wrap items-end gap-3">
            <input type="hidden" name="teamId" value={teamId} />
            <div className="min-w-[200px] flex-1">
              <label htmlFor="race-name" className="mb-1 block text-xs text-neutral-500">{t("raceNameLabel")}</label>
              <input
                id="race-name"
                name="name"
                required
                placeholder={t("raceNamePh")}
                className="w-full rounded bg-neutral-800 border border-neutral-700 px-3 py-2 text-neutral-100 focus:outline-none focus:border-emerald-500"
              />
            </div>
            <div>
              <label htmlFor="race-date" className="mb-1 block text-xs text-neutral-500">{t("dateLabel")}</label>
              <input
                id="race-date"
                name="raceDate"
                type="date"
                className="rounded bg-neutral-800 border border-neutral-700 px-3 py-2 text-neutral-100 focus:outline-none focus:border-emerald-500"
              />
            </div>
            <div>
              <label htmlFor="race-start" className="mb-1 block text-xs text-neutral-500">{t("startTimeLabel")}</label>
              <input
                id="race-start"
                name="startTime"
                type="time"
                className="rounded bg-neutral-800 border border-neutral-700 px-3 py-2 text-neutral-100 focus:outline-none focus:border-emerald-500"
              />
            </div>
            <button className="rounded-lg bg-emerald-600 px-4 py-2 font-semibold text-white hover:bg-emerald-500">{t("addRace")}</button>
          </form>
        </section>
      )}

      {isManager && (
        <section className="mt-8 rounded-lg border border-neutral-800 bg-neutral-900/40 p-4">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-neutral-400">{t("teamSettings")}</h2>
          <form action={renameTeamAction} className="mb-4 flex flex-wrap items-end gap-3">
            <input type="hidden" name="teamId" value={teamId} />
            <div className="min-w-[200px] flex-1">
              <label htmlFor="rename-team" className="mb-1 block text-xs text-neutral-500">{t("teamNamePh")}</label>
              <input
                id="rename-team"
                name="name"
                required
                defaultValue={team.name}
                className="w-full rounded bg-neutral-800 border border-neutral-700 px-3 py-2 text-neutral-100 focus:outline-none focus:border-emerald-500"
              />
            </div>
            <button className="rounded-lg bg-emerald-600 px-4 py-2 font-semibold text-white hover:bg-emerald-500">{t("rename")}</button>
          </form>
          <form action={deleteTeamAction}>
            <input type="hidden" name="teamId" value={teamId} />
            <ConfirmButton
              message={t("deleteTeamConfirm")}
              className="rounded-lg border border-red-800 px-4 py-2 text-sm font-semibold text-red-400 hover:bg-red-950/40"
            >
              {t("deleteTeam")}
            </ConfirmButton>
          </form>
        </section>
      )}
    </main>
  );
}
