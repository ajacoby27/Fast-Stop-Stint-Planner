import { describe, it, expect } from "vitest";
import {
  lapStartIndex,
  segmentIndices,
  segmentMetrics,
  compareMetrics,
  fmtM,
  fmtDistDelta,
  fmtValueDelta,
  type LapChannels,
} from "./segment-metrics";

// Synthetic laps sampled every 10 m from 0 to 1000 m.
const DIST = Array.from({ length: 101 }, (_, i) => i * 10);

function lap(o: {
  brakeFrom: number; brakeTo: number; peakAt: number; peak: number;
  steerFrom: number; speedAdd: number;
  throttleOff: number; throttleOn: number; throttleFull: number;
  shiftA: number; shiftB: number; shiftC: number;
}): LapChannels {
  return {
    dist: DIST,
    brake: DIST.map((d) => (d >= o.brakeFrom && d <= o.brakeTo ? (d === o.peakAt ? o.peak : 0.8) : 0)),
    steering: DIST.map((d) => (d >= o.steerFrom && d <= 600 ? 30 : 0)),
    speed: DIST.map((d) => (d <= 500 ? 200 - (d / 500) * 120 : 80 + ((d - 500) / 500) * 120) + o.speedAdd),
    throttle: DIST.map((d) => (d < o.throttleOff ? 1 : d < o.throttleOn ? 0 : d < o.throttleFull ? 0.3 : 1)),
    gear: DIST.map((d) => (d < o.shiftA ? 5 : d < o.shiftB ? 4 : d < o.shiftC ? 3 : 4)),
  };
}

const REF = lap({ brakeFrom: 300, brakeTo: 400, peakAt: 350, peak: 0.9, steerFrom: 380, speedAdd: 0, throttleOff: 290, throttleOn: 520, throttleFull: 560, shiftA: 320, shiftB: 400, shiftC: 660 });
const OTHER = lap({ brakeFrom: 310, brakeTo: 410, peakAt: 360, peak: 0.85, steerFrom: 390, speedAdd: 2, throttleOff: 300, throttleOn: 530, throttleFull: 580, shiftA: 330, shiftB: 410, shiftC: 660 });
const SEG = { start_m: 200, end_m: 800 };

describe("segmentIndices", () => {
  it("includes both ends of the range", () => {
    expect(segmentIndices([0, 100, 200, 300], { start_m: 100, end_m: 200 })).toEqual([1, 2]);
  });

  // Wrap samples need a lap of >= 20 samples: lapStartIndex only scans the first 10% of samples.
  const WRAP = [5785, 5790, ...Array.from({ length: 18 }, (_, i) => i * 10)];
  it("ignores LapDist wrap samples at lap start", () => {
    expect(segmentIndices(WRAP, { start_m: 5780, end_m: 5800 })).toEqual([]);
    expect(segmentIndices(WRAP, { start_m: 0, end_m: 10 })).toEqual([2, 3]);
  });
});

describe("lapStartIndex", () => {
  it("returns the index where LapDist wraps from track length to 0", () => {
    expect(lapStartIndex([5785, 5790, 0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150, 160, 170, 180, 190, 200])).toBe(2);
    expect(lapStartIndex([0, 10, 20])).toBe(0);
  });
});

describe("wrap samples in segmentMetrics", () => {
  // 30 samples: two wrap samples (dist near track length, brake=1, gear=2) then 0..5000 m, then 5780/5795 at lap end.
  const dist = [5785, 5790, ...Array.from({ length: 26 }, (_, i) => i * 200), 5780, 5795];
  const brake = dist.map((_, i) => (i < 2 ? 1 : 0));
  const gear = dist.map((_, i) => (i < 2 ? 2 : 5));
  it("does not report wrap samples as brake point or shifts", () => {
    const m = segmentMetrics({ dist, brake, gear }, { start_m: 5700, end_m: 5800 });
    expect(m.brakePoint).toBeNull();
    expect(m.shifts).toEqual([]);
  });
});

describe("segmentMetrics", () => {
  it("measures every metric inside the segment", () => {
    expect(segmentMetrics(REF, SEG)).toEqual({
      brakePoint: 300,
      peakBrake: 0.9,
      peakBrakeAt: 350,
      turnIn: 380,
      minSpeed: 80,
      minSpeedAt: 500,
      throttleOn: 520,
      fullThrottle: 560,
      pickupLength: 40,
      shifts: [
        { from: 5, to: 4, at: 320 },
        { from: 4, to: 3, at: 400 },
        { from: 3, to: 4, at: 660 },
      ],
    });
  });

  it("returns nulls when nothing happens in the segment", () => {
    const m = segmentMetrics(REF, { start_m: 0, end_m: 250 });
    expect(m.brakePoint).toBeNull();
    expect(m.peakBrake).toBeNull();
    expect(m.peakBrakeAt).toBeNull();
    expect(m.turnIn).toBeNull();
    expect(m.shifts).toEqual([]);
  });

  it("handles missing channels", () => {
    const m = segmentMetrics({ dist: DIST }, SEG);
    expect(m).toEqual({
      brakePoint: null, peakBrake: null, peakBrakeAt: null, turnIn: null, minSpeed: null, minSpeedAt: null,
      throttleOn: null, fullThrottle: null, pickupLength: null, shifts: [],
    });
  });
});

describe("compareMetrics", () => {
  it("gives lap minus reference for every metric", () => {
    const d = compareMetrics(segmentMetrics(REF, SEG), segmentMetrics(OTHER, SEG));
    expect(d.brakePoint).toBe(10);
    expect(d.peakBrake).toBeCloseTo(-0.05, 6);
    expect(d.turnIn).toBe(10);
    expect(d.minSpeed).toBe(2);
    expect(d.throttleOn).toBe(10);
    expect(d.fullThrottle).toBe(20);
    expect(d.pickupLength).toBe(10);
    expect(d.shifts).toEqual([10, 10, 0]);
  });

  it("matches shifts by from→to and order; unmatched shifts are null", () => {
    const ref = { ...segmentMetrics(REF, SEG), shifts: [{ from: 4, to: 3, at: 400 }] };
    const other = { ...segmentMetrics(REF, SEG), shifts: [{ from: 4, to: 3, at: 405 }, { from: 4, to: 3, at: 700 }, { from: 3, to: 2, at: 720 }] };
    expect(compareMetrics(ref, other).shifts).toEqual([5, null, null]);
  });

  it("is null when either side is missing", () => {
    const a = segmentMetrics(REF, { start_m: 0, end_m: 250 });
    const b = segmentMetrics(OTHER, SEG);
    expect(compareMetrics(a, b).brakePoint).toBeNull();
  });
});

describe("formatting", () => {
  const t = (k: string) => k;
  it("formats metres and differences", () => {
    expect(fmtM(1245.4)).toBe("1,245 m");
    expect(fmtM(null)).toBe("—");
    expect(fmtDistDelta(10, t)).toBe("+10 m later");
    expect(fmtDistDelta(-6.2, t)).toBe("−6 m earlier");
    expect(fmtDistDelta(0.2, t)).toBe("same");
    expect(fmtDistDelta(null, t)).toBe("");
    expect(fmtDistDelta(15, t, ["longer", "shorter"])).toBe("+15 m longer");
    expect(fmtValueDelta(2, " km/h")).toBe("+2 km/h");
    expect(fmtValueDelta(-5, "%")).toBe("−5%");
    expect(fmtValueDelta(0, "%")).toBe("±0%");
    expect(fmtValueDelta(null, "%")).toBe("");
  });
});
