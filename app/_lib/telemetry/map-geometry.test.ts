import { describe, it, expect } from "vitest";
import {
  originOf, projectLap, fitView, toScreen, toWorld, zoomAt, nearestPoint, markerStep, markers, MARKER_MIN_PX, normalizePicks,
  type GeoPoint,
} from "./map-geometry";

describe("originOf / projectLap", () => {
  it("ignores (0,0) GPS samples and returns null when there is no fix", () => {
    expect(originOf([0, 0], [0, 0])).toBeNull();
    const o = originOf([45, 0, 45.002], [9, 0, 9])!;
    expect(o.lat0).toBeCloseTo(45.001, 6);
    expect(o.lon0).toBeCloseTo(9, 6);
  });

  it("projects to metres, y pointing down, keeping distance", () => {
    const lat = [45.0, 0, 45.001];
    const lon = [9.0, 0, 9.0];
    const o = originOf(lat, lon)!;
    const pts = projectLap(lat, lon, [0, 5, 110], o);
    expect(pts).toHaveLength(2);
    expect(pts[1]!.y - pts[0]!.y).toBeCloseTo(-110.54, 1);
    expect(pts[1]!.x - pts[0]!.x).toBeCloseTo(0, 6);
    expect(pts.map((p) => p.d)).toEqual([0, 110]);
  });
});

describe("view math", () => {
  const square: GeoPoint[] = [
    { x: 0, y: 0, d: 0 },
    { x: 100, y: 0, d: 100 },
    { x: 100, y: 100, d: 200 },
    { x: 0, y: 100, d: 300 },
  ];

  it("fitView fits and centres the bounding box", () => {
    expect(fitView(square, 200, 100, 0)).toEqual({ scale: 1, tx: 50, ty: 0 });
  });

  it("fitView never returns a non-positive or non-finite scale for a tiny or unlaid-out canvas", () => {
    const a = fitView(square, 0, 0);
    expect(Number.isFinite(a.scale)).toBe(true);
    expect(a.scale).toBeGreaterThan(0);
    expect(Number.isFinite(a.tx) && Number.isFinite(a.ty)).toBe(true);
    const b = fitView(square, 10, 10, 16);
    expect(b.scale).toBeGreaterThan(0);
    expect(Number.isFinite(b.scale)).toBe(true);
  });

  it("toWorld inverts toScreen", () => {
    const v = { scale: 2.5, tx: 13, ty: -7 };
    const [sx, sy] = toScreen({ x: 40, y: 60 }, v);
    const [wx, wy] = toWorld(sx, sy, v);
    expect(wx).toBeCloseTo(40, 9);
    expect(wy).toBeCloseTo(60, 9);
  });

  it("zoomAt keeps the point under the mouse still and clamps the scale", () => {
    const v = { scale: 1, tx: 0, ty: 0 };
    const z = zoomAt(v, 30, 40, 2, 0.5, 10);
    expect(z.scale).toBe(2);
    expect(toWorld(30, 40, z)).toEqual(toWorld(30, 40, v));
    expect(zoomAt(v, 0, 0, 100, 0.5, 10).scale).toBe(10);
    expect(zoomAt(v, 0, 0, 0.01, 0.5, 10).scale).toBe(0.5);
  });

  it("nearestPoint finds the closest point within the radius only", () => {
    const v = { scale: 1, tx: 0, ty: 0 };
    expect(nearestPoint(square, v, 98, 3, 12)).toBe(1);
    expect(nearestPoint(square, v, 50, 50, 12)).toBeNull();
  });
});

describe("distance markers", () => {
  it("picks the densest step that keeps markers at least MARKER_MIN_PX apart", () => {
    expect(MARKER_MIN_PX).toBe(60);
    expect(markerStep(3)).toBe(25);
    expect(markerStep(1.5)).toBe(50);
    expect(markerStep(1)).toBe(100);
    expect(markerStep(0.1)).toBe(100);
  });

  it("places a marker at the first point of each step, skipping a leading wrap sample", () => {
    const pts: GeoPoint[] = [
      { x: 0, y: 0, d: 5790 },
      ...Array.from({ length: 251 }, (_, i) => ({ x: i, y: 0, d: i * 10 })),
    ];
    const ms = markers(pts, 100);
    expect(ms.find((m) => m.d === 0)).toEqual({ index: 1, d: 0 });
    expect(ms.find((m) => m.d === 100)).toEqual({ index: 11, d: 100 });
    expect(ms.find((m) => m.d === 200)).toEqual({ index: 21, d: 200 });
    expect(ms.some((m) => m.index === 0)).toBe(false);
  });

  it("a lap ending near 5795 places its last band marker at its real position, not index 0", () => {
    const pts: GeoPoint[] = [
      { x: 0, y: 0, d: 5795 },
      ...Array.from({ length: 580 }, (_, i) => ({ x: i, y: 0, d: i * 10 })),
    ];
    const ms = markers(pts, 100);
    expect(ms.some((m) => m.index === 0)).toBe(false);
    const last = ms[ms.length - 1]!;
    expect(last.d).toBe(5700);
    expect(pts[last.index]!.d).toBe(5700);
  });
});

describe("normalizePicks", () => {
  it("snaps a near-line pick to the lap end when picks are far apart", () => {
    expect(normalizePicks(5300, 10, 5750)).toEqual([5300, 5750]);
    expect(normalizePicks(10, 5300, 5750)).toEqual([5300, 5750]);
  });
  it("orders normal picks", () => {
    expect(normalizePicks(600, 1100, 5750)).toEqual([600, 1100]);
    expect(normalizePicks(1100, 600, 5750)).toEqual([600, 1100]);
  });
  it("snaps a near-end pick to 0 when the segment starts at the line", () => {
    expect(normalizePicks(5745, 600, 5750)).toEqual([0, 600]);
    expect(normalizePicks(600, 5745, 5750)).toEqual([0, 600]);
  });
  it("leaves far-apart picks alone when neither is near the line", () => {
    expect(normalizePicks(3000, 100, 5750)).toEqual([100, 3000]);
  });
});
