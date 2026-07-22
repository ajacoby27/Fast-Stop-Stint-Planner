# Stage 3 — Drivers + Wall-Clock Schedule — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a driver roster and a wall-clock schedule table (Run #, Pit Time, Start, End, Time Remaining, Driver, # Laps) fed by the existing engine, and change the refuel input from a rate to a full-tank refuel time.

**Architecture:** The engine is unchanged. A UI-only refuel change (form derives the engine's rate). A pure `buildSchedule()` turns plan stints + a start time into schedule rows (test-driven). New React components render the roster and schedule; drivers/start-time/timezone are UI state (not persisted this pass).

**Tech Stack:** TypeScript, Vitest, Next.js 15 + React 19 + Tailwind v4 (already set up).

**Spec:** `docs/superpowers/specs/2026-07-21-stage3-drivers-schedule-design.md`.

---

## Context for the implementer

- Read current `app/_lib/form.ts`, `app/page.tsx`, `app/_lib/format.ts`, `app/_components/PlannerForm.tsx` before editing.
- The engine (`src/calc`) does NOT change in this stage. Do not edit `src/calc/*`.
- After every task: `npm test`, `npm run typecheck`, `npm run build` all green.
- Windows + OneDrive: if `npm run dev`/`build` errors with `EINVAL … .next`, delete `.next` (`rm -rf .next`) and retry.

---

### Task 1: Refuel input → "Full refuel time (s)"

**Files:** `app/_lib/form.ts`, `app/_lib/form.test.ts`, `app/_components/PlannerForm.tsx`.

- [ ] **Step 1: Update `app/_lib/form.ts`**

In `FormState`, replace `refuelRate: string;` with:
```ts
  fullRefuelTime: string;
```
In `defaultFormState`, replace `refuelRate: "2.5",` with:
```ts
  fullRefuelTime: "36",
```
Remove `refuelRate` from the fuel-conversion set — change:
```ts
const FUEL_FIELDS = ["fuelPerLap", "tankCapacity", "refuelRate"] as const;
```
to:
```ts
const FUEL_FIELDS = ["fuelPerLap", "tankCapacity"] as const;
```
In `buildPlanInput`, compute tank capacity once and derive the rate from the full-refuel time. Replace the `return { ... }` block with:
```ts
  const tankCapacityL = toLiters(form.tankCapacity, units);

  return {
    race,
    lapTimeS: parseLapTime(form.lapTime),
    fuelPerLapL: toLiters(form.fuelPerLap, units),
    tankCapacityL,
    pitLaneTransitS: Number(form.pitLaneTransit),
    fuelMarginLaps: Number(form.fuelMargin),
    refuelRateLps: tankCapacityL / Number(form.fullRefuelTime),
    tyreChangeS: Number(form.tyreChange),
    changeTyres: form.changeTyres,
    tyreLifeLaps: form.tyreLife.trim() === "" ? undefined : Number(form.tyreLife),
  };
```

- [ ] **Step 2: Update `app/_lib/form.test.ts`**

In the `timedForm` literal, replace `refuelRate: "2.5",` with `fullRefuelTime: "36",`.

The first test ("builds a timed PlanInput in liters") already asserts `input.refuelRateLps` ≈ 2.5 — that still holds (tank 90 ÷ 36 = 2.5), keep it.

In the test "converts fuel fields from gallons to liters", the object currently sets `refuelRate: "1"` and asserts `input.refuelRateLps`. Replace the `refuelRate: "1"` key with `fullRefuelTime: "36"` and replace the `refuelRateLps` assertion line with a derivation check:
```ts
    // rate = tankCapacityL (20 gal → 75.708 L) / 36 s
    expect(input.refuelRateLps).toBeCloseTo(75.70823568 / 36, 6);
```

In the `convertFormFuelUnits` describe block, the test "converts fuel fields L→gal using default form values" asserts `result.refuelRate`. Remove that single `expect(result.refuelRate)...` line (refuel is no longer a converted fuel field). Add an assertion that it is untouched instead:
```ts
    expect(result.fullRefuelTime).toBe(defaultFormState.fullRefuelTime);
```

- [ ] **Step 3: Run tests**

Run: `npm test`
Expected: **PASS** (the refuel field is now a time; rate derived).

- [ ] **Step 4: Update `app/_components/PlannerForm.tsx`**

Replace the refuel-rate field block:
```tsx
        <div>
          <label htmlFor="refuelRate" className={labelClass}>Refuel rate ({fuel}/s)</label>
          <input
            id="refuelRate"
            className={fieldClass}
            inputMode="decimal"
            value={form.refuelRate}
            onChange={(e) => onChange({ refuelRate: e.target.value })}
          />
        </div>
```
with:
```tsx
        <div>
          <label htmlFor="fullRefuelTime" className={labelClass}>Full refuel time (s)</label>
          <input
            id="fullRefuelTime"
            className={fieldClass}
            inputMode="decimal"
            value={form.fullRefuelTime}
            onChange={(e) => onChange({ fullRefuelTime: e.target.value })}
          />
        </div>
```

- [ ] **Step 5: Verify green**

Run: `npm test` → PASS. `npm run typecheck` → clean. `npm run build` → success.

- [ ] **Step 6: Commit**

```bash
git add app/_lib/form.ts app/_lib/form.test.ts app/_components/PlannerForm.tsx
git commit -m "feat(ui): refuel input as full-tank time instead of rate"
```

---

### Task 2: `formatHMS` time formatter

**Files:** `app/_lib/format.ts`, `app/_lib/format.test.ts`.

- [ ] **Step 1: Add failing test** (append to `app/_lib/format.test.ts`; add `formatHMS` to the existing `./format` import)

```ts
describe("formatHMS", () => {
  it("formats H:MM:SS zero-padded", () => {
    expect(formatHMS(10 * 3600 + 50 * 60)).toBe("10:50:00");
    expect(formatHMS(5 * 60)).toBe("00:05:00");
    expect(formatHMS(3600 + 14 * 60 + 42)).toBe("01:14:42");
  });
  it("renders a dash for non-finite", () => {
    expect(formatHMS(NaN)).toBe("—");
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npm test`
Expected: FAIL — `formatHMS` not exported.

- [ ] **Step 3: Implement** (append to `app/_lib/format.ts`)

```ts
/** Format a duration/clock as zero-padded "HH:MM:SS". */
export function formatHMS(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds)) return "—";
  const whole = Math.round(totalSeconds);
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const seconds = whole % 60;
  const pad = (n: number) => n.toString().padStart(2, "0");
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `npm test`
Expected: **PASS**.

- [ ] **Step 5: Commit**

```bash
git add app/_lib/format.ts app/_lib/format.test.ts
git commit -m "feat(ui): formatHMS time formatter"
```

---

### Task 3: `buildSchedule` pure function

**Files:** `app/_lib/schedule.ts`, `app/_lib/schedule.test.ts`.

- [ ] **Step 1: Write the failing test — create `app/_lib/schedule.test.ts`**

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

describe("buildSchedule", () => {
  const plan = planStints(input); // stints [30,20]; stop before run 2 = 49s
  const raceStartSecondsOfDay = 10 * 3600 + 50 * 60; // 10:50:00 = 39000
  const rows = buildSchedule(plan.stints, {
    raceStartSecondsOfDay,
    totalRaceTimeS: plan.estimatedTotalTimeS, // 5049
  });

  it("produces one row per stint", () => {
    expect(rows).toHaveLength(2);
  });

  it("run 1 starts at the race start with no pit time", () => {
    expect(rows[0]).toEqual({
      run: 1,
      pitTimeS: 0,
      startS: 39000,
      endS: 39000 + 3000, // 30 laps * 100s
      timeRemainingS: 5049,
      laps: 30,
    });
  });

  it("run 2 starts after run 1's end plus its pit time", () => {
    expect(rows[1]).toEqual({
      run: 2,
      pitTimeS: 49,
      startS: 42000 + 49, // prev end + pit
      endS: 42049 + 2000, // + 20 laps * 100s
      timeRemainingS: 5049 - 3049, // elapsed at start = 42049-39000
      laps: 20,
    });
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npm test`
Expected: FAIL — `./schedule` module not found.

- [ ] **Step 3: Implement — create `app/_lib/schedule.ts`**

```ts
import type { Stint } from "@/src/calc/types";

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
}

/**
 * Turn plan stints into wall-clock schedule rows by advancing a clock from the
 * race start. Each stint's `pitTimeS` is the stop BEFORE that run (0 for run 1).
 * Driver identity is joined by the UI, not here.
 */
export function buildSchedule(stints: Stint[], opts: ScheduleOptions): ScheduleRow[] {
  const rows: ScheduleRow[] = [];
  let clock = opts.raceStartSecondsOfDay;
  stints.forEach((s, i) => {
    clock += s.pitTimeS;
    const startS = clock;
    clock += s.stintTimeS;
    const endS = clock;
    const elapsed = startS - opts.raceStartSecondsOfDay;
    rows.push({
      run: i + 1,
      pitTimeS: s.pitTimeS,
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
git commit -m "feat(ui): buildSchedule pure function"
```

---

### Task 4: Driver model + roster editor component

**Files:** `app/_lib/drivers.ts`, `app/_lib/drivers.test.ts`, `app/_components/DriversRoster.tsx`.

- [ ] **Step 1: Write the failing test — create `app/_lib/drivers.test.ts`**

```ts
import { describe, it, expect } from "vitest";
import { newDriver, DRIVER_COLORS } from "./drivers";

describe("newDriver", () => {
  it("creates a driver with a unique id and a palette colour", () => {
    const a = newDriver(0);
    const b = newDriver(1);
    expect(a.id).not.toBe(b.id);
    expect(a.color).toBe(DRIVER_COLORS[0]);
    expect(b.color).toBe(DRIVER_COLORS[1]);
    expect(a.name).toBe("");
  });
  it("wraps the colour palette by index", () => {
    const wrapped = newDriver(DRIVER_COLORS.length);
    expect(wrapped.color).toBe(DRIVER_COLORS[0]);
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npm test`
Expected: FAIL — `./drivers` not found.

- [ ] **Step 3: Implement — create `app/_lib/drivers.ts`**

```ts
export interface Driver {
  id: string;
  name: string;
  color: string;
}

export const DRIVER_COLORS = [
  "#ef4444", // red
  "#3b82f6", // blue
  "#eab308", // yellow
  "#22c55e", // green
  "#a855f7", // purple
  "#f97316", // orange
] as const;

let counter = 0;

/** Create a blank driver with a palette colour chosen by index. */
export function newDriver(index: number): Driver {
  counter += 1;
  return {
    id: `driver-${Date.now()}-${counter}`,
    name: "",
    color: DRIVER_COLORS[index % DRIVER_COLORS.length]!,
  };
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `npm test`
Expected: **PASS**.

- [ ] **Step 5: Create `app/_components/DriversRoster.tsx`**

```tsx
"use client";

import type { Driver } from "@/app/_lib/drivers";
import { newDriver } from "@/app/_lib/drivers";

interface Props {
  drivers: Driver[];
  onChange: (drivers: Driver[]) => void;
}

export default function DriversRoster({ drivers, onChange }: Props) {
  const update = (id: string, patch: Partial<Driver>) =>
    onChange(drivers.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  const add = () => onChange([...drivers, newDriver(drivers.length)]);
  const remove = (id: string) => onChange(drivers.filter((d) => d.id !== id));

  return (
    <div className="space-y-2">
      <div className="text-xs uppercase tracking-wide text-neutral-400">Drivers</div>
      {drivers.map((d) => (
        <div key={d.id} className="flex items-center gap-2">
          <input
            type="color"
            aria-label="Driver colour"
            value={d.color}
            onChange={(e) => update(d.id, { color: e.target.value })}
            className="h-7 w-8 rounded border border-neutral-700 bg-neutral-800"
          />
          <input
            className="flex-1 rounded bg-neutral-800 border border-neutral-700 px-2 py-1 text-sm text-neutral-100 focus:outline-none focus:border-emerald-500"
            placeholder="Name / initials"
            value={d.name}
            onChange={(e) => update(d.id, { name: e.target.value })}
          />
          <button
            type="button"
            onClick={() => remove(d.id)}
            className="rounded px-2 py-1 text-sm text-neutral-400 hover:text-red-400"
            aria-label="Remove driver"
          >
            ✕
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={add}
        className="rounded bg-neutral-800 px-3 py-1 text-sm text-emerald-400 hover:bg-neutral-700"
      >
        + Add driver
      </button>
    </div>
  );
}
```

- [ ] **Step 6: Verify green**

Run: `npm test` → PASS. `npm run typecheck` → clean. `npm run build` → success.

- [ ] **Step 7: Commit**

```bash
git add app/_lib/drivers.ts app/_lib/drivers.test.ts app/_components/DriversRoster.tsx
git commit -m "feat(ui): driver model and roster editor"
```

---

### Task 5: Schedule table + wire into the page

**Files:** `app/_components/ScheduleTable.tsx`, `app/page.tsx`.

- [ ] **Step 1: Create `app/_components/ScheduleTable.tsx`**

```tsx
"use client";

import type { ScheduleRow } from "@/app/_lib/schedule";
import type { Driver } from "@/app/_lib/drivers";
import { formatHMS } from "@/app/_lib/format";

interface Props {
  rows: ScheduleRow[];
  drivers: Driver[];
  driverByRun: Record<number, string>;
  onAssign: (run: number, driverId: string) => void;
}

export default function ScheduleTable({ rows, drivers, driverByRun, onAssign }: Props) {
  if (rows.length === 0) {
    return <div className="text-sm text-neutral-500">No schedule yet — enter a valid plan.</div>;
  }
  const driverColor = (id: string | undefined) =>
    drivers.find((d) => d.id === id)?.color ?? "transparent";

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
            <th className="py-1"># Laps</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const assigned = driverByRun[r.run];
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
                    style={{ backgroundColor: driverColor(assigned) }}
                    className="rounded border border-neutral-700 px-2 py-1 text-neutral-950 font-medium"
                  >
                    <option value="">—</option>
                    {drivers.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name || "(unnamed)"}
                      </option>
                    ))}
                  </select>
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

- [ ] **Step 2: Rewrite `app/page.tsx`** (replace the whole file)

```tsx
"use client";

import { useMemo, useState } from "react";
import { defaultFormState, buildPlanInput, convertFormFuelUnits, type FormState, type Units } from "@/app/_lib/form";
import { segButtonClass } from "@/app/_lib/format";
import { planStints } from "@/src/calc/engine";
import { buildSchedule } from "@/app/_lib/schedule";
import type { Driver } from "@/app/_lib/drivers";
import PlannerForm from "@/app/_components/PlannerForm";
import ResultsPanel from "@/app/_components/ResultsPanel";
import DriversRoster from "@/app/_components/DriversRoster";
import ScheduleTable from "@/app/_components/ScheduleTable";

function timeToSecondsOfDay(hhmm: string): number {
  const [h, m] = hhmm.split(":");
  return (Number(h) || 0) * 3600 + (Number(m) || 0) * 60;
}

function timeZones(): string[] {
  const intl = Intl as unknown as { supportedValuesOf?: (k: string) => string[] };
  if (typeof intl.supportedValuesOf === "function") {
    try {
      return intl.supportedValuesOf("timeZone");
    } catch {
      // fall through to the curated list
    }
  }
  return ["UTC", "America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles", "Europe/London", "Europe/Paris", "Australia/Sydney"];
}

export default function Home() {
  const [form, setForm] = useState<FormState>(defaultFormState);
  const [units, setUnits] = useState<Units>("liters");
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [driverByRun, setDriverByRun] = useState<Record<number, string>>({});
  const [startTime, setStartTime] = useState("14:00");
  const [timezone, setTimezone] = useState(() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    } catch {
      return "UTC";
    }
  });

  const input = useMemo(() => buildPlanInput(form, units), [form, units]);
  const plan = useMemo(() => planStints(input), [input]);

  const totalRaceTimeS =
    input.race.kind === "timed" ? input.race.durationS : plan.estimatedTotalTimeS;

  const schedule = useMemo(
    () =>
      buildSchedule(plan.stints, {
        raceStartSecondsOfDay: timeToSecondsOfDay(startTime),
        totalRaceTimeS,
      }),
    [plan.stints, startTime, totalRaceTimeS],
  );

  const zones = useMemo(timeZones, []);

  const onChange = (patch: Partial<FormState>) => setForm((prev) => ({ ...prev, ...patch }));
  const onUnitsChange = (next: Units) => {
    setForm((prev) => convertFormFuelUnits(prev, units, next));
    setUnits(next);
  };
  const onAssign = (run: number, driverId: string) =>
    setDriverByRun((prev) => ({ ...prev, [run]: driverId }));

  const fieldClass =
    "rounded bg-neutral-800 border border-neutral-700 px-2 py-1 text-sm text-neutral-100 focus:outline-none focus:border-emerald-500";

  return (
    <main className="mx-auto max-w-5xl p-4 sm:p-8">
      <header className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-bold tracking-tight text-emerald-400">STINT PLANNER</h1>
        <div className="inline-flex overflow-hidden rounded border border-neutral-700">
          {(["liters", "gallons"] as const).map((u) => (
            <button key={u} type="button" onClick={() => onUnitsChange(u)} className={segButtonClass(units === u)}>
              {u === "liters" ? "L" : "gal"}
            </button>
          ))}
        </div>
      </header>

      <div className="grid gap-6 md:grid-cols-2">
        <section className="rounded-lg border border-neutral-800 bg-neutral-900/40 p-4">
          <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-neutral-400">Inputs</h2>
          <PlannerForm form={form} units={units} onChange={onChange} />
        </section>
        <section className="rounded-lg border border-neutral-800 bg-neutral-900/40 p-4">
          <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-neutral-400">Results</h2>
          <ResultsPanel plan={plan} units={units} />
        </section>
      </div>

      <section className="mt-6 rounded-lg border border-neutral-800 bg-neutral-900/40 p-4">
        <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-neutral-400">Schedule</h2>
        <div className="mb-4 flex flex-wrap items-end gap-4">
          <div>
            <label htmlFor="startTime" className="block text-xs uppercase tracking-wide text-neutral-400 mb-1">
              Race start
            </label>
            <input id="startTime" type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} className={fieldClass} />
          </div>
          <div>
            <label htmlFor="timezone" className="block text-xs uppercase tracking-wide text-neutral-400 mb-1">
              Timezone
            </label>
            <select id="timezone" value={timezone} onChange={(e) => setTimezone(e.target.value)} className={fieldClass}>
              {zones.map((z) => (
                <option key={z} value={z}>
                  {z}
                </option>
              ))}
            </select>
          </div>
          <div className="min-w-[220px] flex-1">
            <DriversRoster drivers={drivers} onChange={setDrivers} />
          </div>
        </div>
        <ScheduleTable rows={schedule} drivers={drivers} driverByRun={driverByRun} onAssign={onAssign} />
      </section>
    </main>
  );
}
```

- [ ] **Step 3: Verify green**

Run: `npm test` → PASS. `npm run typecheck` → clean. `npm run build` → success.

- [ ] **Step 4: Manual smoke check**

Run: `npm run dev`, open `http://localhost:3000`. Confirm: a **Schedule** section shows below the results with Run #, Pit Time, Start, End, Time Remaining, Driver, # Laps; the refuel input now reads **"Full refuel time (s)"**; **Race start** (time) and **Timezone** inputs work; **+ Add driver** adds a coloured row and the per-run **Driver** dropdown colours the cell and lets you assign; changing the race start shifts the Start/End clock times. Stop the server (Ctrl+C); if it errors on `.next`, `rm -rf .next` and retry.

- [ ] **Step 5: Commit**

```bash
git add app/_components/ScheduleTable.tsx app/page.tsx
git commit -m "feat(ui): wall-clock schedule table with drivers, start time, timezone"
```

---

## Self-Review (completed by plan author)

- **Spec coverage:** refuel-by-time (Task 1); `formatHMS` (Task 2); pure `buildSchedule` (Task 3); driver model + roster (Task 4); schedule table + start time + timezone + wiring (Task 5). Tyre-set columns and cross-timezone conversion intentionally deferred.
- **Placeholders:** none — all steps carry complete code.
- **Type consistency:** `fullRefuelTime` (FormState), `ScheduleRow`/`ScheduleOptions`/`buildSchedule`, `Driver`/`newDriver`/`DRIVER_COLORS`, `driverByRun` keyed by 1-based run, `onAssign(run, driverId)` — all consistent across Tasks 3–5.
- **Engine untouched:** no `src/calc/*` edits; refuel change derives `refuelRateLps` in `buildPlanInput`.
- **Assumptions:** timezone is display-only; drivers/assignments in-memory.
