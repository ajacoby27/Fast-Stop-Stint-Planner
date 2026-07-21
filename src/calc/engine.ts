import type { PlanInput } from "./types";

export function maxStintLaps(input: PlanInput): number {
  const fuelLimited = Math.floor(input.tankCapacityL / input.fuelPerLapL);
  if (input.changeTyres && input.tyreLifeLaps !== undefined) {
    return Math.min(fuelLimited, input.tyreLifeLaps);
  }
  return fuelLimited;
}

export function serviceTimeS(fuelToAddL: number, input: PlanInput): number {
  const refuelTime = fuelToAddL / input.refuelRateLps;
  if (input.changeTyres) {
    return Math.max(refuelTime, input.tyreChangeS);
  }
  return refuelTime;
}

export function stopTimeLostS(fuelToAddL: number, input: PlanInput): number {
  return serviceTimeS(fuelToAddL, input) + input.pitLossS;
}
