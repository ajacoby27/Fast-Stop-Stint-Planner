import { describe, it, expect } from "vitest";
import { buildPlanInput, defaultFormState, convertFormFuelUnits, type FormState } from "./form";

const timedForm: FormState = {
  raceFormat: "timed",
  durationHours: "2",
  durationMinutes: "40",
  laps: "50",
  lapTime: "1:45.000",
  fuelPerLap: "3",
  tankCapacity: "90",
  pitLaneTransit: "25",
  fuelMargin: "1",
  fullRefuelTime: "36",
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
    expect(input.pitLaneTransitS).toBe(25);
    expect(input.fuelMarginLaps).toBe(1);
  });

  it("converts fuel fields from gallons to liters", () => {
    const input = buildPlanInput({ ...timedForm, fuelPerLap: "1", tankCapacity: "20", fullRefuelTime: "36" }, "gallons");
    expect(input.fuelPerLapL).toBeCloseTo(3.785411784, 6);
    expect(input.tankCapacityL).toBeCloseTo(75.70823568, 6);
    // rate = tankCapacityL (20 gal → 75.708 L) / 36 s
    expect(input.refuelRateLps).toBeCloseTo(75.70823568 / 36, 6);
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

describe("fuel margin field", () => {
  it("passes fuelMarginLaps through buildPlanInput", () => {
    const input = buildPlanInput({ ...timedForm, fuelMargin: "2" }, "liters");
    expect(input.fuelMarginLaps).toBe(2);
  });
});

describe("convertFormFuelUnits", () => {
  it("converts fuel fields L→gal using default form values", () => {
    const result = convertFormFuelUnits(defaultFormState, "liters", "gallons");
    expect(result.fuelPerLap).toBe("0.79");
    expect(result.tankCapacity).toBe("23.78");
    expect(result.fullRefuelTime).toBe(defaultFormState.fullRefuelTime);
  });

  it("returns the same object when from === to", () => {
    const result = convertFormFuelUnits(defaultFormState, "liters", "liters");
    expect(result).toBe(defaultFormState);
  });

  it("preserves blank fuel fields as-is", () => {
    const form: FormState = { ...defaultFormState, fuelPerLap: "" };
    const result = convertFormFuelUnits(form, "liters", "gallons");
    expect(result.fuelPerLap).toBe("");
  });

  it("does not touch non-fuel fields", () => {
    const result = convertFormFuelUnits(defaultFormState, "liters", "gallons");
    expect(result.lapTime).toBe(defaultFormState.lapTime);
    expect(result.durationHours).toBe(defaultFormState.durationHours);
    expect(result.pitLaneTransit).toBe(defaultFormState.pitLaneTransit);
  });

  it("converts gal→L (round-trip approximate)", () => {
    const gallonForm = convertFormFuelUnits(defaultFormState, "liters", "gallons");
    const backToLiters = convertFormFuelUnits(gallonForm, "gallons", "liters");
    expect(Number(backToLiters.tankCapacity)).toBeCloseTo(90, 0);
  });

  it("strips trailing zeros — tankCapacity 90 formats as '90' not '90.00'", () => {
    const result = convertFormFuelUnits(defaultFormState, "liters", "gallons");
    // tankCapacity=90L → 23.7764...gal → "23.78", not "23.7800"
    expect(result.tankCapacity).not.toContain("00");
  });
});
