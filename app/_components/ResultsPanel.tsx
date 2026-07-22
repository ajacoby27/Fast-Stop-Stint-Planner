import type { StintPlan } from "@/src/calc/types";
import type { Units } from "@/app/_lib/form";
import { formatFuel, formatBigDuration, formatMinSec, fuelUnitLabel, formatSeconds } from "@/app/_lib/format";
import StintTimeline from "./StintTimeline";

interface Props {
  plan: StintPlan;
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
  if (!plan.feasible) {
    return (
      <div className="rounded border border-amber-700 bg-amber-950/40 p-4 text-amber-200">
        <div className="font-semibold">Can't plan this yet</div>
        <ul className="mt-2 list-disc pl-5 text-sm">
          {plan.warnings.length > 0 ? (
            plan.warnings.map((w, i) => <li key={i}>{w}</li>)
          ) : (
            <li>Fill in the race and car details.</li>
          )}
        </ul>
      </div>
    );
  }

  const fuel = fuelUnitLabel(units);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <Chip label="Total laps" value={String(plan.totalLaps)} />
        <Chip label="Pit stops" value={String(plan.pitStops)} />
        <Chip label={`Total fuel (${fuel})`} value={formatFuel(plan.totalFuelL, units)} />
        <Chip label="Est. finish" value={formatBigDuration(plan.estimatedTotalTimeS)} />
        <Chip label="Total pit time" value={formatBigDuration(plan.totalPitTimeS)} />
      </div>

      <StintTimeline stints={plan.stints} totalLaps={plan.totalLaps} />

      <div className="text-sm text-neutral-400">
        Final-stint spare fuel: {plan.finalStintFuelMarginLaps} lap
        {plan.finalStintFuelMarginLaps === 1 ? "" : "s"}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-neutral-400">
            <tr className="border-b border-neutral-800">
              <th className="py-1 pr-2">#</th>
              <th className="py-1 pr-2">Laps</th>
              <th className="py-1 pr-2">Time</th>
              <th className="py-1 pr-2">Fuel add ({fuel})</th>
              <th className="py-1 pr-2">Refuel</th>
              <th className="py-1 pr-2">Tyre</th>
              <th className="py-1 pr-2">Pit</th>
              <th className="py-1">Tyres</th>
            </tr>
          </thead>
          <tbody>
            {plan.stints.map((s) => (
              <tr key={s.index} className="border-b border-neutral-900">
                <td className="py-1 pr-2">{s.index + 1}</td>
                <td className="py-1 pr-2">
                  {s.startLap}–{s.endLap}
                </td>
                <td className="py-1 pr-2">{formatMinSec(s.stintTimeS)}</td>
                <td className="py-1 pr-2">
                  {s.index === 0 ? "—" : formatFuel(s.fuelAddedL, units)}
                </td>
                <td
                  className={
                    "py-1 pr-2 " +
                    (s.index > 0 && s.limiter === "fuel" ? "text-emerald-400 font-semibold" : "")
                  }
                >
                  {s.index === 0 ? "—" : formatSeconds(s.refuelTimeS)}
                </td>
                <td
                  className={
                    "py-1 pr-2 " +
                    (s.index > 0 && s.tyresChanged && s.limiter === "tyre"
                      ? "text-amber-400 font-semibold"
                      : "")
                  }
                >
                  {s.index === 0 || !s.tyresChanged ? "—" : formatSeconds(s.tyreTimeS)}
                </td>
                <td className="py-1 pr-2">{s.index === 0 ? "—" : formatSeconds(s.pitTimeS)}</td>
                <td className="py-1">{s.tyresChanged ? "✓" : "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
