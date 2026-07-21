import { gallonsToLiters } from "@/src/calc/units";
import { parseLapTime } from "@/src/calc/units";
import type { PlanInput } from "@/src/calc/types";

export type Units = "liters" | "gallons";

export interface FormState {
  raceFormat: "timed" | "fixed-lap";
  durationHours: string;
  durationMinutes: string;
  laps: string;
  lapTime: string;
  fuelPerLap: string;
  tankCapacity: string;
  pitLoss: string;
  refuelRate: string;
  changeTyres: boolean;
  tyreChange: string;
  tyreLife: string;
}

export const defaultFormState: FormState = {
  raceFormat: "timed",
  durationHours: "2",
  durationMinutes: "40",
  laps: "50",
  lapTime: "1:45.000",
  fuelPerLap: "3.0",
  tankCapacity: "90",
  pitLoss: "25",
  refuelRate: "2.5",
  changeTyres: false,
  tyreChange: "30",
  tyreLife: "",
};

/** Convert a fuel-quantity field from the displayed units into liters. */
function toLiters(value: string, units: Units): number {
  const n = Number(value);
  return units === "gallons" ? gallonsToLiters(n) : n;
}

/**
 * Build an engine PlanInput from raw form strings. Empty/garbage fields become
 * NaN; the engine's own guards turn those into an infeasible plan with warnings,
 * so this function does not validate — it only parses and unit-converts.
 */
export function buildPlanInput(form: FormState, units: Units): PlanInput {
  const race =
    form.raceFormat === "timed"
      ? {
          kind: "timed" as const,
          durationS: Number(form.durationHours) * 3600 + Number(form.durationMinutes) * 60,
        }
      : { kind: "fixed-lap" as const, laps: Number(form.laps) };

  return {
    race,
    lapTimeS: parseLapTime(form.lapTime),
    fuelPerLapL: toLiters(form.fuelPerLap, units),
    tankCapacityL: toLiters(form.tankCapacity, units),
    pitLossS: Number(form.pitLoss),
    refuelRateLps: toLiters(form.refuelRate, units),
    tyreChangeS: Number(form.tyreChange),
    changeTyres: form.changeTyres,
    tyreLifeLaps: form.tyreLife.trim() === "" ? undefined : Number(form.tyreLife),
  };
}
