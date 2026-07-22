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
