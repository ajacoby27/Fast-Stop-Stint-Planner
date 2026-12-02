# Track Map Zoom, Team Segments & Segment Analysis — Design

**Date:** 2026-12-02
**Status:** Approved in brainstorming, pending spec review
**Builds on:** `2026-12-01-team-telemetry-desktop-design.md` (compare viewer at `/teams/[teamId]/telemetry/compare`)

## Goal

Make the compare viewer a corner-by-corner coaching tool: a large zoomable
track map with distances, team-shared named track segments (e.g. Monza
"T1–T2") created by clicking two points on the map, and a segment analysis
table comparing each lap's driving inputs against the reference lap.
Also: per-lap colour picker.

## Decisions (from brainstorming)

| Topic | Decision |
|---|---|
| Lap colours | Swatch per lap in the compare view opens a colour picker; affects every chart + the map; **this view only** (resets on reload) |
| Segment visibility | **Team-wide**: every member sees the team's segments for that track |
| Create segment | Any team member |
| Rename / delete segment | **Team manager only** |
| How to create | Click start + end on the **track map** (snaps to the reference lap's line) |
| Comparison | Every metric shown for each lap **and as a difference vs the reference lap** (first lap in the URL) |
| Computation | In the browser from the already-downloaded lap blobs; nothing changes in upload |

## Out of scope

Segments crossing the start/finish line; per-driver saved colours;
auto-detecting corners; storing computed metrics.

## 1. Data: `public.segments`

| Column | Type | Notes |
|---|---|---|
| `id` | uuid pk default gen_random_uuid() | |
| `team_id` | uuid → teams(id) on delete cascade | |
| `track` | text | same stable id as `laps.track` (e.g. `monza|Full`) |
| `name` | text, 1–40 chars | e.g. "T1–T2" |
| `start_m` | real, ≥ 0 | metres from the start/finish line (LapDist) |
| `end_m` | real, > `start_m` | |
| `created_by` | uuid → auth.users, default `auth.uid()` | |
| `created_at` | timestamptz default now() | |

- Index `(team_id, track)`.
- RLS: select = `is_team_member(team_id)`; insert = member and `created_by = auth.uid()`; update and delete = `is_team_manager(team_id)`.
- New SQL file `supabase/segments.sql` (pasted into the SQL Editor, re-runnable) and a rolled-back self-check `supabase/segments-rls-check.sql` (non-member can't read; member can insert but not update/delete; manager can update/delete; created_by can't be spoofed; end_m ≤ start_m rejected).

## 2. Track map

- Large panel above the charts (≈ half page width), lap list beside it.
- **Zoom/pan**: mouse wheel zooms toward the cursor; drag pans; **Reset** button.
- **Distance markers** along the reference lap's line: tick + label every 100 m (bold label every 500 m); spacing tightens to 50 m / 25 m as zoom increases so labels stay ~60+ px apart.
- **Hover**: nearest point on the reference line within ~12 px shows its distance ("1,245 m") and drives the shared cursor (charts' cursor line moves); chart hover still moves map dots.
- **New segment**: "+ New segment" → click start → click end (both snap to nearest reference-line point; live highlight with start, end, length) → name input → Save (inserts row) / Cancel. If end < start the two are swapped; zero length rejected.
- **Segments shown** as coloured bands along the line with their name; clicking a band zooms the charts to it.
- **Manage list** (beside the map): each segment with name + range; manager sees Rename / Delete.
- **Lap colours**: each lap in the lap list has a swatch (`<input type="color">`); changing it recolours that lap on the map, every trace and the delta trace.

## 3. Segment analysis

Toggle "Segment analysis" above the charts → table, one block per segment,
one row per lap (reference first). Each cell: the lap's value, and for
non-reference laps the difference vs the reference.

All measurements use only samples with `start_m ≤ dist ≤ end_m`:

| Metric | Definition | Difference |
|---|---|---|
| Brake point | first dist where brake ≥ `BRAKE_ON = 0.05` | metres, "later"/"earlier" |
| Peak brake | max brake (0–1, shown %) | percentage points |
| Turn-in | first dist where \|steering\| ≥ `TURN_IN_FRACTION = 0.2` × that lap's max \|steering\| in the segment | metres, "later"/"earlier" |
| Minimum speed | min speed (km/h) and its dist | km/h (+ the dist) |
| Throttle pick-up | first dist **after the min-speed point** where throttle ≥ `THROTTLE_ON = 0.05` | metres |
| Full throttle | first dist after pick-up where throttle ≥ `THROTTLE_FULL = 0.98`; also pick-up→full length | metres; length difference in metres |
| Shift points | each gear change "from→to @ dist" | per shift, matched to the reference by same from→to in order of occurrence; metres |

- A metric that doesn't occur shows "—"; differences need both values.
- Distance differences are neutral-coloured ("later"/"earlier" isn't good or bad); value differences show a sign.
- Thresholds are named constants in one module.

## Code layout

- `app/_lib/telemetry/segment-metrics.ts` (+ tests): `sliceSegment`, `segmentMetrics(lap, seg)`, `compareMetrics(ref, lap)`, constants.
- `app/_lib/telemetry/map-geometry.ts` (+ tests): projection, nearest-point-on-line, distance-marker placement, zoom math.
- `app/_lib/telemetry/segments.ts`: types + server/browser queries.
- Components: `TrackMap` rewritten (zoom/pan/markers/segments/creation), `SegmentList`, `SegmentAnalysis`, `CompareView` (colours state, layout, toggle).
- Server actions for rename/delete (manager); create via browser client insert (RLS-enforced).
- i18n keys ×5.

## Testing

- Vitest: segment metrics on synthetic laps with known answers (each metric, missing events, shift matching, deltas); map geometry (projection round-trip, nearest point, marker spacing).
- SQL RLS self-check script.
- Manual: real Monza laps — create "T1–T2", zoom, read distances, toggle analysis, change colours, manager rename/delete, member cannot.
