import type { Stint } from "@/src/calc/types";

interface Props {
  stints: Stint[];
  totalLaps: number;
}

/** Horizontal bar: each stint sized by its share of total laps, split by pit gaps. */
export default function StintTimeline({ stints, totalLaps }: Props) {
  if (stints.length === 0 || totalLaps <= 0) return null;
  return (
    <div className="flex h-8 w-full gap-0.5 overflow-hidden rounded">
      {stints.map((s) => (
        <div
          key={s.index}
          title={`Stint ${s.index + 1}: laps ${s.startLap}–${s.endLap}`}
          className="flex items-center justify-center bg-emerald-600 text-[11px] text-white"
          style={{ flexGrow: s.laps, flexBasis: 0 }}
        >
          {s.laps}
        </div>
      ))}
    </div>
  );
}
