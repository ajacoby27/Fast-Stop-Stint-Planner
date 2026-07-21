# Stint Planner — Planner UI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A working, dark-themed web UI where a user enters endurance-race inputs and sees a live stint/fuel plan, powered by the existing `src/calc` engine — no backend.

**Architecture:** Next.js (App Router) single-page planner. A client page holds form state; pure helpers convert form strings → engine `PlanInput` (unit-aware) and format engine outputs for display; presentational components render the form, summary, stint table, and a timeline bar. The calc engine is imported unchanged.

**Tech Stack:** Next.js 15, React 19, TypeScript, Tailwind CSS v4, Vitest (existing). Imports `@/src/calc/engine` and `@/src/calc/types`.

**This is Plan 2 of Phase 1.** Auth + saved plans (Supabase) are a later plan; nothing here needs a database. Build order chosen: UI first, run locally with no login.

---

## Design decisions (locked during brainstorming)

- **Styling:** Tailwind CSS v4. **Theme:** dark "sim racing" (near-black background, light text, a single accent color — use `emerald` for accent/timeline).
- **Layout:** two columns (inputs left, results right) on desktop; stacked on mobile. Header with app title + units toggle (Liters / Gallons).
- **Live recompute:** the plan recomputes on every input change via `useMemo`. Invalid/empty inputs produce an infeasible plan whose warnings render inline (the engine already guards non-finite/non-positive inputs).
- **Units:** internal engine values are liters; the units toggle only affects display and the fuel-related inputs (fuel/lap, tank, refuel rate). All conversion happens in the form/format helpers.

## File Structure

- Config/scaffold: `next.config.ts`, `postcss.config.mjs`, updated `tsconfig.json`, `.gitignore`, `package.json`, `vitest.config.ts`.
- `app/layout.tsx` — root layout + metadata + global styles import.
- `app/globals.css` — Tailwind import + base dark background.
- `app/page.tsx` — client planner page (state + orchestration).
- `app/_lib/form.ts` (+ `form.test.ts`) — `FormState`, defaults, `buildPlanInput(form, units)`.
- `app/_lib/format.ts` (+ `format.test.ts`) — display formatters (fuel, durations, unit labels).
- `app/_components/PlannerForm.tsx` — controlled inputs.
- `app/_components/ResultsPanel.tsx` — summary chips + stint table + warnings.
- `app/_components/StintTimeline.tsx` — proportional stint/pit bar.

`_`-prefixed folders are ignored by Next's router, so they never become routes.

---

### Task 1: Next.js + Tailwind scaffold (dark theme)

**Files:**
- Modify: `package.json`, `tsconfig.json`, `.gitignore`
- Create: `next.config.ts`, `postcss.config.mjs`, `app/globals.css`, `app/layout.tsx`, `app/page.tsx`

- [ ] **Step 1: Install Next.js, React, Tailwind v4**

Run:
```bash
npm install next@^15 react@^19 react-dom@^19
npm install -D @types/react@^19 @types/react-dom@^19 @types/node@^20 tailwindcss@^4 @tailwindcss/postcss@^4
```
Expected: installs succeed. (If a listed version no longer resolves, install the current major of the same package and continue — the config below is version-stable for Next 15 / Tailwind 4.)

- [ ] **Step 2: Add scripts to `package.json`** — merge these into the existing `"scripts"` block (keep `test`, `test:watch`, `typecheck`):

```json
    "dev": "next dev",
    "build": "next build",
    "start": "next start"
```

- [ ] **Step 3: Replace `tsconfig.json`** (satisfies both Next and Vitest/engine)

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["dom", "dom.iterable", "esnext"],
    "allowJs": true,
    "skipLibCheck": true,
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "noEmit": true,
    "esModuleInterop": true,
    "module": "esnext",
    "moduleResolution": "bundler",
    "resolveJsonModule": true,
    "isolatedModules": true,
    "jsx": "preserve",
    "incremental": true,
    "types": ["vitest/globals"],
    "plugins": [{ "name": "next" }],
    "paths": { "@/*": ["./*"] }
  },
  "include": ["next-env.d.ts", "**/*.ts", "**/*.tsx", ".next/types/**/*.ts"],
  "exclude": ["node_modules"]
}
```

- [ ] **Step 4: Create `next.config.ts`**

```ts
import type { NextConfig } from "next";

const nextConfig: NextConfig = {};

