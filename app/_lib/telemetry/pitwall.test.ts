import { describe, it, expect } from "vitest";
import { isFuelFrame, upsertFrame, frameStatus, checkAgainstPlan, STALE_MS, type FuelFrame } from "./pitwall";

const frame = (o: Partial<FuelFrame> = {}): FuelFrame => ({
  v: 1, userId: "u1", driverName: "Ann", car: "GT3", track: "Spa", sessionType: "Race",
  lap: 9, fuelL: 40, avgPerLapL: 3, lapsLeft: 13.3, lapsRemainInSession: 50, refuelToFinishL: 100,
  onPitRoad: false, onTrack: true, ts: 1000, ...o,
});
const runs = [
  { run: 1, startLap: 1, endLap: 11, fuelPerLapL: 2.9 },
  { run: 2, startLap: 12, endLap: 20, fuelPerLapL: 3 },
];

describe("isFuelFrame", () => {
  it("accepts a valid frame", () => expect(isFuelFrame(frame())).toBe(true));
  it("rejects junk", () => {
    for (const x of [null, 5, "a", {}, { v: 2, userId: "a", ts: 1 }, { v: 1, userId: 3, ts: 1 }, { v: 1, userId: "a", ts: "1" }])
      expect(isFuelFrame(x)).toBe(false);
  });
});

describe("upsertFrame", () => {
  it("keeps newest per user", () => {
    let m = upsertFrame({}, frame({ ts: 5, fuelL: 1 }));
    m = upsertFrame(m, frame({ ts: 3, fuelL: 2 }));
    expect(m.u1?.fuelL).toBe(1);
    m = upsertFrame(m, frame({ ts: 7, fuelL: 3 }));
    expect(m.u1?.fuelL).toBe(3);
    expect(Object.keys(upsertFrame(m, frame({ userId: "u2" })))).toHaveLength(2);
  });
});

describe("frameStatus", () => {
  it("boundaries", () => {
    expect(frameStatus(frame(), 1000 + STALE_MS - 1)).toBe("live");
    expect(frameStatus(frame(), 1000 + STALE_MS)).toBe("stale");
    expect(frameStatus(frame({ onTrack: false }), 2000)).toBe("garage");
    expect(frameStatus(frame({ onTrack: false }), 1000 + STALE_MS)).toBe("stale");
  });
});

describe("checkAgainstPlan", () => {
  it("spare laps and burn delta", () => {
    // lap 9 -> current 10, run 1 ends 11 -> 2 laps to stop; 13.3-2... use lapsLeft 4.3 -> +2.3
    const c = checkAgainstPlan(frame({ lap: 9, lapsLeft: 4.3, avgPerLapL: 3.02 }), runs);
    expect(c).toEqual({ run: 1, plannedFuelPerLapL: 2.9, plannedEndLap: 11, lapsToPlannedStop: 2, spareLaps: 2.3, burnDeltaL: 0.12 });
  });
  it("short case", () => {
    expect(checkAgainstPlan(frame({ lap: 9, lapsLeft: 1 }), runs)?.spareLaps).toBe(-1);
  });
  it("null fields", () => {
    const c = checkAgainstPlan(frame({ lapsLeft: null, avgPerLapL: null }), runs);
    expect(c?.spareLaps).toBeNull();
    expect(c?.burnDeltaL).toBeNull();
  });
  it("picks later run", () => {
    expect(checkAgainstPlan(frame({ lap: 14 }), runs)?.run).toBe(2);
  });
  it("null past last run", () => {
    expect(checkAgainstPlan(frame({ lap: 20 }), runs)).toBeNull();
  });
});
