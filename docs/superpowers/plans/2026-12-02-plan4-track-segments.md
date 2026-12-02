# Plan 4 — Zoomable Track Map, Team Segments & Segment Analysis

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the compare viewer into a corner-by-corner tool: a large zoomable track map with distance markers, team-shared named segments created by clicking two points on the map, a segment analysis table comparing each lap against the reference lap, and a per-lap colour picker.

**Architecture:** A new `segments` table (RLS: members read/create, manager renames/deletes) stores named distance ranges per team and track. All analysis is computed in the browser from the lap blobs the compare view already downloads, via two pure, tested modules: `segment-metrics.ts` (brake point, peak brake, turn-in, min speed, throttle pick-up/full, shifts + deltas vs reference) and `map-geometry.ts` (GPS projection, zoom/pan math, nearest point, distance markers). `TrackMap` is rewritten on top of `map-geometry`; `CompareView` gains colours, segment creation and the analysis toggle.

**Tech Stack:** Next.js 15, React 19, TypeScript (strict, `noUncheckedIndexedAccess: true`), Tailwind v4, Supabase (Postgres RLS, supabase-js v2 browser client), Vitest.

**Spec:** `docs/superpowers/specs/2026-12-02-track-segments-analysis-design.md`

## Global Constraints

- Segments are **team-wide**: any team member can see and create; **only the team manager** can rename or delete (enforced by RLS).
- Segment fields: `name` 1–40 chars (trimmed), `start_m ≥ 0`, `end_m > start_m`, distances in metres from the start/finish line (LapDist). No segment crosses start/finish.
- Segments are created by clicking start then end on the **track map**; clicks snap to the nearest point of the reference lap's line (within 12 px).
- Every metric is shown for each lap and, for non-reference laps, as a difference vs the **reference lap = first lap in the URL**.
- Thresholds (constants in one module): `BRAKE_ON = 0.05`, `TURN_IN_FRACTION = 0.2`, `THROTTLE_ON = 0.05`, `THROTTLE_FULL = 0.98`.
- Distance markers: every 100 m by default, tightening to 50 m / 25 m so marker spacing stays ≥ 60 px (`MARKER_MIN_PX = 60`); multiples of 500 m are always labelled (bold).
- Lap colours: per-lap picker, this view only (no persistence). Defaults `#34d399, #60a5fa, #f472b6, #fbbf24`.
- Lap blob channels (Plan 2): `speed` km/h, `throttle` 0–1, `brake` 0–1, `gear` int, `steering` degrees, `lat`/`lon` degrees (0,0 = no fix); `axis.dist` metres.
- All new UI strings through `app/_lib/i18n.ts` in en/fr/pt/de/es. SQL files re-runnable, pasted into the Supabase SQL Editor like `supabase/telemetry.sql`.
- Never commit `.env.local`, passwords or tokens.

## File Structure

- Create `supabase/segments.sql`, `supabase/segments-rls-check.sql` — table, RLS, self-check.
- Create `app/_lib/telemetry/segment-metrics.ts` (+ test) — metrics, deltas, formatting.
- Create `app/_lib/telemetry/map-geometry.ts` (+ test) — projection, view math, markers.
- Create `app/_lib/telemetry/segments.ts` (+ test) — `Segment` type, validation, sorting.
- Create `app/_lib/telemetry/segments-client.ts` — browser create/rename/delete.
- Modify `app/_lib/telemetry/queries.ts` — `getTeamSegments`.
- Rewrite `app/_components/telemetry/TrackMap.tsx`; create `SegmentList.tsx`, `SegmentAnalysis.tsx`; modify `CompareView.tsx`.
- Modify `app/teams/[teamId]/telemetry/compare/page.tsx`, `app/_lib/i18n.ts`.

---

### Task 1: Segments table, RLS and self-check

**Files:**
- Create: `supabase/segments.sql`, `supabase/segments-rls-check.sql`

**Interfaces:**
- Consumes: `public.teams`, `public.is_team_member(uuid)`, `public.is_team_manager(uuid)` (from `supabase/schema.sql`).
- Produces: table `public.segments(id uuid, team_id uuid, track text, name text, start_m real, end_m real, created_by uuid, created_at timestamptz)`.

- [ ] **Step 1: Write `supabase/segments.sql`**

```sql
-- Fast Stop — team track segments (e.g. Monza "T1–T2") + row-level security.
-- Paste into Supabase dashboard → SQL Editor → New query → Run. Safe to re-run.
-- Requires supabase/schema.sql (teams + is_team_member/is_team_manager).

create table if not exists public.segments (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams (id) on delete cascade,
  track text not null,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  start_m real not null check (start_m >= 0),
  end_m real not null,
  created_by uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint segments_range_check check (end_m > start_m)
);

create index if not exists segments_team_track_idx on public.segments (team_id, track);

alter table public.segments enable row level security;

drop policy if exists segments_select on public.segments;
create policy segments_select on public.segments
  for select using (public.is_team_member(team_id));

drop policy if exists segments_insert on public.segments;
create policy segments_insert on public.segments
  for insert with check (public.is_team_member(team_id) and created_by = auth.uid());

drop policy if exists segments_update on public.segments;
create policy segments_update on public.segments
  for update using (public.is_team_manager(team_id)) with check (public.is_team_manager(team_id));

drop policy if exists segments_delete on public.segments;
create policy segments_delete on public.segments
  for delete using (public.is_team_manager(team_id));

notify pgrst, 'reload schema';
```

- [ ] **Step 2: Write `supabase/segments-rls-check.sql`**

```sql
-- Fast Stop — segments RLS self-check. Paste into SQL Editor → Run (as postgres / "without RLS").
-- Creates throwaway users/teams inside a transaction and ALWAYS rolls back.
-- Success = final row 'ALL SEGMENT RLS CHECKS PASSED'. Failure = an error naming the rule.

begin;

create temp table ids as select
  '00000000-0000-0000-0000-0000000000a2'::uuid as a,   -- manager of T1
  '00000000-0000-0000-0000-0000000000b2'::uuid as b,   -- member of T1
  '00000000-0000-0000-0000-0000000000c2'::uuid as c,   -- outsider (T2 only)
  '00000000-0000-0000-0000-0000000000e1'::uuid as t1,
  '00000000-0000-0000-0000-0000000000e2'::uuid as t2,
  '00000000-0000-0000-0000-0000000000d2'::uuid as seg;

insert into auth.users (id, email, aud, role)
  select a, 'seg-a@example.test', 'authenticated', 'authenticated' from ids
  union all select b, 'seg-b@example.test', 'authenticated', 'authenticated' from ids
  union all select c, 'seg-c@example.test', 'authenticated', 'authenticated' from ids;

insert into public.teams (id, name, join_code, created_by)
  select t1, 'SEG T1', 'SEGT01', a from ids
  union all select t2, 'SEG T2', 'SEGT02', c from ids;

insert into public.team_members (team_id, user_id, role)
  select t1, a, 'manager' from ids
  union all select t1, b, 'member' from ids
  union all select t2, c, 'manager' from ids;

-- Helpers are created inside this transaction, so the rollback removes them.
create or replace function public._seg_become(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end $$;

create or replace function public._seg_reset() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
end $$;

do $$
declare
  v record;
  n int;
  nm text;
  failed boolean;
begin
  select * into v from ids;

  -- 1. Member B can create a segment in T1.
  perform public._seg_become(v.b);
  insert into public.segments (id, team_id, track, name, start_m, end_m)
    values (v.seg, v.t1, 'monza|Full', 'T1–T2', 600, 1100);

  -- 2. B cannot create one claiming to be A.
  failed := false;
  begin
    insert into public.segments (team_id, track, name, start_m, end_m, created_by)
      values (v.t1, 'monza|Full', 'X', 10, 20, v.a);
  exception when others then failed := true;
  end;
  if not failed then raise exception 'RULE: cannot create as another user — VIOLATED'; end if;

  -- 3. end_m must be greater than start_m.
  failed := false;
  begin
    insert into public.segments (team_id, track, name, start_m, end_m) values (v.t1, 'monza|Full', 'Bad', 500, 500);
  exception when others then failed := true;
  end;
  if not failed then raise exception 'RULE: end_m > start_m — VIOLATED'; end if;

  -- 4. Empty name rejected.
  failed := false;
  begin
    insert into public.segments (team_id, track, name, start_m, end_m) values (v.t1, 'monza|Full', '   ', 1, 2);
  exception when others then failed := true;
  end;
  if not failed then raise exception 'RULE: name 1–40 chars — VIOLATED'; end if;

  -- 5. Outsider C cannot see it, and cannot create in T1.
  perform public._seg_become(v.c);
  select count(*) into n from public.segments where id = v.seg;
  if n <> 0 then raise exception 'RULE: non-member cannot read segment — VIOLATED'; end if;
  failed := false;
  begin
    insert into public.segments (team_id, track, name, start_m, end_m) values (v.t1, 'monza|Full', 'C', 1, 2);
  exception when others then failed := true;
  end;
  if not failed then raise exception 'RULE: non-member cannot create segment — VIOLATED'; end if;

  -- 6. Member B can read but not rename or delete (0 rows affected).
  perform public._seg_become(v.b);
  select count(*) into n from public.segments where id = v.seg;
  if n <> 1 then raise exception 'RULE: member can read segment — VIOLATED'; end if;
  update public.segments set name = 'Hacked' where id = v.seg;
  delete from public.segments where id = v.seg;
  perform public._seg_reset();
  select name into nm from public.segments where id = v.seg;
  if nm is distinct from 'T1–T2' then raise exception 'RULE: only manager can rename/delete — VIOLATED (name=%)', nm; end if;

  -- 7. Manager A can rename, then delete.
  perform public._seg_become(v.a);
  update public.segments set name = 'Variante del Rettifilo' where id = v.seg;
  perform public._seg_reset();
  select name into nm from public.segments where id = v.seg;
  if nm is distinct from 'Variante del Rettifilo' then raise exception 'RULE: manager can rename — VIOLATED'; end if;
  perform public._seg_become(v.a);
  delete from public.segments where id = v.seg;
  perform public._seg_reset();
  select count(*) into n from public.segments where id = v.seg;
  if n <> 0 then raise exception 'RULE: manager can delete — VIOLATED'; end if;
end $$;

select 'ALL SEGMENT RLS CHECKS PASSED' as result;

rollback;
```

