# Teams & Races — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Signed-in users can create/join a team (manager/member roles), and within a team a manager can create races (e.g. "Road America 6 Hours"); opening a race shows the planner. Data is in Supabase with row-level security.

**Architecture:** Server Components + server actions talking to Supabase (`lib/supabase/server`). Membership/role gating relies on RLS (schema in `supabase/schema.sql`, applied by the user). The planner is extracted into a reusable `<Planner />` so `/planner` and `/races/[raceId]` both use it.

**Design decisions:** teams have a 6-char join code; creator = manager, joiners = member; managers create races; members read. Saved plans are a LATER phase (opening a race shows the planner without save yet). Member email display is deferred (no profiles table this phase).

**Tech Stack:** Next.js 15 App Router, TypeScript, Tailwind, `@supabase/ssr` (already installed). Requires the SQL in `supabase/schema.sql` applied to the Supabase project.

---

## Context for the implementer

- Read existing files before editing: `app/planner/page.tsx`, `app/dashboard/page.tsx`, `lib/supabase/server.ts`.
- No unit tests for this (DB integration). Gates: `npm run typecheck` + `npm run build` green after each task; `npm test` stays 96.
- Do NOT edit `src/calc/*` or `.env.local` (never print env values). Commit per task with the exact message. Plain `git commit`.
- Next 15: route `params` and `searchParams` are async — `await` them (code below already does).
- Do NOT start `npm run dev` (human tests with real data after applying the SQL).
- Windows+OneDrive: `EINVAL … .next` → `rm -rf .next` and retry.
- The Supabase nested-select (`teams(...)`) returns a related object; the code uses a small typed cast — keep it, don't spread `any` further.

---

### Task 1: Extract the planner into a reusable component

**Files:** `app/_components/Planner.tsx` (new), `app/planner/page.tsx` (replace).

- [ ] **Step 1: Create `app/_components/Planner.tsx`** — move the ENTIRE current contents of `app/planner/page.tsx` here, changing only the function name. Concretely: copy `app/planner/page.tsx` verbatim, then rename `export default function PlannerPage()` to `export default function Planner()`. Everything else (imports, the `"use client"` at top, all state and JSX) stays identical.

- [ ] **Step 2: Replace `app/planner/page.tsx`** with a thin wrapper:

```tsx
import Planner from "@/app/_components/Planner";

export default function PlannerPage() {
  return <Planner />;
}
```

- [ ] **Step 3: Verify**

Run: `npm run typecheck` → clean. `npm run build` → success (`/planner` still renders). `npm test` → 96.

- [ ] **Step 4: Commit**

```bash
git add app/_components/Planner.tsx app/planner/page.tsx
git commit -m "refactor(ui): extract reusable Planner component"
```

---

### Task 2: Data helpers + team/race server actions

**Files:** `app/_lib/db.ts` (new), `app/teams/actions.ts` (new).

- [ ] **Step 1: Create `app/_lib/db.ts`**

```ts
import { createClient } from "@/lib/supabase/server";

export interface TeamSummary {
  id: string;
  name: string;
  join_code: string;
  role: string;
}
export interface Team {
  id: string;
  name: string;
  join_code: string;
}
export interface Race {
  id: string;
  name: string;
  team_id: string;
  created_at: string;
}

interface MembershipRow {
  role: string;
  teams: { id: string; name: string; join_code: string } | null;
}

export async function getMyTeams(): Promise<TeamSummary[]> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return [];
  const { data } = await supabase
    .from("team_members")
    .select("role, teams(id, name, join_code)")
    .eq("user_id", user.id);
  const rows = (data ?? []) as unknown as MembershipRow[];
  return rows
    .filter((r) => r.teams !== null)
    .map((r) => ({ id: r.teams!.id, name: r.teams!.name, join_code: r.teams!.join_code, role: r.role }));
}

export async function getTeam(teamId: string): Promise<Team | null> {
  const supabase = await createClient();
  const { data } = await supabase.from("teams").select("id, name, join_code").eq("id", teamId).maybeSingle();
  return data ?? null;
}

export async function getMyRole(teamId: string): Promise<string | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data } = await supabase
    .from("team_members")
    .select("role")
    .eq("team_id", teamId)
    .eq("user_id", user.id)
    .maybeSingle();
  return data?.role ?? null;
}

export async function getRaces(teamId: string): Promise<Race[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("races")
    .select("id, name, team_id, created_at")
    .eq("team_id", teamId)
    .order("created_at", { ascending: false });
  return (data ?? []) as Race[];
}

export async function getRace(raceId: string): Promise<Race | null> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("races")
    .select("id, name, team_id, created_at")
    .eq("id", raceId)
    .maybeSingle();
  return (data as Race | null) ?? null;
}
```

