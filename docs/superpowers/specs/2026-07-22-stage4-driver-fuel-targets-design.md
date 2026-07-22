# Stint Planner — Stage 4: Driver Fuel Targets + Tyre SOR/EOR (unified planner)

**Date:** 2026-07-22
**Status:** Approved (design), pending implementation plan

---

## Goal

1. **Driver fuel targets:** each driver has a fuel/lap target; the plan is built
   **run by run**, sizing each stint from the assigned driver's fuel/lap (fuel-saver →
   longer stint → fewer stops). Unassigned runs use the form's baseline fuel/lap.
2. **Tyre SOR/EOR:** two schedule columns showing tyre laps at start-of-run and
   end-of-run, tracking the **oldest tyre on the car** (per-corner age; changed corners
   reset to 0). No tyre-set label/inventory.

This requires replacing the uniform binary-search planner (in the app) with a **single
sequential "team planner"** that drives BOTH the calculator summary and the schedule.

---

## Architecture change

Today: `planStints()` (uniform engine) → `buildSchedule()` → schedule; `ResultsPanel` reads
the engine plan. Because stint length now depends on the driver, a uniform solver can't
express it.

**New:** one pure function `buildTeamPlan(input) → TeamPlan` (in `app/_lib/plan.ts`) that
produces the runs (laps, fuel, pit, tyre, wall-clock times, SOR/EOR) **and** the summary.
It becomes the single source of truth:
- `ResultsPanel` renders `TeamPlan` summary + run list.
- `ScheduleTable` renders `TeamPlan.runs`.
- `app/_lib/schedule.ts` + `buildSchedule` are **removed** (folded into `buildTeamPlan`).
- The engine (`src/calc/*`) stays in the repo as a tested library but is **no longer used
  by the app**. (Its now-unused tyre paths are irrelevant to the app.)

When no driver has a fuel target, `buildTeamPlan` reduces to the old uniform result
(verified: default inputs → 89 laps / 3 stops, matching Stage 1–3).

---

## The sequential planner

### Input (`TeamPlanInput`)
- `race`: `{ kind: "timed"; durationS }` | `{ kind: "fixed-lap"; laps }`
- `lapTimeS`, `tankCapacityL`, `fuelMarginLaps`, `refuelRateLps`, `pitLaneTransitS`,
  `tyreSetChangeS`, `raceStartSecondsOfDay`
- `baselineFuelPerLapL`
- `fuelOverrideByRun: Record<number, number>` — liters/lap for runs whose assigned driver
  has a target; missing runs use baseline
- `tyresByRun: Record<number, TyreCorners>`

### Algorithm
Iterate runs (1-based, guard ≤ 500):
- `fpl = fuelOverrideByRun[run] ?? baselineFuelPerLapL`.
- `usableMax = max(1, floor(tank / fpl) − fuelMarginLaps)`.
- Tyre time (run ≥ 2): `tyreTimeS(tyresByRun[run] ?? none, tyreSetChangeS)`.
- **Timed race:** size the stint by remaining time. Estimate the stop with a full-stint
  refuel, subtract from remaining race time, `lapsFit = floor(remaining / lapTime)`;
  `laps = min(usableMax, lapsFit)`. Stop when no time or `lapsFit < 1`.
- **Fixed-lap race:** `laps = min(usableMax, lapsLeft)`; stop when `lapsLeft` hits 0.
- Finalize `refuelTimeS = laps × fpl ÷ rate` (0 for run 1); `pitTimeS = pitLaneTransitS +
  max(refuelTimeS, tyreTime)` (0 for run 1).
- **Tyre ages:** before run ≥ 2, reset changed corners to 0; `tyreSOR = max(corner ages)`;
  add `laps` to every corner; `tyreEOR = max(corner ages)`. Ages start at 0 (fresh at race
  start).
- Advance the clock: `pit` then `laps × lapTime`; record wall-clock `startS`/`endS`.
- Break after a time-limited final stint (`laps < usableMax` in a timed race).

### Output (`TeamPlan`)
- `runs: RunPlan[]`, each: `run, laps, startLap, endLap, fuelPerLapL, fuelAddedL,
  refuelTimeS, tyreTimeS, pitTimeS, stintTimeS, startS, endS, timeRemainingS,
  tyreSOR, tyreEOR`.
- Summary: `totalLaps, pitStops (= runs−1), totalFuelL (Σ laps×fpl + margin reserve),
  totalPitTimeS, estDurationS (last endS − start), feasible, warnings`.
- `timeRemainingS`: timed → `durationS − elapsedAtStart`; fixed-lap → `estDurationS −
  elapsedAtStart` (second pass). Clamped ≥ 0.
- Guards (non-finite/non-positive `lapTimeS`/`tankCapacityL`/`refuelRateLps`/
  `baselineFuelPerLapL`, bad race param) → `feasible:false`, empty runs, a warning.

---

## Driver fuel targets (roster)

- `Driver` gains `fuelTarget: string` (fuel/lap in the current display units; `""` = use
  baseline).
- `DriversRoster` shows a small **"Fuel/lap"** input per driver.
- On units toggle, driver `fuelTarget` values convert like the form's fuel fields.
- The page builds `fuelOverrideByRun`: for each run with an assigned driver whose
  `fuelTarget` is a positive number, convert to liters and set the override.

---

## UI

### Inputs (left)
Unchanged (baseline fuel/lap stays as the default and the fallback).

### Results (calculator)
Reads `TeamPlan`: chips Total laps / Pit stops / Total fuel; run table
(# / Laps / Time / Fuel add). Now reflects driver assignments.

### Schedule
Reads `TeamPlan.runs`. Columns: Run # · Pit Time · Start · End · Time Remaining · Driver ·
Tyres · **SOR** · **EOR** · # Laps. SOR/EOR are the oldest-tyre laps at start/end of run
(Run 1 SOR = 0). Summary line: Total pit time · Est. duration.

---

## Testing

- `buildTeamPlan`, test-first:
  - **Baseline (no overrides)** reproduces the uniform result (default inputs → 89 laps,
    3 stops) — a regression guard against the old engine numbers.
  - **Per-driver:** a fuel-saver override yields a longer stint / fewer stops than baseline.
  - **Fixed-lap** race.
  - **SOR/EOR:** no change climbs; full change resets to 0; one-side change keeps the
    oldest side climbing.
  - Guards: non-positive inputs → infeasible.
- Driver `fuelTarget` unit-conversion.
- Components: light; verified live.

---

## Out of scope / assumptions

- Tyre-set label & inventory (skipped, per user).
- Starting tyre age is 0 (no "used tyres at start" input this pass).
- Persistence (accounts later).
- The engine library stays but is unused by the app; no cleanup of its tyre code now.
