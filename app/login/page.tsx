import Link from "next/link";
import { login } from "@/app/auth/actions";
import { getLang } from "@/app/_lib/lang-server";
import { tr } from "@/app/_lib/i18n";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; message?: string }>;
}) {
  const { error, message } = await searchParams;
  const lang = await getLang();
  const t = (k: string) => tr(lang, k);
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-sm">
        <h1 className="mb-6 text-2xl font-bold text-emerald-400">{t("loginTitle")}</h1>
        {message && <p className="mb-4 rounded bg-emerald-950/50 px-3 py-2 text-sm text-emerald-300">{message}</p>}
        {error && <p className="mb-4 rounded bg-red-950/50 px-3 py-2 text-sm text-red-300">{error}</p>}
        <form action={login} className="space-y-3">
          <input name="email" type="email" required placeholder={t("email")} className="w-full rounded bg-neutral-800 border border-neutral-700 px-3 py-2 text-neutral-100 focus:outline-none focus:border-emerald-500" />
          <input name="password" type="password" required placeholder={t("password")} className="w-full rounded bg-neutral-800 border border-neutral-700 px-3 py-2 text-neutral-100 focus:outline-none focus:border-emerald-500" />
          <button type="submit" className="w-full rounded-lg bg-emerald-600 px-4 py-2 font-semibold text-white hover:bg-emerald-500">{t("loginBtn")}</button>
        </form>
        <p className="mt-4 text-sm text-neutral-400">
          {t("noAccount")} <Link href="/signup" className="text-emerald-400 hover:underline">{t("signUpLink")}</Link>
        </p>
      </div>
    </main>
  );
}
