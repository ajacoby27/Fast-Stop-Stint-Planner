import Link from "next/link";
import { getLang } from "@/app/_lib/lang-server";
import { tr } from "@/app/_lib/i18n";
import LanguageSwitcher from "@/app/_components/LanguageSwitcher";

export default async function Home() {
  const lang = await getLang();
  const t = (k: string) => tr(lang, k);
  return (
    <main className="relative flex min-h-screen items-center justify-center p-6">
      <div className="absolute right-4 top-4">
        <LanguageSwitcher current={lang} />
      </div>
      <div className="max-w-2xl text-center">
        <div className="mb-4 text-sm font-semibold uppercase tracking-[0.3em] text-emerald-400">
          Fast Stop
        </div>
        <h1 className="mb-4 text-4xl font-bold text-neutral-100 sm:text-5xl">
          {t("welcomeTitle")}
        </h1>
        <p className="mb-8 text-lg text-neutral-400">{t("welcomeTagline")}</p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Link
            href="/signup"
            className="inline-block rounded-lg bg-emerald-600 px-6 py-3 font-semibold text-white transition-colors hover:bg-emerald-500"
          >
            {t("getStarted")}
          </Link>
          <Link
            href="/login"
            className="inline-block rounded-lg border border-neutral-700 px-6 py-3 font-semibold text-neutral-200 transition-colors hover:border-emerald-500"
          >
            {t("logIn")}
          </Link>
        </div>
        <p className="mt-6 text-xs text-neutral-600">
          <Link href="/planner" className="text-neutral-400 hover:text-emerald-400">
            {t("tryPlanner")}
          </Link>
        </p>
      </div>
    </main>
  );
}
