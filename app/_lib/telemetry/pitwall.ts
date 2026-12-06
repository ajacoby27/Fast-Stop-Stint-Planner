export interface FuelFrame {
  v: 1;
  userId: string;
  driverName: string | null;
  car: string | null;
  track: string | null;
  sessionType: string | null;
  lap: number | null;
  fuelL: number | null;
  avgPerLapL: number | null;
  lapsLeft: number | null;
  lapsRemainInSession: number | null;
  refuelToFinishL: number | null;
  onPitRoad: boolean;
  onTrack: boolean;
  ts: number;
}

export const STALE_MS = 10_000;

export function isFuelFrame(x: unknown): x is FuelFrame {
  if (typeof x !== "object" || x === null) return false;
  const o = x as Record<string, unknown>;
  return o.v === 1 && typeof o.userId === "string" && typeof o.ts === "number" && Number.isFinite(o.ts);
}

export function upsertFrame(map: Record<string, FuelFrame>, f: FuelFrame): Record<string, FuelFrame> {
  const cur = map[f.userId];
  if (cur && cur.ts > f.ts) return map;
  return { ...map, [f.userId]: f };
}

export function frameStatus(f: FuelFrame, now: number): "live" | "garage" | "stale" {
  if (now - f.ts >= STALE_MS) return "stale";
  if (!f.onTrack) return "garage";
  return "live";
}

export interface PlanCheck {
  run: number;
  plannedFuelPerLapL: number;
  plannedEndLap: number;
  lapsToPlannedStop: number;
  spareLaps: number | null;
  burnDeltaL: number | null;
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const round3 = (n: number) => Math.round(n * 1000) / 1000;

export function checkAgainstPlan(
  f: FuelFrame,
  runs: { run: number; startLap: number; endLap: number; fuelPerLapL: number }[],
): PlanCheck | null {
  const current = (f.lap ?? 0) + 1;
  const r = runs.find((x) => x.startLap <= current && current <= x.endLap);
  if (!r) return null;
  const lapsToPlannedStop = r.endLap - current + 1;
  return {
    run: r.run,
    plannedFuelPerLapL: r.fuelPerLapL,
    plannedEndLap: r.endLap,
    lapsToPlannedStop,
    spareLaps: f.lapsLeft === null ? null : round1(f.lapsLeft - lapsToPlannedStop),
    burnDeltaL: f.avgPerLapL === null ? null : round3(f.avgPerLapL - r.fuelPerLapL),
  };
}