- [ ] **Step 2: Create `app/teams/actions.ts`**

```ts
"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export async function createTeamAction(formData: FormData) {
  const name = String(formData.get("name") ?? "").trim();
  if (!name) redirect("/dashboard?error=" + encodeURIComponent("Enter a team name."));
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_team", { team_name: name });
  if (error) redirect("/dashboard?error=" + encodeURIComponent(error.message));
  redirect(`/teams/${data}`);
}

export async function joinTeamAction(formData: FormData) {
  const code = String(formData.get("code") ?? "").trim();
  if (!code) redirect("/dashboard?error=" + encodeURIComponent("Enter a join code."));
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("join_team", { code });
  if (error) redirect("/dashboard?error=" + encodeURIComponent(error.message));
  redirect(`/teams/${data}`);
}

export async function createRaceAction(formData: FormData) {
  const teamId = String(formData.get("teamId") ?? "");
  const name = String(formData.get("name") ?? "").trim();
  if (!name) redirect(`/teams/${teamId}?error=` + encodeURIComponent("Enter a race name."));
  const supabase = await createClient();
  const { error } = await supabase.from("races").insert({ team_id: teamId, name });
  if (error) redirect(`/teams/${teamId}?error=` + encodeURIComponent(error.message));
  revalidatePath(`/teams/${teamId}`);
  redirect(`/teams/${teamId}`);
}
```

- [ ] **Step 3: Verify**

Run: `npm run typecheck` → clean. `npm run build` → success.

- [ ] **Step 4: Commit**

```bash
git add app/_lib/db.ts app/teams/actions.ts
git commit -m "feat(teams): data helpers and create/join/race server actions"
```

---

### Task 3: Dashboard with teams

**Files:** `app/dashboard/page.tsx` (replace).

- [ ] **Step 1: Replace `app/dashboard/page.tsx`**

```tsx
import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { logout } from "@/app/auth/actions";
import { getMyTeams } from "@/app/_lib/db";
import { createTeamAction, joinTeamAction } from "@/app/teams/actions";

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

      {error && <p className="mb-4 rounded bg-red-950/50 px-3 py-2 text-sm text-red-300">{error}</p>}

      <section className="mb-8">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-neutral-400">Your teams</h2>
        {teams.length === 0 ? (
          <p className="text-neutral-500">No teams yet — create one or join with a code below.</p>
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
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-neutral-400">Create a team</h2>
          <form action={createTeamAction} className="space-y-3">
            <input name="name" required placeholder="Team name" className={inputClass} />
            <button className="w-full rounded-lg bg-emerald-600 px-4 py-2 font-semibold text-white hover:bg-emerald-500">Create team</button>
          </form>
        </section>
        <section className="rounded-lg border border-neutral-800 bg-neutral-900/40 p-4">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-neutral-400">Join a team</h2>
          <form action={joinTeamAction} className="space-y-3">
            <input name="code" required placeholder="Join code" className={inputClass} />
            <button className="w-full rounded-lg border border-neutral-700 px-4 py-2 font-semibold text-neutral-200 hover:border-emerald-500">Join team</button>
          </form>
        </section>
      </div>
    </main>
  );
}
```

- [ ] **Step 2: Verify**

Run: `npm run typecheck` → clean. `npm run build` → success.

- [ ] **Step 3: Commit**

```bash
git add app/dashboard/page.tsx
git commit -m "feat(teams): dashboard lists teams; create and join forms"
```

---

### Task 4: Team page and race page

**Files:** `app/teams/[teamId]/page.tsx` (new), `app/races/[raceId]/page.tsx` (new).

