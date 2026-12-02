import { describe, it, expect } from "vitest";
import { buildMarkers, fmtShortDist, fmtShortValue, fmtSegmentTime, segmentDeltaMarkers } from "./chart-markers";
import type { LapChannels } from "./segment-metrics";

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

const laps = [{ color: "r", lap: REF }, { color: "o", lap: OTHER }];
const m = (x: number, y: number, color: string, dir: "up" | "down", label: string) => ({ x, y, color, dir, label });

describe("buildMarkers", () => {
  const out = buildMarkers([SEG], laps);
  it("brake", () => expect(out.brake).toEqual([m(300, 0.8, "r", "down", ""), m(350, 0.9, "r", "down", "90%"), m(310, 0.8, "o", "down", "+10 m"), m(360, 0.85, "o", "down", "85% −5%")]));
  it("steering", () => expect(out.steering).toEqual([m(380, 30, "r", "down", ""), m(390, 30, "o", "down", "+10 m")]));
  it("speed", () => expect(out.speed).toEqual([m(500, 80, "r", "up", "80 km/h"), m(500, 82, "o", "up", "82 km/h +2 km/h")]));
  it("throttle", () =>
    expect(out.throttle).toEqual([
      m(520, 0.3, "r", "up", ""), m(560, 1, "r", "up", ""),
      m(530, 0.3, "o", "up", "+10 m"), m(580, 1, "o", "up", "+20 m"),
    ]));
  it("gear", () =>
    expect(out.gear).toEqual([
      m(320, 4, "r", "down", "5→4"), m(400, 3, "r", "down", "4→3"), m(660, 4, "r", "down", "3→4"),
      m(330, 4, "o", "down", "5→4 +10 m"), m(410, 3, "o", "down", "4→3 +10 m"), m(660, 4, "o", "down", "3→4 ±0 m"),
    ]));
  it("no segments gives empty arrays", () =>
    expect(buildMarkers([], laps)).toEqual({ speed: [], throttle: [], brake: [], gear: [], steering: [] }));
  it("skips missing channels", () => {
    const bare: LapChannels = { dist: REF.dist };
    const r = buildMarkers([SEG], [{ color: "r", lap: bare }]);
    expect(Object.values(r).flat()).toEqual([]);
  });
});

describe("short formatters", () => {
  it("fmtShortDist", () => {
    expect(fmtShortDist(null)).toBe("");
    expect(fmtShortDist(0.2)).toBe("±0 m");
    expect(fmtShortDist(10)).toBe("+10 m");
    expect(fmtShortDist(-6.4)).toBe("−6 m");
  });
  it("fmtShortValue", () => {
    expect(fmtShortValue(null, "%")).toBe("");
    expect(fmtShortValue(2, " km/h")).toBe("+2 km/h");
    expect(fmtShortValue(-5, "%")).toBe("−5%");
    expect(fmtShortValue(0, "%")).toBe("±0%");
  });
});

describe("segmentDeltaMarkers", () => {
  const dist = Array.from({ length: 11 }, (_, i) => i * 100);
  const ref = { dist, time: dist.map((d) => d / 50) };
  const mk = (off: number) => ({ color: "o", axis: { dist, time: dist.map((d) => d / 50 + (d > 500 ? off : 0)) } });
  it("gain/loss across the segment", () => {
    const r = segmentDeltaMarkers([{ start_m: 400, end_m: 600 }], ref, [mk(0.2)]);
    expect(r).toHaveLength(1);
    expect(r[0]!.x).toBe(600);
    expect(r[0]!.y).toBeCloseTo(0.2, 6);
    expect(r[0]!.color).toBe("o");
    expect(r[0]!.dir).toBe("down");
    expect(r[0]!.label).toBe("+0.200 s");
  });
  it("zero delta", () => {
    expect(segmentDeltaMarkers([{ start_m: 0, end_m: 300 }], ref, [mk(0.2)])[0]!.label).toBe("±0.000 s");
  });
  it("faster lap", () => {
    expect(segmentDeltaMarkers([{ start_m: 400, end_m: 600 }], ref, [mk(-0.124)])[0]!.label).toBe("−0.124 s");
  });
  it("no segments", () => expect(segmentDeltaMarkers([], ref, [mk(0.2)])).toEqual([]));
});

describe("fmtSegmentTime", () => {
  it("formats", () => {
    expect(fmtSegmentTime(null)).toBe("");
    expect(fmtSegmentTime(0.0004)).toBe("±0.000 s");
    expect(fmtSegmentTime(0.21)).toBe("+0.210 s");
    expect(fmtSegmentTime(-0.124)).toBe("−0.124 s");
  });
});
