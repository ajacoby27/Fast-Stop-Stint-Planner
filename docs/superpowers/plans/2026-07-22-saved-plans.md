# Saved Plans (per race) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** On a race page, save the current planner state as a named plan and load/delete saved plans — multiple per race, shared by the team.

**Architecture:** A `plans` table (jsonb `data` = serialized planner state) with RLS keyed to race → team membership (`supabase/schema.sql`, applied by the user). A client `<PlansPanel>` reads/writes plans via the browser Supabase client; the `<Planner>` gains an optional `raceId` prop and hydrates its state from a loaded plan.

**Tech Stack:** Next.js 15, TypeScript, Tailwind, `@supabase/ssr` browser client. Requires the plans section of `supabase/schema.sql` applied to Supabase.

---

## Context for the implementer

- Read `app/_components/Planner.tsx` and `app/races/[raceId]/page.tsx` before editing.
- No unit tests (DB integration). Gates: `npm run typecheck` + `npm run build` green each task; `npm test` stays 96.
- Do NOT edit `src/calc/*`, `.env.local`, or `supabase/schema.sql`. Commit per task (exact messages). Plain `git commit`.
- Do NOT start `npm run dev` (human tests with real data).
- Windows+OneDrive: `EINVAL … .next` → `rm -rf .next` and retry.
- `PlannerState` stores `driverByRun`/`tyresByRun` as `Record<number, …>`; once round-tripped through JSON their keys are strings, but the planner reads them with numeric indices (JS coerces), so this is fine — do not add key remapping.

---

### Task 1: PlannerState type + PlansPanel component

**Files:** `app/_lib/plannerState.ts` (new), `app/_components/PlansPanel.tsx` (new).

- [ ] **Step 1: Create `app/_lib/plannerState.ts`**

```ts
import type { FormState, Units } from "@/app/_lib/form";
import type { Driver } from "@/app/_lib/drivers";
import type { TyreCorners } from "@/app/_lib/tyres";

/** The full serializable state of the planner — what a saved plan stores. */
export interface PlannerState {
  form: FormState;
  units: Units;
  drivers: Driver[];
  driverByRun: Record<number, string>;
  tyresByRun: Record<number, TyreCorners>;
  startTime: string;
  timezone: string;
}
```

- [ ] **Step 2: Create `app/_components/PlansPanel.tsx`**

```tsx
"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { PlannerState } from "@/app/_lib/plannerState";

interface SavedPlan {
  id: string;
  name: string;
  data: PlannerState;
  updated_at: string;
}

interface Props {
  raceId: string;
  state: PlannerState;
  onLoad: (state: PlannerState) => void;
}

export default function PlansPanel({ raceId, state, onLoad }: Props) {
  const [plans, setPlans] = useState<SavedPlan[]>([]);
  const [name, setName] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const supabase = createClient();

  const refresh = useCallback(async () => {
    const { data } = await supabase
      .from("plans")
      .select("id, name, data, updated_at")
      .eq("race_id", raceId)
      .order("updated_at", { ascending: false });
    setPlans((data as SavedPlan[] | null) ?? []);
  }, [raceId, supabase]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function save() {
    const n = name.trim();
    if (!n) {
      setStatus("Enter a plan name.");
      return;
    }
    const existing = plans.find((p) => p.name === n);
    const { error } = existing
      ? await supabase.from("plans").update({ data: state, updated_at: new Date().toISOString() }).eq("id", existing.id)
      : await supabase.from("plans").insert({ race_id: raceId, name: n, data: state });
    if (error) {
      setStatus(error.message);
      return;
    }
    setStatus(existing ? `Updated "${n}"` : `Saved "${n}"`);
    await refresh();
  }

  async function remove(id: string) {
    const { error } = await supabase.from("plans").delete().eq("id", id);
    if (!error) await refresh();
  }

  return (
    <section className="mb-6 rounded-lg border border-neutral-800 bg-neutral-900/40 p-4">
      <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-neutral-400">Saved plans</h2>
      <div className="flex flex-wrap items-center gap-2">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Plan name (e.g. wet, safe)"
          className="rounded bg-neutral-800 border border-neutral-700 px-3 py-2 text-sm text-neutral-100 focus:outline-none focus:border-emerald-500"
        />
        <button
          type="button"
          onClick={save}
          className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500"
        >
          Save
        </button>
        {status && <span className="text-xs text-neutral-400">{status}</span>}
      </div>
      {plans.length > 0 && (
        <ul className="mt-3 space-y-1">
          {plans.map((p) => (
            <li key={p.id} className="flex items-center justify-between rounded border border-neutral-800 px-3 py-2 text-sm">
              <span className="text-neutral-200">{p.name}</span>
              <span className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    onLoad(p.data);
                    setName(p.name);
                    setStatus(`Loaded "${p.name}"`);
                  }}
                  className="text-emerald-400 hover:underline"
                >
                  Load
                </button>
                <button
                  type="button"
                  onClick={() => remove(p.id)}
                  className="text-neutral-500 hover:text-red-400"
                  aria-label="Delete plan"
                >
                  ✕
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
```

