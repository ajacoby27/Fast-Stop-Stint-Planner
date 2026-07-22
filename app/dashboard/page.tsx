import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { logout } from "@/app/auth/actions";

export default async function DashboardPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  return (
    <main className="mx-auto max-w-3xl p-6 sm:p-8">
      <header className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-bold text-emerald-400">Dashboard</h1>
        <div className="flex items-center gap-3 text-sm">
          <span className="text-neutral-400">{user.email}</span>
          <form action={logout}>
            <button className="rounded border border-neutral-700 px-3 py-1 text-neutral-300 hover:text-red-400">Log out</button>
          </form>
        </div>
      </header>
      <div className="rounded-lg border border-neutral-800 bg-neutral-900/40 p-6">
        <p className="text-neutral-300">You&apos;re signed in. Teams and races are coming next.</p>
        <Link href="/planner" className="mt-4 inline-block text-emerald-400 hover:underline">
          Open the planner →
        </Link>
      </div>
    </main>
  );
}
