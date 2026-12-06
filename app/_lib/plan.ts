import { tyreTimeS, NO_TYRES, type TyreCorners } from "./tyres";

export interface TeamPlanInput {
  race: { kind: "timed"; durationS: number } | { kind: "fixed-lap"; laps: number };
  lapTimeS: number;
  baselineFuelPerLapL: number;
  tankCapacityL: number;
  fuelMarginLaps: number;
  refuelRateLps: number;
  pitLaneTransitS: number;
  tyreSetChangeS: number;
  raceStartSecondsOfDay: number;
  /** Per-run fuel/lap override (liters), for runs whose driver has a target. */
  fuelOverrideByRun: Record<number, number>;
  tyresByRun: Record<number, TyreCorners>;
  /** Litres the user will add at the stop BEFORE run N (N >= 2). */
  fuelAddByRun?: Record<number, number>;
}

export interface RunPlan {
  run: number;
  laps: number;
  startLap: number;
  endLap: number;
  fuelPerLapL: number;
  fuelAddedL: number;
  /** True when fuelAddedL is a user override rather than calculated. */
  fuelOverridden: boolean;
  /** Run 1: litres in the tank at the start (override or full tank). Other runs: 0. */
  startFuelL: number;
  refuelTimeS: number;
  tyreTimeS: number;
  pitTimeS: number;
  stintTimeS: number;
  startS: number;
  endS: number;
  timeRemainingS: number;
  tyreSOR: number;
  tyreEOR: number;
}

export interface TeamPlan {
  runs: RunPlan[];
  totalLaps: number;
  pitStops: number;
  totalFuelL: number;
  totalPitTimeS: number;
  estDurationS: number;
  feasible: boolean;
  warnings: string[];
}

const CORNERS = ["LF", "RF", "LR", "RR"] as const;

function emptyPlan(warnings: string[]): TeamPlan {
  return {
    runs: [],
    totalLaps: 0,
    pitStops: 0,
    totalFuelL: 0,
    totalPitTimeS: 0,
    estDurationS: 0,
    feasible: false,
    warnings,
  };
}

