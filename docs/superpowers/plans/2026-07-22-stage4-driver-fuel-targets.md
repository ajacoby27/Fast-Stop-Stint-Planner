# Stage 4 — Driver Fuel Targets + Tyre SOR/EOR (unified planner) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a single sequential "team planner" so each stint is sized by the assigned driver's fuel/lap (fuel-saver → longer stints), add per-driver fuel targets, and add tyre SOR/EOR (oldest-tyre) columns to the schedule.

**Architecture:** New pure `buildTeamPlan()` (`app/_lib/plan.ts`) becomes the single source of truth for both the calculator and the schedule. `app/_lib/schedule.ts` (`buildSchedule`) is removed. The engine (`src/calc/*`) stays as a tested library but is no longer imported by the app.

**Tech Stack:** TypeScript, Vitest, Next.js 15 + React 19 + Tailwind v4.

**Spec:** `docs/superpowers/specs/2026-07-22-stage4-driver-fuel-targets-design.md`.

---

## Context for the implementer

- Read each existing file before editing. Do NOT edit `src/calc/*`.
- After every task: `npm test`, `npm run typecheck`, `npm run build` all green.
- Windows+OneDrive: `EINVAL … .next` on build/dev → `rm -rf .next` and retry.
- `buildTeamPlan` with no fuel overrides must reproduce the current uniform result
  (default inputs → 89 laps, 3 stops, run laps [29,29,29,2]) — this is the regression guard.

---

### Task 1: `buildTeamPlan` sequential planner (pure)

**Files:** `app/_lib/plan.ts` (new), `app/_lib/plan.test.ts` (new).

- [ ] **Step 1: Write the failing test — create `app/_lib/plan.test.ts`**

```ts
import { describe, it, expect } from "vitest";
import { buildTeamPlan, type TeamPlanInput } from "./plan";
import { NO_TYRES } from "./tyres";

const base: TeamPlanInput = {
  race: { kind: "timed", durationS: 9600 }, // 2h40
  lapTimeS: 105,
  baselineFuelPerLapL: 3,
  tankCapacityL: 90,
  fuelMarginLaps: 1,
  refuelRateLps: 2.5,
  pitLaneTransitS: 25,
  tyreSetChangeS: 40,
  raceStartSecondsOfDay: 14 * 3600, // 50400
  fuelOverrideByRun: {},
  tyresByRun: {},
};

describe("buildTeamPlan (baseline reproduces the uniform plan)", () => {
  const plan = buildTeamPlan(base);
  it("matches the known 89-lap / 3-stop result", () => {
    expect(plan.runs.map((r) => r.laps)).toEqual([29, 29, 29, 2]);
    expect(plan.totalLaps).toBe(89);
    expect(plan.pitStops).toBe(3);
    expect(plan.feasible).toBe(true);
  });
  it("totals fuel as laps*fuel + margin reserve", () => {
    expect(plan.totalFuelL).toBeCloseTo(270, 6); // 89*3 + 1*3
  });
  it("climbs tyre SOR/EOR when no tyres change", () => {
    expect(plan.runs.map((r) => [r.tyreSOR, r.tyreEOR])).toEqual([
      [0, 29],
      [29, 58],
      [58, 87],
      [87, 89],
    ]);
  });
});

describe("buildTeamPlan (driver fuel target)", () => {
  it("gives a fuel-saver a longer opening stint", () => {
    const plan = buildTeamPlan({ ...base, fuelOverrideByRun: { 1: 2.5 } });
    // run 1 at 2.5 L/lap: floor(90/2.5) - 1 = 35 usable
    expect(plan.runs[0]!.laps).toBe(35);
    expect(plan.runs[0]!.fuelPerLapL).toBe(2.5);
  });
});

describe("buildTeamPlan (fixed-lap)", () => {
  it("splits laps by the fuel-limited stint", () => {
    const plan = buildTeamPlan({ ...base, race: { kind: "fixed-lap", laps: 50 } });
    expect(plan.runs.map((r) => r.laps)).toEqual([29, 21]);
    expect(plan.pitStops).toBe(1);
    expect(plan.totalLaps).toBe(50);
  });
});

describe("buildTeamPlan (tyre changes reset the oldest-tyre age)", () => {
  it("resets to 0 when all four change; keeps the oldest side otherwise", () => {
    const full = buildTeamPlan({ ...base, tyresByRun: { 2: { LF: true, RF: true, LR: true, RR: true } } });
    expect(full.runs[1]!.tyreSOR).toBe(0);
    const leftOnly = buildTeamPlan({ ...base, tyresByRun: { 2: { LF: true, RF: false, LR: true, RR: false } } });
    expect(leftOnly.runs[1]!.tyreSOR).toBe(29); // right side still 29 laps old
  });
});

describe("buildTeamPlan guards", () => {
  it("is infeasible for a non-positive lap time", () => {
    const plan = buildTeamPlan({ ...base, lapTimeS: 0 });
    expect(plan.feasible).toBe(false);
    expect(plan.runs).toHaveLength(0);
    expect(plan.warnings.length).toBeGreaterThan(0);
  });
});

// keep NO_TYRES referenced so the import is used by the type surface
void NO_TYRES;
```

