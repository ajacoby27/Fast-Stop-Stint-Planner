export type RaceFormat =
  | { kind: "timed"; durationS: number }
  | { kind: "fixed-lap"; laps: number };

export interface PlanInput {
  race: RaceFormat;
  lapTimeS: number;
  fuelPerLapL: number;
  tankCapacityL: number;
  pitLaneTransitS: number;
  refuelRateLps: number;
  tyreChangeS: number;
  changeTyres: boolean;
  tyreLifeLaps?: number;
  fuelMarginLaps: number;
}

export interface Stint {
  index: number;
  startLap: number;
  endLap: number;
  laps: number;
  stintTimeS: number;
  fuelAddedL: number;
  /**
   * Fuel in the tank at the start of this stint. Under the minimum-fuel
   * strategy the car carries only what the stint needs, so this equals
   * the stint's fuel burn.
   */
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
