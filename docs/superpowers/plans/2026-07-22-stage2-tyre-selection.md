# Stage 2 — Per-Stop Tyre Selection — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the user choose which tyres (LF/RF/LR/RR) change at each stop, with pit time recomputed by side, and consolidate per-stop pit detail into the schedule.

**Architecture:** Engine unchanged (its tyre logic goes inert — `buildPlanInput` passes tyres off). A pure `tyreTimeS` helper; `buildSchedule` becomes tyre-aware and owns pit-time computation; the schedule table gains a Tyres column; the calculator results table is simplified.

**Tech Stack:** TypeScript, Vitest, Next.js 15 + React 19 + Tailwind v4 (already set up).

**Spec:** `docs/superpowers/specs/2026-07-22-stage2-tyre-selection-design.md`.

---

## Context for the implementer

- Read the current file before editing each one. Do NOT edit `src/calc/*` (engine frozen).
- After every task: `npm test`, `npm run typecheck`, `npm run build` all green.
- Windows+OneDrive: if `build`/`dev` errors with `EINVAL … .next`, `rm -rf .next` and retry.

---

### Task 1: `tyreTimeS` pure helper

**Files:** `app/_lib/tyres.ts` (new), `app/_lib/tyres.test.ts` (new).

- [ ] **Step 1: Write the failing test — create `app/_lib/tyres.test.ts`**

```ts
import { describe, it, expect } from "vitest";
import { sidesChanged, tyreTimeS, NO_TYRES } from "./tyres";

describe("sidesChanged", () => {
  it("counts left and right sides that have any changed corner", () => {
    expect(sidesChanged(NO_TYRES)).toBe(0);
    expect(sidesChanged({ LF: true, RF: false, LR: false, RR: false })).toBe(1); // left only
    expect(sidesChanged({ LF: false, RF: true, LR: false, RR: true })).toBe(1); // right only
    expect(sidesChanged({ LF: true, RF: true, LR: false, RR: false })).toBe(2); // both
    expect(sidesChanged({ LF: true, RF: false, LR: false, RR: true })).toBe(2); // one each side
  });
});

describe("tyreTimeS", () => {
  it("scales by side: none 0, one side half, both full", () => {
    expect(tyreTimeS(NO_TYRES, 40)).toBe(0);
    expect(tyreTimeS({ LF: true, RF: false, LR: true, RR: false }, 40)).toBe(20); // left side
    expect(tyreTimeS({ LF: true, RF: true, LR: true, RR: true }, 40)).toBe(40); // all four
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npm test`
Expected: FAIL — `./tyres` not found.

- [ ] **Step 3: Implement — create `app/_lib/tyres.ts`**

```ts
export interface TyreCorners {
  LF: boolean;
  RF: boolean;
  LR: boolean;
  RR: boolean;
}

export const NO_TYRES: TyreCorners = { LF: false, RF: false, LR: false, RR: false };

/** Number of sides (0–2) that have at least one changed corner. */
export function sidesChanged(c: TyreCorners): number {
  const left = c.LF || c.LR ? 1 : 0;
  const right = c.RF || c.RR ? 1 : 0;
  return left + right;
}

/** Stationary tyre time: (sides changed ÷ 2) × full-set time. */
export function tyreTimeS(c: TyreCorners, fullSetTimeS: number): number {
  return (sidesChanged(c) / 2) * fullSetTimeS;
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `npm test`
Expected: **PASS**.

- [ ] **Step 5: Commit**

```bash
git add app/_lib/tyres.ts app/_lib/tyres.test.ts
git commit -m "feat(ui): tyre-time-by-side pure helper"
```

---

### Task 2: `buildSchedule` becomes tyre-aware

**Files:** `app/_lib/schedule.ts`, `app/_lib/schedule.test.ts`.

- [ ] **Step 1: Update the test — replace `app/_lib/schedule.test.ts`**

```ts
import { describe, it, expect } from "vitest";
import { buildSchedule } from "./schedule";
import { planStints } from "@/src/calc/engine";
import type { PlanInput } from "@/src/calc/types";

