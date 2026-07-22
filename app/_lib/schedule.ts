import type { Stint } from "@/src/calc/types";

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
}

/**
 * Turn plan stints into wall-clock schedule rows by advancing a clock from the
 * race start. Each stint's `pitTimeS` is the stop BEFORE that run (0 for run 1).
 * Driver identity is joined by the UI, not here.
 */
export function buildSchedule(stints: Stint[], opts: ScheduleOptions): ScheduleRow[] {
  const rows: ScheduleRow[] = [];
  let clock = opts.raceStartSecondsOfDay;
  stints.forEach((s, i) => {
    clock += s.pitTimeS;
    const startS = clock;
    clock += s.stintTimeS;
    const endS = clock;
    const elapsed = startS - opts.raceStartSecondsOfDay;
    rows.push({
      run: i + 1,
      pitTimeS: s.pitTimeS,
      startS,
      endS,
      timeRemainingS: Math.max(0, opts.totalRaceTimeS - elapsed),
      laps: s.laps,
    });
  });
  return rows;
}
