# Stage 1 — Real Pit-Stop Timing + Fuel Margin — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the flat `pitLoss` input with a computed pit-stop time (pit-lane transit + concurrent refuel/tyre service, with a fuel-vs-tyre limiter) and add a laps-based fuel margin, surfaced in the UI.

**Architecture:** Modify the existing pure engine (`src/calc`) and the Next.js UI (`app`). Done as a green-all-the-way refactor first (rename `pitLossS` → `pitLaneTransitS`, thread `fuelMarginLaps` neutrally), then new behavior added test-first, then UI.

**Tech Stack:** TypeScript, Vitest, Next.js 15 + React 19 + Tailwind v4 (all already set up).

**Spec:** `docs/superpowers/specs/2026-07-21-stage1-pit-timing-design.md`.

---

## Important context for the implementer

- Read the current `src/calc/engine.ts`, `src/calc/types.ts`, `app/_lib/form.ts`, `app/_lib/format.ts`, `app/_components/PlannerForm.tsx`, `app/_components/ResultsPanel.tsx` before editing — you are modifying existing code.
- The engine currently has: `maxStintLaps`, `serviceTimeS`, `stopTimeLostS`, `estimateTotalLaps` (binary-search solver), `planStints`, `emptyPlan`. Fuel is in liters internally.
- Keep behavior numerically identical through Task 1 (rename only). New numbers appear from Task 2 onward.
- After **every** task, all three must be green: `npm test`, `npm run typecheck`, `npm run build`.

---

### Task 1: Rename `pitLossS` → `pitLaneTransitS` and thread `fuelMarginLaps` (neutral)

Pure refactor. No numeric change (margin defaults to 0 in tests; the engine does not yet consume it). Goal: everything compiles and all existing tests pass unchanged.

**Files:** `src/calc/types.ts`, `src/calc/engine.ts`, `src/calc/engine.test.ts`, `app/_lib/form.ts`, `app/_lib/form.test.ts`, `app/_components/PlannerForm.tsx`.

- [ ] **Step 1: Update `PlanInput` in `src/calc/types.ts`** — rename `pitLossS` to `pitLaneTransitS` and add `fuelMarginLaps`. The interface becomes:

```ts
export interface PlanInput {
  race: RaceFormat;
  lapTimeS: number;
  fuelPerLapL: number;
  tankCapacityL: number;
  pitLaneTransitS: number;
  refuelRateLps: number;
  tyreChangeS: number;
  changeTyres: boolean;
  tyreLifeLaps?: number;
  fuelMarginLaps: number;
}
```

- [ ] **Step 2: Update `src/calc/engine.ts`** — replace `input.pitLossS` with `input.pitLaneTransitS` in `stopTimeLostS`, and in the `planStints` input-guard replace the `pitLossS` finiteness check with the same check on `pitLaneTransitS`, and add a `fuelMarginLaps` guard. Concretely, in the guard block change the pit line and add the margin line so it reads:

```ts
    !(Number.isFinite(input.pitLaneTransitS) && input.pitLaneTransitS >= 0) ||
    !(Number.isFinite(input.tyreChangeS) && input.tyreChangeS >= 0) ||
    !(Number.isFinite(input.fuelMarginLaps) && input.fuelMarginLaps >= 0) ||
```

And in `stopTimeLostS`:

```ts
export function stopTimeLostS(fuelToAddL: number, input: PlanInput): number {
  return serviceTimeS(fuelToAddL, input) + input.pitLaneTransitS;
}
```

- [ ] **Step 3: Update every `PlanInput` literal in `src/calc/engine.test.ts`** — rename `pitLossS:` to `pitLaneTransitS:` and add `fuelMarginLaps: 0` to the `base` object and any other inline `PlanInput` literals. The `base` object becomes:

```ts
const base: PlanInput = {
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
```

- [ ] **Step 4: Update `app/_lib/form.ts`** — in `FormState` rename `pitLoss` to `pitLaneTransit` and add `fuelMargin`; update `defaultFormState`; update `buildPlanInput`.

In `FormState`, replace `pitLoss: string;` with:
```ts
  pitLaneTransit: string;
  fuelMargin: string;
```
In `defaultFormState`, replace `pitLoss: "25",` with:
```ts
  pitLaneTransit: "25",
  fuelMargin: "1",
```
In `buildPlanInput`'s returned object, replace `pitLossS: Number(form.pitLoss),` with:
```ts
    pitLaneTransitS: Number(form.pitLaneTransit),
    fuelMarginLaps: Number(form.fuelMargin),
```