export default nextConfig;
```

- [ ] **Step 5: Create `postcss.config.mjs`**

```js
const config = {
  plugins: {
    "@tailwindcss/postcss": {},
  },
};

export default config;
```

- [ ] **Step 6: Create `app/globals.css`**

```css
@import "tailwindcss";

html,
body {
  height: 100%;
}

body {
  background-color: #0a0a0a;
  color: #e5e5e5;
}
```

- [ ] **Step 7: Create `app/layout.tsx`**

```tsx
import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Stint Planner",
  description: "iRacing endurance stint & fuel planner",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
```

- [ ] **Step 8: Create placeholder `app/page.tsx`**

```tsx
export default function Home() {
  return (
    <main className="p-8">
      <h1 className="text-3xl font-bold text-emerald-400">Stint Planner</h1>
    </main>
  );
}
```

- [ ] **Step 9: Update `.gitignore`** — append:

```
.next/
next-env.d.ts
out/
```

- [ ] **Step 10: Verify build and existing tests still pass**

Run: `npm run build`
Expected: Next builds successfully (compiles the placeholder page). This also generates `next-env.d.ts`.
Run: `npm test`
Expected: the engine's 41 tests still **PASS**.

- [ ] **Step 11: Commit**

```bash
git add -A
git commit -m "chore: scaffold Next.js 15 + Tailwind v4 (dark theme)"
```

---

### Task 2: Form model and `buildPlanInput`

**Files:**
- Create: `app/_lib/form.ts`, `app/_lib/form.test.ts`
- Modify: `vitest.config.ts`

- [ ] **Step 1: Extend Vitest to include `app/`** — replace `vitest.config.ts`

```ts
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    include: ["src/**/*.test.ts", "app/**/*.test.ts"],
  },
});
```

- [ ] **Step 2: Write the failing test — create `app/_lib/form.test.ts`**

```ts
import { describe, it, expect } from "vitest";
import { buildPlanInput, defaultFormState, type FormState } from "./form";

const timedForm: FormState = {
  raceFormat: "timed",
  durationHours: "2",
  durationMinutes: "40",
  laps: "50",
  lapTime: "1:45.000",
  fuelPerLap: "3",
  tankCapacity: "90",
  pitLoss: "25",
  refuelRate: "2.5",
  changeTyres: false,
  tyreChange: "0",
  tyreLife: "",
};

describe("buildPlanInput", () => {
  it("builds a timed PlanInput in liters", () => {
    const input = buildPlanInput(timedForm, "liters");
    expect(input.race).toEqual({ kind: "timed", durationS: 2 * 3600 + 40 * 60 });
    expect(input.lapTimeS).toBeCloseTo(105, 3);
    expect(input.fuelPerLapL).toBeCloseTo(3, 6);
    expect(input.tankCapacityL).toBeCloseTo(90, 6);
    expect(input.refuelRateLps).toBeCloseTo(2.5, 6);
    expect(input.tyreLifeLaps).toBeUndefined();
  });

  it("converts fuel fields from gallons to liters", () => {
    const input = buildPlanInput({ ...timedForm, fuelPerLap: "1", tankCapacity: "20", refuelRate: "1" }, "gallons");
    expect(input.fuelPerLapL).toBeCloseTo(3.785411784, 6);
    expect(input.tankCapacityL).toBeCloseTo(75.70823568, 6);
    expect(input.refuelRateLps).toBeCloseTo(3.785411784, 6);
  });

  it("builds a fixed-lap PlanInput", () => {
    const input = buildPlanInput({ ...timedForm, raceFormat: "fixed-lap", laps: "50" }, "liters");
    expect(input.race).toEqual({ kind: "fixed-lap", laps: 50 });
  });

  it("passes tyre life only when provided", () => {
    const input = buildPlanInput({ ...timedForm, changeTyres: true, tyreChange: "30", tyreLife: "12" }, "liters");
    expect(input.changeTyres).toBe(true);
    expect(input.tyreChangeS).toBe(30);
    expect(input.tyreLifeLaps).toBe(12);
  });

  it("provides usable defaults", () => {
    expect(defaultFormState.raceFormat).toBe("timed");
  });
});
```

- [ ] **Step 3: Run to verify it fails**

Run: `npm test`
Expected: FAIL — `./form` module not found.

- [ ] **Step 4: Implement — create `app/_lib/form.ts`**

```ts
import { gallonsToLiters } from "@/src/calc/units";
import { parseLapTime } from "@/src/calc/units";
import type { PlanInput } from "@/src/calc/types";

