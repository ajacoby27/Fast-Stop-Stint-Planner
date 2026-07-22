"use client";

import { useMemo, useState } from "react";
import { defaultFormState, buildPlanInput, convertFormFuelUnits, type FormState, type Units } from "@/app/_lib/form";
import { segButtonClass, formatHMS, formatBigDuration } from "@/app/_lib/format";
import { planStints } from "@/src/calc/engine";
import { buildSchedule } from "@/app/_lib/schedule";
import type { Driver } from "@/app/_lib/drivers";
import type { TyreCorners } from "@/app/_lib/tyres";
import PlannerForm from "@/app/_components/PlannerForm";
import ResultsPanel from "@/app/_components/ResultsPanel";
import DriversRoster from "@/app/_components/DriversRoster";
import ScheduleTable from "@/app/_components/ScheduleTable";

function timeToSecondsOfDay(hhmm: string): number {
  const [h, m] = hhmm.split(":");
  return (Number(h) || 0) * 3600 + (Number(m) || 0) * 60;
}

function timeZones(): string[] {
  const intl = Intl as unknown as { supportedValuesOf?: (k: string) => string[] };
  if (typeof intl.supportedValuesOf === "function") {
    try {
      return intl.supportedValuesOf("timeZone");
    } catch {
      // fall through to the curated list
    }
  }
  return ["UTC", "America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles", "Europe/London", "Europe/Paris", "Australia/Sydney"];
}

export default function Home() {
  const [form, setForm] = useState<FormState>(defaultFormState);
  const [units, setUnits] = useState<Units>("liters");
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [driverByRun, setDriverByRun] = useState<Record<number, string>>({});
  const [tyresByRun, setTyresByRun] = useState<Record<number, TyreCorners>>({});
  const [startTime, setStartTime] = useState("14:00");
  const [timezone, setTimezone] = useState(() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    } catch {
      return "UTC";
    }
  });

  const input = useMemo(() => buildPlanInput(form, units), [form, units]);
  const plan = useMemo(() => planStints(input), [input]);

  const totalRaceTimeS =
    input.race.kind === "timed" ? input.race.durationS : plan.estimatedTotalTimeS;

  const schedule = useMemo(
    () =>
      buildSchedule(plan.stints, {
        raceStartSecondsOfDay: timeToSecondsOfDay(startTime),
        totalRaceTimeS,
        pitLaneTransitS: input.pitLaneTransitS,
        tyreSetChangeS: Number(form.tyreSetChange),
        tyresByRun,
      }),
    [plan.stints, startTime, totalRaceTimeS, input.pitLaneTransitS, form.tyreSetChange, tyresByRun],
  );

  const zones = useMemo(timeZones, []);

  const onChange = (patch: Partial<FormState>) => setForm((prev) => ({ ...prev, ...patch }));
  const onUnitsChange = (next: Units) => {
    setForm((prev) => convertFormFuelUnits(prev, units, next));
    setUnits(next);
  };
  const onAssign = (run: number, driverId: string) =>
    setDriverByRun((prev) => ({ ...prev, [run]: driverId }));
  const onToggleTyre = (run: number, corner: keyof TyreCorners) =>
    setTyresByRun((prev) => {
      const current = prev[run] ?? { LF: false, RF: false, LR: false, RR: false };
      return { ...prev, [run]: { ...current, [corner]: !current[corner] } };
    });

  const fieldClass =
    "rounded bg-neutral-800 border border-neutral-700 px-2 py-1 text-sm text-neutral-100 focus:outline-none focus:border-emerald-500";

  const totalPitTimeS = schedule.reduce((sum, r) => sum + r.pitTimeS, 0);
  const lastRow = schedule[schedule.length - 1];
  const estFinishS = lastRow ? lastRow.endS - timeToSecondsOfDay(startTime) : 0;

  return (
    <main className="mx-auto max-w-5xl p-4 sm:p-8">
      <header className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-bold tracking-tight text-emerald-400">STINT PLANNER</h1>
        <div className="inline-flex overflow-hidden rounded border border-neutral-700">
          {(["liters", "gallons"] as const).map((u) => (
            <button key={u} type="button" onClick={() => onUnitsChange(u)} className={segButtonClass(units === u)}>
              {u === "liters" ? "L" : "gal"}
            </button>
          ))}
        </div>
      </header>

      <div className="grid gap-6 md:grid-cols-2">
        <section className="rounded-lg border border-neutral-800 bg-neutral-900/40 p-4">
          <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-neutral-400">Inputs</h2>
          <PlannerForm form={form} units={units} onChange={onChange} />
        </section>
        <section className="rounded-lg border border-neutral-800 bg-neutral-900/40 p-4">
          <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-neutral-400">Results</h2>
          <ResultsPanel plan={plan} units={units} />
        </section>
      </div>

      <section className="mt-6 rounded-lg border border-neutral-800 bg-neutral-900/40 p-4">
        <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-neutral-400">Schedule</h2>
        <div className="mb-4 flex flex-wrap items-end gap-4">
          <div>
            <label htmlFor="startTime" className="block text-xs uppercase tracking-wide text-neutral-400 mb-1">
              Race start
            </label>
            <input id="startTime" type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} className={fieldClass} />
          </div>
          <div>
            <label htmlFor="timezone" className="block text-xs uppercase tracking-wide text-neutral-400 mb-1">
              Timezone
            </label>
            <select id="timezone" value={timezone} onChange={(e) => setTimezone(e.target.value)} className={fieldClass}>
              {zones.map((z) => (
                <option key={z} value={z}>
                  {z}
                </option>
              ))}
            </select>
          </div>
          <div className="min-w-[220px] flex-1">
            <DriversRoster drivers={drivers} onChange={setDrivers} />
          </div>
        </div>
        <ScheduleTable
          rows={schedule}
          drivers={drivers}
          driverByRun={driverByRun}
          tyresByRun={tyresByRun}
          onAssign={onAssign}
          onToggleTyre={onToggleTyre}
        />
        {schedule.length > 0 && (
          <div className="mt-3 text-sm text-neutral-400">
            Total pit time <span className="text-neutral-200">{formatHMS(totalPitTimeS)}</span>
            {" · "}Est. duration <span className="text-neutral-200">{formatBigDuration(estFinishS)}</span>
          </div>
        )}
      </section>
    </main>
  );
}
