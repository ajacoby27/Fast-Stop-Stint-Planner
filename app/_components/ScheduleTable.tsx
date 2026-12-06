"use client";

import type { RunPlan } from "@/app/_lib/plan";
import type { Driver } from "@/app/_lib/drivers";
import { readableTextColor } from "@/app/_lib/drivers";
import type { TyreCorners } from "@/app/_lib/tyres";
import { NO_TYRES } from "@/app/_lib/tyres";
import { formatHMS, formatClock, fuelUnitLabel } from "@/app/_lib/format";
import type { Units } from "@/app/_lib/form";
import { litersToGallons } from "@/src/calc/units";
import { useEffect, useState } from "react";
import { useT } from "@/app/_components/LanguageProvider";

interface Props {
  runs: RunPlan[];
  drivers: Driver[];
  driverByRun: Record<number, string>;
  tyresByRun: Record<number, TyreCorners>;
  hour12: boolean;
  units: Units;
  onSetFuelAdd: (run: number, displayValue: number) => void;
  onClearFuelAdd: (run: number) => void;
  onAssign: (run: number, driverId: string) => void;
  onToggleTyre: (run: number, corner: keyof TyreCorners) => void;
}

const CORNERS: (keyof TyreCorners)[] = ["LF", "RF", "LR", "RR"];

function FuelAddCell({
  run,
  label,
  overridden,
  liters,
  units,
  onSet,
  onClear,
}: {
  run: number;
  label?: string;
  overridden: boolean;
  liters: number;
  units: Units;
  onSet: (run: number, displayValue: number) => void;
  onClear: (run: number) => void;
}) {
  const t = useT();
  const shown = String(Math.ceil((units === "gallons" ? litersToGallons(liters) : liters) * 10 - 1e-9) / 10);
  const [draft, setDraft] = useState(shown);
  // Resync after every commit (blur/Enter) so the box shows the amount the plan
  // actually uses even when it was ignored/clamped and `shown` didn't change.
  const [commitCount, setCommitCount] = useState(0);
  useEffect(() => setDraft(shown), [shown, commitCount]);
  const commit = () => {
    if (draft === shown) return;
    setCommitCount((c) => c + 1);
    const n = Number(draft);
    if (draft.trim() === "" || !Number.isFinite(n) || n <= 0) {
      setDraft(shown);
      onClear(run);
      return;
    }
    onSet(run, n);
  };
  return (
    <div className="flex items-center gap-1" title={label}>
      {label && <span className="text-[10px] text-neutral-500">{label}</span>}
      <input
        type="number"
        step="0.1"
        min="0"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
        className={`w-20 rounded border bg-neutral-800 px-2 py-1 text-sm ${
          overridden ? "border-amber-500 text-amber-300" : "border-neutral-700 text-neutral-100"
        }`}
      />
      <span className="text-xs text-neutral-500">{fuelUnitLabel(units)}</span>
      {overridden && (
        <button
          type="button"
          title={t("fuelAddReset")}
          aria-label={t("fuelAddReset")}
          onClick={() => onClear(run)}
          className="px-1 text-amber-300 hover:text-amber-100"
        >
          ×
        </button>
      )}
    </div>
  );
}

export default function ScheduleTable({
  runs,
  drivers,
  driverByRun,
  tyresByRun,
  hour12,
  units,
  onSetFuelAdd,
  onClearFuelAdd,
  onAssign,
  onToggleTyre,
}: Props) {
  const t = useT();
  if (runs.length === 0) {
    return <div className="text-sm text-neutral-500">{t("noSchedule")}</div>;
  }
  const findDriver = (id: string | undefined) => drivers.find((d) => d.id === id);

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-left text-neutral-400">
          <tr className="border-b border-neutral-800">
            <th className="py-1 pr-3">{t("runNum")}</th>
            <th className="py-1 pr-3">{t("pitTimeCol")}</th>
            <th className="py-1 pr-3">{t("fuelAddCol")}</th>
            <th className="py-1 pr-3">{t("startCol")}</th>
            <th className="py-1 pr-3">{t("endCol")}</th>
            <th className="py-1 pr-3">{t("timeRemaining")}</th>
            <th className="py-1 pr-3">{t("driverCol")}</th>
            <th className="py-1 pr-3">{t("tyresCol")}</th>
            <th className="py-1 pr-3">{t("sorCol")}</th>
            <th className="py-1 pr-3">{t("eorCol")}</th>
            <th className="py-1">{t("numLapsCol")}</th>
          </tr>
        </thead>
        <tbody>
          {runs.map((r) => {
            const assigned = driverByRun[r.run];
            const assignedDriver = findDriver(assigned);
            const corners = tyresByRun[r.run] ?? NO_TYRES;
            return (
              <tr key={r.run} className="border-b border-neutral-900">
                <td className="py-1 pr-3">{r.run}</td>
                <td className="py-1 pr-3">{formatHMS(r.pitTimeS)}</td>
                <td className="py-1 pr-3">
                  <FuelAddCell
                    run={r.run}
                    label={r.run === 1 ? t("fuelAtStart") : undefined}
                    overridden={r.fuelOverridden}
                    liters={r.run === 1 ? r.startFuelL : r.fuelAddedL}
                    units={units}
                    onSet={onSetFuelAdd}
                    onClear={onClearFuelAdd}
                  />
                </td>
                <td className="py-1 pr-3">{formatClock(r.startS, hour12)}</td>
                <td className="py-1 pr-3">{formatClock(r.endS, hour12)}</td>
                <td className="py-1 pr-3 text-emerald-400">{formatHMS(r.timeRemainingS)}</td>
                <td className="py-1 pr-3">
                  <select
                    value={assigned ?? ""}
                    onChange={(e) => onAssign(r.run, e.target.value)}
                    style={{
                      backgroundColor: assignedDriver ? assignedDriver.color : "transparent",
                      color: assignedDriver ? readableTextColor(assignedDriver.color) : "#d4d4d4",
                    }}
                    className="rounded border border-neutral-700 px-2 py-1 font-medium"
                  >
                    <option value="" style={{ color: "#0a0a0a", backgroundColor: "#ffffff" }}>
                      —
                    </option>
                    {drivers.map((d) => (
                      <option key={d.id} value={d.id} style={{ color: "#0a0a0a", backgroundColor: "#ffffff" }}>
                        {d.name || "(unnamed)"}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="py-1 pr-3">
                  {r.run === 1 ? (
                    <span className="text-neutral-600">—</span>
                  ) : (
                    <div className="grid grid-cols-2 gap-x-2 text-[11px] text-neutral-300">
                      {CORNERS.map((c) => (
                        <label key={c} className="flex items-center gap-1">
                          <input
                            type="checkbox"
                            checked={corners[c]}
                            onChange={() => onToggleTyre(r.run, c)}
                            className="accent-emerald-500"
                          />
                          {c}
                        </label>
                      ))}
                    </div>
                  )}
                </td>
                <td className="py-1 pr-3">{r.tyreSOR}</td>
                <td className="py-1 pr-3">{r.tyreEOR}</td>
                <td className="py-1">{r.laps}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
