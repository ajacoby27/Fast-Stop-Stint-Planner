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

  it("is infeasible (not silently truncated) when fuel/lap is far too high for the tank", () => {
    // fuel/lap 90 into a 90 L tank → usableMax clamps to 1; a long race can't be
    // covered within the 500-run cap. Must report infeasible with a warning, not
    // a truncated 'feasible' plan.
    const plan = buildTeamPlan({
      ...base,
      baselineFuelPerLapL: 90,
      race: { kind: "timed", durationS: 90000 },
    });
    expect(plan.feasible).toBe(false);
    expect(plan.runs).toHaveLength(0);
    expect(plan.warnings.join(" ")).toMatch(/fuel/i);
  });
});

// keep NO_TYRES referenced so the import is used by the type surface
void NO_TYRES;