- [ ] **Step 5: Update `app/_lib/form.test.ts`** — in the `timedForm` literal rename `pitLoss: "25"` to `pitLaneTransit: "25"` and add `fuelMargin: "1"`. Add two assertions inside the first test ("builds a timed PlanInput in liters"):

```ts
    expect(input.pitLaneTransitS).toBe(25);
    expect(input.fuelMarginLaps).toBe(1);
```

- [ ] **Step 6: Update `app/_components/PlannerForm.tsx`** — the existing pit input uses `form.pitLoss` with label "Pit-lane loss (s)". Change its label to `Pit-lane time (s)`, its `value` to `form.pitLaneTransit`, its `onChange` to `onChange({ pitLaneTransit: e.target.value })`, and its `id`/`htmlFor` to `pitLaneTransit`. (The new fuel-margin input is added in Task 4 — not here.)

- [ ] **Step 7: Verify everything is green and unchanged**

Run: `npm test`
Expected: same test count as before, **all PASS** (numbers unchanged — `pitLaneTransitS` 25 + `max(refuel,tyre)` reproduces the old `service + pitLoss`).
Run: `npm run typecheck` → clean.
Run: `npm run build` → success.

- [ ] **Step 8: Commit**

```bash
git add src/calc/types.ts src/calc/engine.ts src/calc/engine.test.ts app/_lib/form.ts app/_lib/form.test.ts app/_components/PlannerForm.tsx
git commit -m "refactor: rename pitLoss->pitLaneTransit, thread fuelMarginLaps (neutral)"
```

---

### Task 2: Fuel margin reduces usable stint + adds reserve fuel

**Files:** `src/calc/engine.ts`, `src/calc/engine.test.ts`.

- [ ] **Step 1: Write failing tests** (append to `engine.test.ts`)

```ts
describe("fuel margin", () => {
  it("shrinks usable stint length by the margin laps", () => {
    // tank 90 / 3 = 30 fuel-limited; margin 2 -> 28 usable
    expect(maxStintLaps({ ...base, fuelMarginLaps: 2 })).toBe(28);
  });

  it("never drops usable stint below 1 lap", () => {
    expect(maxStintLaps({ ...base, fuelMarginLaps: 100 })).toBe(1);
  });

  it("includes the reserve in total fuel", () => {
    // 50 laps * 3 = 150 burn; margin 1 lap * 3 = 3 reserve -> 153
    const plan = planStints({ ...base, fuelMarginLaps: 1 });
    expect(plan.totalFuelL).toBeCloseTo(153, 6);
  });

  it("carries the reserve in each stint's start fuel", () => {
    const plan = planStints({ ...base, fuelMarginLaps: 1 });
    // first stint burns 28 laps now (30-2? no: margin 1 -> usable 29); start = burn + reserve
    expect(plan.stints[0]!.fuelStartL).toBeCloseTo(plan.stints[0]!.laps * 3 + 3, 6);
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npm test`
Expected: FAIL — margin not yet applied (`maxStintLaps` ignores it; `totalFuelL` lacks reserve).

- [ ] **Step 3: Implement in `src/calc/engine.ts`**

Replace `maxStintLaps` with:

```ts
export function maxStintLaps(input: PlanInput): number {
  const fuelLimited = Math.floor(input.tankCapacityL / input.fuelPerLapL);
  const usable = Math.max(1, fuelLimited - input.fuelMarginLaps);
  if (input.changeTyres && input.tyreLifeLaps !== undefined) {
    return Math.min(usable, input.tyreLifeLaps);
  }
  return usable;
}
```

In `planStints`, the current tank-too-small check reads `const maxStint = maxStintLaps(input); if (maxStint < 1) {...}`. Because `maxStintLaps` now clamps to ≥ 1, replace that check with a raw fuel-capacity check placed BEFORE computing `maxStint`:

```ts
  const rawFuelStint = Math.floor(input.tankCapacityL / input.fuelPerLapL);
  if (rawFuelStint < 1) {
    warnings.push("Tank too small to complete a single lap.");
    return emptyPlan(warnings);
  }
  const maxStint = maxStintLaps(input);
```

(Delete the old `const maxStint = maxStintLaps(input); if (maxStint < 1) {...}` lines.)

Still in `planStints`, add the reserve. Just after computing `maxStint`/before the split loop, add:

```ts
  const reserveL = input.fuelMarginLaps * input.fuelPerLapL;
```

