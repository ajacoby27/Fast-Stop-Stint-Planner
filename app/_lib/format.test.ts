import { describe, it, expect } from "vitest";
import { fuelUnitLabel, formatFuel, formatBigDuration, formatMinSec, formatSeconds } from "./format";

describe("fuelUnitLabel", () => {
  it("labels liters and gallons", () => {
    expect(fuelUnitLabel("liters")).toBe("L");
    expect(fuelUnitLabel("gallons")).toBe("gal");
  });
});

describe("formatFuel", () => {
  it("shows liters to one decimal", () => {
    expect(formatFuel(88.04, "liters")).toBe("88.0");
  });
  it("converts liters to gallons for display", () => {
    expect(formatFuel(37.854, "gallons")).toBe("10.0");
  });
  it("renders a dash for non-finite fuel", () => {
    expect(formatFuel(NaN, "liters")).toBe("—");
  });
});

describe("formatBigDuration", () => {
  it("formats hours and minutes", () => {
    expect(formatBigDuration(2 * 3600 + 41 * 60)).toBe("2h 41m");
  });
  it("drops hours when under an hour", () => {
    expect(formatBigDuration(19 * 60 + 15)).toBe("19m");
  });
  it("renders a dash for non-finite input", () => {
    expect(formatBigDuration(Infinity)).toBe("—");
  });
});

describe("formatMinSec", () => {
  it("formats mm:ss with padding", () => {
    expect(formatMinSec(52 * 60 + 30)).toBe("52:30");
    expect(formatMinSec(19 * 60 + 5)).toBe("19:05");
  });
});

describe("formatSeconds", () => {
  it("shows bare seconds under a minute", () => {
    expect(formatSeconds(49)).toBe("49s");
  });
  it("shows m:ss at or over a minute", () => {
    expect(formatSeconds(184)).toBe("3:04");
  });
  it("renders a dash for non-finite", () => {
    expect(formatSeconds(NaN)).toBe("—");
  });
});