- [ ] **Step 3: Commit**

```bash
git add supabase/segments.sql supabase/segments-rls-check.sql
git commit -m "feat(db): team track segments table with manager-only rename/delete + RLS self-check"
```

- [ ] **Step 4 (user): Apply and verify**

Supabase → SQL Editor → New query → paste all of `supabase/segments.sql` → **Run** (twice: must succeed both times).
New query → paste all of `supabase/segments-rls-check.sql` → **Run** (as the default postgres role / "without RLS").
Expected: `ALL SEGMENT RLS CHECKS PASSED`.

---

### Task 2: `segment-metrics.ts` — per-segment metrics, deltas, formatting

**Files:**
- Create: `app/_lib/telemetry/segment-metrics.ts`
- Test: `app/_lib/telemetry/segment-metrics.test.ts`

**Interfaces:**
- Produces:
  - constants `BRAKE_ON`, `TURN_IN_FRACTION`, `THROTTLE_ON`, `THROTTLE_FULL`
  - types `SegmentRange { start_m; end_m }`, `LapChannels { dist; speed?; throttle?; brake?; gear?; steering? }`, `Shift { from; to; at }`, `SegmentMetrics`, `MetricDeltas`
  - `segmentIndices(dist, seg): number[]`, `segmentMetrics(lap, seg): SegmentMetrics`, `compareMetrics(ref, lap): MetricDeltas`
  - `fmtM(m: number | null): string`, `fmtDistDelta(dm, t, words?): string`, `fmtValueDelta(v, unit, decimals?): string`

- [ ] **Step 1: Write the failing tests**

`app/_lib/telemetry/segment-metrics.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import {
  segmentIndices,
  segmentMetrics,
  compareMetrics,
  fmtM,
  fmtDistDelta,
  fmtValueDelta,
  type LapChannels,
} from "./segment-metrics";

// Synthetic laps sampled every 10 m from 0 to 1000 m.
const DIST = Array.from({ length: 101 }, (_, i) => i * 10);

function lap(o: {
  brakeFrom: number; brakeTo: number; peakAt: number; peak: number;
  steerFrom: number; speedAdd: number;
  throttleOff: number; throttleOn: number; throttleFull: number;
  shiftA: number; shiftB: number; shiftC: number;
}): LapChannels {
  return {
    dist: DIST,
    brake: DIST.map((d) => (d >= o.brakeFrom && d <= o.brakeTo ? (d === o.peakAt ? o.peak : 0.8) : 0)),
    steering: DIST.map((d) => (d >= o.steerFrom && d <= 600 ? 30 : 0)),
    speed: DIST.map((d) => (d <= 500 ? 200 - (d / 500) * 120 : 80 + ((d - 500) / 500) * 120) + o.speedAdd),
    throttle: DIST.map((d) => (d < o.throttleOff ? 1 : d < o.throttleOn ? 0 : d < o.throttleFull ? 0.3 : 1)),
    gear: DIST.map((d) => (d < o.shiftA ? 5 : d < o.shiftB ? 4 : d < o.shiftC ? 3 : 4)),
  };
}

const REF = lap({ brakeFrom: 300, brakeTo: 400, peakAt: 350, peak: 0.9, steerFrom: 380, speedAdd: 0, throttleOff: 290, throttleOn: 520, throttleFull: 560, shiftA: 320, shiftB: 400, shiftC: 660 });
const OTHER = lap({ brakeFrom: 310, brakeTo: 410, peakAt: 360, peak: 0.85, steerFrom: 390, speedAdd: 2, throttleOff: 300, throttleOn: 530, throttleFull: 580, shiftA: 330, shiftB: 410, shiftC: 660 });
const SEG = { start_m: 200, end_m: 800 };

describe("segmentIndices", () => {
  it("includes both ends of the range", () => {
    expect(segmentIndices([0, 100, 200, 300], { start_m: 100, end_m: 200 })).toEqual([1, 2]);
  });
});

describe("segmentMetrics", () => {
  it("measures every metric inside the segment", () => {
    expect(segmentMetrics(REF, SEG)).toEqual({
      brakePoint: 300,
      peakBrake: 0.9,
      turnIn: 380,
      minSpeed: 80,
      minSpeedAt: 500,
      throttleOn: 520,
      fullThrottle: 560,
      pickupLength: 40,
      shifts: [
        { from: 5, to: 4, at: 320 },
        { from: 4, to: 3, at: 400 },
        { from: 3, to: 4, at: 660 },
      ],
    });
  });

  it("returns nulls when nothing happens in the segment", () => {
    const m = segmentMetrics(REF, { start_m: 0, end_m: 250 });
    expect(m.brakePoint).toBeNull();
    expect(m.peakBrake).toBeNull();
    expect(m.turnIn).toBeNull();
    expect(m.shifts).toEqual([]);
  });

  it("handles missing channels", () => {
    const m = segmentMetrics({ dist: DIST }, SEG);
    expect(m).toEqual({
      brakePoint: null, peakBrake: null, turnIn: null, minSpeed: null, minSpeedAt: null,
      throttleOn: null, fullThrottle: null, pickupLength: null, shifts: [],
    });
  });
});

describe("compareMetrics", () => {
  it("gives lap minus reference for every metric", () => {
    const d = compareMetrics(segmentMetrics(REF, SEG), segmentMetrics(OTHER, SEG));
    expect(d.brakePoint).toBe(10);
    expect(d.peakBrake).toBeCloseTo(-0.05, 6);
    expect(d.turnIn).toBe(10);
    expect(d.minSpeed).toBe(2);
    expect(d.throttleOn).toBe(10);
    expect(d.fullThrottle).toBe(20);
    expect(d.pickupLength).toBe(10);
    expect(d.shifts).toEqual([10, 10, 0]);
  });

  it("matches shifts by from→to and order; unmatched shifts are null", () => {
    const ref = { ...segmentMetrics(REF, SEG), shifts: [{ from: 4, to: 3, at: 400 }] };
    const other = { ...segmentMetrics(REF, SEG), shifts: [{ from: 4, to: 3, at: 405 }, { from: 4, to: 3, at: 700 }, { from: 3, to: 2, at: 720 }] };
    expect(compareMetrics(ref, other).shifts).toEqual([5, null, null]);
  });

  it("is null when either side is missing", () => {
    const a = segmentMetrics(REF, { start_m: 0, end_m: 250 });
    const b = segmentMetrics(OTHER, SEG);
    expect(compareMetrics(a, b).brakePoint).toBeNull();
  });
});

describe("formatting", () => {
  const t = (k: string) => k;
  it("formats metres and differences", () => {
    expect(fmtM(1245.4)).toBe("1,245 m");
    expect(fmtM(null)).toBe("—");
    expect(fmtDistDelta(10, t)).toBe("+10 m later");
    expect(fmtDistDelta(-6.2, t)).toBe("−6 m earlier");
    expect(fmtDistDelta(0.2, t)).toBe("same");
    expect(fmtDistDelta(null, t)).toBe("");
    expect(fmtDistDelta(15, t, ["longer", "shorter"])).toBe("+15 m longer");
    expect(fmtValueDelta(2, " km/h")).toBe("+2 km/h");
    expect(fmtValueDelta(-5, "%")).toBe("−5%");
    expect(fmtValueDelta(0, "%")).toBe("±0%");
    expect(fmtValueDelta(null, "%")).toBe("");
  });
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `npm test`
Expected: FAIL — cannot resolve `./segment-metrics`.

- [ ] **Step 3: Implement `app/_lib/telemetry/segment-metrics.ts`**

```ts
// Driving metrics inside a track segment, and differences vs a reference lap.
// All distances are metres along the lap (axis.dist); brake/throttle are 0–1.

export const BRAKE_ON = 0.05;
export const TURN_IN_FRACTION = 0.2;
export const THROTTLE_ON = 0.05;
export const THROTTLE_FULL = 0.98;

export interface SegmentRange {
  start_m: number;
  end_m: number;
}

export interface LapChannels {
  dist: number[];
  speed?: number[];
  throttle?: number[];
  brake?: number[];
  gear?: number[];
  steering?: number[];
}

export interface Shift {
  from: number;
  to: number;
  at: number;
}

export interface SegmentMetrics {
  brakePoint: number | null;
  peakBrake: number | null;
  turnIn: number | null;
  minSpeed: number | null;
  minSpeedAt: number | null;
  throttleOn: number | null;
  fullThrottle: number | null;
  pickupLength: number | null;
  shifts: Shift[];
}

export interface MetricDeltas {
  brakePoint: number | null;
  peakBrake: number | null;
  turnIn: number | null;
  minSpeed: number | null;
  throttleOn: number | null;
  fullThrottle: number | null;
  pickupLength: number | null;
  shifts: (number | null)[];
}

export function segmentIndices(dist: number[], seg: SegmentRange): number[] {
  const out: number[] = [];
  for (let i = 0; i < dist.length; i++) {
    const d = dist[i]!;
    if (d >= seg.start_m && d <= seg.end_m) out.push(i);
  }
  return out;
}

/** Position k (into idx) of the first sample from `from` onward matching pred. */
function firstK(idx: number[], from: number, pred: (i: number) => boolean): number | null {
  for (let k = from; k < idx.length; k++) if (pred(idx[k]!)) return k;
  return null;
}

