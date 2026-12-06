"use client";

import type { TeamPlan } from "@/app/_lib/plan";
import type { Units } from "@/app/_lib/form";
import { formatFuel, formatMinSec, fuelUnitLabel } from "@/app/_lib/format";
import StintTimeline from "./StintTimeline";
import { useT } from "@/app/_components/LanguageProvider";

interface Props {
  plan: TeamPlan;
  units: Units;
}

function Chip({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded bg-neutral-800 px-3 py-2">
      <div className="text-[11px] uppercase tracking-wide text-neutral-400">{label}</div>
      <div className="text-lg font-semibold text-neutral-100">{value}</div>
    </div>
  );
}

export default function ResultsPanel({ plan, units }: Props) {
  const t = useT();
  if (!plan.feasible) {
    return (
      <div className="rounded border border-amber-700 bg-amber-950/40 p-4 text-amber-200">
        <div className="font-semibold">{t("cantPlan")}</div>
        <ul className="mt-2 list-disc pl-5 text-sm">
          {plan.warnings.length > 0 ? (
            plan.warnings.map((w, i) => <li key={i}>{w}</li>)
          ) : (
            <li>{t("fillDetails")}</li>
          )}
        </ul>
      </div>
    );
  }

  const fuel = fuelUnitLabel(units);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-3">
        <Chip label={t("totalLaps")} value={String(plan.totalLaps)} />
        <Chip label={t("pitStops")} value={String(plan.pitStops)} />
        <Chip label={`${t("totalFuel")} (${fuel})`} value={formatFuel(plan.totalFuelL, units)} />
      </div>

      {plan.warnings.length > 0 && (
        <ul className="list-disc pl-5 text-sm text-amber-300">
          {plan.warnings.map((w, i) => (
            <li key={i}>{w}</li>
          ))}
        </ul>
      )}

      <StintTimeline runs={plan.runs} totalLaps={plan.totalLaps} />

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-neutral-400">
            <tr className="border-b border-neutral-800">
              <th className="py-1 pr-2">#</th>
              <th className="py-1 pr-2">{t("colLaps")}</th>
              <th className="py-1 pr-2">{t("colTime")}</th>
              <th className="py-1">{t("colFuelAdd")} ({fuel})</th>
            </tr>
          </thead>
          <tbody>
            {plan.runs.map((r) => (
              <tr key={r.run} className="border-b border-neutral-900">
                <td className="py-1 pr-2">{r.run}</td>
                <td className="py-1 pr-2">
                  {r.startLap}–{r.endLap}
                </td>
                <td className="py-1 pr-2">{formatMinSec(r.stintTimeS)}</td>
                <td className="py-1">{r.run === 1 ? "—" : formatFuel(r.fuelAddedL, units)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
