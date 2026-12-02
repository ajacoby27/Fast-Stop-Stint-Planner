// Driving metrics inside a track segment, and differences vs a reference lap.
// All distances are metres along the lap (axis.dist); brake/throttle are 0–1.

export const BRAKE_ON = 0.05;
export const TURN_IN_FRACTION = 0.2;
export const THROTTLE_ON = 0.05;
export const THROTTLE_FULL = 0.98;

export interface SegmentRange {
  start_m: number;
  end_m: number;
}

export interface LapChannels {
  dist: number[];
  speed?: number[];
  throttle?: number[];
  brake?: number[];
  gear?: number[];
  steering?: number[];
}

export interface Shift {
  from: number;
  to: number;
  at: number;
}

export interface SegmentMetrics {
  brakePoint: number | null;
  peakBrake: number | null;
  peakBrakeAt: number | null;
  turnIn: number | null;
  minSpeed: number | null;
  minSpeedAt: number | null;
  throttleOn: number | null;
  fullThrottle: number | null;
  pickupLength: number | null;
  shifts: Shift[];
}

export interface MetricDeltas {
  brakePoint: number | null;
  peakBrake: number | null;
  turnIn: number | null;
  minSpeed: number | null;
  throttleOn: number | null;
  fullThrottle: number | null;
  pickupLength: number | null;
  shifts: (number | null)[];
}

/**
 * Index where the lap begins. LapDist wraps from ~track length back to 0, and real laps
 * often start with a few samples still near the track length; those precede this index.
 */
export function lapStartIndex(dist: number[]): number {
  let maxD = 0;
  for (const d of dist) maxD = Math.max(maxD, d);
  const limit = Math.floor(dist.length / 10);
  for (let i = 1; i <= limit; i++) {
    if (dist[i]! < dist[i - 1]! - 0.5 * maxD) return i;
  }
  return 0;
}

export function segmentIndices(dist: number[], seg: SegmentRange): number[] {
  const out: number[] = [];
  for (let i = lapStartIndex(dist); i < dist.length; i++) {
    const d = dist[i]!;
    if (d >= seg.start_m && d <= seg.end_m) out.push(i);
  }
  return out;
}

/** Position k (into idx) of the first sample from `from` onward matching pred. */
function firstK(idx: number[], from: number, pred: (i: number) => boolean): number | null {
  for (let k = from; k < idx.length; k++) if (pred(idx[k]!)) return k;
  return null;
}

export function segmentMetrics(lap: LapChannels, seg: SegmentRange): SegmentMetrics {
  const idx = segmentIndices(lap.dist, seg);
  const at = (k: number | null): number | null => (k === null ? null : lap.dist[idx[k]!] ?? null);
  const { brake, steering, speed, throttle, gear } = lap;

  const kBrake = brake ? firstK(idx, 0, (i) => (brake[i] ?? 0) >= BRAKE_ON) : null;
  let peakBrake: number | null = null;
  let peakBrakeAt: number | null = null;
  if (brake && kBrake !== null) {
    for (const i of idx) {
      const v = brake[i] ?? 0;
      if (peakBrake === null || v > peakBrake) {
        peakBrake = v;
        peakBrakeAt = lap.dist[i] ?? null;
      }
    }
  }

  let turnIn: number | null = null;
  if (steering && idx.length > 0) {
    let maxAbs = 0;
    for (const i of idx) maxAbs = Math.max(maxAbs, Math.abs(steering[i] ?? 0));
    if (maxAbs > 0) turnIn = at(firstK(idx, 0, (i) => Math.abs(steering[i] ?? 0) >= TURN_IN_FRACTION * maxAbs));
  }

  let kMin: number | null = null;
  if (speed) {
    for (let k = 0; k < idx.length; k++) {
      const v = speed[idx[k]!] ?? Infinity;
      if (kMin === null || v < (speed[idx[kMin]!] ?? Infinity)) kMin = k;
    }
  }
  const minSpeed = kMin === null || !speed ? null : speed[idx[kMin]!] ?? null;

  const kOn = throttle ? firstK(idx, kMin ?? 0, (i) => (throttle[i] ?? 0) >= THROTTLE_ON) : null;
  const kFull = throttle && kOn !== null ? firstK(idx, kOn, (i) => (throttle[i] ?? 0) >= THROTTLE_FULL) : null;
  const throttleOn = at(kOn);
  const fullThrottle = at(kFull);

  const shifts: Shift[] = [];
  if (gear) {
    for (let k = 1; k < idx.length; k++) {
      if (idx[k]! !== idx[k - 1]! + 1) continue; // only adjacent samples
      const a = gear[idx[k - 1]!] ?? 0;
      const b = gear[idx[k]!] ?? 0;
      if (a >= 1 && b >= 1 && a !== b) shifts.push({ from: a, to: b, at: lap.dist[idx[k]!]! });
    }
  }

  return {
    brakePoint: at(kBrake),
    peakBrake,
    peakBrakeAt,
    turnIn,
    minSpeed,
    minSpeedAt: at(kMin),
    throttleOn,
    fullThrottle,
    pickupLength: throttleOn !== null && fullThrottle !== null ? fullThrottle - throttleOn : null,
    shifts,
  };
}

const diff = (a: number | null, b: number | null): number | null => (a === null || b === null ? null : a - b);

/** Lap minus reference. Shifts match the n-th same from→to change of each lap. */
export function compareMetrics(ref: SegmentMetrics, lap: SegmentMetrics): MetricDeltas {
  const seen = new Map<string, number>();
  const shifts = lap.shifts.map((s) => {
    const key = `${s.from}>${s.to}`;
    const n = seen.get(key) ?? 0;
    seen.set(key, n + 1);
    const match = ref.shifts.filter((r) => r.from === s.from && r.to === s.to)[n];
    return match ? s.at - match.at : null;
  });
  return {
    brakePoint: diff(lap.brakePoint, ref.brakePoint),
    peakBrake: diff(lap.peakBrake, ref.peakBrake),
    turnIn: diff(lap.turnIn, ref.turnIn),
    minSpeed: diff(lap.minSpeed, ref.minSpeed),
    throttleOn: diff(lap.throttleOn, ref.throttleOn),
    fullThrottle: diff(lap.fullThrottle, ref.fullThrottle),
    pickupLength: diff(lap.pickupLength, ref.pickupLength),
    shifts,
  };
}

type T = (key: string) => string;

export function fmtM(m: number | null): string {
  return m === null ? "—" : `${Math.round(m).toLocaleString("en-US")} m`;
}

export function fmtDistDelta(dm: number | null, t: T, words: [string, string] = ["later", "earlier"]): string {
  if (dm === null) return "";
  if (Math.abs(dm) < 0.5) return t("same");
  return `${dm > 0 ? "+" : "−"}${Math.round(Math.abs(dm))} m ${t(dm > 0 ? words[0] : words[1])}`;
}

export function fmtValueDelta(v: number | null, unit: string, decimals = 0): string {
  if (v === null) return "";
  const r = Number(v.toFixed(decimals));
  const sign = r > 0 ? "+" : r < 0 ? "−" : "±";
  return `${sign}${Math.abs(r).toFixed(decimals)}${unit}`;
}