const input: PlanInput = {
  race: { kind: "fixed-lap", laps: 50 },
  lapTimeS: 100,
  fuelPerLapL: 3,
  tankCapacityL: 90,
  pitLaneTransitS: 25,
  refuelRateLps: 2.5,
  tyreChangeS: 0,
  changeTyres: false,
  fuelMarginLaps: 0,
};

const plan = planStints(input); // stints [30,20]; run 2 refuel = 60/2.5 = 24s
const raceStartSecondsOfDay = 10 * 3600 + 50 * 60; // 39000

describe("buildSchedule (no tyres)", () => {
  const rows = buildSchedule(plan.stints, {
    raceStartSecondsOfDay,
    totalRaceTimeS: plan.estimatedTotalTimeS, // 5049
    pitLaneTransitS: 25,
    tyreSetChangeS: 40,
    tyresByRun: {},
  });

  it("run 1 starts at the race start with no pit time", () => {
    expect(rows[0]).toEqual({
      run: 1,
      pitTimeS: 0,
      startS: 39000,
      endS: 42000,
      timeRemainingS: 5049,
      laps: 30,
    });
  });

  it("run 2 pit time is pit-lane + refuel when no tyres change", () => {
    // 25 transit + max(24 refuel, 0 tyre) = 49
    expect(rows[1]).toEqual({
      run: 2,
      pitTimeS: 49,
      startS: 42049,
      endS: 44049,
      timeRemainingS: 5049 - 3049,
      laps: 20,
    });
  });
});