export type Units = "liters" | "gallons";

export interface FormState {
  raceFormat: "timed" | "fixed-lap";
  durationHours: string;
  durationMinutes: string;
  laps: string;
  lapTime: string;
  fuelPerLap: string;
  tankCapacity: string;
  pitLoss: string;
  refuelRate: string;
  changeTyres: boolean;
  tyreChange: string;
  tyreLife: string;
}

export const defaultFormState: FormState = {
  raceFormat: "timed",
  durationHours: "2",
  durationMinutes: "40",
  laps: "50",
  lapTime: "1:45.000",
  fuelPerLap: "3.0",
  tankCapacity: "90",
  pitLoss: "25",
  refuelRate: "2.5",
  changeTyres: false,
  tyreChange: "30",
  tyreLife: "",
};

/** Convert a fuel-quantity field from the displayed units into liters. */
function toLiters(value: string, units: Units): number {
  const n = Number(value);
  return units === "gallons" ? gallonsToLiters(n) : n;
}

/**
 * Build an engine PlanInput from raw form strings. Empty/garbage fields become
 * NaN; the engine's own guards turn those into an infeasible plan with warnings,
 * so this function does not validate — it only parses and unit-converts.
 */
export function buildPlanInput(form: FormState, units: Units): PlanInput {
  const race =
    form.raceFormat === "timed"
      ? {
          kind: "timed" as const,
          durationS: Number(form.durationHours) * 3600 + Number(form.durationMinutes) * 60,
        }
      : { kind: "fixed-lap" as const, laps: Number(form.laps) };

  return {
    race,
    lapTimeS: parseLapTime(form.lapTime),
    fuelPerLapL: toLiters(form.fuelPerLap, units),
    tankCapacityL: toLiters(form.tankCapacity, units),
    pitLossS: Number(form.pitLoss),
    refuelRateLps: toLiters(form.refuelRate, units),
    tyreChangeS: Number(form.tyreChange),
    changeTyres: form.changeTyres,
    tyreLifeLaps: form.tyreLife.trim() === "" ? undefined : Number(form.tyreLife),
  };
}
```

- [ ] **Step 5: Run to verify it passes**

Run: `npm test`
Expected: **PASS** (engine tests + 5 new form tests).

- [ ] **Step 6: Commit**

```bash
git add app/_lib/form.ts app/_lib/form.test.ts vitest.config.ts
git commit -m "feat(ui): form model and buildPlanInput (unit-aware)"
```

---

### Task 3: Display formatters

**Files:**
- Create: `app/_lib/format.ts`, `app/_lib/format.test.ts`

- [ ] **Step 1: Write the failing test — create `app/_lib/format.test.ts`**

```ts
import { describe, it, expect } from "vitest";
import { fuelUnitLabel, formatFuel, formatBigDuration, formatMinSec } from "./format";

describe("fuelUnitLabel", () => {
  it("labels liters and gallons", () => {
    expect(fuelUnitLabel("liters")).toBe("L");
    expect(fuelUnitLabel("gallons")).toBe("gal");
  });
});

describe("formatFuel", () => {
  it("shows liters to one decimal", () => {
    expect(formatFuel(88.04, "liters")).toBe("88.0");
  });
  it("converts liters to gallons for display", () => {
    expect(formatFuel(37.854, "gallons")).toBe("10.0");
  });
  it("renders a dash for non-finite fuel", () => {
    expect(formatFuel(NaN, "liters")).toBe("—");
  });
});

describe("formatBigDuration", () => {
  it("formats hours and minutes", () => {
    expect(formatBigDuration(2 * 3600 + 41 * 60)).toBe("2h 41m");
  });
  it("drops hours when under an hour", () => {
    expect(formatBigDuration(19 * 60 + 15)).toBe("19m");
  });
  it("renders a dash for non-finite input", () => {
    expect(formatBigDuration(Infinity)).toBe("—");
  });
});

