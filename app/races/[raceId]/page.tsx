import Link from "next/link";
import { redirect } from "next/navigation";
import { getRace } from "@/app/_lib/db";
import Planner from "@/app/_components/Planner";
import { getLang } from "@/app/_lib/lang-server";
import { tr } from "@/app/_lib/i18n";

export default async function RacePage({ params }: { params: Promise<{ raceId: string }> }) {
  const { raceId } = await params;
  const race = await getRace(raceId);
  if (!race) redirect("/dashboard");
  const lang = await getLang();
  const t = (k: string) => tr(lang, k);

  return (
    <div>
      <div className="mx-auto max-w-5xl px-4 pt-4 sm:px-8">
        <Link href={`/teams/${race.team_id}`} className="text-xs text-neutral-500 hover:text-emerald-400">
          {t("backTeam")}
        </Link>
        <h1 className="mt-1 text-xl font-bold text-neutral-100">{race.name}</h1>
        {(race.race_date || race.start_time) && (
          <p className="text-sm text-neutral-400">
            {[race.race_date, race.start_time].filter(Boolean).join(" · ")}
          </p>
        )}
      </div>
      <Planner raceId={race.id} initialStartTime={race.start_time ?? undefined} />
    </div>
  );
}
