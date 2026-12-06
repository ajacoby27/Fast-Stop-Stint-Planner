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

describe("buildTeamPlan (fuel at start)", () => {
  const fixed: TeamPlanInput = { ...base, race: { kind: "fixed-lap", laps: 100 } };
  const ref = buildTeamPlan(fixed);

  it("defaults to a full tank, unchanged", () => {
    const plan = buildTeamPlan({ ...base, fuelAddByRun: {} });
    expect(plan.runs.map((r) => r.laps)).toEqual([29, 29, 29, 2]);
    expect(plan.runs.map((r) => r.startFuelL)).toEqual([90, 0, 0, 0]);
    expect(plan.runs[0]!.fuelOverridden).toBe(false);
  });

  it("60 L at start gives floor(60/3) - margin = 19 laps and more runs", () => {
    // 110 laps: baseline 29/29/29/23 (4 runs); with 19-lap opener 19/29/29/29/4 (5 runs)
    const race110: TeamPlanInput = { ...base, race: { kind: "fixed-lap", laps: 110 } };
    const plan = buildTeamPlan({ ...race110, fuelAddByRun: { 1: 60 } });
    expect(plan.runs[0]!.laps).toBe(19);
    expect(plan.runs[0]!.fuelOverridden).toBe(true);
    expect(plan.runs[0]!.startFuelL).toBe(60);
    expect(plan.runs[0]!.fuelAddedL).toBe(0);
    expect(plan.runs[0]!.pitTimeS).toBe(0);
    expect(plan.runs.length).toBeGreaterThan(buildTeamPlan(race110).runs.length);
    expect(plan.runs[1]!.fuelOverridden).toBe(false);
  });

  it("an over-tank value clamps to full-tank behaviour", () => {
    const plan = buildTeamPlan({ ...fixed, fuelAddByRun: { 1: 500 } });
    expect(plan.runs.map((r) => r.laps)).toEqual(ref.runs.map((r) => r.laps));
    expect(plan.runs[0]!.startFuelL).toBe(90);
  });

  it("too small is ignored with a warning", () => {
    const plan = buildTeamPlan({ ...fixed, fuelAddByRun: { 1: 5 } });
    expect(plan.runs.map((r) => r.laps)).toEqual(ref.runs.map((r) => r.laps));
    expect(plan.runs[0]!.fuelOverridden).toBe(false);
    expect(plan.runs[0]!.startFuelL).toBe(90);
    expect(plan.warnings.join(" ")).toContain("Fuel at start is less than one lap");
  });
});

describe("buildTeamPlan (fuel to add override)", () => {
  const fixed: TeamPlanInput = { ...base, race: { kind: "fixed-lap", laps: 100 } };
  const fixedBase = buildTeamPlan(fixed);

  it("is unchanged with an empty fuelAddByRun", () => {
    const plan = buildTeamPlan({ ...base, fuelAddByRun: {} });
    expect(plan.runs.map((r) => r.laps)).toEqual([29, 29, 29, 2]);
    expect(plan.runs.every((r) => !r.fuelOverridden)).toBe(true);
  });

  it("a short fill at stop 1 shortens run 2 and adds runs", () => {
    const plan = buildTeamPlan({ ...fixed, fuelAddByRun: { 2: 30 } });
    expect(plan.runs[1]!.laps).toBe(10);
    expect(plan.runs.length).toBeGreaterThan(fixedBase.runs.length);
    expect(plan.runs.map((r) => r.fuelOverridden)).toEqual(
      plan.runs.map((r) => r.run === 2),
    );
    expect(plan.runs[1]!.fuelAddedL).toBeCloseTo(30, 9);
    expect(plan.runs[1]!.refuelTimeS).toBeCloseTo(30 / 2.5, 9);
    expect(plan.totalLaps).toBe(100);
  });

  it("clamps an override larger than the tank to the usable tank", () => {
    const plan = buildTeamPlan({ ...fixed, fuelAddByRun: { 2: 500 } });
    expect(plan.runs[1]!.laps).toBe(29);
    // clamped to tank volume minus margin: 90 - 1*3 = 87 L
    expect(plan.runs[1]!.fuelAddedL).toBeCloseTo(90 - 1 * 3, 9);
    expect(plan.runs[1]!.refuelTimeS).toBeCloseTo((90 - 3) / 2.5, 9);
    expect(plan.runs[1]!.fuelOverridden).toBe(true);
  });

  it("lets a stop fill to the tank even beyond whole laps (buffer)", () => {
    const fpl = 72 / 22;
    const plan = buildTeamPlan({
      ...base,
      race: { kind: "fixed-lap", laps: 100 },
      tankCapacityL: 75,
      baselineFuelPerLapL: fpl,
      fuelMarginLaps: 0,
      fuelAddByRun: { 2: 75 },
    });
    expect(plan.runs[1]!.laps).toBe(22);
    expect(plan.runs[1]!.fuelAddedL).toBeCloseTo(75, 9);
    expect(plan.runs[1]!.refuelTimeS).toBeCloseTo(75 / 2.5, 9);
  });

  it("ignores an override below one lap and warns", () => {
    const plan = buildTeamPlan({ ...fixed, fuelAddByRun: { 2: 1 } });
    expect(plan.runs[1]).toEqual({ ...fixedBase.runs[1]!, fuelOverridden: false });
    expect(plan.warnings.join(" ")).toContain("less than one lap");
    expect(plan.feasible).toBe(true);
  });

  it("timed race: a short fill does not end the race early", () => {
    // Longer race so the extra stop shows up as an extra run.
    const long: TeamPlanInput = { ...base, race: { kind: "timed", durationS: 12000 } };
    const baseline = buildTeamPlan(long);
    const plan = buildTeamPlan({ ...long, fuelAddByRun: { 2: 30 } });
    expect(plan.runs[1]!.laps).toBe(10);
    expect(plan.runs.length).toBeGreaterThan(baseline.runs.length);
    expect(plan.runs[2]).toBeDefined();
    const last = plan.runs[plan.runs.length - 1]!;
    const used = last.endS - base.raceStartSecondsOfDay;
    expect(used).toBeLessThanOrEqual(12000);
    expect(12000 - used).toBeLessThan(105 * 30);
  });

  it("timed race: pit time uses X / rate when refuelling dominates", () => {
    const plan = buildTeamPlan({ ...base, fuelAddByRun: { 2: 30 } });
    expect(plan.runs[1]!.pitTimeS).toBeCloseTo(25 + 30 / 2.5, 9);
  });
});
