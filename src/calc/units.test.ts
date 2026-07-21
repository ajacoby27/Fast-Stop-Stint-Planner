import { describe, it, expect } from "vitest";
import { parseLapTime, formatLapTime } from "./units";
import { litersToGallons, gallonsToLiters } from "./units";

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
  it("returns NaN for three-part time like 1:2:3", () => {
    expect(Number.isNaN(parseLapTime("1:2:3"))).toBe(true);
  });
  it("returns NaN for trailing colon like 1:", () => {
    expect(Number.isNaN(parseLapTime("1:"))).toBe(true);
  });
  it("returns NaN for leading colon like :30", () => {
    expect(Number.isNaN(parseLapTime(":30"))).toBe(true);
  });
});

describe("formatLapTime", () => {
  it("formats seconds to m:ss.mmm", () => {
    expect(formatLapTime(105.3)).toBe("1:45.300");
  });
  it("pads seconds below ten", () => {
    expect(formatLapTime(65)).toBe("1:05.000");
  });

  // IMPORTANT 3: rounding boundary — seconds must not reach 60
  it("rounds to nearest millisecond before splitting minutes/seconds (no 1:60.000)", () => {
    expect(formatLapTime(119.9996)).toBe("2:00.000");
  });
  it("rounds up at 999.6ms boundary within a minute", () => {
    expect(formatLapTime(59.9996)).toBe("1:00.000");
  });

  // IMPORTANT 4: negative input clamps to 0:00.000
  it("clamps negative input to 0:00.000", () => {
    expect(formatLapTime(-5)).toBe("0:00.000");
  });
});

describe("fuel conversion (US gallons)", () => {
  it("converts liters to gallons", () => {
    expect(litersToGallons(10)).toBeCloseTo(2.64172, 4);
  });
  it("converts gallons to liters", () => {
    expect(gallonsToLiters(2.64172)).toBeCloseTo(10, 4);
  });
  it("round-trips", () => {
    expect(gallonsToLiters(litersToGallons(37.9))).toBeCloseTo(37.9, 6);
  });
});
