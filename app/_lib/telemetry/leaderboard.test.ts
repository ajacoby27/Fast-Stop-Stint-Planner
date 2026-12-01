import { describe, it, expect } from "vitest";
import type { LapRow } from "./types";
import { combos, comboKey, leaderboard, meVsFastest, compareToMyBest, fmtLapMs, fmtGapMs, fmtSectorMs } from "./leaderboard";

function lap(p: Partial<LapRow> & { id: string; user_id: string; lap_time_ms: number }): LapRow {
  return {
    driver_name: p.user_id.toUpperCase(),
    car: "car1",
    car_name: "Car One",
    track: "trk|Full",
    track_name: "Track",
    session_type: "practice",
    lap_number: 1,
    sectors_ms: [],
    is_session_best: false,
    storage_path: `${p.user_id}/${p.id}.json.gz`,
    driven_at: "2026-12-01T10:00:00+00:00",
    ...p,
  };
}

const rows: LapRow[] = [
  lap({ id: "a1", user_id: "me", lap_time_ms: 101000, sectors_ms: [30000, 40000, 31000] }),
  lap({ id: "a2", user_id: "me", lap_time_ms: 100500, sectors_ms: [30500, 39000, 31000] }),
  lap({ id: "b1", user_id: "bob", lap_time_ms: 100000, sectors_ms: [29000, 40000, 31000] }),
  lap({ id: "b2", user_id: "bob", lap_time_ms: 99000, session_type: "qualify", sectors_ms: [28000, 40000, 31000] }),
  lap({ id: "c1", user_id: "cy", lap_time_ms: 95000, car: "car2", car_name: "Car Two", driven_at: "2026-12-02T10:00:00+00:00" }),
];

describe("combos", () => {
  it("groups by car+track, most recently driven first, with lap counts", () => {
    const c = combos(rows);
    expect(c.map((x) => x.key)).toEqual(["car2::trk|Full", "car1::trk|Full"]);
    expect(c[1]).toMatchObject({ carName: "Car One", trackName: "Track", lapCount: 4 });
  });
});

describe("leaderboard", () => {
  const key = comboKey({ car: "car1", track: "trk|Full" });

  it("one entry per driver with their best lap, sorted, with gaps", () => {
    const { entries } = leaderboard(rows, key, "all", "me");
    expect(entries.map((e) => e.userId)).toEqual(["bob", "me"]);
    expect(entries[0]!.best.id).toBe("b2");
    expect(entries[0]!.gapMs).toBe(0);
    expect(entries[1]!.best.id).toBe("a2");
    expect(entries[1]!.gapMs).toBe(1500);
    expect(entries[1]!.isMe).toBe(true);
    expect(entries[1]!.laps.map((l) => l.id)).toEqual(["a2", "a1"]);
  });

  it("filters by session type", () => {
    const { entries } = leaderboard(rows, key, "practice", "me");
    expect(entries[0]!.best.id).toBe("b1");
  });

  it("finds the fastest time in each sector across best laps", () => {
    const { fastestSectors } = leaderboard(rows, key, "practice", "me");
    expect(fastestSectors).toEqual([29000, 39000, 31000]);
  });

  it("is empty for an unknown combo", () => {
    expect(leaderboard(rows, "x::y", "all", "me")).toEqual({ entries: [], fastestSectors: [] });
  });
});

describe("compare picks", () => {
  const key = comboKey({ car: "car1", track: "trk|Full" });

  it("meVsFastest = my best vs the fastest teammate", () => {
    const { entries } = leaderboard(rows, key, "all", "me");
    expect(meVsFastest(entries)).toEqual(["a2", "b2"]);
  });

  it("meVsFastest uses the next teammate when I'm P1", () => {
    const { entries } = leaderboard(rows, key, "all", "bob");
    expect(meVsFastest(entries)).toEqual(["b2", "a2"]);
  });

  it("meVsFastest is null without me or without a teammate", () => {
    expect(meVsFastest(leaderboard(rows, key, "all", "nobody").entries)).toBeNull();
    expect(meVsFastest(leaderboard(rows, "car2::trk|Full", "all", "cy").entries)).toBeNull();
  });

  it("compareToMyBest puts my best first, or just the lap if it is mine/I have none", () => {
    const { entries } = leaderboard(rows, key, "all", "me");
    expect(compareToMyBest(entries, "b1")).toEqual(["a2", "b1"]);
    expect(compareToMyBest(entries, "a2")).toEqual(["a2"]);
    expect(compareToMyBest(leaderboard(rows, key, "all", "nobody").entries, "b1")).toEqual(["b1"]);
  });
});

describe("formatting", () => {
  it("formats lap times, gaps and sectors", () => {
    expect(fmtLapMs(100500)).toBe("1:40.500");
    expect(fmtLapMs(59007)).toBe("0:59.007");
    expect(fmtGapMs(0)).toBe("—");
    expect(fmtGapMs(1500)).toBe("+1.500");
    expect(fmtSectorMs(29000)).toBe("29.000");
  });
});