export function buildTeamPlan(input: TeamPlanInput): TeamPlan {
  const pos = (x: number) => Number.isFinite(x) && x > 0;
  const nonNeg = (x: number) => Number.isFinite(x) && x >= 0;

  if (
    !pos(input.lapTimeS) ||
    !pos(input.tankCapacityL) ||
    !pos(input.refuelRateLps) ||
    !pos(input.baselineFuelPerLapL) ||
    !nonNeg(input.pitLaneTransitS) ||
    !nonNeg(input.tyreSetChangeS) ||
    !nonNeg(input.fuelMarginLaps)
  ) {
    return emptyPlan(["Enter valid positive race and car values."]);
  }
  const race = input.race;
  const timed = race.kind === "timed";
  if (race.kind === "timed" ? !pos(race.durationS) : !pos(race.laps)) {
    return emptyPlan(["Enter a valid race length."]);
  }

  const rate = input.refuelRateLps;
  const start = input.raceStartSecondsOfDay;
  const durationS = race.kind === "timed" ? race.durationS : Infinity;
  let lapsLeft = race.kind === "timed" ? Infinity : race.laps;

  const runs: RunPlan[] = [];
  let clock = 0;
  let lapCursor = 1;
  let totalFuelL = 0;
  const age: Record<(typeof CORNERS)[number], number> = { LF: 0, RF: 0, LR: 0, RR: 0 };
  let completed = false;
  const warnings: string[] = [];

  for (let run = 1; run <= 500; run++) {
    const override = input.fuelOverrideByRun[run];
    const fpl = pos(override ?? NaN) ? override! : input.baselineFuelPerLapL;
    const usableMax = Math.max(1, Math.floor(input.tankCapacityL / fpl) - input.fuelMarginLaps);
    const isStop = run > 1;
    const corners = isStop ? input.tyresByRun[run] ?? NO_TYRES : NO_TYRES;
    const tTime = isStop ? tyreTimeS(corners, input.tyreSetChangeS) : 0;

    // User-chosen fill for this stop (litres), clamped to the usable tank.
    let addX: number | null = null;
    let lapsFromFuel = 0;
    const rawAdd = input.fuelAddByRun?.[run];
    if (rawAdd !== undefined && pos(rawAdd)) {
      // Run 1: litres in the tank at the start (margin stays in reserve).
      // Stops fill up to the tank volume less the margin (extra over whole laps is a buffer).
      const x = isStop
        ? Math.min(rawAdd, Math.max(0, input.tankCapacityL - input.fuelMarginLaps * fpl))
        : Math.min(rawAdd, input.tankCapacityL);
      const lf = isStop
        ? Math.min(Math.floor(x / fpl + 1e-9), usableMax)
        : Math.floor(x / fpl + 1e-9) - input.fuelMarginLaps;
      if (lf < 1) {
        warnings.push(
          isStop
            ? `Fuel to add at stop ${run - 1} is less than one lap — ignored.`
            : "Fuel at start is less than one lap above the margin — ignored.",
        );
      } else {
        addX = x;
        lapsFromFuel = lf;
      }
    }
    const capLaps = addX !== null ? lapsFromFuel : usableMax;

    let laps: number;
    let lapsFit = Infinity;
    if (timed) {
      // Size the stop with a FULL-stint refuel estimate. This is deliberately
      // pessimistic for the final (shorter) stint — it can drop ~1 lap at the
      // boundary, matching the conservative uniform engine. Do not "fix" this
      // without updating the pinned baseline [29,29,29,2] test.
      const refuelEst = isStop ? (addX !== null ? addX : usableMax * fpl) / rate : 0;
      const pitEst = isStop ? input.pitLaneTransitS + Math.max(refuelEst, tTime) : 0;
      const remaining = durationS - clock - pitEst;
      if (remaining <= 0) {
        completed = true;
        break;
      }
      lapsFit = Math.floor(remaining / input.lapTimeS);
      if (lapsFit < 1) {
        completed = true;
        break;
      }
      laps = Math.min(capLaps, lapsFit);
    } else {
      if (lapsLeft < 1) {
        completed = true;
        break;
      }
      laps = Math.min(capLaps, lapsLeft);
    }

    const addedL = !isStop ? 0 : addX !== null && laps === lapsFromFuel ? addX : laps * fpl;
    const refuelTimeS = isStop ? addedL / rate : 0;
    const pitTimeS = isStop ? input.pitLaneTransitS + Math.max(refuelTimeS, tTime) : 0;

    if (isStop) {
      for (const c of CORNERS) if (corners[c]) age[c] = 0;
    }
    const tyreSOR = Math.max(age.LF, age.RF, age.LR, age.RR);
    for (const c of CORNERS) age[c] += laps;
    const tyreEOR = Math.max(age.LF, age.RF, age.LR, age.RR);

    clock += pitTimeS;
    const startS = start + clock;
    clock += laps * input.lapTimeS;
    const endS = start + clock;

    totalFuelL += laps * fpl;
    runs.push({
      run,
      laps,
      startLap: lapCursor,
      endLap: lapCursor + laps - 1,
      fuelPerLapL: fpl,
      fuelAddedL: addedL,
      fuelOverridden: addX !== null,
      startFuelL: isStop ? 0 : addX ?? input.tankCapacityL,
      refuelTimeS,
      tyreTimeS: tTime,
      pitTimeS,
      stintTimeS: laps * input.lapTimeS,
      startS,
      endS,
      timeRemainingS: 0, // filled below
      tyreSOR,
      tyreEOR,
    });

    lapCursor += laps;
    if (!timed) lapsLeft -= laps;

    if (timed && lapsFit < capLaps) {
      completed = true;
      break; // time-limited final stint
    }
    // fixed-lap completion is detected by the top-of-loop `lapsLeft < 1` guard
  }

  if (runs.length === 0) return emptyPlan(["Race is too short to complete a stint."]);

  // The loop only exits without `completed` by hitting the 500-run cap, which
  // means the stints are so short (usually a fuel/lap far too high for the tank,
  // e.g. a units mix-up) that the plan can't cover the race. Don't present that
  // truncated result as a valid plan.
  if (!completed) {
    return emptyPlan([
      "Fuel per lap looks too high for the tank — check the fuel value and units.",
    ]);
  }

  const estDurationS = runs[runs.length - 1]!.endS - start;
  const totalRaceTimeS = timed ? durationS : estDurationS;
  for (const r of runs) {
    r.timeRemainingS = Math.max(0, totalRaceTimeS - (r.startS - start));
  }

  const reserveL = input.fuelMarginLaps * input.baselineFuelPerLapL;
  return {
    runs,
    totalLaps: runs.reduce((s, r) => s + r.laps, 0),
    pitStops: runs.length - 1,
    totalFuelL: totalFuelL + reserveL,
    totalPitTimeS: runs.reduce((s, r) => s + r.pitTimeS, 0),
    estDurationS,
    feasible: true,
    warnings,
  };
}