export function segmentMetrics(lap: LapChannels, seg: SegmentRange): SegmentMetrics {
  const idx = segmentIndices(lap.dist, seg);
  const at = (k: number | null): number | null => (k === null ? null : lap.dist[idx[k]!] ?? null);
  const { brake, steering, speed, throttle, gear } = lap;

  const kBrake = brake ? firstK(idx, 0, (i) => (brake[i] ?? 0) >= BRAKE_ON) : null;
  let peakBrake: number | null = null;
  if (brake && kBrake !== null) {
    for (const i of idx) peakBrake = Math.max(peakBrake ?? 0, brake[i] ?? 0);
  }

  let turnIn: number | null = null;
  if (steering && idx.length > 0) {
    let maxAbs = 0;
    for (const i of idx) maxAbs = Math.max(maxAbs, Math.abs(steering[i] ?? 0));
    if (maxAbs > 0) turnIn = at(firstK(idx, 0, (i) => Math.abs(steering[i] ?? 0) >= TURN_IN_FRACTION * maxAbs));
  }

  let kMin: number | null = null;
  if (speed) {
    for (let k = 0; k < idx.length; k++) {
      const v = speed[idx[k]!] ?? Infinity;
      if (kMin === null || v < (speed[idx[kMin]!] ?? Infinity)) kMin = k;
    }
  }
  const minSpeed = kMin === null || !speed ? null : speed[idx[kMin]!] ?? null;

  const kOn = throttle ? firstK(idx, kMin ?? 0, (i) => (throttle[i] ?? 0) >= THROTTLE_ON) : null;
  const kFull = throttle && kOn !== null ? firstK(idx, kOn, (i) => (throttle[i] ?? 0) >= THROTTLE_FULL) : null;
  const throttleOn = at(kOn);
  const fullThrottle = at(kFull);

  const shifts: Shift[] = [];
  if (gear) {
    for (let k = 1; k < idx.length; k++) {
      const a = gear[idx[k - 1]!] ?? 0;
      const b = gear[idx[k]!] ?? 0;
      if (a >= 1 && b >= 1 && a !== b) shifts.push({ from: a, to: b, at: lap.dist[idx[k]!]! });
    }
  }

  return {
    brakePoint: at(kBrake),
    peakBrake,
    turnIn,
    minSpeed,
    minSpeedAt: at(kMin),
    throttleOn,
    fullThrottle,
    pickupLength: throttleOn !== null && fullThrottle !== null ? fullThrottle - throttleOn : null,
    shifts,
  };
}

const diff = (a: number | null, b: number | null): number | null => (a === null || b === null ? null : a - b);

/** Lap minus reference. Shifts match the n-th same from→to change of each lap. */
export function compareMetrics(ref: SegmentMetrics, lap: SegmentMetrics): MetricDeltas {
  const seen = new Map<string, number>();
  const shifts = lap.shifts.map((s) => {
    const key = `${s.from}>${s.to}`;
    const n = seen.get(key) ?? 0;
    seen.set(key, n + 1);
    const match = ref.shifts.filter((r) => r.from === s.from && r.to === s.to)[n];
    return match ? s.at - match.at : null;
  });
  return {
    brakePoint: diff(lap.brakePoint, ref.brakePoint),
    peakBrake: diff(lap.peakBrake, ref.peakBrake),
    turnIn: diff(lap.turnIn, ref.turnIn),
    minSpeed: diff(lap.minSpeed, ref.minSpeed),
    throttleOn: diff(lap.throttleOn, ref.throttleOn),
    fullThrottle: diff(lap.fullThrottle, ref.fullThrottle),
    pickupLength: diff(lap.pickupLength, ref.pickupLength),
    shifts,
  };
}

type T = (key: string) => string;

export function fmtM(m: number | null): string {
  return m === null ? "—" : `${Math.round(m).toLocaleString("en-US")} m`;
}

export function fmtDistDelta(dm: number | null, t: T, words: [string, string] = ["later", "earlier"]): string {
  if (dm === null) return "";
  if (Math.abs(dm) < 0.5) return t("same");
  return `${dm > 0 ? "+" : "−"}${Math.round(Math.abs(dm))} m ${t(dm > 0 ? words[0] : words[1])}`;
}

