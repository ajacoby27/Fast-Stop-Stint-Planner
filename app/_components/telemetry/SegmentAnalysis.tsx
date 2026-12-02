"use client";

import { useMemo } from "react";
import { useT } from "@/app/_components/LanguageProvider";
import {
  compareMetrics,
  fmtDistDelta,
  fmtM,
  fmtValueDelta,
  segmentMetrics,
  type LapChannels,
  type MetricDeltas,
  type SegmentMetrics,
} from "@/app/_lib/telemetry/segment-metrics";
import type { Segment } from "@/app/_lib/telemetry/segments";

export interface AnalysisLap {
  name: string;
  lapTime: string;
  color: string;
  lap: LapChannels;
}

function Cell({ value, delta }: { value: string; delta: string }) {
  return (
    <td className="py-1.5 pr-4 align-top">
      <div className="font-mono text-neutral-100">{value}</div>
      {delta && <div className="text-xs text-sky-300">{delta}</div>}
    </td>
  );
}

export default function SegmentAnalysis({ segments, laps }: { segments: Segment[]; laps: AnalysisLap[] }) {
  const t = useT();

  const blocks = useMemo(
    () =>
      segments.map((seg) => {
        const metrics: SegmentMetrics[] = laps.map((l) => segmentMetrics(l.lap, seg));
        const ref = metrics[0];
        return {
          seg,
          rows: laps.map((l, i) => {
            const m = metrics[i]!;
            const d: MetricDeltas | null = i > 0 && ref ? compareMetrics(ref, m) : null;
            return { lap: l, m, d };
          }),
        };
      }),
    [segments, laps],
  );

  if (segments.length === 0) return <p className="text-sm text-neutral-500">{t("segNone")}</p>;

  return (
    <div className="space-y-6">
      {blocks.map(({ seg, rows }) => (
        <section key={seg.id}>
          <h3 className="mb-2 font-semibold text-neutral-100">
            {seg.name}{" "}
            <span className="text-xs font-normal text-neutral-500">
              {fmtM(seg.start_m)}–{fmtM(seg.end_m)}
            </span>
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase tracking-wide text-neutral-500">
                <tr>
                  <th className="py-1 pr-4">{t("colDriver")}</th>
                  <th className="py-1 pr-4">{t("colBrakePoint")}</th>
                  <th className="py-1 pr-4">{t("colPeakBrake")}</th>
                  <th className="py-1 pr-4">{t("colTurnIn")}</th>
                  <th className="py-1 pr-4">{t("colMinSpeed")}</th>
                  <th className="py-1 pr-4">{t("colThrottleOn")}</th>
                  <th className="py-1 pr-4">{t("colFullThrottle")}</th>
                  <th className="py-1 pr-4">{t("colShifts")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ lap, m, d }, i) => (
                  <tr key={i} className="border-t border-neutral-800">
                    <td className="py-1.5 pr-4 align-top">
                      <span className="mr-2 inline-block h-3 w-3 rounded-sm align-middle" style={{ background: lap.color }} />
                      <span className="text-neutral-100">{lap.name}</span>
                      <span className="ml-2 font-mono text-xs text-neutral-500">{lap.lapTime}</span>
                    </td>
                    <Cell value={fmtM(m.brakePoint)} delta={d ? fmtDistDelta(d.brakePoint, t) : ""} />
                    <Cell
                      value={m.peakBrake === null ? "—" : `${Math.round(m.peakBrake * 100)}%`}
                      delta={d ? fmtValueDelta(d.peakBrake === null ? null : d.peakBrake * 100, "%") : ""}
                    />
                    <Cell value={fmtM(m.turnIn)} delta={d ? fmtDistDelta(d.turnIn, t) : ""} />
                    <Cell
                      value={m.minSpeed === null ? "—" : `${Math.round(m.minSpeed)} km/h @ ${fmtM(m.minSpeedAt)}`}
                      delta={d ? fmtValueDelta(d.minSpeed, " km/h") : ""}
                    />
                    <Cell value={fmtM(m.throttleOn)} delta={d ? fmtDistDelta(d.throttleOn, t) : ""} />
                    <Cell
                      value={`${fmtM(m.fullThrottle)}${m.pickupLength === null ? "" : ` (${Math.round(m.pickupLength)} m)`}`}
                      delta={
                        d
                          ? [fmtDistDelta(d.fullThrottle, t), fmtDistDelta(d.pickupLength, t, ["longer", "shorter"])]
                              .filter(Boolean)
                              .join(" · ")
                          : ""
                      }
                    />
                    <td className="py-1.5 pr-4 align-top font-mono text-xs text-neutral-200">
                      {m.shifts.length === 0
                        ? "—"
                        : m.shifts.map((s, k) => {
                            const sd = d ? d.shifts[k] ?? null : null;
                            return (
                              <div key={k}>
                                {s.from}→{s.to} @ {fmtM(s.at)}
                                {sd !== null && <span className="ml-1 text-sky-300">({fmtDistDelta(sd, t)})</span>}
                              </div>
                            );
                          })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </div>
  );
}