describe("buildSchedule (with tyres)", () => {
  it("uses the larger of refuel and tyre time at a stop", () => {
    const rows = buildSchedule(plan.stints, {
      raceStartSecondsOfDay,
      totalRaceTimeS: plan.estimatedTotalTimeS,
      pitLaneTransitS: 25,
      tyreSetChangeS: 40,
      tyresByRun: { 2: { LF: true, RF: true, LR: true, RR: true } }, // full set = 40s
    });
    // 25 transit + max(24 refuel, 40 tyre) = 65
    expect(rows[1]!.pitTimeS).toBe(65);
    expect(rows[1]!.startS).toBe(42000 + 65);
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npm test`
Expected: FAIL — `buildSchedule` doesn't accept the new options / still reads `s.pitTimeS`.

- [ ] **Step 3: Implement — replace `app/_lib/schedule.ts`**

```ts
import type { Stint } from "@/src/calc/types";
import { tyreTimeS, NO_TYRES, type TyreCorners } from "./tyres";

export interface ScheduleRow {
  run: number;
  pitTimeS: number;
  startS: number;
  endS: number;
  timeRemainingS: number;
  laps: number;
}

export interface ScheduleOptions {
  /** Race start as seconds-of-day (e.g. 10:50:00 = 39000). */
  raceStartSecondsOfDay: number;
  /** Total race time for the "time remaining" column (duration or est. finish). */
  totalRaceTimeS: number;
  /** Pit-lane drive-through time (added to every stop). */
  pitLaneTransitS: number;
  /** Time to change a full set of tyres. */
  tyreSetChangeS: number;
  /** Per-run tyre corner selection; missing runs change no tyres. */
  tyresByRun: Record<number, TyreCorners>;
}

/**
 * Turn plan stints into wall-clock schedule rows by advancing a clock from the
 * race start. The stop BEFORE run N (N ≥ 2) costs pit-lane + max(refuel, tyre);
 * run 1 is the start (no stop). Refuel comes from the engine's per-stint
 * `refuelTimeS`; tyre time comes from the per-run corner selection.
 */
export function buildSchedule(stints: Stint[], opts: ScheduleOptions): ScheduleRow[] {
  const rows: ScheduleRow[] = [];
  let clock = opts.raceStartSecondsOfDay;
  stints.forEach((s, i) => {
    const run = i + 1;
    const corners = opts.tyresByRun[run] ?? NO_TYRES;
    const tyre = tyreTimeS(corners, opts.tyreSetChangeS);
    const pitTimeS = i === 0 ? 0 : opts.pitLaneTransitS + Math.max(s.refuelTimeS, tyre);
    clock += pitTimeS;
    const startS = clock;
    clock += s.stintTimeS;
    const endS = clock;
    const elapsed = startS - opts.raceStartSecondsOfDay;
    rows.push({
      run,
      pitTimeS,
      startS,
      endS,
      timeRemainingS: Math.max(0, opts.totalRaceTimeS - elapsed),
      laps: s.laps,
    });
  });
  return rows;
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `npm test`
Expected: **PASS**.

- [ ] **Step 5: Commit**

```bash
git add app/_lib/schedule.ts app/_lib/schedule.test.ts
git commit -m "feat(ui): tyre-aware schedule pit times"
```

---

### Task 3: Simplify tyre inputs in the form

**Files:** `app/_lib/form.ts`, `app/_lib/form.test.ts`, `app/_components/PlannerForm.tsx`.

- [ ] **Step 1: Update `app/_lib/form.ts`**

In `FormState`, remove these three lines:
```ts
  changeTyres: boolean;
  tyreChange: string;
  tyreLife: string;
```
and add:
```ts
  tyreSetChange: string;
```
In `defaultFormState`, remove `changeTyres: false,`, `tyreChange: "30",`, `tyreLife: "",` and add:
```ts
  tyreSetChange: "30",
```
In `buildPlanInput`'s returned object, replace these three lines:
```ts
    tyreChangeS: Number(form.tyreChange),
    changeTyres: form.changeTyres,
    tyreLifeLaps: form.tyreLife.trim() === "" ? undefined : Number(form.tyreLife),
```
with hard-coded tyre-off values (tyre timing now lives in the schedule):
```ts
    tyreChangeS: 0,
    changeTyres: false,
    tyreLifeLaps: undefined,
```

- [ ] **Step 2: Update `app/_lib/form.test.ts`**

In the `timedForm` literal, remove `changeTyres: false,`, `tyreChange: "0",`, `tyreLife: "",` and add `tyreSetChange: "30",`.

Delete the whole test named **"passes tyre life only when provided"** (it drove tyres through `buildPlanInput`, which no longer happens).

The first test asserts `expect(input.tyreLifeLaps).toBeUndefined();` — keep it (buildPlanInput now always sets `undefined`).

- [ ] **Step 3: Run tests**

Run: `npm test`
Expected: **PASS** (engine tyre tests still pass — they build `PlanInput` directly, unaffected).

- [ ] **Step 4: Update `app/_components/PlannerForm.tsx`**

Delete the entire "Change tyres at stops" block — the `<div className="space-y-3 rounded border border-neutral-800 p-3">…</div>` containing the checkbox and the conditional tyre-change / tyre-life grid (the last child before the closing `</div>` of the component).

Add a "Tyre set change (s)" field inside the existing 2-column grid, right after the `fuelMargin` field block:
```tsx
        <div>
          <label htmlFor="tyreSetChange" className={labelClass}>Tyre set change (s)</label>
          <input
            id="tyreSetChange"
            className={fieldClass}
            inputMode="decimal"
            value={form.tyreSetChange}
            onChange={(e) => onChange({ tyreSetChange: e.target.value })}
          />
        </div>
```

- [ ] **Step 5: Verify green**

Run: `npm test` → PASS. `npm run typecheck` → clean. `npm run build` → success.

- [ ] **Step 6: Commit**

```bash
git add app/_lib/form.ts app/_lib/form.test.ts app/_components/PlannerForm.tsx
git commit -m "feat(ui): single tyre-set-change input; drop global tyre toggle/life"
```

---

### Task 4: Simplify the calculator results table

**Files:** `app/_components/ResultsPanel.tsx`.

- [ ] **Step 1: Replace `app/_components/ResultsPanel.tsx`** (whole file — drops the per-stop breakdown columns and the Est-finish / Total-pit-time chips, now owned by the schedule)

```tsx
import type { StintPlan } from "@/src/calc/types";
import type { Units } from "@/app/_lib/form";
import { formatFuel, formatMinSec, fuelUnitLabel } from "@/app/_lib/format";
import StintTimeline from "./StintTimeline";

interface Props {
  plan: StintPlan;
  units: Units;
}

function Chip({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded bg-neutral-800 px-3 py-2">
      <div className="text-[11px] uppercase tracking-wide text-neutral-400">{label}</div>
      <div className="text-lg font-semibold text-neutral-100">{value}</div>
    </div>
  );
}

export default function ResultsPanel({ plan, units }: Props) {
  if (!plan.feasible) {
    return (
      <div className="rounded border border-amber-700 bg-amber-950/40 p-4 text-amber-200">
        <div className="font-semibold">Can't plan this yet</div>
        <ul className="mt-2 list-disc pl-5 text-sm">
          {plan.warnings.length > 0 ? (
            plan.warnings.map((w, i) => <li key={i}>{w}</li>)
          ) : (
            <li>Fill in the race and car details.</li>
          )}
        </ul>
      </div>
    );
  }

  const fuel = fuelUnitLabel(units);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-3">
        <Chip label="Total laps" value={String(plan.totalLaps)} />
        <Chip label="Pit stops" value={String(plan.pitStops)} />
        <Chip label={`Total fuel (${fuel})`} value={formatFuel(plan.totalFuelL, units)} />
      </div>

      <StintTimeline stints={plan.stints} totalLaps={plan.totalLaps} />

      <div className="text-sm text-neutral-400">
        Final-stint spare fuel: {plan.finalStintFuelMarginLaps} lap
        {plan.finalStintFuelMarginLaps === 1 ? "" : "s"}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-neutral-400">
            <tr className="border-b border-neutral-800">
              <th className="py-1 pr-2">#</th>
              <th className="py-1 pr-2">Laps</th>
              <th className="py-1 pr-2">Time</th>
              <th className="py-1">Fuel add ({fuel})</th>
            </tr>
          </thead>
          <tbody>
            {plan.stints.map((s) => (
              <tr key={s.index} className="border-b border-neutral-900">
                <td className="py-1 pr-2">{s.index + 1}</td>
                <td className="py-1 pr-2">
                  {s.startLap}–{s.endLap}
                </td>
                <td className="py-1 pr-2">{formatMinSec(s.stintTimeS)}</td>
                <td className="py-1">{s.index === 0 ? "—" : formatFuel(s.fuelAddedL, units)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Verify green**

Run: `npm test` → PASS. `npm run typecheck` → clean. `npm run build` → success.

- [ ] **Step 3: Commit**

```bash
git add app/_components/ResultsPanel.tsx
git commit -m "refactor(ui): simplify results table; pit detail moves to schedule"
```

---

### Task 5: Tyres column in the schedule + wire the page

**Files:** `app/_components/ScheduleTable.tsx`, `app/page.tsx`.

- [ ] **Step 1: Replace `app/_components/ScheduleTable.tsx`** (whole file — adds a Tyres column of LF/RF/LR/RR checkboxes)

```tsx
"use client";

import type { ScheduleRow } from "@/app/_lib/schedule";
import type { Driver } from "@/app/_lib/drivers";
import { readableTextColor } from "@/app/_lib/drivers";
import type { TyreCorners } from "@/app/_lib/tyres";
import { NO_TYRES } from "@/app/_lib/tyres";
import { formatHMS } from "@/app/_lib/format";

interface Props {
  rows: ScheduleRow[];
  drivers: Driver[];
  driverByRun: Record<number, string>;
  tyresByRun: Record<number, TyreCorners>;
  onAssign: (run: number, driverId: string) => void;
  onToggleTyre: (run: number, corner: keyof TyreCorners) => void;
}

const CORNERS: (keyof TyreCorners)[] = ["LF", "RF", "LR", "RR"];

export default function ScheduleTable({
  rows,
  drivers,
  driverByRun,
  tyresByRun,
  onAssign,
  onToggleTyre,
}: Props) {
  if (rows.length === 0) {
    return <div className="text-sm text-neutral-500">No schedule yet — enter a valid plan.</div>;
  }
  const findDriver = (id: string | undefined) => drivers.find((d) => d.id === id);

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-left text-neutral-400">
          <tr className="border-b border-neutral-800">
            <th className="py-1 pr-3">Run #</th>
            <th className="py-1 pr-3">Pit Time</th>
            <th className="py-1 pr-3">Start</th>
            <th className="py-1 pr-3">End</th>
            <th className="py-1 pr-3">Time Remaining</th>
            <th className="py-1 pr-3">Driver</th>
            <th className="py-1 pr-3">Tyres</th>
            <th className="py-1"># Laps</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const assigned = driverByRun[r.run];
            const assignedDriver = findDriver(assigned);
            const corners = tyresByRun[r.run] ?? NO_TYRES;
            return (
              <tr key={r.run} className="border-b border-neutral-900">
                <td className="py-1 pr-3">{r.run}</td>
                <td className="py-1 pr-3">{formatHMS(r.pitTimeS)}</td>
                <td className="py-1 pr-3">{formatHMS(r.startS % 86400)}</td>
                <td className="py-1 pr-3">{formatHMS(r.endS % 86400)}</td>
                <td className="py-1 pr-3 text-emerald-400">{formatHMS(r.timeRemainingS)}</td>
                <td className="py-1 pr-3">
                  <select
                    value={assigned ?? ""}
                    onChange={(e) => onAssign(r.run, e.target.value)}
                    style={{
                      backgroundColor: assignedDriver ? assignedDriver.color : "transparent",
                      color: assignedDriver ? readableTextColor(assignedDriver.color) : "#d4d4d4",
                    }}
                    className="rounded border border-neutral-700 px-2 py-1 font-medium"
                  >
                    <option value="" style={{ color: "#0a0a0a", backgroundColor: "#ffffff" }}>
                      —
                    </option>
                    {drivers.map((d) => (
                      <option key={d.id} value={d.id} style={{ color: "#0a0a0a", backgroundColor: "#ffffff" }}>
                        {d.name || "(unnamed)"}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="py-1 pr-3">
                  {r.run === 1 ? (
                    <span className="text-neutral-600">—</span>
                  ) : (
                    <div className="grid grid-cols-2 gap-x-2 text-[11px] text-neutral-300">
                      {CORNERS.map((c) => (
                        <label key={c} className="flex items-center gap-1">
                          <input
                            type="checkbox"
                            checked={corners[c]}
                            onChange={() => onToggleTyre(r.run, c)}
                            className="accent-emerald-500"
                          />
                          {c}
                        </label>
                      ))}
                    </div>
                  )}
                </td>
                <td className="py-1">{r.laps}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
```

- [ ] **Step 2: Update `app/page.tsx`** — READ the current file first, then make these changes.

Add imports near the other `@/app/_lib` / component imports:
```tsx
import { formatHMS, formatBigDuration } from "@/app/_lib/format";
import type { TyreCorners } from "@/app/_lib/tyres";
```
(Adjust the existing `@/app/_lib/format` import if it only imports `segButtonClass` — merge `formatHMS` and `formatBigDuration` into it.)

Add state next to `driverByRun`:
```tsx
  const [tyresByRun, setTyresByRun] = useState<Record<number, TyreCorners>>({});
```

Update the `schedule` memo to pass the new options:
```tsx
  const schedule = useMemo(
    () =>
      buildSchedule(plan.stints, {
        raceStartSecondsOfDay: timeToSecondsOfDay(startTime),
        totalRaceTimeS,
        pitLaneTransitS: input.pitLaneTransitS,
        tyreSetChangeS: Number(form.tyreSetChange),
        tyresByRun,
      }),
    [plan.stints, startTime, totalRaceTimeS, input.pitLaneTransitS, form.tyreSetChange, tyresByRun],
  );
```

Add a tyre-toggle handler next to `onAssign`:
```tsx
  const onToggleTyre = (run: number, corner: keyof TyreCorners) =>
    setTyresByRun((prev) => {
      const current = prev[run] ?? { LF: false, RF: false, LR: false, RR: false };
      return { ...prev, [run]: { ...current, [corner]: !current[corner] } };
    });
```

Add schedule-derived summary values just before the `return`:
```tsx
  const totalPitTimeS = schedule.reduce((sum, r) => sum + r.pitTimeS, 0);
  const lastRow = schedule[schedule.length - 1];
  const estFinishS = lastRow ? lastRow.endS - timeToSecondsOfDay(startTime) : 0;
```

In the Schedule `<section>`, pass the new props to `<ScheduleTable>` and add the summary line right after it:
```tsx
        <ScheduleTable
          rows={schedule}
          drivers={drivers}
          driverByRun={driverByRun}
          tyresByRun={tyresByRun}
          onAssign={onAssign}
          onToggleTyre={onToggleTyre}
        />
        {schedule.length > 0 && (
          <div className="mt-3 text-sm text-neutral-400">
            Total pit time <span className="text-neutral-200">{formatHMS(totalPitTimeS)}</span>
            {" · "}Est. finish <span className="text-neutral-200">{formatBigDuration(estFinishS)}</span>
          </div>
        )}
```

- [ ] **Step 3: Verify green**

Run: `npm test` → PASS. `npm run typecheck` → clean. `npm run build` → success.

- [ ] **Step 4: Manual smoke check**

Run: `npm run dev`, open `http://localhost:3000`. Confirm: the "Change tyres" toggle is gone and a "Tyre set change (s)" input is in the inputs; the calculator results table is just # / Laps / Time / Fuel add; the schedule has a **Tyres** column with LF/RF/LR/RR checkboxes (Run 1 shows "—"); ticking corners raises that run's Pit Time and shifts later Start/End times; the "Total pit time / Est. finish" summary under the table updates. Stop the server (Ctrl+C); `rm -rf .next` if it errors.

- [ ] **Step 5: Commit**

```bash
git add app/_components/ScheduleTable.tsx app/page.tsx
git commit -m "feat(ui): per-stop tyre selection in schedule with live pit time"
```

---

## Self-Review (completed by plan author)

- **Spec coverage:** tyre-time-by-side helper (Task 1); tyre-aware schedule pit times (Task 2); single tyre-set-change input, global toggle/life removed, engine tyres inert (Task 3); simplified results table (Task 4); Tyres column + summary + wiring (Task 5).
- **Placeholders:** none — full code in every step; Task 5 Step 2 gives targeted edits against a read-first file.
- **Type consistency:** `TyreCorners`/`NO_TYRES`/`tyreTimeS`/`sidesChanged` (tyres.ts); `ScheduleOptions` gains `pitLaneTransitS`/`tyreSetChangeS`/`tyresByRun`; `tyresByRun` keyed by 1-based run; `onToggleTyre(run, corner)` consistent across Task 5.
- **Engine untouched:** `buildPlanInput` passes `changeTyres:false`/`tyreChangeS:0`/`tyreLifeLaps:undefined`; `src/calc/*` not edited.
- **Assumption:** fixed-lap "time remaining" uses the engine's tyre-free estimate (minor; timed races exact).