- [ ] **Step 2: Run to verify it fails**

Run: `npm test`
Expected: FAIL — `./plan` not found.

- [ ] **Step 3: Implement — create `app/_lib/plan.ts`**

```ts
import { tyreTimeS, NO_TYRES, type TyreCorners } from "./tyres";

export interface TeamPlanInput {
  race: { kind: "timed"; durationS: number } | { kind: "fixed-lap"; laps: number };
  lapTimeS: number;
  baselineFuelPerLapL: number;
  tankCapacityL: number;
  fuelMarginLaps: number;
  refuelRateLps: number;
  pitLaneTransitS: number;
  tyreSetChangeS: number;
  raceStartSecondsOfDay: number;
  /** Per-run fuel/lap override (liters), for runs whose driver has a target. */
  fuelOverrideByRun: Record<number, number>;
  tyresByRun: Record<number, TyreCorners>;
}

export interface RunPlan {
  run: number;
  laps: number;
  startLap: number;
  endLap: number;
  fuelPerLapL: number;
  fuelAddedL: number;
  refuelTimeS: number;
  tyreTimeS: number;
  pitTimeS: number;
  stintTimeS: number;
  startS: number;
  endS: number;
  timeRemainingS: number;
  tyreSOR: number;
  tyreEOR: number;
}

export interface TeamPlan {
  runs: RunPlan[];
  totalLaps: number;
  pitStops: number;
  totalFuelL: number;
  totalPitTimeS: number;
  estDurationS: number;
  feasible: boolean;
  warnings: string[];
}

const CORNERS = ["LF", "RF", "LR", "RR"] as const;

function emptyPlan(warnings: string[]): TeamPlan {
  return {
    runs: [],
    totalLaps: 0,
    pitStops: 0,
    totalFuelL: 0,
    totalPitTimeS: 0,
    estDurationS: 0,
    feasible: false,
    warnings,
  };
}

export function buildTeamPlan(input: TeamPlanInput): TeamPlan {
  const pos = (x: number) => Number.isFinite(x) && x > 0;
  const nonNeg = (x: number) => Number.isFinite(x) && x >= 0;

  if (
    !pos(input.lapTimeS) ||
    !pos(input.tankCapacityL) ||
    !pos(input.refuelRateLps) ||
    !pos(input.baselineFuelPerLapL) ||
    !nonNeg(input.pitLaneTransitS) ||
    !nonNeg(input.tyreSetChangeS) ||
    !nonNeg(input.fuelMarginLaps)
  ) {
    return emptyPlan(["Enter valid positive race and car values."]);
  }
  const timed = input.race.kind === "timed";
  if (timed ? !pos(input.race.durationS) : !pos(input.race.laps)) {
    return emptyPlan(["Enter a valid race length."]);
  }

  const rate = input.refuelRateLps;
  const start = input.raceStartSecondsOfDay;
  const durationS = timed ? input.race.durationS : Infinity;
  let lapsLeft = timed ? Infinity : input.race.laps;

  const runs: RunPlan[] = [];
  let clock = 0;
  let lapCursor = 1;
  let totalFuelL = 0;
  const age: Record<(typeof CORNERS)[number], number> = { LF: 0, RF: 0, LR: 0, RR: 0 };

  for (let run = 1; run <= 500; run++) {
    const override = input.fuelOverrideByRun[run];
    const fpl = pos(override ?? NaN) ? override! : input.baselineFuelPerLapL;
    const usableMax = Math.max(1, Math.floor(input.tankCapacityL / fpl) - input.fuelMarginLaps);
    const isStop = run > 1;
    const corners = isStop ? input.tyresByRun[run] ?? NO_TYRES : NO_TYRES;
    const tTime = isStop ? tyreTimeS(corners, input.tyreSetChangeS) : 0;

    let laps: number;
    if (timed) {
      const refuelEst = isStop ? (usableMax * fpl) / rate : 0;
      const pitEst = isStop ? input.pitLaneTransitS + Math.max(refuelEst, tTime) : 0;
      const remaining = durationS - clock - pitEst;
      if (remaining <= 0) break;
      const lapsFit = Math.floor(remaining / input.lapTimeS);
      if (lapsFit < 1) break;
      laps = Math.min(usableMax, lapsFit);
    } else {
      if (lapsLeft < 1) break;
      laps = Math.min(usableMax, lapsLeft);
    }

    const refuelTimeS = isStop ? (laps * fpl) / rate : 0;
    const pitTimeS = isStop ? input.pitLaneTransitS + Math.max(refuelTimeS, tTime) : 0;

    if (isStop) {
      for (const c of CORNERS) if (corners[c]) age[c] = 0;
    }
    const tyreSOR = Math.max(age.LF, age.RF, age.LR, age.RR);
    for (const c of CORNERS) age[c] += laps;
    const tyreEOR = Math.max(age.LF, age.RF, age.LR, age.RR);

    clock += pitTimeS;
    const startS = start + clock;
    clock += laps * input.lapTimeS;
    const endS = start + clock;

    totalFuelL += laps * fpl;
    runs.push({
      run,
      laps,
      startLap: lapCursor,
      endLap: lapCursor + laps - 1,
      fuelPerLapL: fpl,
      fuelAddedL: isStop ? laps * fpl : 0,
      refuelTimeS,
      tyreTimeS: tTime,
      pitTimeS,
      stintTimeS: laps * input.lapTimeS,
      startS,
      endS,
      timeRemainingS: 0, // filled below
      tyreSOR,
      tyreEOR,
    });

    lapCursor += laps;
    if (!timed) lapsLeft -= laps;

    if (timed && laps < usableMax) break; // time-limited final stint
    if (!timed && lapsLeft < 1) break;
  }

  if (runs.length === 0) return emptyPlan(["Race is too short to complete a stint."]);

  const estDurationS = runs[runs.length - 1]!.endS - start;
  const totalRaceTimeS = timed ? durationS : estDurationS;
  for (const r of runs) {
    r.timeRemainingS = Math.max(0, totalRaceTimeS - (r.startS - start));
  }

  const reserveL = input.fuelMarginLaps * input.baselineFuelPerLapL;
  return {
    runs,
    totalLaps: runs.reduce((s, r) => s + r.laps, 0),
    pitStops: runs.length - 1,
    totalFuelL: totalFuelL + reserveL,
    totalPitTimeS: runs.reduce((s, r) => s + r.pitTimeS, 0),
    estDurationS,
    feasible: true,
    warnings: [],
  };
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `npm test`
Expected: **PASS** (all new plan tests + existing suite).

- [ ] **Step 5: Commit**

```bash
git add app/_lib/plan.ts app/_lib/plan.test.ts
git commit -m "feat(plan): sequential team planner with per-run fuel and tyre age"
```

---

### Task 2: Driver fuel target + unit conversion

**Files:** `app/_lib/drivers.ts`, `app/_lib/drivers.test.ts`, `app/_components/DriversRoster.tsx`.

- [ ] **Step 1: Add failing tests** (append to `app/_lib/drivers.test.ts`; extend the `./drivers` import with `convertDriverFuelUnits`)

```ts
import { convertDriverFuelUnits } from "./drivers";

