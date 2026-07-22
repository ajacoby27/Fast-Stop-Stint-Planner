"use client";

import type { FormState, Units } from "@/app/_lib/form";
import { fuelUnitLabel, segButtonClass } from "@/app/_lib/format";

interface Props {
  form: FormState;
  units: Units;
  onChange: (patch: Partial<FormState>) => void;
}

const fieldClass =
  "w-full rounded bg-neutral-800 border border-neutral-700 px-2 py-1 text-neutral-100 " +
  "focus:outline-none focus:border-emerald-500";
const labelClass = "block text-xs uppercase tracking-wide text-neutral-400 mb-1";

export default function PlannerForm({ form, units, onChange }: Props) {
  const fuel = fuelUnitLabel(units);
  return (
    <div className="space-y-4">
      {/* Race format toggle */}
      <div className="inline-flex rounded overflow-hidden border border-neutral-700">
        {(["timed", "fixed-lap"] as const).map((fmt) => (
          <button
            key={fmt}
            type="button"
            onClick={() => onChange({ raceFormat: fmt })}
            className={segButtonClass(form.raceFormat === fmt)}
          >
            {fmt === "timed" ? "Timed" : "Fixed lap"}
          </button>
        ))}
      </div>

      {form.raceFormat === "timed" ? (
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="durationHours" className={labelClass}>Duration (h)</label>
            <input
              id="durationHours"
              className={fieldClass}
              inputMode="numeric"
              value={form.durationHours}
              onChange={(e) => onChange({ durationHours: e.target.value })}
            />
          </div>
          <div>
            <label htmlFor="durationMinutes" className={labelClass}>Duration (m)</label>
            <input
              id="durationMinutes"
              className={fieldClass}
              inputMode="numeric"
              value={form.durationMinutes}
              onChange={(e) => onChange({ durationMinutes: e.target.value })}
            />
          </div>
        </div>
      ) : (
        <div>
          <label htmlFor="laps" className={labelClass}>Race laps</label>
          <input
            id="laps"
            className={fieldClass}
            inputMode="numeric"
            value={form.laps}
            onChange={(e) => onChange({ laps: e.target.value })}
          />
        </div>
      )}

      <div>
        <label htmlFor="lapTime" className={labelClass}>Average lap time (m:ss.mmm)</label>
        <input
          id="lapTime"
          className={fieldClass}
          value={form.lapTime}
          onChange={(e) => onChange({ lapTime: e.target.value })}
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="fuelPerLap" className={labelClass}>Fuel / lap ({fuel})</label>
          <input
            id="fuelPerLap"
            className={fieldClass}
            inputMode="decimal"
            value={form.fuelPerLap}
            onChange={(e) => onChange({ fuelPerLap: e.target.value })}
          />
        </div>
        <div>
          <label htmlFor="tankCapacity" className={labelClass}>Tank ({fuel})</label>
          <input
            id="tankCapacity"
            className={fieldClass}
            inputMode="decimal"
            value={form.tankCapacity}
            onChange={(e) => onChange({ tankCapacity: e.target.value })}
          />
        </div>
        <div>
          <label htmlFor="pitLaneTransit" className={labelClass}>Pit-lane time (s)</label>
          <input
            id="pitLaneTransit"
            className={fieldClass}
            inputMode="decimal"
            value={form.pitLaneTransit}
            onChange={(e) => onChange({ pitLaneTransit: e.target.value })}
          />
        </div>
        <div>
          <label htmlFor="fullRefuelTime" className={labelClass}>Full refuel time (s)</label>
          <input
            id="fullRefuelTime"
            className={fieldClass}
            inputMode="decimal"
            value={form.fullRefuelTime}
            onChange={(e) => onChange({ fullRefuelTime: e.target.value })}
          />
        </div>
        <div>
          <label htmlFor="fuelMargin" className={labelClass}>Fuel margin (laps)</label>
          <input
            id="fuelMargin"
            className={fieldClass}
            inputMode="numeric"
            value={form.fuelMargin}
            onChange={(e) => onChange({ fuelMargin: e.target.value })}
          />
        </div>
      </div>

      <div className="space-y-3 rounded border border-neutral-800 p-3">
        <label className="flex items-center gap-2 text-sm text-neutral-200">
          <input
            type="checkbox"
            checked={form.changeTyres}
            onChange={(e) => onChange({ changeTyres: e.target.checked })}
            className="accent-emerald-500"
          />
          Change tyres at stops
        </label>
        {form.changeTyres && (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="tyreChange" className={labelClass}>Tyre change (s)</label>
              <input
                id="tyreChange"
                className={fieldClass}
                inputMode="decimal"
                value={form.tyreChange}
                onChange={(e) => onChange({ tyreChange: e.target.value })}
              />
            </div>
            <div>
              <label htmlFor="tyreLife" className={labelClass}>Tyre life (laps, optional)</label>
              <input
                id="tyreLife"
                className={fieldClass}
                inputMode="numeric"
                value={form.tyreLife}
                onChange={(e) => onChange({ tyreLife: e.target.value })}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
