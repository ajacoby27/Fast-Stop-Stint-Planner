import type { PlanInput, Stint, StintPlan, PitLimiter } from "./types";

export function maxStintLaps(input: PlanInput): number {
  const fuelLimited = Math.floor(input.tankCapacityL / input.fuelPerLapL);
  const usable = Math.max(1, fuelLimited - Math.floor(input.fuelMarginLaps));
  if (input.changeTyres && input.tyreLifeLaps !== undefined) {
    return Math.min(usable, input.tyreLifeLaps);
  }
  return usable;
}

export function refuelTimeS(fuelToAddL: number, input: PlanInput): number {
  return fuelToAddL / input.refuelRateLps;
}

export function tyreServiceTimeS(input: PlanInput): number {
  return input.changeTyres ? input.tyreChangeS : 0;
}

export function serviceTimeS(fuelToAddL: number, input: PlanInput): number {
  return Math.max(refuelTimeS(fuelToAddL, input), tyreServiceTimeS(input));
}

export function stopTimeLostS(fuelToAddL: number, input: PlanInput): number {
  return serviceTimeS(fuelToAddL, input) + input.pitLaneTransitS;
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

  const upper = Math.floor(durationS / input.lapTimeS);

  const feasible = (laps: number): boolean => {
    if (laps <= 0) return true;
    const stops = Math.max(0, Math.ceil(laps / maxStint) - 1);
    const drivableS = durationS - stops * repStopS;
    const cap = Math.floor(drivableS / input.lapTimeS);
    return laps <= cap;
  };

  // feasible() is downward-closed, so binary-search the largest feasible L.
  let lo = 0;
  let hi = Math.max(0, upper);
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (feasible(mid)) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

export function planStints(input: PlanInput): StintPlan {
  const warnings: string[] = [];

  // Guard non-positive / non-finite inputs that would produce Infinity or NaN.
  if (!(Number.isFinite(input.lapTimeS) && input.lapTimeS > 0)) {
    return emptyPlan([`Invalid input: lapTimeS must be positive (got ${input.lapTimeS}).`]);
  }
  if (!(Number.isFinite(input.fuelPerLapL) && input.fuelPerLapL > 0)) {
    return emptyPlan([`Invalid input: fuelPerLapL must be positive (got ${input.fuelPerLapL}).`]);
  }
  if (!(Number.isFinite(input.tankCapacityL) && input.tankCapacityL > 0)) {
    return emptyPlan([`Invalid input: tankCapacityL must be positive (got ${input.tankCapacityL}).`]);
  }
  if (!(Number.isFinite(input.refuelRateLps) && input.refuelRateLps > 0)) {
    return emptyPlan([`Invalid input: refuelRateLps must be positive (got ${input.refuelRateLps}).`]);
  }
  if (!(Number.isFinite(input.pitLaneTransitS) && input.pitLaneTransitS >= 0)) {
    return emptyPlan([`Invalid input: pitLaneTransitS must be non-negative (got ${input.pitLaneTransitS}).`]);
  }
  if (!(Number.isFinite(input.tyreChangeS) && input.tyreChangeS >= 0)) {
    return emptyPlan([`Invalid input: tyreChangeS must be non-negative (got ${input.tyreChangeS}).`]);
  }
  if (!(Number.isFinite(input.fuelMarginLaps) && input.fuelMarginLaps >= 0)) {
    return emptyPlan([`Invalid input: fuelMarginLaps must be non-negative (got ${input.fuelMarginLaps}).`]);
  }
  if (input.race.kind === "timed" && !(input.race.durationS > 0)) {
    return emptyPlan([`Invalid input: durationS must be positive (got ${input.race.durationS}).`]);
  }
  if (input.race.kind === "fixed-lap" && !(input.race.laps > 0)) {
    return emptyPlan([`Invalid input: laps must be positive (got ${input.race.laps}).`]);
  }

  const rawFuelStint = Math.floor(input.tankCapacityL / input.fuelPerLapL);
  if (rawFuelStint < 1) {
    warnings.push("Tank too small to complete a single lap.");
    return emptyPlan(warnings);
  }
  const maxStint = maxStintLaps(input);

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

  const reserveL = Math.floor(input.fuelMarginLaps) * input.fuelPerLapL;

  const stints: Stint[] = [];
  let lap = 1;
  let totalFuelL = 0;
  let totalPitTimeS = 0;
  lapCounts.forEach((laps, index) => {
    const burnL = laps * input.fuelPerLapL;
    const fuelAddedL = index === 0 ? 0 : burnL;
    const tyresChanged = index > 0 && input.changeTyres;
    const rTime = index === 0 ? 0 : refuelTimeS(fuelAddedL, input);
    const tTime = index === 0 ? 0 : tyreServiceTimeS(input);
    const sTime = index === 0 ? 0 : Math.max(rTime, tTime);
    const pTime = index === 0 ? 0 : input.pitLaneTransitS + sTime;
    const limiter: PitLimiter = rTime >= tTime ? "fuel" : "tyre";
    if (index > 0) totalPitTimeS += pTime;
    stints.push({
      index,
      startLap: lap,
      endLap: lap + laps - 1,
      laps,
      stintTimeS: laps * input.lapTimeS,
      fuelAddedL,
      fuelStartL: burnL + reserveL,
      tyresChanged,
      refuelTimeS: rTime,
      tyreTimeS: tTime,
      serviceTimeS: sTime,
      pitTimeS: pTime,
      limiter,
    });
    lap += laps;
    totalFuelL += burnL;
  });

  const lastLaps = lapCounts[lapCounts.length - 1] ?? 0;
  return {
    stints,
    totalLaps,
    pitStops: stints.length - 1,
    totalFuelL: totalFuelL + reserveL,
    estimatedTotalTimeS: totalLaps * input.lapTimeS + totalPitTimeS,
    finalStintFuelMarginLaps: maxStint - lastLaps,
    totalPitTimeS,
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
    totalPitTimeS: 0,
    feasible: false,
    warnings,
  };
}
