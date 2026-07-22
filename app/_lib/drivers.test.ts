import { describe, it, expect } from "vitest";
import { newDriver, DRIVER_COLORS, readableTextColor } from "./drivers";

describe("newDriver", () => {
  it("creates a driver with a unique id and a palette colour", () => {
    const a = newDriver(0);
    const b = newDriver(1);
    expect(a.id).not.toBe(b.id);
    expect(a.color).toBe(DRIVER_COLORS[0]);
    expect(b.color).toBe(DRIVER_COLORS[1]);
    expect(a.name).toBe("");
  });
  it("wraps the colour palette by index", () => {
    const wrapped = newDriver(DRIVER_COLORS.length);
    expect(wrapped.color).toBe(DRIVER_COLORS[0]);
  });
});

describe("readableTextColor", () => {
  it("uses dark text on a light background", () => {
    expect(readableTextColor("#eab308")).toBe("#0a0a0a"); // yellow
    expect(readableTextColor("#ffffff")).toBe("#0a0a0a");
  });
  it("uses light text on a dark background", () => {
    expect(readableTextColor("#000080")).toBe("#f5f5f5"); // navy
    expect(readableTextColor("#000000")).toBe("#f5f5f5");
  });
  it("falls back to dark text for a malformed colour", () => {
    expect(readableTextColor("nope")).toBe("#0a0a0a");
  });
});
