import { describe, it, expect } from "vitest";
import { maxStintLaps, serviceTimeS, stopTimeLostS, estimateTotalLaps, planStints } from "./engine";
import type { PlanInput } from "./types";

const base: PlanInput = {
  race: { kind: "fixed-lap", laps: 50 },
  lapTimeS: 100,
  fuelPerLapL: 3,
  tankCapacityL: 90,
  pitLaneTransitS: 25,
  refuelRateLps: 2.5,
  tyreChangeS: 0,
  changeTyres: false,
  fuelMarginLaps: 0,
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

describe("planStints (fixed-lap, Example A)", () => {
  // laps 50, lap 100s, 3 L/lap, tank 90 (maxStint 30), pit-lane 25, refuel 2.5
  const plan = planStints(base);

  it("splits into two stints of 30 and 20 laps", () => {
    expect(plan.stints.map((s) => s.laps)).toEqual([30, 20]);
  });
  it("has one pit stop", () => {
    expect(plan.pitStops).toBe(1);
  });
  it("numbers laps contiguously", () => {
    expect(plan.stints[0]).toMatchObject({ startLap: 1, endLap: 30 });
    expect(plan.stints[1]).toMatchObject({ startLap: 31, endLap: 50 });
  });
  it("adds only the next stint's fuel at the stop (fuel to the end)", () => {
    expect(plan.stints[0]!.fuelAddedL).toBe(0);   // start of race
    expect(plan.stints[1]!.fuelAddedL).toBeCloseTo(60, 6); // 20 laps * 3 L
  });
  it("totals fuel as total laps * fuel per lap", () => {
    expect(plan.totalFuelL).toBeCloseTo(150, 6); // 50 * 3
  });
  it("estimated total time = driving + stop time", () => {
    // 50*100 + (60/2.5 + 25) = 5000 + 49 = 5049
    expect(plan.estimatedTotalTimeS).toBeCloseTo(5049, 6);
  });
  it("reports final-stint fuel margin in laps", () => {
    expect(plan.finalStintFuelMarginLaps).toBe(10); // 30 - 20
  });
  it("is feasible", () => {
    expect(plan.feasible).toBe(true);
  });
});

describe("planStints (single stint, no stop)", () => {
  it("makes one stint and zero stops when the race fits a tank", () => {
    const plan = planStints({ ...base, race: { kind: "fixed-lap", laps: 25 } });
    expect(plan.stints.map((s) => s.laps)).toEqual([25]);
    expect(plan.pitStops).toBe(0);
    expect(plan.finalStintFuelMarginLaps).toBe(5); // 30 - 25
  });
});

describe("planStints feasibility", () => {
  it("is infeasible when the tank cannot cover one lap", () => {
    const plan = planStints({ ...base, tankCapacityL: 2, fuelPerLapL: 3 });
    expect(plan.feasible).toBe(false);
    expect(plan.stints).toHaveLength(0);
    expect(plan.warnings.join(" ")).toMatch(/single lap/i);
  });

  it("is infeasible for a timed race shorter than one lap", () => {
    const plan = planStints({
      ...base,
      race: { kind: "timed", durationS: 30 },
      lapTimeS: 120,
    });
    expect(plan.feasible).toBe(false);
    expect(plan.warnings.join(" ")).toMatch(/shorter than one lap/i);
  });

  it("timed Example C: 59 laps across two stints", () => {
    const plan = planStints({
      ...base,
      race: { kind: "timed", durationS: 7200 },
      lapTimeS: 120,
    });
    expect(plan.totalLaps).toBe(59);
    expect(plan.stints.map((s) => s.laps)).toEqual([30, 29]);
    expect(plan.pitStops).toBe(1);
    expect(plan.finalStintFuelMarginLaps).toBe(1);
  });
});

// CRITICAL 1: timed solver oscillation
describe("estimateTotalLaps — timed solver convergence (CRITICAL 1)", () => {
  it("returns the feasible lower value (30) when solver would oscillate between 30 and 31", () => {
    // 3720s / 120s = 31 ignoring stops; but 1 stop at repStopS=61s leaves
    // floor((3720-61)/120)=30 laps, so 31 is infeasible — must return 30.
    const timed: PlanInput = {
      race: { kind: "timed", durationS: 3720 },
      lapTimeS: 120,
      fuelPerLapL: 3,
      tankCapacityL: 90,
      pitLaneTransitS: 25,
      refuelRateLps: 2.5,
      tyreChangeS: 0,
      changeTyres: false,
      fuelMarginLaps: 0,
    };
    expect(estimateTotalLaps(timed)).toBe(30);
  });
});

// CRITICAL 2: divide-by-zero / non-finite inputs
describe("planStints — non-positive input guard (CRITICAL 2)", () => {
  it("returns infeasible for fuelPerLapL=0 with no Infinity/NaN fields", () => {
    const plan = planStints({ ...base, fuelPerLapL: 0 });
    expect(plan.feasible).toBe(false);
    expect(plan.stints).toHaveLength(0);
    expect(plan.warnings.join(" ")).toMatch(/fuelPerLapL/i);
    for (const v of [plan.totalLaps, plan.pitStops, plan.totalFuelL, plan.estimatedTotalTimeS, plan.finalStintFuelMarginLaps]) {
      expect(Number.isFinite(v)).toBe(true);
    }
  });

  it("returns infeasible for refuelRateLps=0 with no Infinity/NaN fields", () => {
    const plan = planStints({ ...base, refuelRateLps: 0 });
    expect(plan.feasible).toBe(false);
    expect(plan.warnings.join(" ")).toMatch(/refuelRateLps/i);
    for (const v of [plan.totalLaps, plan.pitStops, plan.totalFuelL, plan.estimatedTotalTimeS, plan.finalStintFuelMarginLaps]) {
      expect(Number.isFinite(v)).toBe(true);
    }
  });

  it("returns infeasible for lapTimeS=0 with no Infinity/NaN fields", () => {
    const plan = planStints({ ...base, lapTimeS: 0 });
    expect(plan.feasible).toBe(false);
    expect(plan.warnings.join(" ")).toMatch(/lapTimeS/i);
    for (const v of [plan.totalLaps, plan.pitStops, plan.totalFuelL, plan.estimatedTotalTimeS, plan.finalStintFuelMarginLaps]) {
      expect(Number.isFinite(v)).toBe(true);
    }
  });
});

// Test gap: tyre-limited plan
describe("planStints — tyre-limited stints", () => {
  it("caps stints at tyreLifeLaps when changeTyres is true", () => {
    // 30-lap race, tyre life 12 laps, tank huge → stints [12, 12, 6], 2 stops
    const plan = planStints({
      ...base,
      race: { kind: "fixed-lap", laps: 30 },
      changeTyres: true,
      tyreLifeLaps: 12,
      tankCapacityL: 90,
      fuelPerLapL: 3,
    });
    expect(plan.stints.map((s) => s.laps)).toEqual([12, 12, 6]);
    expect(plan.pitStops).toBe(2);
    expect(plan.feasible).toBe(true);
  });
});

// FIX 1: exact binary-search solver for timed lap count (under-counting bug)
describe("estimateTotalLaps — binary-search exact solver (FIX 1)", () => {
  it("returns 20 for durationS=1273 (was returning 19)", () => {
    // Hand-verify: maxStint = floor(60/3) = 20
    // 20 laps: stops = max(0, ceil(20/20)-1) = 0; drivable = 1273; cap = floor(1273/60) = 21 >= 20 → feasible
    // 21 laps: stops = max(0, ceil(21/20)-1) = 1; repStop = 20*3/1.5+40 = 80; drivable = 1273-80 = 1193; cap = floor(1193/60) = 19 < 21 → infeasible
    // → answer is 20
    const timed: PlanInput = {
      race: { kind: "timed", durationS: 1273 },
      lapTimeS: 60,
      fuelPerLapL: 3,
      tankCapacityL: 60,
      pitLaneTransitS: 40,
      refuelRateLps: 1.5,
      tyreChangeS: 0,
      changeTyres: false,
      fuelMarginLaps: 0,
    };
    expect(estimateTotalLaps(timed)).toBe(20);
  });
});

// FIX 2: reject non-finite inputs in planStints (Infinity guard)
describe("planStints — reject Infinity inputs (FIX 2)", () => {
  it("returns infeasible for tankCapacityL=Infinity with no Infinity/NaN outputs", () => {
    const plan = planStints({ ...base, tankCapacityL: Infinity });
    expect(plan.feasible).toBe(false);
    expect(plan.stints).toHaveLength(0);
    expect(plan.warnings.length).toBeGreaterThan(0);
    expect(Number.isFinite(plan.finalStintFuelMarginLaps)).toBe(true);
    expect(Number.isFinite(plan.estimatedTotalTimeS)).toBe(true);
  });

  it("returns infeasible for lapTimeS=Infinity with no Infinity/NaN outputs", () => {
    const plan = planStints({ ...base, lapTimeS: Infinity });
    expect(plan.feasible).toBe(false);
    expect(plan.stints).toHaveLength(0);
    expect(plan.warnings.length).toBeGreaterThan(0);
    expect(Number.isFinite(plan.finalStintFuelMarginLaps)).toBe(true);
    expect(Number.isFinite(plan.estimatedTotalTimeS)).toBe(true);
  });
});

// Test gap: changeTyres=true stop where tyre time exceeds refuel time
describe("planStints — tyre-change stop service time", () => {
  it("uses tyreChangeS when it exceeds refuel time, tyresChanged=true, total time reflects it", () => {
    // 30-lap race, tyre life 20 laps → stints [20, 10], 1 stop
    // Stop: refuel 10 laps * 3 L = 30 L @ 2.5 L/s = 12s; tyreChangeS=40 → max=40; + pit-lane=25 → 65s stop
    const plan = planStints({
      ...base,
      race: { kind: "fixed-lap", laps: 30 },
      changeTyres: true,
      tyreLifeLaps: 20,
      tyreChangeS: 40,
      tankCapacityL: 90,
      fuelPerLapL: 3,
      lapTimeS: 100,
      pitLaneTransitS: 25,
      refuelRateLps: 2.5,
    });
    expect(plan.feasible).toBe(true);
    expect(plan.stints.map((s) => s.laps)).toEqual([20, 10]);
    expect(plan.stints[1]!.tyresChanged).toBe(true);
    // estimatedTotalTimeS = 30*100 + (max(12,40) + 25) = 3000 + 65 = 3065
    expect(plan.estimatedTotalTimeS).toBeCloseTo(3065, 6);
  });
});

describe("fuel margin", () => {
  it("shrinks usable stint length by the margin laps", () => {
    // tank 90 / 3 = 30 fuel-limited; margin 2 -> 28 usable
    expect(maxStintLaps({ ...base, fuelMarginLaps: 2 })).toBe(28);
  });

  it("never drops usable stint below 1 lap", () => {
    expect(maxStintLaps({ ...base, fuelMarginLaps: 100 })).toBe(1);
  });

  it("includes the reserve in total fuel", () => {
    // 50 laps * 3 = 150 burn; margin 1 lap * 3 = 3 reserve -> 153
    const plan = planStints({ ...base, fuelMarginLaps: 1 });
    expect(plan.totalFuelL).toBeCloseTo(153, 6);
  });

  it("carries the reserve in each stint's start fuel", () => {
    const plan = planStints({ ...base, fuelMarginLaps: 1 });
    // margin 1 -> usable 29; start = burn + reserve
    expect(plan.stints[0]!.fuelStartL).toBeCloseTo(plan.stints[0]!.laps * 3 + 3, 6);
  });

  it("floors a non-integer margin so lap counts stay whole", () => {
    // 30 fuel-limited - floor(1.5)=1 -> 29 usable
    expect(maxStintLaps({ ...base, fuelMarginLaps: 1.5 })).toBe(29);
    const plan = planStints({ ...base, fuelMarginLaps: 1.5 });
    expect(plan.stints.every((s) => Number.isInteger(s.laps))).toBe(true);
    // reserve floored to 1 lap: total = 150 burn + 3 reserve
    expect(plan.totalFuelL).toBeCloseTo(153, 6);
  });
});

describe("pit-stop breakdown", () => {
  const plan = planStints(base); // stints [30,20], stop before stint 2 adds 60 L

  it("computes refuel/tyre/service/pit time for the stop", () => {
    const stop = plan.stints[1]!;
    expect(stop.refuelTimeS).toBeCloseTo(24, 6); // 60 / 2.5
    expect(stop.tyreTimeS).toBe(0);              // changeTyres false
    expect(stop.serviceTimeS).toBeCloseTo(24, 6);
    expect(stop.pitTimeS).toBeCloseTo(49, 6);    // 25 transit + 24
    expect(stop.limiter).toBe("fuel");
  });

  it("zeroes the breakdown for the opening stint", () => {
    const first = plan.stints[0]!;
    expect(first.pitTimeS).toBe(0);
    expect(first.refuelTimeS).toBe(0);
  });

  it("sums total pit time across stops", () => {
    expect(plan.totalPitTimeS).toBeCloseTo(49, 6);
  });

  it("flags a stop as tyre-limited when tyre time exceeds refuel", () => {
    // 30-lap stint refuel = 90/2.5 = 36s; tyreChange 50s > 36 -> tyre-limited
    const p = planStints({ ...base, changeTyres: true, tyreChangeS: 50 });
    const stop = p.stints[1]!;
    expect(stop.limiter).toBe("tyre");
    expect(stop.serviceTimeS).toBeCloseTo(50, 6);
    expect(stop.tyresChanged).toBe(true);
  });
});
