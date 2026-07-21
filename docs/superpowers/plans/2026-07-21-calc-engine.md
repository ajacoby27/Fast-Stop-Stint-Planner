# Stint Planner — Calculation Engine Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a pure, fully test-driven TypeScript library that turns endurance-race inputs into a complete pit/fuel stint plan.

**Architecture:** A framework-free `src/calc/` module of pure functions (math in, results out) — no UI, no database, no network. Later plans (web app, driver rotation, live tracking) import this library unchanged. Every function is built test-first with Vitest.

**Tech Stack:** TypeScript, Vitest (test runner), Node ≥ 20. No runtime dependencies.

**This is Plan 1 of 2 for Phase 1.** Plan 2 (Next.js + Supabase web app) follows once this engine is complete and verified.

---

## Model Reference (read once before starting)

These are the rules every task encodes. Tests pin the exact numbers.

- **Max stint length** = `floor(tankCapacityL / fuelPerLapL)` laps, further capped by
  `tyreLifeLaps` **only when** `changeTyres` is true.
- **Fixed-lap race:** total laps is the given input.
- **Timed race:** total laps found by an iterative solver — pit stops consume race
  time, which lowers achievable laps, which changes stop count. Iterate to a fixed
  point. Total laps = `floor(drivableTime / lapTime)`.
  - **Simplification (documented, intentional):** the planner counts whole laps
    completable within the time. In reality you finish the lap in progress when the
    timer expires — treat the final stint as having ~1 extra out-lap of margin. The
    `finalStintFuelMarginLaps` output gives buffer for exactly this.
- **Stints:** fill each stint to max length; the last stint holds the remainder.
  `pitStops = numStints − 1`.
- **Fuel:** each stint burns `laps × fuelPerLapL`. Start with the minimum fuel for
  stint 0; each stop adds exactly the next stint's burn (so the final stop naturally
  fills only enough to finish — "fuel to the end").
- **Pit-stop service time** = `max(refuelTime, tyreChangeTime)` when changing tyres,
  else `refuelTime`. Time lost at a stop = service time + `pitLossS`.
  - **ASSUMPTION TO VERIFY:** iRacing services fuel and tyres concurrently. If it is
    sequential, change `max(...)` to a sum in `serviceTimeS`.
- **Final stint fuel margin (laps)** = `maxStintLaps − lastStintLaps` (spare tank
  capacity, in laps, on the final stint).

---

## File Structure

- Create: `src/calc/types.ts` — input/output type definitions (no logic).
- Create: `src/calc/units.ts` — lap-time parse/format, liter/gallon conversion.
- Create: `src/calc/units.test.ts`
- Create: `src/calc/engine.ts` — `maxStintLaps`, `serviceTimeS`, `stopTimeLostS`, `estimateTotalLaps`, `planStints`.
- Create: `src/calc/engine.test.ts`
- Create: `package.json`, `tsconfig.json`, `vitest.config.ts`, `.gitignore`

Split rationale: `units.ts` is pure formatting/conversion reused by the UI later; `engine.ts` is the strategy math. They change for different reasons, so they live apart.

---

### Task 1: Project scaffold

**Files:**
- Create: `package.json`, `tsconfig.json`, `vitest.config.ts`, `.gitignore`
- Create: `src/calc/units.ts`, `src/calc/units.test.ts` (sanity only)

- [ ] **Step 1: Create `.gitignore`**

```
node_modules/
dist/
*.log
.DS_Store
```

- [ ] **Step 2: Create `package.json`**

```json
{
  "name": "stint-planner",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "scripts": {
    "test": "vitest run",
    "test:watch": "vitest",
    "typecheck": "tsc --noEmit"
  },
  "devDependencies": {
    "typescript": "^5.6.0",
    "vitest": "^2.1.0"
  }
}
```

