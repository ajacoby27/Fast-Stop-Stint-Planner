import { describe, it, expect } from "vitest";
import { maxStintLaps, serviceTimeS, stopTimeLostS, estimateTotalLaps } from "./engine";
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

describe("serviceTimeS", () => {
  it("is just refuel time when not changing tyres", () => {
    // 60 L at 2.5 L/s = 24 s
    expect(serviceTimeS(60, base)).toBeCloseTo(24, 6);
  });
  it("is the max of refuel and tyre time when changing tyres", () => {
    const t = { ...base, changeTyres: true, tyreChangeS: 30 };
    // refuel 24 s vs tyres 30 s -> 30 s
    expect(serviceTimeS(60, t)).toBeCloseTo(30, 6);
  });
});

describe("stopTimeLostS", () => {
  it("adds pit-lane loss to service time", () => {
    // 24 s service + 25 s pit loss
    expect(stopTimeLostS(60, base)).toBeCloseTo(49, 6);
  });
});

describe("estimateTotalLaps", () => {
  it("returns the given laps for fixed-lap races", () => {
    expect(estimateTotalLaps(base)).toBe(50);
  });

  it("timed race with no stop needed: floor(duration/lap)", () => {
    // 3600 s / 120 s = 30 laps, one full tank (maxStint=30), no stop
    const timed = { ...base, race: { kind: "timed", durationS: 3600 }, lapTimeS: 120 } as PlanInput;
    expect(estimateTotalLaps(timed)).toBe(30);
  });

  it("timed race that forces a stop converges", () => {
    // 7200 s / 120 s = 60 laps ignoring stops; maxStint=30 forces 1 stop.
    // Solver settles at 59 laps (see plan Example C).
    const timed = { ...base, race: { kind: "timed", durationS: 7200 }, lapTimeS: 120 } as PlanInput;
    expect(estimateTotalLaps(timed)).toBe(59);
  });
});
