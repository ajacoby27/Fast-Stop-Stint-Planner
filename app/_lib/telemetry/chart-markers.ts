// On-chart markers for the metrics found inside each track segment.
import { nearestIndex, interpAtDist } from "./align";
import { segmentMetrics, compareMetrics, type LapChannels, type SegmentRange } from "./segment-metrics";

export type MarkerChannel = "speed" | "throttle" | "brake" | "gear" | "steering";
export interface ChartMarker { x: number; y: number; color: string; dir: "up" | "down"; label: string }
export interface MarkerLap { color: string; lap: LapChannels }

const MINUS = "−";

export function fmtShortDist(dm: number | null): string {
  if (dm === null) return "";
  if (Math.abs(dm) < 0.5) return "±0 m";
  return `${dm > 0 ? "+" : MINUS}${Math.round(Math.abs(dm))} m`;
}

export function fmtShortValue(v: number | null, unit: string): string {
  if (v === null) return "";
  const r = Math.round(v);
  return `${r > 0 ? "+" : r < 0 ? MINUS : "±"}${Math.abs(r)}${unit}`;
}

const join = (base: string, extra: string): string => (extra ? (base ? `${base} ${extra}` : extra) : base);

export function buildMarkers(segments: SegmentRange[], laps: MarkerLap[]): Record<MarkerChannel, ChartMarker[]> {
  const out: Record<MarkerChannel, ChartMarker[]> = { speed: [], throttle: [], brake: [], gear: [], steering: [] };
  const first = laps[0];
  for (const seg of segments) {
    const ref = first ? segmentMetrics(first.lap, seg) : null;
    laps.forEach((l, i) => {
      const m = segmentMetrics(l.lap, seg);
      const d = i > 0 && ref ? compareMetrics(ref, m) : null;
      const add = (ch: MarkerChannel, x: number | null, dir: "up" | "down", label: string, yOverride?: number) => {
        const vals = l.lap[ch];
        if (x === null || !vals) return;
        const idx = nearestIndex(l.lap.dist, x);
        const y = yOverride ?? vals[idx];
        if (y === undefined) return;
        out[ch].push({ x, y, color: l.color, dir, label });
      };
      if (m.brakePoint !== null && m.peakBrake !== null && m.peakBrakeAt !== null) {
        add("brake", m.brakePoint, "down", d ? fmtShortDist(d.brakePoint) : "");
        add("brake", m.peakBrakeAt, "down", join(`${Math.round(m.peakBrake * 100)}%`, d ? fmtShortValue(d.peakBrake === null ? null : d.peakBrake * 100, "%") : ""), m.peakBrake);
      }
      add("steering", m.turnIn, "down", d ? fmtShortDist(d.turnIn) : "");
      if (m.minSpeed !== null)
        add("speed", m.minSpeedAt, "up", join(`${Math.round(m.minSpeed)} km/h`, d ? fmtShortValue(d.minSpeed, " km/h") : ""), m.minSpeed);
      add("throttle", m.throttleOn, "up", d ? fmtShortDist(d.throttleOn) : "");
      add("throttle", m.fullThrottle, "up", d ? fmtShortDist(d.fullThrottle) : "");
      m.shifts.forEach((s, k) => {
        const dk = d?.shifts[k];
        add("gear", s.at, "down", join(`${s.from}→${s.to}`, dk != null ? fmtShortDist(dk) : ""));
      });
    });
  }
  return out;
}

export function fmtSegmentTime(s: number | null): string {
  if (s === null) return "";
  const r = Math.round(s * 1000) / 1000;
  if (Math.abs(s) < 0.0005 || r === 0) return "±0.000 s";
  return `${r > 0 ? "+" : MINUS}${Math.abs(r).toFixed(3)} s`;
}

/** One marker per segment and non-reference lap at the segment end: time gained/lost inside the segment. */
export function segmentDeltaMarkers(
  segments: SegmentRange[],
  ref: { dist: number[]; time: number[] },
  laps: { color: string; axis: { dist: number[]; time: number[] } }[],
): ChartMarker[] {
  const out: ChartMarker[] = [];
  for (const seg of segments) {
    for (const l of laps) {
      const dStart = interpAtDist(l.axis.dist, l.axis.time, seg.start_m) - interpAtDist(ref.dist, ref.time, seg.start_m);
      const dEnd = interpAtDist(l.axis.dist, l.axis.time, seg.end_m) - interpAtDist(ref.dist, ref.time, seg.end_m);
      const segDelta = dEnd - dStart;
      if (Number.isNaN(dStart) || Number.isNaN(dEnd)) continue;
      out.push({ x: seg.end_m, y: dEnd, color: l.color, dir: "down", label: fmtSegmentTime(segDelta) });
    }
  }
  return out;
}
