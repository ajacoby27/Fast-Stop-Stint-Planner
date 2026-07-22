import type { RunPlan } from "@/app/_lib/plan";

interface Props {
  runs: RunPlan[];
  totalLaps: number;
}

/** Horizontal bar: each run sized by its share of total laps. */
export default function StintTimeline({ runs, totalLaps }: Props) {
  if (runs.length === 0 || totalLaps <= 0) return null;
  return (
    <div className="flex h-8 w-full gap-0.5 overflow-hidden rounded">
      {runs.map((r) => (
        <div
          key={r.run}
          title={`Run ${r.run}: laps ${r.startLap}–${r.endLap}`}
          className="flex items-center justify-center bg-emerald-600 text-[11px] text-white"
          style={{ flexGrow: r.laps, flexBasis: 0 }}
        >
          {r.laps}
        </div>
      ))}
    </div>
  );
}
