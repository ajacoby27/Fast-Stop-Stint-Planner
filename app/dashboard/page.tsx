import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { logout, updateName } from "@/app/auth/actions";
import { getMyTeams } from "@/app/_lib/db";
import { createTeamAction, joinTeamAction } from "@/app/teams/actions";
import { getLang } from "@/app/_lib/lang-server";
import { tr } from "@/app/_lib/i18n";
import LanguageSwitcher from "@/app/_components/LanguageSwitcher";

const inputClass =
  "w-full rounded bg-neutral-800 border border-neutral-700 px-3 py-2 text-neutral-100 focus:outline-none focus:border-emerald-500";

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const teams = await getMyTeams();
  const fullName = (user.user_metadata?.full_name as string | undefined)?.trim();
  const displayName = fullName || user.email;
  const lang = await getLang();
  const t = (k: string) => tr(lang, k);

  return (
    <main className="mx-auto max-w-3xl p-6 sm:p-8">
      <header className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-bold text-emerald-400">{t("greeting")}, {displayName}</h1>
        <div className="flex items-center gap-3 text-sm">
          <LanguageSwitcher current={lang} />
          <span className="text-neutral-400">{user.email}</span>
          <form action={logout}>
            <button className="rounded border border-neutral-700 px-3 py-1 text-neutral-300 hover:text-red-400">{t("logOut")}</button>
          </form>
        </div>
      </header>

      {error && <p className="mb-4 rounded bg-red-950/50 px-3 py-2 text-sm text-red-300">{error}</p>}

      {!fullName && (
        <form action={updateName} className="mb-6 flex flex-wrap items-end gap-2 rounded-lg border border-neutral-800 bg-neutral-900/40 p-4">
          <div className="min-w-[200px] flex-1">
            <label htmlFor="set-name" className="mb-1 block text-xs text-neutral-500">{t("whatsYourName")}</label>
            <input id="set-name" name="name" required placeholder={t("yourName")} className={inputClass} />
          </div>
          <button className="rounded-lg bg-emerald-600 px-4 py-2 font-semibold text-white hover:bg-emerald-500">{t("saveName")}</button>
        </form>
      )}

      <section className="mb-8">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-neutral-400">{t("yourTeams")}</h2>
        {teams.length === 0 ? (
          <p className="text-neutral-500">{t("noTeams")}</p>
        ) : (
          <ul className="space-y-2">
            {teams.map((t) => (
              <li key={t.id}>
                <Link
                  href={`/teams/${t.id}`}
                  className="flex items-center justify-between rounded-lg border border-neutral-800 bg-neutral-900/40 px-4 py-3 hover:border-emerald-600"
                >
                  <span className="font-medium text-neutral-100">{t.name}</span>
                  <span className="text-xs uppercase tracking-wide text-neutral-500">{t.role}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="grid gap-6 sm:grid-cols-2">
        <section className="rounded-lg border border-neutral-800 bg-neutral-900/40 p-4">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-neutral-400">{t("createTeam")}</h2>
          <form action={createTeamAction} className="space-y-3">
            <input name="name" required placeholder={t("teamNamePh")} className={inputClass} />
            <button className="w-full rounded-lg bg-emerald-600 px-4 py-2 font-semibold text-white hover:bg-emerald-500">{t("createTeamBtn")}</button>
          </form>
        </section>
        <section className="rounded-lg border border-neutral-800 bg-neutral-900/40 p-4">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-neutral-400">{t("joinTeam")}</h2>
          <form action={joinTeamAction} className="space-y-3">
            <input name="code" required placeholder={t("joinCodePh")} className={inputClass} />
            <button className="w-full rounded-lg border border-neutral-700 px-4 py-2 font-semibold text-neutral-200 hover:border-emerald-500">{t("joinTeamBtn")}</button>
          </form>
        </section>
      </div>
    </main>
  );
}
