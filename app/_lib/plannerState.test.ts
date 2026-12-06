import { describe, it, expect } from "vitest";
import { planFromState, type PlannerState } from "./plannerState";
import { buildPlanInput, defaultFormState } from "./form";
import { buildTeamPlan } from "./plan";
import type { Driver } from "./drivers";

const driver = { id: "d1", name: "Ann", fuelTarget: "2.8" } as unknown as Driver;
const state: PlannerState = {
  form: defaultFormState,
  units: "liters",
  drivers: [driver],
  driverByRun: { 2: "d1" },
  tyresByRun: { 1: { LF: true, RF: true, LR: false, RR: false } },
  startTime: "14:30",
  timezone: "UTC",
  fuelAddByRun: { 3: 40 },
};

describe("planFromState", () => {
  it("reproduces the plan Planner builds by hand", () => {
    const input = buildPlanInput(state.form, state.units);
    const expected = buildTeamPlan({
      race: input.race,
      lapTimeS: input.lapTimeS,
      baselineFuelPerLapL: input.fuelPerLapL,
      tankCapacityL: input.tankCapacityL,
      fuelMarginLaps: input.fuelMarginLaps,
      refuelRateLps: input.refuelRateLps,
      pitLaneTransitS: input.pitLaneTransitS,
      tyreSetChangeS: Number(state.form.tyreSetChange),
      raceStartSecondsOfDay: 14 * 3600 + 30 * 60,
      fuelOverrideByRun: { 2: 2.8 },
      tyresByRun: state.tyresByRun,
      fuelAddByRun: { 3: 40 },
    });
    const got = planFromState(state);
    expect(got).toEqual(expected);
    expect(got.runs.length).toBeGreaterThan(2);
    expect(got.runs[1]?.fuelPerLapL).toBe(2.8);
  });
  it("tolerates old saves without fuelAddByRun", () => {
    const { fuelAddByRun: _omit, ...old } = state;
    expect(planFromState(old).runs.length).toBeGreaterThan(0);
  });
});