- [ ] **Step 3: Create `tsconfig.json`**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "types": ["vitest/globals"]
  },
  "include": ["src"]
}
```

- [ ] **Step 4: Create `vitest.config.ts`**

```ts
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    include: ["src/**/*.test.ts"],
  },
});
```

- [ ] **Step 5: Create sanity source `src/calc/units.ts`**

```ts
export function sanity(): boolean {
  return true;
}
```

- [ ] **Step 6: Create sanity test `src/calc/units.test.ts`**

```ts
import { describe, it, expect } from "vitest";
import { sanity } from "./units";

describe("scaffold", () => {
  it("runs vitest", () => {
    expect(sanity()).toBe(true);
  });
});
```

- [ ] **Step 7: Install and run**

Run: `npm install`
Then: `npm test`
Expected: 1 test file, 1 test, **PASS**.

- [ ] **Step 8: Commit**

```bash
git add .gitignore package.json package-lock.json tsconfig.json vitest.config.ts src
git commit -m "chore: scaffold TypeScript + Vitest project"
```

---

### Task 2: Lap-time parse & format

**Files:**
- Modify: `src/calc/units.ts`
- Modify: `src/calc/units.test.ts`

- [ ] **Step 1: Write the failing tests** (replace the whole file)

```ts
import { describe, it, expect } from "vitest";
import { parseLapTime, formatLapTime } from "./units";

describe("parseLapTime", () => {
  it("parses m:ss.mmm", () => {
    expect(parseLapTime("1:45.300")).toBeCloseTo(105.3, 3);
  });
  it("parses bare seconds", () => {
    expect(parseLapTime("105.3")).toBeCloseTo(105.3, 3);
  });
  it("returns NaN for garbage", () => {
    expect(Number.isNaN(parseLapTime("abc"))).toBe(true);
  });
});