Change the stint push so `fuelStartL` includes the reserve — replace `fuelStartL: burnL,` with `fuelStartL: burnL + reserveL,`. And after the `forEach`, add the reserve to the total once — replace the `totalFuelL` used in the return with `totalFuelL + reserveL`:

```ts
    totalFuelL: totalFuelL + reserveL,
```

- [ ] **Step 4: Run to verify it passes**

Run: `npm test`
Expected: **PASS**, including all prior tests (margin 0 → `reserveL` 0, usable = fuel-limited, numbers unchanged).

- [ ] **Step 5: Commit**

```bash
git add src/calc/engine.ts src/calc/engine.test.ts
git commit -m "feat(engine): fuel margin shrinks usable stint and adds reserve"
```

---

### Task 3: Per-stop time breakdown + limiter + totalPitTimeS

**Files:** `src/calc/types.ts`, `src/calc/engine.ts`, `src/calc/engine.test.ts`.

- [ ] **Step 1: Extend the output types in `src/calc/types.ts`**

Add above `Stint`:
```ts
export type PitLimiter = "fuel" | "tyre";
```
Add these fields to the `Stint` interface (after `tyresChanged`):
```ts
  refuelTimeS: number;
  tyreTimeS: number;
  serviceTimeS: number;
  pitTimeS: number;
  limiter: PitLimiter;
```
Add this field to the `StintPlan` interface (after `finalStintFuelMarginLaps`):
```ts
  totalPitTimeS: number;
```

- [ ] **Step 2: Write failing tests** (append to `engine.test.ts`)

```ts
describe("pit-stop breakdown", () => {
  const plan = planStints(base); // stints [30,20], stop before stint 2 adds 60 L

  it("computes refuel/tyre/service/pit time for the stop", () => {
    const stop = plan.stints[1]!;
    expect(stop.refuelTimeS).toBeCloseTo(24, 6); // 60 / 2.5
    expect(stop.tyreTimeS).toBe(0);              // changeTyres false
    expect(stop.serviceTimeS).toBeCloseTo(24, 6);
    expect(stop.pitTimeS).toBeCloseTo(49, 6);    // 25 transit + 24
    expect(stop.limiter).toBe("fuel");
  });

  it("zeroes the breakdown for the opening stint", () => {
    const first = plan.stints[0]!;
    expect(first.pitTimeS).toBe(0);
    expect(first.refuelTimeS).toBe(0);
  });

  it("sums total pit time across stops", () => {
    expect(plan.totalPitTimeS).toBeCloseTo(49, 6);
  });

  it("flags a stop as tyre-limited when tyre time exceeds refuel", () => {
    // 30-lap stint refuel = 90/2.5 = 36s; tyreChange 50s > 36 -> tyre-limited
    const p = planStints({ ...base, changeTyres: true, tyreChangeS: 50 });
    const stop = p.stints[1]!;
    expect(stop.limiter).toBe("tyre");
    expect(stop.serviceTimeS).toBeCloseTo(50, 6);
    expect(stop.tyresChanged).toBe(true);
  });
});
```

- [ ] **Step 3: Run to verify it fails**

Run: `npm test`
Expected: FAIL — new `Stint`/`StintPlan` fields are not populated.

- [ ] **Step 4: Implement in `src/calc/engine.ts`**

Add breakdown helpers near `serviceTimeS` (and keep `serviceTimeS` working by expressing it via the new helpers):

```ts
export function refuelTimeS(fuelToAddL: number, input: PlanInput): number {
  return fuelToAddL / input.refuelRateLps;
}

export function tyreServiceTimeS(input: PlanInput): number {
  return input.changeTyres ? input.tyreChangeS : 0;
}
```

Replace the body of `serviceTimeS` with:
```ts
export function serviceTimeS(fuelToAddL: number, input: PlanInput): number {
  return Math.max(refuelTimeS(fuelToAddL, input), tyreServiceTimeS(input));
}
```

In `planStints`, replace the stint-building `forEach` block with one that computes and stores the breakdown and accumulates `totalPitTimeS`:

```ts
  const stints: Stint[] = [];
  let lap = 1;
  let totalFuelL = 0;
  let totalPitTimeS = 0;
  lapCounts.forEach((laps, index) => {
    const burnL = laps * input.fuelPerLapL;
    const fuelAddedL = index === 0 ? 0 : burnL;
    const tyresChanged = index > 0 && input.changeTyres;
    const rTime = index === 0 ? 0 : refuelTimeS(fuelAddedL, input);
    const tTime = index === 0 ? 0 : tyreServiceTimeS(input);
    const sTime = index === 0 ? 0 : Math.max(rTime, tTime);
    const pTime = index === 0 ? 0 : input.pitLaneTransitS + sTime;
    const limiter: PitLimiter = rTime >= tTime ? "fuel" : "tyre";
    if (index > 0) totalPitTimeS += pTime;
    stints.push({
      index,
      startLap: lap,
      endLap: lap + laps - 1,
      laps,
      stintTimeS: laps * input.lapTimeS,
      fuelAddedL,
      fuelStartL: burnL + reserveL,
      tyresChanged,
      refuelTimeS: rTime,
      tyreTimeS: tTime,
      serviceTimeS: sTime,
      pitTimeS: pTime,
      limiter,
    });
    lap += laps;
    totalFuelL += burnL;
  });
```

Update the `return` in `planStints`: replace `estimatedTotalTimeS: totalLaps * input.lapTimeS + stopTimeS,` with `estimatedTotalTimeS: totalLaps * input.lapTimeS + totalPitTimeS,`, and add `totalPitTimeS,` to the returned object. (The old `stopTimeS` accumulator is gone — remove its declaration.)

Add `PitLimiter` to the type import at the top of `engine.ts`:
```ts
import type { PlanInput, Stint, StintPlan, PitLimiter } from "./types";
```

Update `emptyPlan` to include the new field — add `totalPitTimeS: 0,` to its returned object.

The `estimateTotalLaps` solver still calls `stopTimeLostS(fullStintFuelL, input)` which now returns `serviceTimeS + pitLaneTransitS` = the same total pit time — no change needed there.

- [ ] **Step 5: Run to verify it passes**

Run: `npm test`
Expected: **PASS** (new breakdown tests + all prior).
Run: `npm run typecheck` → clean.

- [ ] **Step 6: Commit**

```bash
git add src/calc/types.ts src/calc/engine.ts src/calc/engine.test.ts
git commit -m "feat(engine): per-stop time breakdown, limiter, totalPitTimeS"
```

---

### Task 4: UI — fuel-margin input + verify form wiring

**Files:** `app/_components/PlannerForm.tsx`, `app/_lib/form.test.ts`.

- [ ] **Step 1: Add a failing form test** (append to `app/_lib/form.test.ts`)

```ts
describe("fuel margin field", () => {
  it("passes fuelMarginLaps through buildPlanInput", () => {
    const input = buildPlanInput({ ...timedForm, fuelMargin: "2" }, "liters");
    expect(input.fuelMarginLaps).toBe(2);
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npm test`
Expected: This test **PASSES already** (buildPlanInput was wired in Task 1). If it fails, fix the Task 1 wiring before continuing. (This test locks the behavior explicitly.)

- [ ] **Step 3: Add the fuel-margin input to `app/_components/PlannerForm.tsx`**

Inside the same 2-column `grid` that holds the pit-lane and refuel inputs, add a new field block (after the refuel-rate block):

```tsx
        <div>
          <label className={labelClass} htmlFor="fuelMargin">
            Fuel margin (laps)
          </label>
          <input
            id="fuelMargin"
            className={fieldClass}
            inputMode="numeric"
            value={form.fuelMargin}
            onChange={(e) => onChange({ fuelMargin: e.target.value })}
          />
        </div>
```

- [ ] **Step 4: Verify**

Run: `npm test` → all PASS.
Run: `npm run typecheck` → clean.
Run: `npm run build` → success.

- [ ] **Step 5: Commit**

```bash
git add app/_components/PlannerForm.tsx app/_lib/form.test.ts
git commit -m "feat(ui): fuel-margin input"
```

---

### Task 5: UI — pit-stop breakdown in results

**Files:** `app/_lib/format.ts`, `app/_lib/format.test.ts`, `app/_components/ResultsPanel.tsx`.

- [ ] **Step 1: Add a failing formatter test** (append to `app/_lib/format.test.ts`)

```ts
import { formatSeconds } from "./format";

describe("formatSeconds", () => {
  it("shows bare seconds under a minute", () => {
    expect(formatSeconds(49)).toBe("49s");
  });
  it("shows m:ss at or over a minute", () => {
    expect(formatSeconds(184)).toBe("3:04");
  });
  it("renders a dash for non-finite", () => {
    expect(formatSeconds(NaN)).toBe("—");
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npm test`
Expected: FAIL — `formatSeconds` not exported.

- [ ] **Step 3: Implement `formatSeconds` in `app/_lib/format.ts`** (append)

