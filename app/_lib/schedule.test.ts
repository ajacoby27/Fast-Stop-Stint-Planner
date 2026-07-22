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
