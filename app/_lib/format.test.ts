import { describe, it, expect } from "vitest";
import { fuelUnitLabel, formatFuel, formatBigDuration, formatMinSec, formatSeconds, formatHMS, formatClock } from "./format";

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

describe("formatHMS", () => {
  it("formats H:MM:SS zero-padded", () => {
    expect(formatHMS(10 * 3600 + 50 * 60)).toBe("10:50:00");
    expect(formatHMS(5 * 60)).toBe("00:05:00");
    expect(formatHMS(3600 + 14 * 60 + 42)).toBe("01:14:42");
  });
  it("renders a dash for non-finite", () => {
    expect(formatHMS(NaN)).toBe("—");
  });
});

describe("formatClock", () => {
  it("formats 24-hour clock", () => {
    expect(formatClock(14 * 3600 + 5 * 60, false)).toBe("14:05:00");
    expect(formatClock(0, false)).toBe("00:00:00");
  });
  it("formats 12-hour clock with AM/PM", () => {
    expect(formatClock(14 * 3600 + 5 * 60, true)).toBe("2:05:00 PM");
    expect(formatClock(0, true)).toBe("12:00:00 AM");
    expect(formatClock(12 * 3600, true)).toBe("12:00:00 PM");
    expect(formatClock(9 * 3600 + 30 * 60, true)).toBe("9:30:00 AM");
  });
  it("wraps past midnight and dashes non-finite", () => {
    expect(formatClock(25 * 3600, false)).toBe("01:00:00");
    expect(formatClock(NaN, true)).toBe("—");
  });
});
