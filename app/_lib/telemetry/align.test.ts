import { describe, it, expect } from "vitest";
import { interpAtDist, deltaSeries, nearestIndex } from "./align";

describe("interpAtDist", () => {
  const dist = [0, 100, 200];
  const vals = [0, 10, 30];
  it("interpolates linearly", () => {
    expect(interpAtDist(dist, vals, 50)).toBe(5);
    expect(interpAtDist(dist, vals, 150)).toBe(20);
  });
  it("clamps outside the range", () => {
    expect(interpAtDist(dist, vals, -5)).toBe(0);
    expect(interpAtDist(dist, vals, 999)).toBe(30);
  });
  it("returns NaN for empty input", () => {
    expect(interpAtDist([], [], 1)).toBeNaN();
  });
});

describe("deltaSeries", () => {
  it("is lap time minus reference time at the same distance (+ = slower)", () => {
    const ref = { dist: [0, 100, 200], time: [0, 10, 20] };
    const lap = { dist: [0, 100, 200], time: [0, 11, 21.5] };
    expect(deltaSeries(ref, lap)).toEqual([0, 1, 1.5]);
  });
});

describe("nearestIndex", () => {
  it("finds the closest sample", () => {
    expect(nearestIndex([0, 10, 20, 30], 14)).toBe(1);
    expect(nearestIndex([0, 10, 20, 30], 16)).toBe(2);
    expect(nearestIndex([0, 10, 20, 30], -3)).toBe(0);
    expect(nearestIndex([0, 10, 20, 30], 99)).toBe(3);
  });
});
