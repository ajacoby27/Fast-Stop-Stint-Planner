import type { FormState, Units } from "@/app/_lib/form";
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
}
