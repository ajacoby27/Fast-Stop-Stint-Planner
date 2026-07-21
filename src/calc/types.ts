export type RaceFormat =
  | { kind: "timed"; durationS: number }
  | { kind: "fixed-lap"; laps: number };

export interface PlanInput {
  race: RaceFormat;
  lapTimeS: number;
  fuelPerLapL: number;
  tankCapacityL: number;
  pitLossS: number;
  refuelRateLps: number;
  tyreChangeS: number;
  changeTyres: boolean;
  tyreLifeLaps?: number;
}

export interface Stint {
  index: number;
  startLap: number;
  endLap: number;
  laps: number;
  stintTimeS: number;
  fuelAddedL: number;
  fuelStartL: number;
  tyresChanged: boolean;
}

export interface StintPlan {
  stints: Stint[];
  totalLaps: number;
  pitStops: number;
  totalFuelL: number;
  estimatedTotalTimeS: number;
  finalStintFuelMarginLaps: number;
  feasible: boolean;
  warnings: string[];
}
