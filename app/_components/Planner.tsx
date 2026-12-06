"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { defaultFormState, buildPlanInput, convertFormFuelUnits, type FormState, type Units } from "@/app/_lib/form";
import { segButtonClass, formatHMS, formatBigDuration } from "@/app/_lib/format";
import { gallonsToLiters } from "@/src/calc/units";
import { buildTeamPlan } from "@/app/_lib/plan";
import { convertDriverFuelUnits, type Driver } from "@/app/_lib/drivers";
import type { TyreCorners } from "@/app/_lib/tyres";
import PlannerForm from "@/app/_components/PlannerForm";
import ResultsPanel from "@/app/_components/ResultsPanel";
import DriversRoster from "@/app/_components/DriversRoster";
import ScheduleTable from "@/app/_components/ScheduleTable";
import PlansPanel from "@/app/_components/PlansPanel";
import type { PlannerState } from "@/app/_lib/plannerState";
import { useT } from "@/app/_components/LanguageProvider";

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

export default function Planner({
  raceId,
  initialStartTime,
}: {
  raceId?: string;
  initialStartTime?: string;
}) {
  const t = useT();
  const [form, setForm] = useState<FormState>(defaultFormState);
  const [units, setUnits] = useState<Units>("liters");
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [driverByRun, setDriverByRun] = useState<Record<number, string>>({});
  const [tyresByRun, setTyresByRun] = useState<Record<number, TyreCorners>>({});
  const [fuelAddByRun, setFuelAddByRun] = useState<Record<number, number>>({});
  const [startTime, setStartTime] = useState(initialStartTime || "14:00");
  const [timezone, setTimezone] = useState(() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    } catch {
      return "UTC";
    }
  });
  const [hour12, setHour12] = useState(false);

  const input = useMemo(() => buildPlanInput(form, units), [form, units]);

  const fuelOverrideByRun = useMemo(() => {
    const map: Record<number, number> = {};
    for (const [runStr, driverId] of Object.entries(driverByRun)) {
      const d = drivers.find((x) => x.id === driverId);
      if (!d) continue;
      const n = Number(d.fuelTarget);
      if (d.fuelTarget.trim() === "" || !(Number.isFinite(n) && n > 0)) continue;
      map[Number(runStr)] = units === "gallons" ? gallonsToLiters(n) : n;
    }
    return map;
  }, [driverByRun, drivers, units]);

  const plan = useMemo(
    () =>
      buildTeamPlan({
        race: input.race,
        lapTimeS: input.lapTimeS,
        baselineFuelPerLapL: input.fuelPerLapL,
        tankCapacityL: input.tankCapacityL,
        fuelMarginLaps: input.fuelMarginLaps,
        refuelRateLps: input.refuelRateLps,
        pitLaneTransitS: input.pitLaneTransitS,
        tyreSetChangeS: Number(form.tyreSetChange),
        raceStartSecondsOfDay: timeToSecondsOfDay(startTime),
        fuelOverrideByRun,
        tyresByRun,
        fuelAddByRun,
      }),
    [input, form.tyreSetChange, startTime, fuelOverrideByRun, tyresByRun, fuelAddByRun],
  );

  const zones = useMemo(timeZones, []);

  const onChange = (patch: Partial<FormState>) => setForm((prev) => ({ ...prev, ...patch }));
  const onUnitsChange = (next: Units) => {
    setForm((prev) => convertFormFuelUnits(prev, units, next));
    setDrivers((prev) => convertDriverFuelUnits(prev, units, next));
    setUnits(next);
  };
  const onAssign = (run: number, driverId: string) =>
    setDriverByRun((prev) => ({ ...prev, [run]: driverId }));
  const onToggleTyre = (run: number, corner: keyof TyreCorners) =>
    setTyresByRun((prev) => {
      const current = prev[run] ?? { LF: false, RF: false, LR: false, RR: false };
      return { ...prev, [run]: { ...current, [corner]: !current[corner] } };
    });

  const onSetFuelAdd = (run: number, displayValue: number) =>
    setFuelAddByRun((prev) => {
      const next = { ...prev };
      if (!Number.isFinite(displayValue) || displayValue <= 0) {
        delete next[run];
      } else {
        next[run] = units === "gallons" ? gallonsToLiters(displayValue) : displayValue;
      }
      return next;
    });
  const onClearFuelAdd = (run: number) =>
    setFuelAddByRun((prev) => {
      const next = { ...prev };
      delete next[run];
      return next;
    });

  const loadState = (s: PlannerState) => {
    setForm(s.form);
    setUnits(s.units);
    setDrivers(s.drivers);
    setDriverByRun(s.driverByRun);
    setTyresByRun(s.tyresByRun);
    setFuelAddByRun(s.fuelAddByRun ?? {});
    setStartTime(s.startTime);
    setTimezone(s.timezone);
  };

  const currentState: PlannerState = { form, units, drivers, driverByRun, tyresByRun, startTime, timezone, fuelAddByRun };

  const fieldClass =
    "rounded bg-neutral-800 border border-neutral-700 px-2 py-1 text-sm text-neutral-100 focus:outline-none focus:border-emerald-500";

  return (
    <main className="mx-auto max-w-5xl p-4 sm:p-8">
      <header className="mb-6 flex items-center justify-between">
        <div>
          <Link href="/" className="text-xs text-neutral-500 hover:text-emerald-400">
            ← Fast Stop Stint Planner
          </Link>
          <h1 className="text-2xl font-bold tracking-tight text-emerald-400">{t("stintPlanner")}</h1>
        </div>
        <div className="inline-flex overflow-hidden rounded border border-neutral-700">
          {(["liters", "gallons"] as const).map((u) => (
            <button key={u} type="button" onClick={() => onUnitsChange(u)} className={segButtonClass(units === u)}>
              {u === "liters" ? "L" : "gal"}
            </button>
          ))}
        </div>
      </header>

      {raceId && <PlansPanel raceId={raceId} state={currentState} onLoad={loadState} />}

      <div className="grid gap-6 md:grid-cols-2">
        <section className="rounded-lg border border-neutral-800 bg-neutral-900/40 p-4">
          <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-neutral-400">{t("inputs")}</h2>
          <PlannerForm form={form} units={units} onChange={onChange} />
        </section>
        <section className="rounded-lg border border-neutral-800 bg-neutral-900/40 p-4">
          <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-neutral-400">{t("resultsHdr")}</h2>
          <ResultsPanel plan={plan} units={units} />
        </section>
      </div>

      <section className="mt-6 rounded-lg border border-neutral-800 bg-neutral-900/40 p-4">
        <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-neutral-400">{t("scheduleHdr")}</h2>
        <div className="mb-4 flex flex-wrap items-end gap-4">
          <div>
            <label htmlFor="startTime" className="block text-xs uppercase tracking-wide text-neutral-400 mb-1">
              {t("raceStart")}
            </label>
            <input id="startTime" type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} className={fieldClass} />
          </div>
          <div>
            <label htmlFor="timezone" className="block text-xs uppercase tracking-wide text-neutral-400 mb-1">
              {t("timezone")}
            </label>
            <select id="timezone" value={timezone} onChange={(e) => setTimezone(e.target.value)} className={fieldClass}>
              {zones.map((z) => (
                <option key={z} value={z}>
                  {z}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs uppercase tracking-wide text-neutral-400 mb-1">{t("clock")}</label>
            <div className="inline-flex overflow-hidden rounded border border-neutral-700">
              {([["24h", false], ["12h", true]] as const).map(([label, v]) => (
                <button key={label} type="button" onClick={() => setHour12(v)} className={segButtonClass(hour12 === v)}>
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="min-w-[260px] flex-1">
            <DriversRoster drivers={drivers} onChange={setDrivers} />
          </div>
        </div>
        {Object.keys(fuelAddByRun).length > 0 && (
          <button
            type="button"
            onClick={() => setFuelAddByRun({})}
            className="mb-2 text-xs text-amber-300 underline hover:text-amber-100"
          >
            {t("fuelAddClearAll")}
          </button>
        )}
        <ScheduleTable
          runs={plan.runs}
          drivers={drivers}
          driverByRun={driverByRun}
          tyresByRun={tyresByRun}
          hour12={hour12}
          units={units}
          onSetFuelAdd={onSetFuelAdd}
          onClearFuelAdd={onClearFuelAdd}
          onAssign={onAssign}
          onToggleTyre={onToggleTyre}
        />
        {plan.runs.length > 0 && (
          <div className="mt-3 text-sm text-neutral-400">
            {t("totalPitTime")} <span className="text-neutral-200">{formatHMS(plan.totalPitTimeS)}</span>
            {" · "}{t("estDuration")} <span className="text-neutral-200">{formatBigDuration(plan.estDurationS)}</span>
            {" · "}{t("timesIn")} <span className="text-neutral-200">{timezone}</span>
          </div>
        )}
      </section>
    </main>
  );
}
