import type { Stint } from "@/src/calc/types";
import { tyreTimeS, NO_TYRES, type TyreCorners } from "./tyres";

export interface ScheduleRow {
  run: number;
  pitTimeS: number;
  startS: number;
  endS: number;
  timeRemainingS: number;
  laps: number;
}

export interface ScheduleOptions {
  /** Race start as seconds-of-day (e.g. 10:50:00 = 39000). */
  raceStartSecondsOfDay: number;
  /** Total race time for the "time remaining" column (duration or est. finish). */
  totalRaceTimeS: number;
  /** Pit-lane drive-through time (added to every stop). */
  pitLaneTransitS: number;
  /** Time to change a full set of tyres. */
  tyreSetChangeS: number;
  /** Per-run tyre corner selection; missing runs change no tyres. */
  tyresByRun: Record<number, TyreCorners>;
}

/**
 * Turn plan stints into wall-clock schedule rows by advancing a clock from the
 * race start. The stop BEFORE run N (N ≥ 2) costs pit-lane + max(refuel, tyre);
 * run 1 is the start (no stop). Refuel comes from the engine's per-stint
 * `refuelTimeS`; tyre time comes from the per-run corner selection.
 */
export function buildSchedule(stints: Stint[], opts: ScheduleOptions): ScheduleRow[] {
  const rows: ScheduleRow[] = [];
  let clock = opts.raceStartSecondsOfDay;
  stints.forEach((s, i) => {
    const run = i + 1;
    const corners = opts.tyresByRun[run] ?? NO_TYRES;
    const tyre = tyreTimeS(corners, opts.tyreSetChangeS);
    const pitTimeS = i === 0 ? 0 : opts.pitLaneTransitS + Math.max(s.refuelTimeS, tyre);
    clock += pitTimeS;
    const startS = clock;
    clock += s.stintTimeS;
    const endS = clock;
    const elapsed = startS - opts.raceStartSecondsOfDay;
    rows.push({
      run,
      pitTimeS,
      startS,
      endS,
      timeRemainingS: Math.max(0, opts.totalRaceTimeS - elapsed),
      laps: s.laps,
    });
  });
  return rows;
}