export function fmtValueDelta(v: number | null, unit: string, decimals = 0): string {
  if (v === null) return "";
  const r = Number(v.toFixed(decimals));
  const sign = r > 0 ? "+" : r < 0 ? "−" : "±";
  return `${sign}${Math.abs(r).toFixed(decimals)}${unit}`;
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/_lib/telemetry/segment-metrics.ts app/_lib/telemetry/segment-metrics.test.ts
git commit -m "feat(telemetry): segment metrics — brake/turn-in/min speed/throttle/shifts + deltas vs reference"
```

---

### Task 3: `map-geometry.ts` — projection, zoom math, nearest point, markers

**Files:**
- Create: `app/_lib/telemetry/map-geometry.ts`
- Test: `app/_lib/telemetry/map-geometry.test.ts`

**Interfaces:**
- Produces: types `GeoPoint { x; y; d }`, `Origin { lat0; lon0; kx }`, `View { scale; tx; ty }`; constant `MARKER_MIN_PX = 60`; functions `originOf(lat, lon): Origin | null`, `projectLap(lat, lon, dist, origin): GeoPoint[]`, `fitView(points, width, height, pad?): View`, `toScreen(p, view): [number, number]`, `toWorld(sx, sy, view): [number, number]`, `zoomAt(view, sx, sy, factor, minScale, maxScale): View`, `nearestPoint(points, view, sx, sy, maxPx): number | null`, `markerStep(scale): number`, `markers(points, step): { index: number; d: number }[]`.

- [ ] **Step 1: Write the failing tests**

`app/_lib/telemetry/map-geometry.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import {
  originOf, projectLap, fitView, toScreen, toWorld, zoomAt, nearestPoint, markerStep, markers, MARKER_MIN_PX,
  type GeoPoint,
} from "./map-geometry";

describe("originOf / projectLap", () => {
  it("ignores (0,0) GPS samples and returns null when there is no fix", () => {
    expect(originOf([0, 0], [0, 0])).toBeNull();
    const o = originOf([45, 0, 45.002], [9, 0, 9])!;
    expect(o.lat0).toBeCloseTo(45.001, 6);
    expect(o.lon0).toBeCloseTo(9, 6);
  });

  it("projects to metres, y pointing down, keeping distance", () => {
    const lat = [45.0, 0, 45.001];
    const lon = [9.0, 0, 9.0];
    const o = originOf(lat, lon)!;
    const pts = projectLap(lat, lon, [0, 5, 110], o);
    expect(pts).toHaveLength(2);
    expect(pts[1]!.y - pts[0]!.y).toBeCloseTo(-110.54, 1);
    expect(pts[1]!.x - pts[0]!.x).toBeCloseTo(0, 6);
    expect(pts.map((p) => p.d)).toEqual([0, 110]);
  });
});

describe("view math", () => {
  const square: GeoPoint[] = [
    { x: 0, y: 0, d: 0 },
    { x: 100, y: 0, d: 100 },
    { x: 100, y: 100, d: 200 },
    { x: 0, y: 100, d: 300 },
  ];

  it("fitView fits and centres the bounding box", () => {
    expect(fitView(square, 200, 100, 0)).toEqual({ scale: 1, tx: 50, ty: 0 });
  });

  it("toWorld inverts toScreen", () => {
    const v = { scale: 2.5, tx: 13, ty: -7 };
    const [sx, sy] = toScreen({ x: 40, y: 60 }, v);
    const [wx, wy] = toWorld(sx, sy, v);
    expect(wx).toBeCloseTo(40, 9);
    expect(wy).toBeCloseTo(60, 9);
  });

  it("zoomAt keeps the point under the mouse still and clamps the scale", () => {
    const v = { scale: 1, tx: 0, ty: 0 };
    const z = zoomAt(v, 30, 40, 2, 0.5, 10);
    expect(z.scale).toBe(2);
    expect(toWorld(30, 40, z)).toEqual(toWorld(30, 40, v));
    expect(zoomAt(v, 0, 0, 100, 0.5, 10).scale).toBe(10);
    expect(zoomAt(v, 0, 0, 0.01, 0.5, 10).scale).toBe(0.5);
  });

  it("nearestPoint finds the closest point within the radius only", () => {
    const v = { scale: 1, tx: 0, ty: 0 };
    expect(nearestPoint(square, v, 98, 3, 12)).toBe(1);
    expect(nearestPoint(square, v, 50, 50, 12)).toBeNull();
  });
});

describe("distance markers", () => {
  it("picks the densest step that keeps markers at least MARKER_MIN_PX apart", () => {
    expect(MARKER_MIN_PX).toBe(60);
    expect(markerStep(3)).toBe(25);
    expect(markerStep(1.5)).toBe(50);
    expect(markerStep(1)).toBe(100);
    expect(markerStep(0.1)).toBe(100);
  });

  it("places a marker at the first point of each step, even after a wrap sample", () => {
    const pts: GeoPoint[] = [{ x: 0, y: 0, d: 5790 }, ...Array.from({ length: 26 }, (_, i) => ({ x: i, y: 0, d: i * 10 }))];
    expect(markers(pts, 100).filter((m) => m.d <= 200)).toEqual([
      { index: 1, d: 0 },
      { index: 11, d: 100 },
      { index: 21, d: 200 },
    ]);
  });
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `npm test`
Expected: FAIL — cannot resolve `./map-geometry`.

- [ ] **Step 3: Implement `app/_lib/telemetry/map-geometry.ts`**

```ts
// Track-map geometry: GPS → local metres, screen view (zoom/pan), hit-testing,
// distance markers. Pure and unit-tested; TrackMap draws with it.

export interface GeoPoint {
  x: number;
  y: number;
  d: number;
}

export interface Origin {
  lat0: number;
  lon0: number;
  kx: number;
}

/** screen = world * scale + (tx, ty) */
export interface View {
  scale: number;
  tx: number;
  ty: number;
}

const M_PER_DEG_LAT = 110_540;
const M_PER_DEG_LON = 111_320;
export const MARKER_MIN_PX = 60;
const MARKER_STEPS = [25, 50, 100];

export function originOf(lat: number[], lon: number[]): Origin | null {
  let n = 0;
  let sLat = 0;
  let sLon = 0;
  for (let i = 0; i < lat.length; i++) {
    const a = lat[i] ?? 0;
    const b = lon[i] ?? 0;
    if (a === 0 && b === 0) continue;
    n++;
    sLat += a;
    sLon += b;
  }
  if (n === 0) return null;
  const lat0 = sLat / n;
  return { lat0, lon0: sLon / n, kx: Math.cos((lat0 * Math.PI) / 180) };
}

export function projectLap(lat: number[], lon: number[], dist: number[], o: Origin): GeoPoint[] {
  const out: GeoPoint[] = [];
  for (let i = 0; i < lat.length; i++) {
    const a = lat[i] ?? 0;
    const b = lon[i] ?? 0;
    if (a === 0 && b === 0) continue;
    out.push({ x: (b - o.lon0) * o.kx * M_PER_DEG_LON, y: -(a - o.lat0) * M_PER_DEG_LAT, d: dist[i] ?? 0 });
  }
  return out;
}

export function fitView(points: GeoPoint[], width: number, height: number, pad = 16): View {
  if (points.length === 0) return { scale: 1, tx: 0, ty: 0 };
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  const w = Math.max(maxX - minX, 1e-9);
  const h = Math.max(maxY - minY, 1e-9);
  const scale = Math.min((width - 2 * pad) / w, (height - 2 * pad) / h);
  return { scale, tx: (width - w * scale) / 2 - minX * scale, ty: (height - h * scale) / 2 - minY * scale };
}

export function toScreen(p: { x: number; y: number }, v: View): [number, number] {
  return [p.x * v.scale + v.tx, p.y * v.scale + v.ty];
}

export function toWorld(sx: number, sy: number, v: View): [number, number] {
  return [(sx - v.tx) / v.scale, (sy - v.ty) / v.scale];
}

export function zoomAt(v: View, sx: number, sy: number, factor: number, minScale: number, maxScale: number): View {
  const scale = Math.min(maxScale, Math.max(minScale, v.scale * factor));
  const [wx, wy] = toWorld(sx, sy, v);
  return { scale, tx: sx - wx * scale, ty: sy - wy * scale };
}

export function nearestPoint(points: GeoPoint[], v: View, sx: number, sy: number, maxPx: number): number | null {
  let best: number | null = null;
  let bestD2 = maxPx * maxPx;
  for (let i = 0; i < points.length; i++) {
    const [x, y] = toScreen(points[i]!, v);
    const d2 = (x - sx) ** 2 + (y - sy) ** 2;
    if (d2 <= bestD2) {
      bestD2 = d2;
      best = i;
    }
  }
  return best;
}

export function markerStep(scale: number): number {
  for (const s of MARKER_STEPS) if (s * scale >= MARKER_MIN_PX) return s;
  return 100;
}

/** First point of every [k*step, k*step + step) band; robust to a leading wrap sample. */
export function markers(points: GeoPoint[], step: number): { index: number; d: number }[] {
  const out: { index: number; d: number }[] = [];
  let maxD = 0;
  for (const p of points) maxD = Math.max(maxD, p.d);
  for (let m = 0; m <= maxD; m += step) {
    const index = points.findIndex((p) => p.d >= m && p.d < m + step);
    if (index >= 0) out.push({ index, d: m });
  }
  return out;
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/_lib/telemetry/map-geometry.ts app/_lib/telemetry/map-geometry.test.ts
git commit -m "feat(telemetry): map geometry — GPS projection, zoom/pan math, hit-testing, distance markers"
```

---

### Task 4: Segment types, validation, data access, translations

**Files:**
- Create: `app/_lib/telemetry/segments.ts`, `app/_lib/telemetry/segments.test.ts`, `app/_lib/telemetry/segments-client.ts`
- Modify: `app/_lib/telemetry/queries.ts`, `app/_lib/i18n.ts`

**Interfaces:**
- Consumes: Task 1 table; `createClient` from `lib/supabase/client.ts` (browser) and `lib/supabase/server.ts` (server).
- Produces:
  - `segments.ts`: `Segment { id; team_id; track; name; start_m; end_m; created_by; created_at }`, `SEGMENT_COLUMNS`, `SEGMENT_NAME_MAX = 40`, `validateSegment({ name, start_m, end_m }): "segNameInvalid" | "segRangeInvalid" | null`, `sortSegments(list): Segment[]`.
  - `segments-client.ts`: `createSegment({ teamId, track, name, start_m, end_m }): Promise<Segment>`, `renameSegment(id, name): Promise<Segment>`, `deleteSegment(id): Promise<void>`; failures throw `Error` whose message is an i18n key (`"segNotAllowed"`) or a Supabase message.
  - `queries.ts`: `getTeamSegments(teamId, track): Promise<Segment[]>`.
  - i18n keys listed in Step 5.

- [ ] **Step 1: Write the failing tests**

`app/_lib/telemetry/segments.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import { validateSegment, sortSegments, SEGMENT_NAME_MAX, type Segment } from "./segments";

function seg(p: Partial<Segment>): Segment {
  return { id: "s", team_id: "T", track: "monza|Full", name: "T1", start_m: 0, end_m: 10, created_by: "U", created_at: "2026-12-02T00:00:00+00:00", ...p };
}

describe("validateSegment", () => {
  it("accepts a named, forward range", () => {
    expect(validateSegment({ name: " T1–T2 ", start_m: 600, end_m: 1100 })).toBeNull();
  });
  it("rejects empty or too-long names", () => {
    expect(SEGMENT_NAME_MAX).toBe(40);
    expect(validateSegment({ name: "   ", start_m: 0, end_m: 1 })).toBe("segNameInvalid");
    expect(validateSegment({ name: "x".repeat(41), start_m: 0, end_m: 1 })).toBe("segNameInvalid");
  });
  it("rejects empty, backwards or negative ranges", () => {
    expect(validateSegment({ name: "a", start_m: 5, end_m: 5 })).toBe("segRangeInvalid");
    expect(validateSegment({ name: "a", start_m: 9, end_m: 5 })).toBe("segRangeInvalid");
    expect(validateSegment({ name: "a", start_m: -1, end_m: 5 })).toBe("segRangeInvalid");
  });
});

describe("sortSegments", () => {
  it("orders by start, then name, without mutating", () => {
    const list = [seg({ id: "b", start_m: 900, name: "B" }), seg({ id: "c", start_m: 100, name: "Z" }), seg({ id: "a", start_m: 100, name: "A" })];
    expect(sortSegments(list).map((s) => s.id)).toEqual(["a", "c", "b"]);
    expect(list.map((s) => s.id)).toEqual(["b", "c", "a"]);
  });
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `npm test`
Expected: FAIL — cannot resolve `./segments`.

- [ ] **Step 3: Implement `app/_lib/telemetry/segments.ts`**

```ts
// Team track segments: shared type, validation and ordering (pure).

export interface Segment {
  id: string;
  team_id: string;
  track: string;
  name: string;
  start_m: number;
  end_m: number;
  created_by: string;
  created_at: string;
}

export const SEGMENT_COLUMNS = "id, team_id, track, name, start_m, end_m, created_by, created_at";
export const SEGMENT_NAME_MAX = 40;

export function validateSegment(input: { name: string; start_m: number; end_m: number }): "segNameInvalid" | "segRangeInvalid" | null {
  const name = input.name.trim();
  if (name.length < 1 || name.length > SEGMENT_NAME_MAX) return "segNameInvalid";
  if (!(input.start_m >= 0) || !(input.end_m > input.start_m)) return "segRangeInvalid";
  return null;
}

export function sortSegments(list: Segment[]): Segment[] {
  return [...list].sort((a, b) => a.start_m - b.start_m || a.name.localeCompare(b.name));
}
```

- [ ] **Step 4: Implement data access**

`app/_lib/telemetry/segments-client.ts`:
```ts
// Browser-side segment changes. RLS decides what is allowed: members may create,
// only the team manager may rename/delete (a blocked change affects 0 rows).
import { createClient } from "@/lib/supabase/client";
import { SEGMENT_COLUMNS, type Segment } from "./segments";

export async function createSegment(input: { teamId: string; track: string; name: string; start_m: number; end_m: number }): Promise<Segment> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("segments")
    .insert({ team_id: input.teamId, track: input.track, name: input.name.trim(), start_m: input.start_m, end_m: input.end_m })
    .select(SEGMENT_COLUMNS)
    .single();
  if (error || !data) throw new Error(error?.message ?? "Insert failed");
  return data as Segment;
}

export async function renameSegment(id: string, name: string): Promise<Segment> {
  const supabase = createClient();
  const { data, error } = await supabase.from("segments").update({ name: name.trim() }).eq("id", id).select(SEGMENT_COLUMNS).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("segNotAllowed");
  return data as Segment;
}

export async function deleteSegment(id: string): Promise<void> {
  const supabase = createClient();
  const { data, error } = await supabase.from("segments").delete().eq("id", id).select("id");
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) throw new Error("segNotAllowed");
}
```

In `app/_lib/telemetry/queries.ts` add the import at the top:
```ts
import { SEGMENT_COLUMNS, type Segment } from "./segments";
```
and append:
```ts
export async function getTeamSegments(teamId: string, track: string): Promise<Segment[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("segments")
    .select(SEGMENT_COLUMNS)
    .eq("team_id", teamId)
    .eq("track", track)
    .order("start_m", { ascending: true });
  if (error) throw new Error("Could not load segments: " + error.message);
  return (data ?? []) as Segment[];
}
```

- [ ] **Step 5: Translations**

Confirm none exist: `grep -nE '^\s+(seg[A-Z][A-Za-z]+|map(Reset|Hint)|col(BrakePoint|PeakBrake|TurnIn|MinSpeed|ThrottleOn|FullThrottle|Shifts)|later|earlier|longer|shorter|same|changeColour):' app/_lib/i18n.ts` → no output.
Append each block as the last entries of its dictionary (before its closing `};`).

`en`:
```ts
  // segments + map
  segTitle: "Segments",
  segNew: "+ New segment",
  segPickStart: "Click the start, then the end of the segment on the track",
  segNamePh: "Name, e.g. T1–T2",
  segSave: "Save",
  segCancel: "Cancel",
  segRename: "Rename",
  segDelete: "Delete",
  segConfirmDelete: "Delete this segment for the whole team?",
  segNone: "No segments for this track yet.",
  segNameInvalid: "Give the segment a name (up to 40 characters).",
  segRangeInvalid: "The segment needs a start and an end that differ.",
  segNotAllowed: "Only the team manager can change segments.",
  segAnalysis: "Segment analysis",
  mapReset: "Reset",
  mapHint: "Scroll to zoom · drag to move · hover for distance",
  colBrakePoint: "Brake point",
  colPeakBrake: "Peak brake",
  colTurnIn: "Turn-in",
  colMinSpeed: "Min speed",
  colThrottleOn: "Throttle on",
  colFullThrottle: "Full throttle",
  colShifts: "Shifts",
  later: "later",
  earlier: "earlier",
  longer: "longer",
  shorter: "shorter",
  same: "same",
  changeColour: "Change colour",
