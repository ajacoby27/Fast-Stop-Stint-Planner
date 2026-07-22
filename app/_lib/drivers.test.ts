import { describe, it, expect } from "vitest";
import { newDriver, DRIVER_COLORS } from "./drivers";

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
