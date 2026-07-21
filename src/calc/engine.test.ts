import { describe, it, expect } from "vitest";
import { maxStintLaps } from "./engine";
import type { PlanInput } from "./types";

const base: PlanInput = {
  race: { kind: "fixed-lap", laps: 50 },
  lapTimeS: 100,
  fuelPerLapL: 3,
  tankCapacityL: 90,
  pitLossS: 25,
  refuelRateLps: 2.5,
  tyreChangeS: 0,
  changeTyres: false,
};

describe("maxStintLaps", () => {
  it("is fuel-limited by default", () => {
    expect(maxStintLaps(base)).toBe(30); // floor(90/3)
  });
  it("ignores tyre life when not changing tyres", () => {
    expect(maxStintLaps({ ...base, tyreLifeLaps: 12 })).toBe(30);
  });
  it("caps at tyre life when changing tyres", () => {
    expect(maxStintLaps({ ...base, changeTyres: true, tyreLifeLaps: 12 })).toBe(12);
  });
});