```
`fr`:
```ts
  // segments + map
  segTitle: "Segments",
  segNew: "+ Nouveau segment",
  segPickStart: "Cliquez sur le début puis sur la fin du segment sur le circuit",
  segNamePh: "Nom, ex. T1–T2",
  segSave: "Enregistrer",
  segCancel: "Annuler",
  segRename: "Renommer",
  segDelete: "Supprimer",
  segConfirmDelete: "Supprimer ce segment pour toute l'équipe ?",
  segNone: "Aucun segment pour ce circuit.",
  segNameInvalid: "Donnez un nom au segment (40 caractères max).",
  segRangeInvalid: "Le segment doit avoir un début et une fin différents.",
  segNotAllowed: "Seul le manager de l'équipe peut modifier les segments.",
  segAnalysis: "Analyse des segments",
  mapReset: "Réinitialiser",
  mapHint: "Molette pour zoomer · glisser pour déplacer · survoler pour la distance",
  colBrakePoint: "Point de freinage",
  colPeakBrake: "Freinage max",
  colTurnIn: "Braquage",
  colMinSpeed: "Vitesse min",
  colThrottleOn: "Remise des gaz",
  colFullThrottle: "Plein gaz",
  colShifts: "Rapports",
  later: "plus tard",
  earlier: "plus tôt",
  longer: "plus long",
  shorter: "plus court",
  same: "identique",
  changeColour: "Changer la couleur",
```
`pt`:
```ts
  // segments + map
  segTitle: "Segmentos",
  segNew: "+ Novo segmento",
  segPickStart: "Clique no início e depois no fim do segmento na pista",
  segNamePh: "Nome, ex. T1–T2",
  segSave: "Salvar",
  segCancel: "Cancelar",
  segRename: "Renomear",
  segDelete: "Excluir",
  segConfirmDelete: "Excluir este segmento para toda a equipe?",
  segNone: "Ainda não há segmentos para esta pista.",
  segNameInvalid: "Dê um nome ao segmento (até 40 caracteres).",
  segRangeInvalid: "O segmento precisa de início e fim diferentes.",
  segNotAllowed: "Só o gerente da equipe pode alterar segmentos.",
  segAnalysis: "Análise de segmentos",
  mapReset: "Redefinir",
  mapHint: "Role para ampliar · arraste para mover · passe o mouse para ver a distância",
  colBrakePoint: "Ponto de frenagem",
  colPeakBrake: "Frenagem máx.",
  colTurnIn: "Entrada de curva",
  colMinSpeed: "Vel. mínima",
  colThrottleOn: "Retomada",
  colFullThrottle: "Acelerador total",
  colShifts: "Trocas",
  later: "mais tarde",
  earlier: "mais cedo",
  longer: "mais longo",
  shorter: "mais curto",
  same: "igual",
  changeColour: "Mudar cor",
```
`de`:
```ts
  // segments + map
  segTitle: "Segmente",
  segNew: "+ Neues Segment",
  segPickStart: "Klicke auf Anfang und dann Ende des Segments auf der Strecke",
  segNamePh: "Name, z. B. T1–T2",
  segSave: "Speichern",
  segCancel: "Abbrechen",
  segRename: "Umbenennen",
  segDelete: "Löschen",
  segConfirmDelete: "Dieses Segment für das ganze Team löschen?",
  segNone: "Noch keine Segmente für diese Strecke.",
  segNameInvalid: "Gib dem Segment einen Namen (max. 40 Zeichen).",
  segRangeInvalid: "Das Segment braucht unterschiedlichen Anfang und Ende.",
  segNotAllowed: "Nur der Team-Manager kann Segmente ändern.",
  segAnalysis: "Segmentanalyse",
  mapReset: "Zurücksetzen",
  mapHint: "Scrollen zum Zoomen · ziehen zum Verschieben · überfahren für Distanz",
  colBrakePoint: "Bremspunkt",
  colPeakBrake: "Max. Bremsdruck",
  colTurnIn: "Einlenken",
  colMinSpeed: "Min. Tempo",
  colThrottleOn: "Gas an",
  colFullThrottle: "Vollgas",
  colShifts: "Schaltpunkte",
  later: "später",
  earlier: "früher",
  longer: "länger",
  shorter: "kürzer",
  same: "gleich",
  changeColour: "Farbe ändern",
```
`es`:
```ts
  // segments + map
  segTitle: "Segmentos",
  segNew: "+ Nuevo segmento",
  segPickStart: "Haz clic en el inicio y luego en el final del segmento en el circuito",
  segNamePh: "Nombre, p. ej. T1–T2",
  segSave: "Guardar",
  segCancel: "Cancelar",
  segRename: "Renombrar",
  segDelete: "Eliminar",
  segConfirmDelete: "¿Eliminar este segmento para todo el equipo?",
  segNone: "Aún no hay segmentos para este circuito.",
  segNameInvalid: "Ponle un nombre al segmento (hasta 40 caracteres).",
  segRangeInvalid: "El segmento necesita un inicio y un final distintos.",
  segNotAllowed: "Solo el mánager del equipo puede cambiar segmentos.",
  segAnalysis: "Análisis de segmentos",
  mapReset: "Restablecer",
  mapHint: "Rueda para ampliar · arrastra para mover · pasa el ratón para ver la distancia",
  colBrakePoint: "Punto de frenada",
  colPeakBrake: "Frenada máx.",
  colTurnIn: "Giro",
  colMinSpeed: "Vel. mínima",
  colThrottleOn: "Gas",
  colFullThrottle: "Gas a fondo",
  colShifts: "Cambios",
  later: "más tarde",
  earlier: "antes",
  longer: "más largo",
  shorter: "más corto",
  same: "igual",
  changeColour: "Cambiar color",
```

- [ ] **Step 6: Verify and commit**

Run: `npm test && npm run typecheck`
Expected: PASS.
```bash
git add app/_lib/telemetry/segments.ts app/_lib/telemetry/segments.test.ts app/_lib/telemetry/segments-client.ts app/_lib/telemetry/queries.ts app/_lib/i18n.ts
git commit -m "feat(telemetry): segment types, validation, data access + segment/map strings ×5"
```

---

### Task 5: Zoomable track map, segment creation, segment list, lap colours

**Files:**
- Rewrite: `app/_components/telemetry/TrackMap.tsx`
- Create: `app/_components/telemetry/SegmentList.tsx`
- Rewrite: `app/_components/telemetry/CompareView.tsx`
- Modify: `app/teams/[teamId]/telemetry/compare/page.tsx`

**Interfaces:**
- Consumes: Task 3 geometry, Task 4 segments/client/query/keys, Task 2 `fmtM`, existing `TraceChart`, `deltaSeries`, `nearestIndex`, `gunzipJson`, `fmtLapMs`.
- Produces: `CompareView` props `{ rows: LapRow[]; teamId: string; track: string; isManager: boolean; initialSegments: Segment[] }`; `TrackMap` props `{ laps; cursorX; onCursor; segments; onSegmentClick; creating; onCreateRange; resetLabel; hint }`; `SegmentList` props `{ segments; isManager; onSelect; onRename; onDelete }`. In `CompareView`, `colorOf(i)`, `files`, `colors`, `segments` are available for Task 6.

- [ ] **Step 1: Rewrite `app/_components/telemetry/TrackMap.tsx`**

```tsx
"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { nearestIndex } from "@/app/_lib/telemetry/align";
import {
  fitView,
  markerStep,
  markers,
  nearestPoint,
  originOf,
  projectLap,
  toScreen,
  zoomAt,
  MARKER_MIN_PX,
  type GeoPoint,
  type View,
} from "@/app/_lib/telemetry/map-geometry";
import type { Segment } from "@/app/_lib/telemetry/segments";

export interface MapLap {
  color: string;
  lat: number[];
  lon: number[];
  dist: number[];
}

const HEIGHT = 440;
const HOVER_PX = 12;
const MAX_ZOOM = 200;
const SEGMENT_STROKE = "rgba(167, 139, 250, 0.6)";