```ts
/** Format a short pit/service duration: "49s" under a minute, else "m:ss". */
export function formatSeconds(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds)) return "—";
  const whole = Math.round(totalSeconds);
  if (whole < 60) return `${whole}s`;
  const minutes = Math.floor(whole / 60);
  const seconds = whole - minutes * 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `npm test`
Expected: **PASS**.

- [ ] **Step 5: Update `app/_components/ResultsPanel.tsx`** to show total pit time and the per-stop breakdown.

Add `formatSeconds` to the existing import from `./format`:
```tsx
import { formatFuel, formatBigDuration, formatMinSec, fuelUnitLabel, formatSeconds } from "@/app/_lib/format";
```

Add a fifth summary chip — inside the `grid ... sm:grid-cols-4` chips container change it to `sm:grid-cols-5` and add after the "Est. finish" chip:
```tsx
        <Chip label="Total pit time" value={formatBigDuration(plan.totalPitTimeS)} />
```

Replace the stint `<table>` with this version that adds Refuel / Tyre / Pit columns and highlights the limiter (the service column is tinted by which of fuel/tyre is limiting):

```tsx
      <table className="w-full text-sm">
        <thead className="text-left text-neutral-400">
          <tr className="border-b border-neutral-800">
            <th className="py-1 pr-2">#</th>
            <th className="py-1 pr-2">Laps</th>
            <th className="py-1 pr-2">Time</th>
            <th className="py-1 pr-2">Fuel add ({fuel})</th>
            <th className="py-1 pr-2">Refuel</th>
            <th className="py-1 pr-2">Tyre</th>
            <th className="py-1 pr-2">Pit</th>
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
              <td
                className={
                  "py-1 pr-2 " +
                  (s.index > 0 && s.limiter === "fuel" ? "text-emerald-400 font-semibold" : "")
                }
              >
                {s.index === 0 ? "—" : formatSeconds(s.refuelTimeS)}
              </td>
              <td
                className={
                  "py-1 pr-2 " +
                  (s.index > 0 && s.tyresChanged && s.limiter === "tyre"
                    ? "text-amber-400 font-semibold"
                    : "")
                }
              >
                {s.index === 0 || !s.tyresChanged ? "—" : formatSeconds(s.tyreTimeS)}
              </td>
              <td className="py-1 pr-2">{s.index === 0 ? "—" : formatSeconds(s.pitTimeS)}</td>
              <td className="py-1">{s.tyresChanged ? "✓" : "–"}</td>
            </tr>
          ))}
        </tbody>
      </table>
```

- [ ] **Step 6: Verify**

Run: `npm test` → all PASS.
Run: `npm run typecheck` → clean.
Run: `npm run build` → success.

- [ ] **Step 7: Manual smoke check**

Run: `npm run dev`, open `http://localhost:3000`. Confirm: a "Fuel margin (laps)" input appears and raising it reduces stint length / bumps total fuel; the results table shows Refuel / Tyre / Pit columns; enabling "Change tyres" with a large tyre-change time turns a stop tyre-limited (amber Tyre value); "Total pit time" chip shows. Stop the server (Ctrl+C).

- [ ] **Step 8: Commit**

```bash
git add app/_lib/format.ts app/_lib/format.test.ts app/_components/ResultsPanel.tsx
git commit -m "feat(ui): pit-stop breakdown, limiter highlight, total pit time"
```

---

## Self-Review (completed by plan author)

- **Spec coverage:** pit input replaced by `pitLaneTransitS` (Task 1); concurrent model with breakdown + limiter (Task 3); fuel margin shrinks usable stint + adds reserve (Task 2); `totalPitTimeS` (Task 3); UI relabel + margin input (Tasks 1,4); results breakdown with limiter highlight + total pit time (Task 5). Tyre per-side selection and drivers/schedule are Stages 2–3, out of scope.
- **Placeholders:** none — all steps carry complete code.
- **Type consistency:** `pitLaneTransitS`, `fuelMarginLaps`, `PitLimiter`, `refuelTimeS`, `tyreServiceTimeS`, `serviceTimeS`, `pitTimeS` (as a `Stint` field), `totalPitTimeS` are defined and used consistently. Note: `stopTimeLostS` is retained (used by the solver) and now returns `serviceTimeS + pitLaneTransitS`.
- **Green-all-the-way:** Task 1 is a pure rename (numbers identical because `pitLaneTransitS`=25 + `max(refuel,tyre)` reproduces the old `service + pitLoss`); behavior/UI changes follow with tests first.
- **Assumptions carried:** concurrent service (`max`); total pit time fully "lost" in the solver.
