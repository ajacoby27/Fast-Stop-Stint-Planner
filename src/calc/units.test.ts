import { describe, it, expect } from "vitest";
import { parseLapTime, formatLapTime } from "./units";

describe("parseLapTime", () => {
  it("parses m:ss.mmm", () => {
    expect(parseLapTime("1:45.300")).toBeCloseTo(105.3, 3);
  });
  it("parses bare seconds", () => {
    expect(parseLapTime("105.3")).toBeCloseTo(105.3, 3);
  });
  it("returns NaN for garbage", () => {
    expect(Number.isNaN(parseLapTime("abc"))).toBe(true);
  });
});

describe("formatLapTime", () => {
  it("formats seconds to m:ss.mmm", () => {
    expect(formatLapTime(105.3)).toBe("1:45.300");
  });
  it("pads seconds below ten", () => {
    expect(formatLapTime(65)).toBe("1:05.000");
  });
});
