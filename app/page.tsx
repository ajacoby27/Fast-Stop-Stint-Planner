import Link from "next/link";

export default function Home() {
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="max-w-2xl text-center">
        <div className="mb-4 text-sm font-semibold uppercase tracking-[0.3em] text-emerald-400">
          Fast Stop
        </div>
        <h1 className="mb-4 text-4xl font-bold text-neutral-100 sm:text-5xl">
          Welcome to Fast Stop Stint Planner
        </h1>
        <p className="mb-8 text-lg text-neutral-400">
          Plan fuel, tyres, drivers and pit strategy for your iRacing endurance races.
        </p>
        <Link
          href="/planner"
          className="inline-block rounded-lg bg-emerald-600 px-6 py-3 font-semibold text-white transition-colors hover:bg-emerald-500"
        >
          Open the planner →
        </Link>
        <p className="mt-6 text-xs text-neutral-600">
          Accounts, teams and saved plans coming soon.
        </p>
      </div>
    </main>
  );
}
