import type { LapRow, SessionFilter } from "./types";

export interface Combo {
  key: string;
  car: string;
  carName: string;
  track: string;
  trackName: string;
  lastDriven: string;
  lapCount: number;
}

export interface LeaderEntry {
  userId: string;
  driverName: string;
  best: LapRow;
  gapMs: number;
  laps: LapRow[];
  isMe: boolean;
}

export function comboKey(r: Pick<LapRow, "car" | "track">): string {
  return `${r.car}::${r.track}`;
}

export function combos(rows: LapRow[]): Combo[] {
  const m = new Map<string, Combo>();
  for (const r of rows) {
    const k = comboKey(r);
    const c = m.get(k);
    if (!c) {
      m.set(k, { key: k, car: r.car, carName: r.car_name, track: r.track, trackName: r.track_name, lastDriven: r.driven_at, lapCount: 1 });
    } else {
      c.lapCount++;
      if (r.driven_at > c.lastDriven) c.lastDriven = r.driven_at;
    }
  }
  return [...m.values()].sort((a, b) => (a.lastDriven < b.lastDriven ? 1 : a.lastDriven > b.lastDriven ? -1 : 0));
}

export function leaderboard(
  rows: LapRow[],
  key: string,
  filter: SessionFilter,
  myUserId: string,
): { entries: LeaderEntry[]; fastestSectors: number[] } {
  const byUser = new Map<string, LapRow[]>();
  for (const r of rows) {
    if (comboKey(r) !== key) continue;
    if (filter !== "all" && r.session_type !== filter) continue;
    const list = byUser.get(r.user_id) ?? [];
    list.push(r);
    byUser.set(r.user_id, list);
  }
  const entries: LeaderEntry[] = [...byUser.entries()]
    .map(([userId, laps]) => {
      const sorted = [...laps].sort((a, b) => a.lap_time_ms - b.lap_time_ms);
      const top = sorted[0]!;
      return { userId, driverName: top.driver_name, best: top, gapMs: 0, laps: sorted, isMe: userId === myUserId };
    })
    .sort((a, b) => a.best.lap_time_ms - b.best.lap_time_ms);
  const p1 = entries[0]?.best.lap_time_ms ?? 0;
  for (const e of entries) e.gapMs = e.best.lap_time_ms - p1;
  const n = Math.max(0, ...entries.map((e) => e.best.sectors_ms.length));
  const fastestSectors = Array.from({ length: n }, (_, i) =>
    Math.min(...entries.map((e) => e.best.sectors_ms[i] ?? Infinity)),
  );
  return { entries, fastestSectors };
}

/** My best lap vs the fastest teammate (the next one if I'm P1). */
export function meVsFastest(entries: LeaderEntry[]): string[] | null {
  const me = entries.find((e) => e.isMe);
  const other = entries.find((e) => !e.isMe);
  return me && other ? [me.best.id, other.best.id] : null;
}

export function compareToMyBest(entries: LeaderEntry[], lapId: string): string[] {
  const me = entries.find((e) => e.isMe);
  return !me || me.best.id === lapId ? [lapId] : [me.best.id, lapId];
}

export function fmtLapMs(ms: number): string {
  const m = Math.floor(ms / 60000);
  const s = (ms - m * 60000) / 1000;
  return `${m}:${s.toFixed(3).padStart(6, "0")}`;
}

export function fmtGapMs(ms: number): string {
  return ms === 0 ? "—" : `+${(ms / 1000).toFixed(3)}`;
}

export function fmtSectorMs(ms: number): string {
  return (ms / 1000).toFixed(3);
}