- [ ] **Step 1: Create `app/teams/[teamId]/page.tsx`**

```tsx
import Link from "next/link";
import { redirect } from "next/navigation";
import { getTeam, getMyRole, getRaces } from "@/app/_lib/db";
import { createRaceAction } from "@/app/teams/actions";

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

  return (
    <main className="mx-auto max-w-3xl p-6 sm:p-8">
      <Link href="/dashboard" className="text-xs text-neutral-500 hover:text-emerald-400">
        ← Dashboard
      </Link>
      <header className="mb-6 mt-1 flex items-center justify-between">
        <h1 className="text-2xl font-bold text-emerald-400">{team.name}</h1>
        <div className="text-right text-sm">
          <div className="text-neutral-500">Join code</div>
          <div className="font-mono text-lg tracking-widest text-neutral-100">{team.join_code}</div>
        </div>
      </header>

      {error && <p className="mb-4 rounded bg-red-950/50 px-3 py-2 text-sm text-red-300">{error}</p>}

      <section className="mb-8">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-neutral-400">Races</h2>
        {races.length === 0 ? (
          <p className="text-neutral-500">No races yet{isManager ? " — create one below." : "."}</p>
        ) : (
          <ul className="space-y-2">
            {races.map((r) => (
              <li key={r.id}>
                <Link
                  href={`/races/${r.id}`}
                  className="block rounded-lg border border-neutral-800 bg-neutral-900/40 px-4 py-3 font-medium text-neutral-100 hover:border-emerald-600"
                >
                  {r.name}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {isManager && (
        <section className="rounded-lg border border-neutral-800 bg-neutral-900/40 p-4">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-neutral-400">Create a race</h2>
          <form action={createRaceAction} className="flex gap-3">
            <input type="hidden" name="teamId" value={teamId} />
            <input
              name="name"
              required
              placeholder="e.g. Road America 6 Hours"
              className="flex-1 rounded bg-neutral-800 border border-neutral-700 px-3 py-2 text-neutral-100 focus:outline-none focus:border-emerald-500"
            />
            <button className="rounded-lg bg-emerald-600 px-4 py-2 font-semibold text-white hover:bg-emerald-500">Add race</button>
          </form>
        </section>
      )}
    </main>
  );
}
```

- [ ] **Step 2: Create `app/races/[raceId]/page.tsx`**

```tsx
import Link from "next/link";
import { redirect } from "next/navigation";
import { getRace } from "@/app/_lib/db";
import Planner from "@/app/_components/Planner";

export default async function RacePage({ params }: { params: Promise<{ raceId: string }> }) {
  const { raceId } = await params;
  const race = await getRace(raceId);
  if (!race) redirect("/dashboard");

  return (
    <div>
      <div className="mx-auto max-w-5xl px-4 pt-4 sm:px-8">
        <Link href={`/teams/${race.team_id}`} className="text-xs text-neutral-500 hover:text-emerald-400">
          ← Team
        </Link>
        <h1 className="mt-1 text-xl font-bold text-neutral-100">{race.name}</h1>
      </div>
      <Planner />
    </div>
  );
}
```

- [ ] **Step 3: Verify**

Run: `npm run typecheck` → clean. `npm run build` → success (routes `/teams/[teamId]`, `/races/[raceId]` appear). `npm test` → 96.

- [ ] **Step 4: Commit**

```bash
git add app/teams/[teamId]/page.tsx app/races/[raceId]/page.tsx
git commit -m "feat(teams): team page with races; race page opens the planner"
```

---

## Self-Review (plan author)

- **Coverage:** reusable Planner (Task 1); data helpers + actions incl. create/join RPC and race insert (Task 2); dashboard create/join/list (Task 3); team page (manager create-race, join code, race list) + race page → planner (Task 4). RLS enforces membership/role (schema file).
- **Security:** all reads/writes go through the RLS'd tables; `getRace`/`getTeam` return null for non-members → redirect. Managers gated by `is_team_manager` on race insert (both RLS and the UI hides the form).
- **Deferred:** saving plans (next phase); member email/names; Google login; race metadata (track/duration).
- **No secrets** touched. Requires `supabase/schema.sql` applied first (human step).
