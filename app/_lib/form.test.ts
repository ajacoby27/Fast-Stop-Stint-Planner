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