describe("formatMinSec", () => {
  it("formats mm:ss with padding", () => {
    expect(formatMinSec(52 * 60 + 30)).toBe("52:30");
    expect(formatMinSec(19 * 60 + 5)).toBe("19:05");
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npm test`
Expected: FAIL — `./format` module not found.

- [ ] **Step 3: Implement — create `app/_lib/format.ts`**

```ts
import { litersToGallons } from "@/src/calc/units";
import type { Units } from "./form";

export function fuelUnitLabel(units: Units): string {
  return units === "gallons" ? "gal" : "L";
}

/** Format a liter amount in the chosen display units, to one decimal. */
export function formatFuel(liters: number, units: Units): string {
  if (!Number.isFinite(liters)) return "—";
  const value = units === "gallons" ? litersToGallons(liters) : liters;
  return value.toFixed(1);
}

/** Format a duration as "2h 41m" (or "41m" under an hour). */
export function formatBigDuration(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds)) return "—";
  const totalMinutes = Math.round(totalSeconds / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes - hours * 60;
  return hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;
}

/** Format a duration as "mm:ss" (used for stint times). */
export function formatMinSec(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds)) return "—";
  const whole = Math.round(totalSeconds);
  const minutes = Math.floor(whole / 60);
  const seconds = whole - minutes * 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `npm test`
Expected: **PASS**.

- [ ] **Step 5: Commit**

```bash
git add app/_lib/format.ts app/_lib/format.test.ts
git commit -m "feat(ui): display formatters for fuel and durations"
```

---

### Task 4: PlannerForm component

**Files:**
- Create: `app/_components/PlannerForm.tsx`

- [ ] **Step 1: Create `app/_components/PlannerForm.tsx`** (whole file)

```tsx
"use client";

import type { FormState, Units } from "@/app/_lib/form";
import { fuelUnitLabel } from "@/app/_lib/format";

interface Props {
  form: FormState;
  units: Units;
  onChange: (patch: Partial<FormState>) => void;
}

const fieldClass =
  "w-full rounded bg-neutral-800 border border-neutral-700 px-2 py-1 text-neutral-100 " +
  "focus:outline-none focus:border-emerald-500";
const labelClass = "block text-xs uppercase tracking-wide text-neutral-400 mb-1";

export default function PlannerForm({ form, units, onChange }: Props) {
  const fuel = fuelUnitLabel(units);
  return (
    <div className="space-y-4">
      {/* Race format toggle */}
      <div className="inline-flex rounded overflow-hidden border border-neutral-700">
        {(["timed", "fixed-lap"] as const).map((fmt) => (
          <button
            key={fmt}
            type="button"
            onClick={() => onChange({ raceFormat: fmt })}
            className={
              "px-3 py-1 text-sm " +
              (form.raceFormat === fmt
                ? "bg-emerald-600 text-white"
                : "bg-neutral-800 text-neutral-300")
            }
          >
            {fmt === "timed" ? "Timed" : "Fixed lap"}
          </button>
        ))}
      </div>

      {form.raceFormat === "timed" ? (
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelClass}>Duration (h)</label>
            <input
              className={fieldClass}
              inputMode="numeric"
              value={form.durationHours}
              onChange={(e) => onChange({ durationHours: e.target.value })}
            />
          </div>
          <div>
            <label className={labelClass}>Duration (m)</label>
            <input
              className={fieldClass}
              inputMode="numeric"
              value={form.durationMinutes}
              onChange={(e) => onChange({ durationMinutes: e.target.value })}
            />
          </div>
        </div>
      ) : (
        <div>
          <label className={labelClass}>Race laps</label>
          <input
            className={fieldClass}
            inputMode="numeric"
            value={form.laps}
            onChange={(e) => onChange({ laps: e.target.value })}
          />
        </div>
      )}

      <div>
        <label className={labelClass}>Average lap time (m:ss.mmm)</label>
        <input
          className={fieldClass}
          value={form.lapTime}
          onChange={(e) => onChange({ lapTime: e.target.value })}
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={labelClass}>Fuel / lap ({fuel})</label>
          <input
            className={fieldClass}
            inputMode="decimal"
            value={form.fuelPerLap}
            onChange={(e) => onChange({ fuelPerLap: e.target.value })}
          />
        </div>
        <div>
          <label className={labelClass}>Tank ({fuel})</label>
          <input
            className={fieldClass}
            inputMode="decimal"
            value={form.tankCapacity}
            onChange={(e) => onChange({ tankCapacity: e.target.value })}
          />
        </div>
        <div>
          <label className={labelClass}>Pit-lane loss (s)</label>
          <input
            className={fieldClass}
            inputMode="decimal"
            value={form.pitLoss}
            onChange={(e) => onChange({ pitLoss: e.target.value })}
          />
        </div>
        <div>
          <label className={labelClass}>Refuel rate ({fuel}/s)</label>
          <input
            className={fieldClass}
            inputMode="decimal"
            value={form.refuelRate}
            onChange={(e) => onChange({ refuelRate: e.target.value })}
          />
        </div>
      </div>

      <div className="space-y-3 rounded border border-neutral-800 p-3">
        <label className="flex items-center gap-2 text-sm text-neutral-200">
          <input
            type="checkbox"
            checked={form.changeTyres}
            onChange={(e) => onChange({ changeTyres: e.target.checked })}
            className="accent-emerald-500"
          />
          Change tyres at stops
        </label>
        {form.changeTyres && (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelClass}>Tyre change (s)</label>
              <input
                className={fieldClass}
                inputMode="decimal"
                value={form.tyreChange}
                onChange={(e) => onChange({ tyreChange: e.target.value })}
              />
            </div>
            <div>
              <label className={labelClass}>Tyre life (laps, optional)</label>
              <input
                className={fieldClass}
                inputMode="numeric"
                value={form.tyreLife}
                onChange={(e) => onChange({ tyreLife: e.target.value })}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Typecheck**

Run: `npm run typecheck`
Expected: no errors.

- [ ] **Step 3: Commit**

```bash
git add app/_components/PlannerForm.tsx
git commit -m "feat(ui): PlannerForm controlled inputs"
```

---

### Task 5: StintTimeline component

**Files:**
- Create: `app/_components/StintTimeline.tsx`

- [ ] **Step 1: Create `app/_components/StintTimeline.tsx`** (whole file)

```tsx
import type { Stint } from "@/src/calc/types";

interface Props {
  stints: Stint[];
  totalLaps: number;
}

/** Horizontal bar: each stint sized by its share of total laps, split by pit gaps. */
export default function StintTimeline({ stints, totalLaps }: Props) {
  if (stints.length === 0 || totalLaps <= 0) return null;
  return (
    <div className="flex h-8 w-full gap-0.5 overflow-hidden rounded">
      {stints.map((s) => (
        <div
          key={s.index}
          title={`Stint ${s.index + 1}: laps ${s.startLap}–${s.endLap}`}
          className="flex items-center justify-center bg-emerald-600 text-[11px] text-white"
          style={{ flexGrow: s.laps, flexBasis: 0 }}
        >
          {s.laps}
        </div>
      ))}
    </div>
  );
}
```

- [ ] **Step 2: Typecheck**

Run: `npm run typecheck`
Expected: no errors.

- [ ] **Step 3: Commit**

```bash
git add app/_components/StintTimeline.tsx
git commit -m "feat(ui): StintTimeline bar"
```

---

### Task 6: ResultsPanel component

**Files:**
- Create: `app/_components/ResultsPanel.tsx`

- [ ] **Step 1: Create `app/_components/ResultsPanel.tsx`** (whole file)

```tsx
import type { StintPlan } from "@/src/calc/types";
import type { Units } from "@/app/_lib/form";
import { formatFuel, formatBigDuration, formatMinSec, fuelUnitLabel } from "@/app/_lib/format";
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
        <div className="font-semibold">Can’t plan this yet</div>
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
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Chip label="Total laps" value={String(plan.totalLaps)} />
        <Chip label="Pit stops" value={String(plan.pitStops)} />
        <Chip label={`Total fuel (${fuel})`} value={formatFuel(plan.totalFuelL, units)} />
        <Chip label="Est. finish" value={formatBigDuration(plan.estimatedTotalTimeS)} />
      </div>

      <StintTimeline stints={plan.stints} totalLaps={plan.totalLaps} />

      <div className="text-sm text-neutral-400">
        Final-stint spare fuel: {plan.finalStintFuelMarginLaps} lap
        {plan.finalStintFuelMarginLaps === 1 ? "" : "s"}
      </div>

      <table className="w-full text-sm">
        <thead className="text-left text-neutral-400">
          <tr className="border-b border-neutral-800">
            <th className="py-1 pr-2">#</th>
            <th className="py-1 pr-2">Laps</th>
            <th className="py-1 pr-2">Time</th>
            <th className="py-1 pr-2">Fuel add ({fuel})</th>
            <th className="py-1">Tyres</th>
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
              <td className="py-1 pr-2">
                {s.index === 0 ? "—" : formatFuel(s.fuelAddedL, units)}
              </td>
              <td className="py-1">{s.tyresChanged ? "✓" : "–"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
```

- [ ] **Step 2: Typecheck**

Run: `npm run typecheck`
Expected: no errors.

- [ ] **Step 3: Commit**

```bash
git add app/_components/ResultsPanel.tsx
git commit -m "feat(ui): ResultsPanel summary, table, warnings"
```

---

### Task 7: Wire up the planner page

**Files:**
- Modify: `app/page.tsx`

- [ ] **Step 1: Replace `app/page.tsx`** (whole file)

```tsx
"use client";

import { useMemo, useState } from "react";
import { defaultFormState, buildPlanInput, type FormState, type Units } from "@/app/_lib/form";
import { planStints } from "@/src/calc/engine";
import PlannerForm from "@/app/_components/PlannerForm";
import ResultsPanel from "@/app/_components/ResultsPanel";

export default function Home() {
  const [form, setForm] = useState<FormState>(defaultFormState);
  const [units, setUnits] = useState<Units>("liters");

  const plan = useMemo(() => planStints(buildPlanInput(form, units)), [form, units]);

  const onChange = (patch: Partial<FormState>) =>
    setForm((prev) => ({ ...prev, ...patch }));

  return (
    <main className="mx-auto max-w-5xl p-4 sm:p-8">
      <header className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-bold tracking-tight text-emerald-400">
          STINT PLANNER
        </h1>
        <div className="inline-flex overflow-hidden rounded border border-neutral-700">
          {(["liters", "gallons"] as const).map((u) => (
            <button
              key={u}
              type="button"
              onClick={() => setUnits(u)}
              className={
                "px-3 py-1 text-sm " +
                (units === u ? "bg-emerald-600 text-white" : "bg-neutral-800 text-neutral-300")
              }
            >
              {u === "liters" ? "L" : "gal"}
            </button>
          ))}
        </div>
      </header>

      <div className="grid gap-6 md:grid-cols-2">
        <section className="rounded-lg border border-neutral-800 bg-neutral-900/40 p-4">
          <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-neutral-400">
            Inputs
          </h2>
          <PlannerForm form={form} units={units} onChange={onChange} />
        </section>
        <section className="rounded-lg border border-neutral-800 bg-neutral-900/40 p-4">
          <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-neutral-400">
            Results
          </h2>
          <ResultsPanel plan={plan} units={units} />
        </section>
      </div>
    </main>
  );
}
```

- [ ] **Step 2: Verify build, typecheck, and tests**

Run: `npm run build`
Expected: builds with no errors.
Run: `npm run typecheck`
Expected: no errors.
Run: `npm test`
Expected: all tests **PASS** (engine + form + format).

- [ ] **Step 3: Manual smoke check**

Run: `npm run dev`
Open `http://localhost:3000`. Confirm: the dark page renders; changing an input updates results live; toggling L/gal changes the fuel numbers; toggling "Change tyres" reveals the tyre fields and adds a ✓ in the stint table; switching to Fixed-lap swaps the duration inputs for a laps input; clearing the lap time shows the amber "Can't plan this yet" panel. Stop the dev server when done (Ctrl+C).

- [ ] **Step 4: Commit**

```bash
git add app/page.tsx
git commit -m "feat(ui): wire up live planner page"
```

---

## Self-Review (completed by plan author)

- **Spec coverage (planner UI portion of Phase 1 spec):** two-column planner with form + live results ✓ (Tasks 4–7); timed & fixed-lap toggle ✓ (Task 4); refuel/tyre inputs ✓ (Task 4); L/gal toggle affecting display + fuel inputs ✓ (Tasks 2,3,7); stint table + timeline ✓ (Tasks 5,6); infeasible-strategy messaging ✓ (Task 6). Accounts/saved plans deliberately deferred to the Supabase plan.
- **Placeholders:** none — every component and helper is complete.
- **Type consistency:** `FormState`, `Units` defined in Task 2 and imported everywhere; `buildPlanInput`/`planStints` signatures match the engine; formatter names (`formatFuel`, `formatBigDuration`, `formatMinSec`, `fuelUnitLabel`) consistent across Tasks 3, 5, 6, 7.
- **Import paths:** `@/*` alias configured in Task 1 tsconfig; components import `@/src/calc/*` and `@/app/_lib/*`.
- **Risk note:** Next 15 / Tailwind v4 config is version-sensitive; Task 1 Step 10 build gate catches mismatches early. If installed majors differ, adjust config to that version's conventions.
