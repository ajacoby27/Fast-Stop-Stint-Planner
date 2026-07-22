import { gallonsToLiters, litersToGallons } from "@/src/calc/units";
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
  pitLaneTransit: string;
  fuelMargin: string;
  fullRefuelTime: string;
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
  pitLaneTransit: "25",
  fuelMargin: "1",
  fullRefuelTime: "36",
  changeTyres: false,
  tyreChange: "30",
  tyreLife: "",
};

/** Format a converted fuel number: 2 decimals, strip trailing zeros and trailing dot. */
function formatConverted(n: number): string {
  const s = n.toFixed(2);
  return s.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
}

const FUEL_FIELDS = ["fuelPerLap", "tankCapacity"] as const;
type FuelField = (typeof FUEL_FIELDS)[number];

/**
 * Convert the three fuel fields in a FormState from one unit system to another.
 * If from === to, returns the same object reference unchanged.
 * Blank / non-numeric values are left as-is.
 */
export function convertFormFuelUnits(
  form: FormState,
  from: Units,
  to: Units,
): FormState {
  if (from === to) return form;
  const convert = from === "liters" ? litersToGallons : gallonsToLiters;
  const patch: Partial<Record<FuelField, string>> = {};
  for (const field of FUEL_FIELDS) {
    const n = Number(form[field]);
    const raw = form[field];
    patch[field] = raw.trim() !== "" && Number.isFinite(n) ? formatConverted(convert(n)) : raw;
  }
  return { ...form, ...patch };
}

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

  const tankCapacityL = toLiters(form.tankCapacity, units);

  return {
    race,
    lapTimeS: parseLapTime(form.lapTime),
    fuelPerLapL: toLiters(form.fuelPerLap, units),
    tankCapacityL,
    pitLaneTransitS: Number(form.pitLaneTransit),
    fuelMarginLaps: Number(form.fuelMargin),
    refuelRateLps: tankCapacityL / Number(form.fullRefuelTime),
    tyreChangeS: Number(form.tyreChange),
    changeTyres: form.changeTyres,
    tyreLifeLaps: form.tyreLife.trim() === "" ? undefined : Number(form.tyreLife),
  };
}
