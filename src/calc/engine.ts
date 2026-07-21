import type { PlanInput } from "./types";

export function maxStintLaps(input: PlanInput): number {
  const fuelLimited = Math.floor(input.tankCapacityL / input.fuelPerLapL);
  if (input.changeTyres && input.tyreLifeLaps !== undefined) {
    return Math.min(fuelLimited, input.tyreLifeLaps);
  }
  return fuelLimited;
}
