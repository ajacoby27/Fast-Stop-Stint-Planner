import type { PlanInput, Stint, StintPlan } from "./types";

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

export function planStints(input: PlanInput): StintPlan {
  const warnings: string[] = [];
  const maxStint = maxStintLaps(input);

  if (maxStint < 1) {
    warnings.push("Tank too small to complete a single lap.");
    return emptyPlan(warnings);
  }

  const totalLaps = estimateTotalLaps(input);
  if (totalLaps < 1) {
    warnings.push("Race is shorter than one lap.");
    return emptyPlan(warnings);
  }

  // Split into stints: fill maxStint each, last holds the remainder.
  const lapCounts: number[] = [];
  let remaining = totalLaps;
  while (remaining > 0) {
    const laps = Math.min(maxStint, remaining);
    lapCounts.push(laps);
    remaining -= laps;
  }

  const stints: Stint[] = [];
  let lap = 1;
  let totalFuelL = 0;
  let stopTimeS = 0;
  lapCounts.forEach((laps, index) => {
    const burnL = laps * input.fuelPerLapL;
    const fuelAddedL = index === 0 ? 0 : burnL;
    const tyresChanged = index > 0 && input.changeTyres;
    if (index > 0) stopTimeS += stopTimeLostS(fuelAddedL, input);
    stints.push({
      index,
      startLap: lap,
      endLap: lap + laps - 1,
      laps,
      stintTimeS: laps * input.lapTimeS,
      fuelAddedL,
      fuelStartL: burnL,
      tyresChanged,
    });
    lap += laps;
    totalFuelL += burnL;
  });

  const lastLaps = lapCounts[lapCounts.length - 1] ?? 0;
  return {
    stints,
    totalLaps,
    pitStops: stints.length - 1,
    totalFuelL,
    estimatedTotalTimeS: totalLaps * input.lapTimeS + stopTimeS,
    finalStintFuelMarginLaps: maxStint - lastLaps,
    feasible: true,
    warnings,
  };
}

function emptyPlan(warnings: string[]): StintPlan {
  return {
    stints: [],
    totalLaps: 0,
    pitStops: 0,
    totalFuelL: 0,
    estimatedTotalTimeS: 0,
    finalStintFuelMarginLaps: 0,
    feasible: false,
    warnings,
  };
}