- [ ] **Step 3: Verify**

Run: `npm run typecheck` → clean. `npm run build` → success. `npm test` → 96.

- [ ] **Step 4: Commit**

```bash
git add app/_lib/plannerState.ts app/_components/PlansPanel.tsx
git commit -m "feat(plans): PlannerState type and PlansPanel (save/load/delete)"
```

---

### Task 2: Wire save/load into the planner and race page

**Files:** `app/_components/Planner.tsx` (edit), `app/races/[raceId]/page.tsx` (edit).

- [ ] **Step 1: Edit `app/_components/Planner.tsx`** — READ it first, then make these four changes:

**(a)** Add imports near the other `@/app/_components` / `@/app/_lib` imports:
```tsx
import PlansPanel from "@/app/_components/PlansPanel";
import type { PlannerState } from "@/app/_lib/plannerState";
```

**(b)** Change the function signature from `export default function Planner() {` to:
```tsx
export default function Planner({ raceId }: { raceId?: string }) {
```

**(c)** Add a `loadState` handler and a `currentState` snapshot just before the `const fieldClass =` line (they use the existing state setters/values):
```tsx
  const loadState = (s: PlannerState) => {
    setForm(s.form);
    setUnits(s.units);
    setDrivers(s.drivers);
    setDriverByRun(s.driverByRun);
    setTyresByRun(s.tyresByRun);
    setStartTime(s.startTime);
    setTimezone(s.timezone);
  };

  const currentState: PlannerState = { form, units, drivers, driverByRun, tyresByRun, startTime, timezone };
```

**(d)** Render the panel when there's a `raceId` — insert this right after the closing `</header>` and before the `<div className="grid gap-6 md:grid-cols-2">`:
```tsx
      {raceId && <PlansPanel raceId={raceId} state={currentState} onLoad={loadState} />}
```

- [ ] **Step 2: Edit `app/races/[raceId]/page.tsx`** — pass the race id to the planner. Change `<Planner />` to:
```tsx
      <Planner raceId={race.id} />
```

- [ ] **Step 3: Verify**

Run: `npm run typecheck` → clean. `npm run build` → success. `npm test` → 96.

- [ ] **Step 4: Commit**

```bash
git add app/_components/Planner.tsx app/races/[raceId]/page.tsx
git commit -m "feat(plans): save/load named plans on the race page"
```

---

## Self-Review (plan author)

- **Coverage:** plans table + RLS (schema file, human-applied); `PlannerState` (Task 1); `PlansPanel` save/load/delete via browser client (Task 1); Planner hydration + race-page wiring (Task 2). `/planner` (no `raceId`) is unaffected — no panel, no save.
- **Security:** all plan reads/writes go through the RLS'd `plans` table (`is_race_member`); only team members of the race's team can touch its plans.
- **Round-trip:** JSON stringifies numeric-keyed records to string keys; the planner reads them by numeric index (JS coercion), so loading restores correctly.
- **No secrets** touched. Requires the plans section of `supabase/schema.sql` applied first (human step).
