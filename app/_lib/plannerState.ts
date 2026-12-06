import { buildPlanInput, type FormState, type Units } from "@/app/_lib/form";
import { buildTeamPlan, type TeamPlan } from "@/app/_lib/plan";
import { gallonsToLiters } from "@/src/calc/units";
import type { Driver } from "@/app/_lib/drivers";
import type { TyreCorners } from "@/app/_lib/tyres";

/** The full serializable state of the planner — what a saved plan stores. */
export interface PlannerState {
  form: FormState;
  units: Units;
  drivers: Driver[];
  driverByRun: Record<number, string>;
  tyresByRun: Record<number, TyreCorners>;
  startTime: string;
  timezone: string;
  /** Litres to add at the stop before run N, user-overridden. Optional: old saves lack it. */
  fuelAddByRun?: Record<number, number>;
}

function timeToSecondsOfDay(hhmm: string): number {
  const [h, m] = hhmm.split(":");
  return (Number(h) || 0) * 3600 + (Number(m) || 0) * 60;
}

/** Per-run fuel/lap overrides (litres) from the drivers assigned to each run. */
export function fuelOverridesFromState(s: Pick<PlannerState, "driverByRun" | "drivers" | "units">): Record<number, number> {
  const map: Record<number, number> = {};
  for (const [runStr, driverId] of Object.entries(s.driverByRun)) {
    const d = s.drivers.find((x) => x.id === driverId);
    if (!d) continue;
    const n = Number(d.fuelTarget);
    if (d.fuelTarget.trim() === "" || !(Number.isFinite(n) && n > 0)) continue;
    map[Number(runStr)] = s.units === "gallons" ? gallonsToLiters(n) : n;
  }
  return map;
}

/** Pure: a saved/current planner state -> the team plan (single source of truth for Planner and Pit wall). */
export function planFromState(s: PlannerState): TeamPlan {
  const input = buildPlanInput(s.form, s.units);
  return buildTeamPlan({
    race: input.race,
    lapTimeS: input.lapTimeS,
    baselineFuelPerLapL: input.fuelPerLapL,
    tankCapacityL: input.tankCapacityL,
    fuelMarginLaps: input.fuelMarginLaps,
    refuelRateLps: input.refuelRateLps,
    pitLaneTransitS: input.pitLaneTransitS,
    tyreSetChangeS: Number(s.form.tyreSetChange),
    raceStartSecondsOfDay: timeToSecondsOfDay(s.startTime),
    fuelOverrideByRun: fuelOverridesFromState(s),
    tyresByRun: s.tyresByRun,
    fuelAddByRun: s.fuelAddByRun ?? {},
  });
}