describe("formatLapTime", () => {
  it("formats seconds to m:ss.mmm", () => {
    expect(formatLapTime(105.3)).toBe("1:45.300");
  });
  it("pads seconds below ten", () => {
    expect(formatLapTime(65)).toBe("1:05.000");
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npm test`
Expected: FAIL — `parseLapTime`/`formatLapTime` are not exported.

- [ ] **Step 3: Implement** (replace `src/calc/units.ts`, dropping `sanity`)

```ts
/** Parse "m:ss.mmm" or bare-seconds strings to seconds. NaN if invalid. */
export function parseLapTime(input: string): number {
  const s = input.trim();
  if (s === "") return NaN;
  if (s.includes(":")) {
    const [minPart, secPart] = s.split(":");
    const min = Number(minPart);
    const sec = Number(secPart);
    if (Number.isNaN(min) || Number.isNaN(sec)) return NaN;
    return min * 60 + sec;
  }
  const n = Number(s);
  return Number.isNaN(n) ? NaN : n;
}

/** Format seconds as "m:ss.mmm". */
export function formatLapTime(totalSeconds: number): string {
  const min = Math.floor(totalSeconds / 60);
  const sec = totalSeconds - min * 60;
  const secStr = sec.toFixed(3).padStart(6, "0");
  return `${min}:${secStr}`;
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `npm test`
Expected: **PASS** (all 5 tests).

- [ ] **Step 5: Commit**

```bash
git add src/calc/units.ts src/calc/units.test.ts
git commit -m "feat(units): lap-time parse and format"
```

---

### Task 3: Fuel unit conversion

**Files:**
- Modify: `src/calc/units.ts`
- Modify: `src/calc/units.test.ts`

- [ ] **Step 1: Add failing tests** (append inside `src/calc/units.test.ts`)

```ts
import { litersToGallons, gallonsToLiters } from "./units";

describe("fuel conversion (US gallons)", () => {
  it("converts liters to gallons", () => {
    expect(litersToGallons(10)).toBeCloseTo(2.64172, 4);
  });
  it("converts gallons to liters", () => {
    expect(gallonsToLiters(2.64172)).toBeCloseTo(10, 4);
  });
  it("round-trips", () => {
    expect(gallonsToLiters(litersToGallons(37.9))).toBeCloseTo(37.9, 6);
  });
});
```

Also add the import to the top of the file with the others.

- [ ] **Step 2: Run to verify it fails**

Run: `npm test`
Expected: FAIL — conversion functions not exported.

- [ ] **Step 3: Implement** (append to `src/calc/units.ts`)

```ts
const LITERS_PER_US_GALLON = 3.785411784;

export function litersToGallons(liters: number): number {
  return liters / LITERS_PER_US_GALLON;
}

export function gallonsToLiters(gallons: number): number {
  return gallons * LITERS_PER_US_GALLON;
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `npm test`
Expected: **PASS**.

- [ ] **Step 5: Commit**

```bash
git add src/calc/units.ts src/calc/units.test.ts
git commit -m "feat(units): liter/gallon conversion"
```

---

### Task 4: Types and `maxStintLaps`

**Files:**
- Create: `src/calc/types.ts`
- Create: `src/calc/engine.ts`
- Create: `src/calc/engine.test.ts`

- [ ] **Step 1: Create `src/calc/types.ts`**

```ts
export type RaceFormat =
  | { kind: "timed"; durationS: number }
  | { kind: "fixed-lap"; laps: number };

export interface PlanInput {
  race: RaceFormat;
  lapTimeS: number;
  fuelPerLapL: number;
  tankCapacityL: number;
  pitLossS: number;
  refuelRateLps: number;
  tyreChangeS: number;
  changeTyres: boolean;
  tyreLifeLaps?: number;
}

export interface Stint {
  index: number;
  startLap: number;
  endLap: number;
  laps: number;
  stintTimeS: number;
  fuelAddedL: number;
  fuelStartL: number;
  tyresChanged: boolean;
}

export interface StintPlan {
  stints: Stint[];
  totalLaps: number;
  pitStops: number;
  totalFuelL: number;
  estimatedTotalTimeS: number;
  finalStintFuelMarginLaps: number;
  feasible: boolean;
  warnings: string[];
}
```

- [ ] **Step 2: Write the failing test — create `src/calc/engine.test.ts`**

```ts
import { describe, it, expect } from "vitest";
import { maxStintLaps } from "./engine";
import type { PlanInput } from "./types";

const base: PlanInput = {
  race: { kind: "fixed-lap", laps: 50 },
  lapTimeS: 100,
  fuelPerLapL: 3,
  tankCapacityL: 90,
  pitLossS: 25,
  refuelRateLps: 2.5,
  tyreChangeS: 0,
  changeTyres: false,
};

describe("maxStintLaps", () => {
  it("is fuel-limited by default", () => {
    expect(maxStintLaps(base)).toBe(30); // floor(90/3)
  });
  it("ignores tyre life when not changing tyres", () => {
    expect(maxStintLaps({ ...base, tyreLifeLaps: 12 })).toBe(30);
  });
  it("caps at tyre life when changing tyres", () => {
    expect(maxStintLaps({ ...base, changeTyres: true, tyreLifeLaps: 12 })).toBe(12);
  });
});
```

- [ ] **Step 3: Run to verify it fails**

Run: `npm test`
Expected: FAIL — `./engine` has no `maxStintLaps`.

- [ ] **Step 4: Implement — create `src/calc/engine.ts`**

```ts
import type { PlanInput } from "./types";

export function maxStintLaps(input: PlanInput): number {
  const fuelLimited = Math.floor(input.tankCapacityL / input.fuelPerLapL);
  if (input.changeTyres && input.tyreLifeLaps !== undefined) {
    return Math.min(fuelLimited, input.tyreLifeLaps);
  }
  return fuelLimited;
}
```

- [ ] **Step 5: Run to verify it passes**

Run: `npm test`
Expected: **PASS**.

- [ ] **Step 6: Commit**

```bash
git add src/calc/types.ts src/calc/engine.ts src/calc/engine.test.ts
git commit -m "feat(engine): types and maxStintLaps"
```

---

### Task 5: Pit-stop service and time-lost

**Files:**
- Modify: `src/calc/engine.ts`
- Modify: `src/calc/engine.test.ts`

- [ ] **Step 1: Add failing tests** (append to `src/calc/engine.test.ts`; extend the import from `./engine` to also import `serviceTimeS` and `stopTimeLostS`)

```ts
import { serviceTimeS, stopTimeLostS } from "./engine";

describe("serviceTimeS", () => {
  it("is just refuel time when not changing tyres", () => {
    // 60 L at 2.5 L/s = 24 s
    expect(serviceTimeS(60, base)).toBeCloseTo(24, 6);
  });
  it("is the max of refuel and tyre time when changing tyres", () => {
    const t = { ...base, changeTyres: true, tyreChangeS: 30 };
    // refuel 24 s vs tyres 30 s -> 30 s
    expect(serviceTimeS(60, t)).toBeCloseTo(30, 6);
  });
});

describe("stopTimeLostS", () => {
  it("adds pit-lane loss to service time", () => {
    // 24 s service + 25 s pit loss
    expect(stopTimeLostS(60, base)).toBeCloseTo(49, 6);
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npm test`
Expected: FAIL — functions not exported.

- [ ] **Step 3: Implement** (append to `src/calc/engine.ts`)

```ts
export function serviceTimeS(fuelToAddL: number, input: PlanInput): number {
  const refuelTime = fuelToAddL / input.refuelRateLps;
  if (input.changeTyres) {
    return Math.max(refuelTime, input.tyreChangeS);
  }
  return refuelTime;
}

export function stopTimeLostS(fuelToAddL: number, input: PlanInput): number {
  return serviceTimeS(fuelToAddL, input) + input.pitLossS;
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `npm test`
Expected: **PASS**.

- [ ] **Step 5: Commit**

```bash
git add src/calc/engine.ts src/calc/engine.test.ts
git commit -m "feat(engine): pit-stop service and time-lost"
```

---

### Task 6: Total-lap solver (fixed-lap and timed)

**Files:**
- Modify: `src/calc/engine.ts`
- Modify: `src/calc/engine.test.ts`

- [ ] **Step 1: Add failing tests** (append; extend the `./engine` import with `estimateTotalLaps`)

```ts
import { estimateTotalLaps } from "./engine";

describe("estimateTotalLaps", () => {
  it("returns the given laps for fixed-lap races", () => {
    expect(estimateTotalLaps(base)).toBe(50);
  });

  it("timed race with no stop needed: floor(duration/lap)", () => {
    // 3600 s / 120 s = 30 laps, one full tank (maxStint=30), no stop
    const timed = { ...base, race: { kind: "timed", durationS: 3600 }, lapTimeS: 120 } as PlanInput;
    expect(estimateTotalLaps(timed)).toBe(30);
  });

  it("timed race that forces a stop converges", () => {
    // 7200 s / 120 s = 60 laps ignoring stops; maxStint=30 forces 1 stop.
    // Solver settles at 59 laps (see plan Example C).
    const timed = { ...base, race: { kind: "timed", durationS: 7200 }, lapTimeS: 120 } as PlanInput;
    expect(estimateTotalLaps(timed)).toBe(59);
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npm test`
Expected: FAIL — `estimateTotalLaps` not exported.

- [ ] **Step 3: Implement** (append to `src/calc/engine.ts`)

```ts
export function estimateTotalLaps(input: PlanInput): number {
  if (input.race.kind === "fixed-lap") {
    return input.race.laps;
  }
  const durationS = input.race.durationS;
  const maxStint = maxStintLaps(input);
  if (maxStint < 1) return 0;

  // Representative stop: refuel one full stint's worth.
  const fullStintFuelL = maxStint * input.fuelPerLapL;
  const repStopS = stopTimeLostS(fullStintFuelL, input);

  let laps = Math.floor(durationS / input.lapTimeS);
  for (let i = 0; i < 50; i++) {
    const stops = Math.max(0, Math.ceil(laps / maxStint) - 1);
    const drivableS = durationS - stops * repStopS;
    const newLaps = Math.max(0, Math.floor(drivableS / input.lapTimeS));
    if (newLaps === laps) break;
    laps = newLaps;
  }
  return laps;
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `npm test`
Expected: **PASS**.

- [ ] **Step 5: Commit**

```bash
git add src/calc/engine.ts src/calc/engine.test.ts
git commit -m "feat(engine): total-lap solver for timed and fixed-lap races"
```

---

### Task 7: `planStints` — full plan assembly

**Files:**
- Modify: `src/calc/engine.ts`
- Modify: `src/calc/engine.test.ts`

- [ ] **Step 1: Add failing tests** (append; extend the `./engine` import with `planStints`)

```ts
import { planStints } from "./engine";

describe("planStints (fixed-lap, Example A)", () => {
  // laps 50, lap 100s, 3 L/lap, tank 90 (maxStint 30), pitLoss 25, refuel 2.5
  const plan = planStints(base);

  it("splits into two stints of 30 and 20 laps", () => {
    expect(plan.stints.map((s) => s.laps)).toEqual([30, 20]);
  });
  it("has one pit stop", () => {
    expect(plan.pitStops).toBe(1);
  });
  it("numbers laps contiguously", () => {
    expect(plan.stints[0]).toMatchObject({ startLap: 1, endLap: 30 });
    expect(plan.stints[1]).toMatchObject({ startLap: 31, endLap: 50 });
  });
  it("adds only the next stint's fuel at the stop (fuel to the end)", () => {
    expect(plan.stints[0].fuelAddedL).toBe(0);   // start of race
    expect(plan.stints[1].fuelAddedL).toBeCloseTo(60, 6); // 20 laps * 3 L
  });
  it("totals fuel as total laps * fuel per lap", () => {
    expect(plan.totalFuelL).toBeCloseTo(150, 6); // 50 * 3
  });
  it("estimated total time = driving + stop time", () => {
    // 50*100 + (60/2.5 + 25) = 5000 + 49 = 5049
    expect(plan.estimatedTotalTimeS).toBeCloseTo(5049, 6);
  });
  it("reports final-stint fuel margin in laps", () => {
    expect(plan.finalStintFuelMarginLaps).toBe(10); // 30 - 20
  });
  it("is feasible", () => {
    expect(plan.feasible).toBe(true);
  });
});

describe("planStints (single stint, no stop)", () => {
  it("makes one stint and zero stops when the race fits a tank", () => {
    const plan = planStints({ ...base, race: { kind: "fixed-lap", laps: 25 } });
    expect(plan.stints.map((s) => s.laps)).toEqual([25]);
    expect(plan.pitStops).toBe(0);
    expect(plan.finalStintFuelMarginLaps).toBe(5); // 30 - 25
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npm test`
Expected: FAIL — `planStints` not exported.

- [ ] **Step 3: Implement** (append to `src/calc/engine.ts`; also add the `Stint`/`StintPlan` imports to the existing type import line)

Change the top import to:

```ts
import type { PlanInput, Stint, StintPlan } from "./types";
```

Then append:

```ts
export function planStints(input: PlanInput): StintPlan {
  const warnings: string[] = [];
  const maxStint = maxStintLaps(input);

  if (maxStint < 1) {
    warnings.push("Tank too small to complete a single lap.");
    return emptyPlan(warnings);
  }

  const totalLaps = estimateTotalLaps(input);
  if (totalLaps < 1) {
    warnings.push("Race is shorter than one lap.");
    return emptyPlan(warnings);
  }

  // Split into stints: fill maxStint each, last holds the remainder.
  const lapCounts: number[] = [];
  let remaining = totalLaps;
  while (remaining > 0) {
    const laps = Math.min(maxStint, remaining);
    lapCounts.push(laps);
    remaining -= laps;
  }

  const stints: Stint[] = [];
  let lap = 1;
  let totalFuelL = 0;
  let stopTimeS = 0;
  lapCounts.forEach((laps, index) => {
    const burnL = laps * input.fuelPerLapL;
    const fuelAddedL = index === 0 ? 0 : burnL;
    const tyresChanged = index > 0 && input.changeTyres;
    if (index > 0) stopTimeS += stopTimeLostS(fuelAddedL, input);
    stints.push({
      index,
      startLap: lap,
      endLap: lap + laps - 1,
      laps,
      stintTimeS: laps * input.lapTimeS,
      fuelAddedL,
      fuelStartL: burnL,
      tyresChanged,
    });
    lap += laps;
    totalFuelL += burnL;
  });

  const lastLaps = lapCounts[lapCounts.length - 1] ?? 0;
  return {
    stints,
    totalLaps,
    pitStops: stints.length - 1,
    totalFuelL,
    estimatedTotalTimeS: totalLaps * input.lapTimeS + stopTimeS,
    finalStintFuelMarginLaps: maxStint - lastLaps,
    feasible: true,
    warnings,
  };
}

function emptyPlan(warnings: string[]): StintPlan {
  return {
    stints: [],
    totalLaps: 0,
    pitStops: 0,
    totalFuelL: 0,
    estimatedTotalTimeS: 0,
    finalStintFuelMarginLaps: 0,
    feasible: false,
    warnings,
  };
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `npm test`
Expected: **PASS**.

- [ ] **Step 5: Commit**

```bash
git add src/calc/engine.ts src/calc/engine.test.ts
git commit -m "feat(engine): planStints full plan assembly"
```

---

### Task 8: Feasibility edge cases + typecheck gate

**Files:**
- Modify: `src/calc/engine.test.ts`

- [ ] **Step 1: Add failing tests** (append)

```ts
describe("planStints feasibility", () => {
  it("is infeasible when the tank cannot cover one lap", () => {
    const plan = planStints({ ...base, tankCapacityL: 2, fuelPerLapL: 3 });
    expect(plan.feasible).toBe(false);
    expect(plan.stints).toHaveLength(0);
    expect(plan.warnings.join(" ")).toMatch(/single lap/i);
  });

  it("is infeasible for a timed race shorter than one lap", () => {
    const plan = planStints({
      ...base,
      race: { kind: "timed", durationS: 30 },
      lapTimeS: 120,
    });
    expect(plan.feasible).toBe(false);
    expect(plan.warnings.join(" ")).toMatch(/shorter than one lap/i);
  });

  it("timed Example C: 59 laps across two stints", () => {
    const plan = planStints({
      ...base,
      race: { kind: "timed", durationS: 7200 },
      lapTimeS: 120,
    });
    expect(plan.totalLaps).toBe(59);
    expect(plan.stints.map((s) => s.laps)).toEqual([30, 29]);
    expect(plan.pitStops).toBe(1);
    expect(plan.finalStintFuelMarginLaps).toBe(1);
  });
});
```

- [ ] **Step 2: Run to verify it fails or passes**

Run: `npm test`
Expected: the first two tests already **PASS** (behavior built in Task 7); the Example C test **PASS**. If any fail, fix `planStints` before continuing. (This task exists to lock the edge behavior with explicit tests.)

- [ ] **Step 3: Run the typecheck gate**

Run: `npm run typecheck`
Expected: no errors.

- [ ] **Step 4: Commit**

```bash
git add src/calc/engine.test.ts
git commit -m "test(engine): feasibility edge cases and timed convergence"
```

---

## Self-Review (completed by plan author)

- **Spec coverage:** timed + fixed-lap (Tasks 6, 8) ✓; refuel rate + tyre modeling
  (Tasks 4, 5) ✓; liter/gallon toggle support via `units.ts` (Task 3) ✓; stint/pit
  outputs, fuel-to-the-end, margins, feasibility (Tasks 7, 8) ✓. Accounts, saved
  plans, and UI are **Plan 2** (web app) — intentionally not here.
- **Placeholders:** none — every code step is complete.
- **Type consistency:** `PlanInput`, `Stint`, `StintPlan`, `RaceFormat` defined in
  Task 4 and used consistently; function names `maxStintLaps`, `serviceTimeS`,
  `stopTimeLostS`, `estimateTotalLaps`, `planStints` stable across tasks.
- **Assumption to verify during build:** concurrent fuel/tyre service (`max` in
  `serviceTimeS`, Task 5).
