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

export function estimateTotalLaps(input: PlanInput): number {
  if (input.race.kind === "fixed-lap") {
    return input.race.laps;
  }
  const durationS = input.race.durationS;
  const maxStint = maxStintLaps(input);
  if (maxStint < 1) return 0;

  // Representative stop: refuel one full stint's worth.
  const fullStintFuelL = maxStint * input.fuelPerLapL;
  const repStopS = stopTimeLostS(fullStintFuelL, input);

  let laps = Math.floor(durationS / input.lapTimeS);
  for (let i = 0; i < 50; i++) {
    const stops = Math.max(0, Math.ceil(laps / maxStint) - 1);
    const drivableS = durationS - stops * repStopS;
    const newLaps = Math.max(0, Math.floor(drivableS / input.lapTimeS));
    if (newLaps === laps) break;
    laps = newLaps;
  }
  return laps;
}