describe("driver fuel target", () => {
  it("newDriver starts with an empty fuel target", () => {
    expect(newDriver(0).fuelTarget).toBe("");
  });
  it("converts fuel targets L→gal and leaves blanks alone", () => {
    const drivers = [
      { id: "a", name: "A", color: "#fff", fuelTarget: "3" },
      { id: "b", name: "B", color: "#000", fuelTarget: "" },
    ];
    const out = convertDriverFuelUnits(drivers, "liters", "gallons");
    expect(out[0]!.fuelTarget).toBe("0.79"); // 3 L → gal
    expect(out[1]!.fuelTarget).toBe("");
  });
  it("returns the same array when from === to", () => {
    const drivers = [{ id: "a", name: "A", color: "#fff", fuelTarget: "3" }];
    expect(convertDriverFuelUnits(drivers, "liters", "liters")).toBe(drivers);
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npm test`
Expected: FAIL — `fuelTarget` missing / `convertDriverFuelUnits` not exported.

- [ ] **Step 3: Replace `app/_lib/drivers.ts`**

```ts
import { litersToGallons, gallonsToLiters } from "@/src/calc/units";
import type { Units } from "./form";

export interface Driver {
  id: string;
  name: string;
  color: string;
  /** Fuel/lap target in the current display units; "" = use the baseline. */
  fuelTarget: string;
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
    fuelTarget: "",
  };
}

/**
 * Pick near-black or near-white text for legibility on a given hex background,
 * using perceived (sRGB-weighted) luminance. Falls back to dark text.
 */
export function readableTextColor(hex: string): string {
  const match = /^#?([0-9a-fA-F]{6})$/.exec(hex.trim());
  if (!match) return "#0a0a0a";
  const int = parseInt(match[1]!, 16);
  const r = (int >> 16) & 255;
  const g = (int >> 8) & 255;
  const b = int & 255;
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.55 ? "#0a0a0a" : "#f5f5f5";
}

function formatConverted(n: number): string {
  const s = n.toFixed(2);
  return s.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
}

/** Convert each driver's fuelTarget between unit systems (blanks untouched). */
export function convertDriverFuelUnits(drivers: Driver[], from: Units, to: Units): Driver[] {
  if (from === to) return drivers;
  const convert = from === "liters" ? litersToGallons : gallonsToLiters;
  return drivers.map((d) => {
    const n = Number(d.fuelTarget);
    if (d.fuelTarget.trim() === "" || !Number.isFinite(n)) return d;
    return { ...d, fuelTarget: formatConverted(convert(n)) };
  });
}
```

- [ ] **Step 4: Add the fuel-target input to `app/_components/DriversRoster.tsx`** — insert this block between the name `<input>` and the remove `<button>`:

```tsx
          <input
            className="w-20 rounded bg-neutral-800 border border-neutral-700 px-2 py-1 text-sm text-neutral-100 focus:outline-none focus:border-emerald-500"
            placeholder="F/lap"
            inputMode="decimal"
            aria-label="Driver fuel per lap target"
            value={d.fuelTarget}
            onChange={(e) => update(d.id, { fuelTarget: e.target.value })}
          />
```

- [ ] **Step 5: Verify green**

Run: `npm test` → PASS. `npm run typecheck` → clean. `npm run build` → success.

- [ ] **Step 6: Commit**

```bash
git add app/_lib/drivers.ts app/_lib/drivers.test.ts app/_components/DriversRoster.tsx
git commit -m "feat(ui): per-driver fuel/lap target with unit conversion"
```

---

### Task 3: Point the presentational components at `TeamPlan`

**Files:** `app/_components/StintTimeline.tsx`, `app/_components/ResultsPanel.tsx`, `app/_components/ScheduleTable.tsx`.

- [ ] **Step 1: Replace `app/_components/StintTimeline.tsx`**

```tsx
import type { RunPlan } from "@/app/_lib/plan";

interface Props {
  runs: RunPlan[];
  totalLaps: number;
}

/** Horizontal bar: each run sized by its share of total laps. */
export default function StintTimeline({ runs, totalLaps }: Props) {
  if (runs.length === 0 || totalLaps <= 0) return null;
  return (
    <div className="flex h-8 w-full gap-0.5 overflow-hidden rounded">
      {runs.map((r) => (
        <div
          key={r.run}
          title={`Run ${r.run}: laps ${r.startLap}–${r.endLap}`}
          className="flex items-center justify-center bg-emerald-600 text-[11px] text-white"
          style={{ flexGrow: r.laps, flexBasis: 0 }}
        >
          {r.laps}
        </div>
      ))}
    </div>
  );
}
```

- [ ] **Step 2: Replace `app/_components/ResultsPanel.tsx`**

```tsx
import type { TeamPlan } from "@/app/_lib/plan";
import type { Units } from "@/app/_lib/form";
import { formatFuel, formatMinSec, fuelUnitLabel } from "@/app/_lib/format";
import StintTimeline from "./StintTimeline";

interface Props {
  plan: TeamPlan;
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

      <StintTimeline runs={plan.runs} totalLaps={plan.totalLaps} />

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
            {plan.runs.map((r) => (
              <tr key={r.run} className="border-b border-neutral-900">
                <td className="py-1 pr-2">{r.run}</td>
                <td className="py-1 pr-2">
                  {r.startLap}–{r.endLap}
                </td>
                <td className="py-1 pr-2">{formatMinSec(r.stintTimeS)}</td>
                <td className="py-1">{r.run === 1 ? "—" : formatFuel(r.fuelAddedL, units)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
```

- [ ] **Step 3: Replace `app/_components/ScheduleTable.tsx`** (uses `RunPlan[]`, adds SOR/EOR)

```tsx
"use client";

import type { RunPlan } from "@/app/_lib/plan";
import type { Driver } from "@/app/_lib/drivers";
import { readableTextColor } from "@/app/_lib/drivers";
import type { TyreCorners } from "@/app/_lib/tyres";
import { NO_TYRES } from "@/app/_lib/tyres";
import { formatHMS } from "@/app/_lib/format";

interface Props {
  runs: RunPlan[];
  drivers: Driver[];
  driverByRun: Record<number, string>;
  tyresByRun: Record<number, TyreCorners>;
  onAssign: (run: number, driverId: string) => void;
  onToggleTyre: (run: number, corner: keyof TyreCorners) => void;
}

const CORNERS: (keyof TyreCorners)[] = ["LF", "RF", "LR", "RR"];

export default function ScheduleTable({
  runs,
  drivers,
  driverByRun,
  tyresByRun,
  onAssign,
  onToggleTyre,
}: Props) {
  if (runs.length === 0) {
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
            <th className="py-1 pr-3">SOR</th>
            <th className="py-1 pr-3">EOR</th>
            <th className="py-1"># Laps</th>
          </tr>
        </thead>
        <tbody>
          {runs.map((r) => {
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
                <td className="py-1 pr-3">{r.tyreSOR}</td>
                <td className="py-1 pr-3">{r.tyreEOR}</td>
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

- [ ] **Step 4: Typecheck note** — the app will not fully typecheck until Task 4 rewires `page.tsx` (which still imports the old `plan`/`buildSchedule`). Do NOT run the green-gate here; proceed straight to Task 4 and verify at its end. (Commit this task's files together with Task 4.)

---

### Task 4: Rewire the page to `buildTeamPlan`; remove `buildSchedule`

**Files:** `app/page.tsx`, delete `app/_lib/schedule.ts` and `app/_lib/schedule.test.ts`.

- [ ] **Step 1: Delete the old schedule module**

```bash
git rm app/_lib/schedule.ts app/_lib/schedule.test.ts
```

- [ ] **Step 2: Replace `app/page.tsx`**

```tsx
"use client";

import { useMemo, useState } from "react";
import { defaultFormState, buildPlanInput, convertFormFuelUnits, type FormState, type Units } from "@/app/_lib/form";
import { segButtonClass, formatHMS, formatBigDuration } from "@/app/_lib/format";
import { gallonsToLiters } from "@/src/calc/units";
import { buildTeamPlan } from "@/app/_lib/plan";
import { convertDriverFuelUnits, type Driver } from "@/app/_lib/drivers";
import type { TyreCorners } from "@/app/_lib/tyres";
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
  const [tyresByRun, setTyresByRun] = useState<Record<number, TyreCorners>>({});
  const [startTime, setStartTime] = useState("14:00");
  const [timezone, setTimezone] = useState(() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    } catch {
      return "UTC";
    }
  });

  const input = useMemo(() => buildPlanInput(form, units), [form, units]);

  const fuelOverrideByRun = useMemo(() => {
    const map: Record<number, number> = {};
    for (const [runStr, driverId] of Object.entries(driverByRun)) {
      const d = drivers.find((x) => x.id === driverId);
      if (!d) continue;
      const n = Number(d.fuelTarget);
      if (d.fuelTarget.trim() === "" || !(Number.isFinite(n) && n > 0)) continue;
      map[Number(runStr)] = units === "gallons" ? gallonsToLiters(n) : n;
    }
    return map;
  }, [driverByRun, drivers, units]);

  const plan = useMemo(
    () =>
      buildTeamPlan({
        race: input.race,
        lapTimeS: input.lapTimeS,
        baselineFuelPerLapL: input.fuelPerLapL,
        tankCapacityL: input.tankCapacityL,
        fuelMarginLaps: input.fuelMarginLaps,
        refuelRateLps: input.refuelRateLps,
        pitLaneTransitS: input.pitLaneTransitS,
        tyreSetChangeS: Number(form.tyreSetChange),
        raceStartSecondsOfDay: timeToSecondsOfDay(startTime),
        fuelOverrideByRun,
        tyresByRun,
      }),
    [input, form.tyreSetChange, startTime, fuelOverrideByRun, tyresByRun],
  );

  const zones = useMemo(timeZones, []);

  const onChange = (patch: Partial<FormState>) => setForm((prev) => ({ ...prev, ...patch }));
  const onUnitsChange = (next: Units) => {
    setForm((prev) => convertFormFuelUnits(prev, units, next));
    setDrivers((prev) => convertDriverFuelUnits(prev, units, next));
    setUnits(next);
  };
  const onAssign = (run: number, driverId: string) =>
    setDriverByRun((prev) => ({ ...prev, [run]: driverId }));
  const onToggleTyre = (run: number, corner: keyof TyreCorners) =>
    setTyresByRun((prev) => {
      const current = prev[run] ?? { LF: false, RF: false, LR: false, RR: false };
      return { ...prev, [run]: { ...current, [corner]: !current[corner] } };
    });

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
          <div className="min-w-[260px] flex-1">
            <DriversRoster drivers={drivers} onChange={setDrivers} />
          </div>
        </div>
        <ScheduleTable
          runs={plan.runs}
          drivers={drivers}
          driverByRun={driverByRun}
          tyresByRun={tyresByRun}
          onAssign={onAssign}
          onToggleTyre={onToggleTyre}
        />
        {plan.runs.length > 0 && (
          <div className="mt-3 text-sm text-neutral-400">
            Total pit time <span className="text-neutral-200">{formatHMS(plan.totalPitTimeS)}</span>
            {" · "}Est. duration <span className="text-neutral-200">{formatBigDuration(plan.estDurationS)}</span>
          </div>
        )}
      </section>
    </main>
  );
}
```

- [ ] **Step 3: Verify green**

Run: `npm test` → PASS (schedule.test.ts is gone; plan.test.ts covers the planner).
Run: `npm run typecheck` → clean.
Run: `npm run build` → success (`rm -rf .next` and retry if the OneDrive EINVAL appears).

- [ ] **Step 4: Manual smoke check**

Run: `npm run dev`, open `http://localhost:3000`. Confirm: with no drivers, the plan still reads 89 laps / 3 stops; adding a driver with a low **F/lap** and assigning them to Run 1 lengthens that stint and can drop a stop; the schedule shows **SOR/EOR** climbing, resetting when you tick tyre corners; toggling L/gal converts the driver F/lap values too. Stop the server (Ctrl+C); `rm -rf .next` if it errors.

- [ ] **Step 5: Commit** (includes the Task 3 component files)

```bash
git add app/_components/StintTimeline.tsx app/_components/ResultsPanel.tsx app/_components/ScheduleTable.tsx app/page.tsx
git commit -m "feat(ui): drive calculator + schedule from the team planner; tyre SOR/EOR"
```

---

## Self-Review (completed by plan author)

- **Spec coverage:** sequential `buildTeamPlan` (Task 1); per-driver fuel target + unit conversion (Task 2); SOR/EOR (Task 1 data, Task 3 columns); unified calculator+schedule via `TeamPlan` (Tasks 3–4); `buildSchedule` removed (Task 4).
- **Placeholders:** none. Task 3 intentionally defers its green-gate to Task 4 (the page rewire completes the type surface) and its files are committed with Task 4 — this is a deliberate, disclosed exception, not a missing step.
- **Type consistency:** `TeamPlanInput`/`RunPlan`/`TeamPlan`/`buildTeamPlan`; `Driver.fuelTarget`/`convertDriverFuelUnits`; `fuelOverrideByRun` (liters, keyed by 1-based run); ScheduleTable/ResultsPanel/StintTimeline all consume `RunPlan`/`TeamPlan`.
- **Baseline regression guard:** Task 1 pins default inputs → [29,29,29,2] / 89 laps / 3 stops, matching prior stages.
- **Engine untouched:** app no longer imports `planStints`; `src/calc/*` unchanged.