export default function TrackMap({
  laps,
  cursorX,
  onCursor,
  segments,
  onSegmentClick,
  creating,
  onCreateRange,
  resetLabel,
  hint,
}: {
  laps: MapLap[];
  cursorX: number | null;
  onCursor: (d: number | null) => void;
  segments: Segment[];
  onSegmentClick: (s: Segment) => void;
  creating: boolean;
  onCreateRange: (start: number, end: number) => void;
  resetLabel: string;
  hint: string;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ x: number; y: number; moved: boolean; start: View } | null>(null);
  const [width, setWidth] = useState(600);
  const [view, setView] = useState<View | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [startIdx, setStartIdx] = useState<number | null>(null);

  const ref = laps[0];
  const origin = useMemo(() => (ref ? originOf(ref.lat, ref.lon) : null), [ref]);
  const points = useMemo<GeoPoint[]>(() => (ref && origin ? projectLap(ref.lat, ref.lon, ref.dist, origin) : []), [ref, origin]);
  const lapPoints = useMemo(
    () =>
      origin
        ? laps.map((l) => {
            const pts = projectLap(l.lat, l.lon, l.dist, origin);
            return { color: l.color, pts, ds: pts.map((p) => p.d) };
          })
        : [],
    [laps, origin],
  );
  const fitted = useMemo(() => fitView(points, width, HEIGHT), [points, width]);
  const step = view ? markerStep(view.scale) : 100;
  const marks = useMemo(() => markers(points, step), [points, step]);
  const ready = points.length >= 10;

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.max(240, Math.floor(entry.contentRect.width)));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    setView(fitted);
  }, [fitted]);

  useEffect(() => {
    if (!creating) setStartIdx(null);
  }, [creating]);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = c.getBoundingClientRect();
      const f = e.deltaY < 0 ? 1.2 : 1 / 1.2;
      setView((v) => (v ? zoomAt(v, e.clientX - r.left, e.clientY - r.top, f, fitted.scale, fitted.scale * MAX_ZOOM) : v));
    };
    c.addEventListener("wheel", onWheel, { passive: false });
    return () => c.removeEventListener("wheel", onWheel);
  }, [fitted, ready]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !view || !ready) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = width * dpr;
    canvas.height = HEIGHT * dpr;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, HEIGHT);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";

    const line = (from: number, to: number) => {
      ctx.beginPath();
      let started = false;
      for (let i = from; i <= to; i++) {
        const p = points[i];
        if (!p) continue;
        const [x, y] = toScreen(p, view);
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else ctx.lineTo(x, y);
      }
      ctx.stroke();
    };

    ctx.strokeStyle = "#525252";
    ctx.lineWidth = 6;
    line(0, points.length - 1);

    for (const s of segments) {
      const idxs: number[] = [];
      points.forEach((p, i) => {
        if (p.d >= s.start_m && p.d <= s.end_m) idxs.push(i);
      });
      if (idxs.length === 0) continue;
      ctx.strokeStyle = SEGMENT_STROKE;
      ctx.lineWidth = 10;
      line(idxs[0]!, idxs[idxs.length - 1]!);
      const mid = points[idxs[Math.floor(idxs.length / 2)]!];
      if (mid) {
        const [x, y] = toScreen(mid, view);
        ctx.font = "bold 11px ui-sans-serif, system-ui";
        ctx.fillStyle = "#ddd6fe";
        ctx.fillText(s.name, x + 8, y - 8);
      }
    }

    if (creating && startIdx !== null) {
      ctx.strokeStyle = "#34d399";
      ctx.lineWidth = 8;
      if (hover !== null) line(Math.min(startIdx, hover), Math.max(startIdx, hover));
      const sp = points[startIdx];
      if (sp) {
        const [x, y] = toScreen(sp, view);
        ctx.fillStyle = "#34d399";
        ctx.beginPath();
        ctx.arc(x, y, 6, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    const labelAll = step * view.scale >= MARKER_MIN_PX;
    for (const m of marks) {
      const p = points[m.index];
      if (!p) continue;
      const [x, y] = toScreen(p, view);
      if (x < -20 || y < -20 || x > width + 20 || y > HEIGHT + 20) continue;
      const major = m.d % 500 === 0;
      ctx.fillStyle = major ? "#e5e5e5" : "#a3a3a3";
      ctx.beginPath();
      ctx.arc(x, y, major ? 3 : 2, 0, Math.PI * 2);
      ctx.fill();
      if (labelAll || major) {
        ctx.font = major ? "bold 11px ui-sans-serif, system-ui" : "10px ui-sans-serif, system-ui";
        ctx.fillText(`${m.d.toLocaleString("en-US")} m`, x + 6, y + 12);
      }
    }

    if (cursorX !== null) {
      for (const l of lapPoints) {
        const i = nearestIndex(l.ds, cursorX);
        const p = l.pts[i];
        if (!p) continue;
        const [x, y] = toScreen(p, view);
        ctx.fillStyle = l.color;
        ctx.beginPath();
        ctx.arc(x, y, 5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    if (hover !== null) {
      const p = points[hover];
      if (p) {
        const [x, y] = toScreen(p, view);
        const txt = `${Math.round(p.d).toLocaleString("en-US")} m`;
        ctx.font = "bold 12px ui-sans-serif, system-ui";
        const w = ctx.measureText(txt).width + 10;
        ctx.fillStyle = "rgba(10, 10, 10, 0.85)";
        ctx.fillRect(x + 10, y - 26, w, 20);
        ctx.fillStyle = "#fafafa";
        ctx.fillText(txt, x + 15, y - 12);
      }
    }
  }, [points, lapPoints, view, width, segments, creating, startIdx, hover, cursorX, marks, step, ready]);

  function pos(e: React.MouseEvent<HTMLCanvasElement>): [number, number] {
    const r = e.currentTarget.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  function handleClick(sx: number, sy: number) {
    if (!view) return;
    const i = nearestPoint(points, view, sx, sy, HOVER_PX);
    if (i === null) return;
    const p = points[i];
    if (!p) return;
    if (creating) {
      if (startIdx === null) {
        setStartIdx(i);
        return;
      }
      const a = points[startIdx]?.d ?? p.d;
      setStartIdx(null);
      if (Math.abs(a - p.d) < 1) return;
      onCreateRange(Math.min(a, p.d), Math.max(a, p.d));
      return;
    }
    const seg = segments.find((s) => p.d >= s.start_m && p.d <= s.end_m);
    if (seg) onSegmentClick(seg);
  }

  return (
    <div ref={wrapRef} className="relative w-full">
      {ready && (
        <>
          <canvas
            ref={canvasRef}
            style={{ width: "100%", height: HEIGHT }}
            className={`rounded-lg border border-neutral-800 bg-neutral-950 ${creating ? "cursor-crosshair" : "cursor-grab"}`}
            onMouseDown={(e) => {
              if (!view) return;
              const [x, y] = pos(e);
              drag.current = { x, y, moved: false, start: view };
            }}
            onMouseMove={(e) => {
              const [x, y] = pos(e);
              const d = drag.current;
              if (d) {
                const dx = x - d.x;
                const dy = y - d.y;
                if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true;
                if (d.moved) {
                  setView({ ...d.start, tx: d.start.tx + dx, ty: d.start.ty + dy });
                  return;
                }
              }
              if (!view) return;
              const i = nearestPoint(points, view, x, y, HOVER_PX);
              setHover(i);
              onCursor(i === null ? null : points[i]?.d ?? null);
            }}
            onMouseUp={(e) => {
              const d = drag.current;
              drag.current = null;
              if (d && !d.moved) {
                const [x, y] = pos(e);
                handleClick(x, y);
              }
            }}
            onMouseLeave={() => {
              drag.current = null;
              setHover(null);
              onCursor(null);
            }}
          />
          <button
            type="button"
            onClick={() => setView(fitted)}
            className="absolute right-2 top-2 rounded border border-neutral-700 bg-neutral-900/80 px-2 py-1 text-xs text-neutral-300 hover:text-white"
          >
            {resetLabel}
          </button>
          <p className="mt-1 text-xs text-neutral-500">{hint}</p>
        </>
      )}
    </div>
  );
}
```

- [ ] **Step 2: Create `app/_components/telemetry/SegmentList.tsx`**

```tsx
"use client";

import { useState } from "react";
import { useT } from "@/app/_components/LanguageProvider";
import { fmtM } from "@/app/_lib/telemetry/segment-metrics";
import { SEGMENT_NAME_MAX, type Segment } from "@/app/_lib/telemetry/segments";

export default function SegmentList({
  segments,
  isManager,
  onSelect,
  onRename,
  onDelete,
}: {
  segments: Segment[];
  isManager: boolean;
  onSelect: (s: Segment) => void;
  onRename: (s: Segment, name: string) => void;
  onDelete: (s: Segment) => void;
}) {
  const t = useT();
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");

  if (segments.length === 0) return <p className="text-xs text-neutral-500">{t("segNone")}</p>;

  return (
    <ul className="space-y-1 text-sm">
      {segments.map((s) => (
        <li key={s.id} className="flex flex-wrap items-center gap-2">
          {editing === s.id ? (
            <form
              className="flex gap-1"
              onSubmit={(e) => {
                e.preventDefault();
                onRename(s, draft);
                setEditing(null);
              }}
            >
              <input
                autoFocus
                value={draft}
                maxLength={SEGMENT_NAME_MAX}
                onChange={(e) => setDraft(e.target.value)}
                className="rounded border border-neutral-700 bg-neutral-800 px-2 py-0.5 text-neutral-100"
              />
              <button className="text-emerald-400 hover:underline">{t("segSave")}</button>
              <button type="button" className="text-neutral-400 hover:text-neutral-200" onClick={() => setEditing(null)}>
                {t("segCancel")}
              </button>
            </form>
          ) : (
            <button type="button" onClick={() => onSelect(s)} className="text-left hover:text-emerald-400">
              <span className="font-medium text-neutral-100">{s.name}</span>{" "}
              <span className="text-xs text-neutral-500">
                {fmtM(s.start_m)}–{fmtM(s.end_m)}
              </span>
            </button>
          )}
          {isManager && editing !== s.id && (
            <span className="ml-auto flex gap-2 text-xs">
              <button
                type="button"
                className="text-neutral-400 hover:text-neutral-200"
                onClick={() => {
                  setEditing(s.id);
                  setDraft(s.name);
                }}
              >
                {t("segRename")}
              </button>
              <button
                type="button"
                className="text-red-400 hover:text-red-300"
                onClick={() => {
                  if (window.confirm(t("segConfirmDelete"))) onDelete(s);
                }}
              >
                {t("segDelete")}
              </button>
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}
```

- [ ] **Step 3: Rewrite `app/_components/telemetry/CompareView.tsx`**

```tsx
"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useT } from "@/app/_components/LanguageProvider";
import type { LapFile, LapRow } from "@/app/_lib/telemetry/types";
import { gunzipJson } from "@/app/_lib/telemetry/gunzip";
import { deltaSeries } from "@/app/_lib/telemetry/align";
import { fmtLapMs } from "@/app/_lib/telemetry/leaderboard";
import { fmtM } from "@/app/_lib/telemetry/segment-metrics";
import { sortSegments, validateSegment, SEGMENT_NAME_MAX, type Segment } from "@/app/_lib/telemetry/segments";
import { createSegment, deleteSegment, renameSegment } from "@/app/_lib/telemetry/segments-client";
import TraceChart, { type Series } from "./TraceChart";
import TrackMap from "./TrackMap";
import SegmentList from "./SegmentList";

const COLORS = ["#34d399", "#60a5fa", "#f472b6", "#fbbf24"];
const colorAt = (i: number) => COLORS[i % COLORS.length] ?? "#34d399";

const CHANNELS: { key: string; label: string; unit: string; yFixed?: [number, number]; decimals: number }[] = [
  { key: "speed", label: "chSpeed", unit: "km/h", decimals: 0 },
  { key: "throttle", label: "chThrottle", unit: "", yFixed: [0, 1], decimals: 2 },
  { key: "brake", label: "chBrake", unit: "", yFixed: [0, 1], decimals: 2 },
  { key: "gear", label: "chGear", unit: "", decimals: 0 },
  { key: "steering", label: "chSteering", unit: "°", decimals: 0 },
];

function channel(f: LapFile, key: string): number[] | null {
  const c = f.channels[key];
  return Array.isArray(c) ? c : null;
}

export default function CompareView({
  rows,
  teamId,
  track,
  isManager,
  initialSegments,
}: {
  rows: LapRow[];
  teamId: string;
  track: string;
  isManager: boolean;
  initialSegments: Segment[];
}) {
  const t = useT();
  const [files, setFiles] = useState<LapFile[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState<[number, number] | null>(null);
  const [cursor, setCursor] = useState<number | null>(null);
  const [colors, setColors] = useState<string[]>(() => rows.map((_, i) => colorAt(i)));
  const [segments, setSegments] = useState<Segment[]>(() => sortSegments(initialSegments));
  const [creating, setCreating] = useState(false);
  const [pending, setPending] = useState<{ start_m: number; end_m: number } | null>(null);
  const [segName, setSegName] = useState("");
  const [segError, setSegError] = useState<string | null>(null);

  const colorOf = (i: number) => colors[i] ?? colorAt(i);

  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();
    Promise.all(
      rows.map(async (r) => {
        const { data, error } = await supabase.storage.from("laps").download(r.storage_path);
        if (error || !data) throw new Error(error?.message ?? "missing file");
        return gunzipJson<LapFile>(data);
      }),
    )
      .then((f) => !cancelled && setFiles(f))
      .catch((e: Error) => !cancelled && setError(e.message));
    return () => {
      cancelled = true;
    };
  }, [rows]);

  const fullRange = useMemo<[number, number]>(() => {
    if (!files) return [0, 1];
    return [0, Math.max(...files.map((f) => f.axis.dist[f.axis.dist.length - 1] ?? 1))];
  }, [files]);
  const xRange = zoom ?? fullRange;

  const traces = useMemo(() => {
    if (!files) return [];
    return CHANNELS.map((c) => ({
      ...c,
      series: files
        .map((f, i): Series | null => {
          const y = channel(f, c.key);
          return y ? { color: colors[i] ?? colorAt(i), x: f.axis.dist, y } : null;
        })
        .filter((s): s is Series => s !== null),
    })).filter((c) => c.series.length > 0);
  }, [files, colors]);

  const delta = useMemo<Series[]>(() => {
    const ref = files?.[0]?.axis;
    if (!files || files.length < 2 || !ref) return [];
    return files.slice(1).map((f, i) => ({ color: colors[i + 1] ?? colorAt(i + 1), x: f.axis.dist, y: deltaSeries(ref, f.axis) }));
  }, [files, colors]);

  const mapLaps = useMemo(() => {
    if (!files) return [];
    return files
      .map((f, i) => {
        const lat = channel(f, "lat");
        const lon = channel(f, "lon");
        return lat && lon ? { color: colors[i] ?? colorAt(i), lat, lon, dist: f.axis.dist } : null;
      })
      .filter((m): m is NonNullable<typeof m> => m !== null);
  }, [files, colors]);

  function stopCreating() {
    setCreating(false);
    setPending(null);
    setSegName("");
  }

  async function saveSegment() {
    if (!pending) return;
    const input = { name: segName, start_m: pending.start_m, end_m: pending.end_m };
    const invalid = validateSegment(input);
    if (invalid) {
      setSegError(t(invalid));
      return;
    }
    try {
      const seg = await createSegment({ teamId, track, ...input });
      setSegments((s) => sortSegments([...s, seg]));
      setSegError(null);
      stopCreating();
    } catch (e) {
      setSegError(t((e as Error).message));
    }
  }

  async function rename(seg: Segment, name: string) {
    const invalid = validateSegment({ name, start_m: seg.start_m, end_m: seg.end_m });
    if (invalid) {
      setSegError(t(invalid));
      return;
    }
    try {
      const updated = await renameSegment(seg.id, name);
      setSegments((s) => sortSegments(s.map((x) => (x.id === seg.id ? updated : x))));
      setSegError(null);
    } catch (e) {
      setSegError(t((e as Error).message));
    }
  }

  async function remove(seg: Segment) {
    try {
      await deleteSegment(seg.id);
      setSegments((s) => s.filter((x) => x.id !== seg.id));
      setSegError(null);
    } catch (e) {
      setSegError(t((e as Error).message));
    }
  }

  if (error) return <p className="rounded bg-red-950/50 px-3 py-2 text-sm text-red-300">{t("lapLoadFailed")} {error}</p>;
  if (!files) return <p className="text-neutral-500">{t("loadingLaps")}</p>;

  const common = { xRange, cursorX: cursor, onCursor: setCursor, onZoom: setZoom };

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        {mapLaps.length > 0 ? (
          <TrackMap
            laps={mapLaps}
            cursorX={cursor}
            onCursor={setCursor}
            segments={segments}
            onSegmentClick={(s) => setZoom([s.start_m, s.end_m])}
            creating={creating && pending === null}
            onCreateRange={(start_m, end_m) => setPending({ start_m, end_m })}
            resetLabel={t("mapReset")}
            hint={t("mapHint")}
          />
        ) : (
          <div />
        )}
        <div className="space-y-5">
          <ul className="space-y-2">
            {rows.map((r, i) => (
              <li key={r.id} className="flex items-center gap-2 text-sm">
                <input
                  type="color"
                  aria-label={t("changeColour")}
                  title={t("changeColour")}
                  value={colorOf(i)}
                  onChange={(e) => {
                    const value = e.target.value;
                    setColors((c) => {
                      const next = rows.map((_, k) => c[k] ?? colorAt(k));
                      next[i] = value;
                      return next;
                    });
                  }}
                  className="h-5 w-5 cursor-pointer rounded border-0 bg-transparent p-0"
                />
                <span className="font-medium text-neutral-100">{r.driver_name}</span>
                <span className="font-mono text-neutral-300">{fmtLapMs(r.lap_time_ms)}</span>
                {i === 0 && rows.length > 1 && <span className="text-xs text-neutral-500">({t("referenceLap")})</span>}
              </li>
            ))}
          </ul>

          <section>
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-neutral-400">{t("segTitle")}</h2>
              {creating ? (
                <button type="button" onClick={stopCreating} className="text-xs text-neutral-400 hover:text-neutral-200">
                  {t("segCancel")}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setCreating(true);
                    setPending(null);
                    setSegError(null);
                  }}
                  className="text-sm text-emerald-400 hover:underline"
                >
                  {t("segNew")}
                </button>
              )}
            </div>
            {creating && pending === null && <p className="mb-2 text-xs text-amber-300">{t("segPickStart")}</p>}
            {creating && pending !== null && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void saveSegment();
                }}
                className="mb-2 flex flex-wrap items-center gap-2"
              >
                <span className="text-xs text-neutral-400">
                  {fmtM(pending.start_m)}–{fmtM(pending.end_m)} ({fmtM(pending.end_m - pending.start_m)})
                </span>
                <input
                  autoFocus
                  value={segName}
                  maxLength={SEGMENT_NAME_MAX}
                  onChange={(e) => setSegName(e.target.value)}
                  placeholder={t("segNamePh")}
                  className="rounded border border-neutral-700 bg-neutral-800 px-2 py-1 text-sm text-neutral-100"
                />
                <button className="rounded bg-emerald-600 px-3 py-1 text-sm font-semibold text-white hover:bg-emerald-500">
                  {t("segSave")}
                </button>
              </form>
            )}
            {segError && <p className="mb-2 text-xs text-red-300">{segError}</p>}
            <SegmentList
              segments={segments}
              isManager={isManager}
              onSelect={(s) => setZoom([s.start_m, s.end_m])}
              onRename={(s, name) => void rename(s, name)}
              onDelete={(s) => void remove(s)}
            />
          </section>
        </div>
      </div>

      <div className="space-y-1">
        <p className="mb-2 text-xs text-neutral-500">{t("zoomHint")}</p>
        {delta.length > 0 && (
          <TraceChart
            {...common}
            label={`${t("deltaVs")} ${rows[0]?.driver_name ?? ""} (s)`}
            series={delta}
            zeroLine
            decimals={3}
          />
        )}
        {traces.map((c) => (
          <TraceChart
            key={c.key}
            {...common}
            label={`${t(c.label)}${c.unit ? ` (${c.unit})` : ""}`}
            series={c.series}
            yFixed={c.yFixed}
            decimals={c.decimals}
          />
        ))}
      </div>
    </div>
  );
}
```

- [ ] **Step 4: Pass segments and role from the compare page**

In `app/teams/[teamId]/telemetry/compare/page.tsx` change the queries import to:
```tsx
import { getLapsByIds, getTeamSegments } from "@/app/_lib/telemetry/queries";
```
After `const first = rows[0];` add:
```tsx
  const segments = first ? await getTeamSegments(teamId, first.track) : [];
```
and replace `<CompareView rows={rows} />` with:
```tsx
<CompareView
  rows={rows}
  teamId={teamId}
  track={first?.track ?? ""}
  isManager={role === "manager"}
  initialSegments={segments}
/>
```

- [ ] **Step 5: Verify**

Run: `npm test && npm run typecheck && npm run build`
Expected: all green (if build fails with EINVAL on `.next`, `rm -rf .next` and retry).

- [ ] **Step 6: Commit**

```bash
git add app/_components/telemetry/TrackMap.tsx app/_components/telemetry/SegmentList.tsx app/_components/telemetry/CompareView.tsx "app/teams/[teamId]/telemetry/compare/page.tsx"
git commit -m "feat(telemetry): zoomable track map with distances, team segments from map clicks, lap colour picker"
```

---

### Task 6: Segment analysis table + toggle

**Files:**
- Create: `app/_components/telemetry/SegmentAnalysis.tsx`
- Modify: `app/_components/telemetry/CompareView.tsx`

**Interfaces:**
- Consumes: Task 2 (`segmentMetrics`, `compareMetrics`, `fmtM`, `fmtDistDelta`, `fmtValueDelta`, `LapChannels`), Task 4 `Segment`, Task 5 `CompareView` state (`files`, `colors`, `segments`, `colorOf`, `channel`, `colorAt`).
- Produces: `SegmentAnalysis` props `{ segments: Segment[]; laps: AnalysisLap[] }`, `AnalysisLap { name: string; color: string; lap: LapChannels }`.

- [ ] **Step 1: Create `app/_components/telemetry/SegmentAnalysis.tsx`**

```tsx
"use client";

import { useMemo } from "react";
import { useT } from "@/app/_components/LanguageProvider";
import {
  compareMetrics,
  fmtDistDelta,
  fmtM,
  fmtValueDelta,
  segmentMetrics,
  type LapChannels,
  type MetricDeltas,
  type SegmentMetrics,
} from "@/app/_lib/telemetry/segment-metrics";
import type { Segment } from "@/app/_lib/telemetry/segments";

export interface AnalysisLap {
  name: string;
  color: string;
  lap: LapChannels;
}

function Cell({ value, delta }: { value: string; delta: string }) {
  return (
    <td className="py-1.5 pr-4 align-top">
      <div className="font-mono text-neutral-100">{value}</div>
      {delta && <div className="text-xs text-sky-300">{delta}</div>}
    </td>
  );
}

export default function SegmentAnalysis({ segments, laps }: { segments: Segment[]; laps: AnalysisLap[] }) {
  const t = useT();

  const blocks = useMemo(
    () =>
      segments.map((seg) => {
        const metrics: SegmentMetrics[] = laps.map((l) => segmentMetrics(l.lap, seg));
        const ref = metrics[0];
        return {
          seg,
          rows: laps.map((l, i) => {
            const m = metrics[i]!;
            const d: MetricDeltas | null = i > 0 && ref ? compareMetrics(ref, m) : null;
            return { lap: l, m, d };
          }),
        };
      }),
    [segments, laps],
  );

  if (segments.length === 0) return <p className="text-sm text-neutral-500">{t("segNone")}</p>;

  return (
    <div className="space-y-6">
      {blocks.map(({ seg, rows }) => (
        <section key={seg.id}>
          <h3 className="mb-2 font-semibold text-neutral-100">
            {seg.name}{" "}
            <span className="text-xs font-normal text-neutral-500">
              {fmtM(seg.start_m)}–{fmtM(seg.end_m)}
            </span>
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase tracking-wide text-neutral-500">
                <tr>
                  <th className="py-1 pr-4">{t("colDriver")}</th>
                  <th className="py-1 pr-4">{t("colBrakePoint")}</th>
                  <th className="py-1 pr-4">{t("colPeakBrake")}</th>
                  <th className="py-1 pr-4">{t("colTurnIn")}</th>
                  <th className="py-1 pr-4">{t("colMinSpeed")}</th>
                  <th className="py-1 pr-4">{t("colThrottleOn")}</th>
                  <th className="py-1 pr-4">{t("colFullThrottle")}</th>
                  <th className="py-1 pr-4">{t("colShifts")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ lap, m, d }, i) => (
                  <tr key={i} className="border-t border-neutral-800">
                    <td className="py-1.5 pr-4 align-top">
                      <span className="mr-2 inline-block h-3 w-3 rounded-sm align-middle" style={{ background: lap.color }} />
                      <span className="text-neutral-100">{lap.name}</span>
                    </td>
                    <Cell value={fmtM(m.brakePoint)} delta={d ? fmtDistDelta(d.brakePoint, t) : ""} />
                    <Cell
                      value={m.peakBrake === null ? "—" : `${Math.round(m.peakBrake * 100)}%`}
                      delta={d ? fmtValueDelta(d.peakBrake === null ? null : d.peakBrake * 100, "%") : ""}
                    />
                    <Cell value={fmtM(m.turnIn)} delta={d ? fmtDistDelta(d.turnIn, t) : ""} />
                    <Cell
                      value={m.minSpeed === null ? "—" : `${Math.round(m.minSpeed)} km/h @ ${fmtM(m.minSpeedAt)}`}
                      delta={d ? fmtValueDelta(d.minSpeed, " km/h") : ""}
                    />
                    <Cell value={fmtM(m.throttleOn)} delta={d ? fmtDistDelta(d.throttleOn, t) : ""} />
                    <Cell
                      value={`${fmtM(m.fullThrottle)}${m.pickupLength === null ? "" : ` (${Math.round(m.pickupLength)} m)`}`}
                      delta={
                        d
                          ? [fmtDistDelta(d.fullThrottle, t), fmtDistDelta(d.pickupLength, t, ["longer", "shorter"])]
                              .filter(Boolean)
                              .join(" · ")
                          : ""
                      }
                    />
                    <td className="py-1.5 pr-4 align-top font-mono text-xs text-neutral-200">
                      {m.shifts.length === 0
                        ? "—"
                        : m.shifts.map((s, k) => {
                            const sd = d ? d.shifts[k] ?? null : null;
                            return (
                              <div key={k}>
                                {s.from}→{s.to} @ {fmtM(s.at)}
                                {sd !== null && <span className="ml-1 text-sky-300">({fmtDistDelta(sd, t)})</span>}
                              </div>
                            );
                          })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </div>
  );
}
```

- [ ] **Step 2: Wire it into `CompareView.tsx`**

Add imports:
```tsx
import type { LapChannels } from "@/app/_lib/telemetry/segment-metrics";
import SegmentAnalysis, { type AnalysisLap } from "./SegmentAnalysis";
```
After the `channel()` function add:
```tsx
function lapChannels(f: LapFile): LapChannels {
  const pick = (k: string) => channel(f, k) ?? undefined;
  return { dist: f.axis.dist, speed: pick("speed"), throttle: pick("throttle"), brake: pick("brake"), gear: pick("gear"), steering: pick("steering") };
}
```
After `const [segError, setSegError] = useState<string | null>(null);` add:
```tsx
  const [showAnalysis, setShowAnalysis] = useState(false);
```
After the `mapLaps` `useMemo` add:
```tsx
  const analysisLaps = useMemo<AnalysisLap[]>(() => {
    if (!files) return [];
    return files.map((f, i) => ({ name: rows[i]?.driver_name ?? "", color: colors[i] ?? colorAt(i), lap: lapChannels(f) }));
  }, [files, colors, rows]);
```
Replace:
```tsx
      <div className="space-y-1">
        <p className="mb-2 text-xs text-neutral-500">{t("zoomHint")}</p>
```
with:
```tsx
      <section>
        <label className="flex items-center gap-2 text-sm text-neutral-200">
          <input
            type="checkbox"
            className="accent-emerald-500"
            checked={showAnalysis}
            onChange={(e) => setShowAnalysis(e.target.checked)}
          />
          {t("segAnalysis")}
        </label>
        {showAnalysis && (
          <div className="mt-3">
            <SegmentAnalysis segments={segments} laps={analysisLaps} />
          </div>
        )}
      </section>

      <div className="space-y-1">
        <p className="mb-2 text-xs text-neutral-500">{t("zoomHint")}</p>
```

- [ ] **Step 3: Verify**

Run: `npm test && npm run typecheck && npm run build`
Expected: all green.

- [ ] **Step 4: Commit**

```bash
git add app/_components/telemetry/SegmentAnalysis.tsx app/_components/telemetry/CompareView.tsx
git commit -m "feat(telemetry): segment analysis table vs reference lap behind a toggle"
```

---

### Task 7: Manual check, deploy, installer

**Files:** none

- [ ] **Step 1: Run every suite**

Run: `npm test && npm run typecheck && npm run build && npm run test:desktop`
Expected: all green.

- [ ] **Step 2 (user): Try it locally**

`npm run dev` → http://localhost:3000 → team → Telemetry → compare two Monza laps:
- Map is large; mouse wheel zooms toward the cursor; drag pans; **Reset** refits; markers every 100 m (500 m bold), tighter when zoomed; hover shows "1,245 m" and moves the chart cursor.
- **+ New segment** → click start, click end → name "T1–T2" → **Save** → purple band with the name appears; it's in the list; clicking it zooms the charts.
- **Segment analysis** toggle → table for T1–T2: your lap's values and the other lap's "+10 m later" style differences look plausible against the traces.
- Change a lap's colour → map dots, traces and delta update.
- As manager: Rename and Delete work. (Optional: as the friend/member, Rename/Delete are hidden and the DB blocks them.)

- [ ] **Step 3: Deploy (ask the user first — production)**

```bash
git push origin main
```
Vercel deploys the site (this also ships the desktop-app support from Plan 3).

- [ ] **Step 4: Build the installer**

```bash
cd desktop && npm run dist
```
Expected: `desktop/release/Fast Stop Setup 1.0.0.exe`.
