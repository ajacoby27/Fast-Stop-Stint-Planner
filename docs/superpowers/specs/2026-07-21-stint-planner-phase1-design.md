# Endurance Stint Planner — Phase 1 Design

**Date:** 2026-07-21
**Status:** Approved (design), pending implementation plan
**Scope:** Phase 1 of a 4-phase roadmap. Standalone project (not part of Primus Systems).

---

## Product Vision

A website where sim racers plan pit/fuel strategy for iRacing endurance races.
The finished product is a full endurance strategy suite; this spec covers **Phase 1**
only. Later phases (own specs each): team driver rotation, and live in-race tracking
via the Primus local telemetry bridge.

### Roadmap (context — not built in Phase 1)

| Phase | Delivers |
|---|---|
| **1 (this spec)** | Core fuel/stint calculator + accounts + saved plans |
| 2 | Teams (shared plans, roles) |
| 3 | Driver rotation scheduling (assign drivers to stints, driving-time limits) |
| 4 | Live in-race tracking, connecting to the Primus bridge WebSocket |

The one cross-project dependency: Phase 4 consumes Primus's local iRacing bridge
protocol. Nothing in Phase 1 depends on Primus.

---

## Phase 1 Scope

### In scope
- User accounts (signup / login).
- A stint/fuel calculator supporting **timed** and **fixed-lap** races.
- Fuel + stint math including **refuel rate** and **tyre-change** modeling.
- Fuel unit toggle: **liters / gallons**.
- Save, load, rename, delete named plans per user.

### Explicitly out of scope (later phases / YAGNI)
- Car preset library — manual entry only in Phase 1.
- Teams / sharing.
- Live in-race tracking.
- Fuel-saving (lift-and-coast) optimizer and stint-length optimization.

---

## Tech Stack

- **Next.js (App Router)** — React UI + server code in one framework.
- **Supabase** — Postgres database **and** authentication in one service.
  Auth handles email + Google login; **Row Level Security (RLS)** enforces that a
  user can only read/write their own plans, at the database layer.
- **Vercel** — hosting; deploy on git push.

Rationale: the user is newer to backend/auth/DB work. Supabase collapses auth + DB
into one managed service with RLS doing the hard authorization work, minimizing the
number of moving parts to reason about. All three services have free tiers.

### Data access
Use the **Supabase JS client** for reads/writes, with RLS policies as the security
boundary. No separate ORM in Phase 1 (keeps the stack small for a first backend).

---

## The Calculation Engine

Lives in its own module (`lib/calc/`) as **pure functions** — no UI, no database,
no framework imports. Math in, results out. This isolation makes it thoroughly
unit-testable and directly reusable by Phases 3 and 4.

### Inputs

| Input | Notes |
|---|---|
| Race format | `timed` (duration in seconds) **or** `fixed-lap` (lap count) |
| Average lap time | seconds (UI accepts `m:ss.mmm`) |
| Fuel per lap | liters (internal unit) |
| Tank capacity | liters |
| Pit-lane time loss | seconds lost vs. a normal lap when pitting |
| Refuel rate | liters / second |
| Tyre-change time | seconds |
| Tyre life (optional) | laps a set of tyres lasts |

All fuel stored internally in **liters**; gallons is a display-time conversion.

### Core logic

- **Max fuel stint** = `floor(tank ÷ fuelPerLap)` laps.
- **Stint length limit** = `min(maxFuelStint, tyreLife)` when tyres are being changed;
  otherwise fuel-limited only.
- **Pit-stop service time** = `max(refuelTime, tyreChangeTime)`, modeling iRacing's
  concurrent fuel-and-tyre service. Total time lost at a stop = service time +
  pit-lane time loss.
  - **ASSUMPTION TO VERIFY:** that iRacing services fuel and tyres concurrently
    (stop time = the longer of the two), rather than sequentially. Verify before
    finalizing the engine; if sequential, service time = `refuelTime + tyreChangeTime`.
- **Timed races** require an **iterative solve**, because pit stops consume race time,
  which changes the achievable lap count, which changes the number of stops:
  1. Estimate laps ignoring stops: `laps ≈ raceTime ÷ lapTime`.
  2. Stops required = `ceil(laps ÷ maxStint) − 1`.
  3. Recompute drivable time = `raceTime − stops × stopTimeLost`; re-estimate laps.
  4. Repeat until laps/stops stabilize.
- **Fixed-lap races**: lap count is given; stops = `ceil(laps ÷ maxStint) − 1`;
  total time is derived for information.
- **Fuel to the end:** the final stop fills only enough to reach the finish
  (splash-and-dash), not a full tank.

### Outputs

- Number of stints and number of pit stops.
- Per-stint table: lap range, stint time, fuel to add at the preceding stop,
  tyres changed (yes/no).
- Total fuel used.
- Estimated finish time.
- Fuel margin (e.g., "≈1.2 laps of spare fuel on the final stint").

### Feasibility / edge cases the engine must handle
- Tank too small to complete even one green-flag lap window sensibly.
- Race shorter than a single stint (zero pit stops).
- Non-integer stint divisions (last stint shorter than the rest).

---

## Data Model (Postgres via Supabase)

- **users** — provided by Supabase Auth; not hand-built.
- **plans**
  - `id` (uuid, pk)
  - `user_id` (uuid, fk → auth user) — RLS ties rows to their owner
  - `name` (text)
  - Input fields: `race_format`, `race_duration_s`, `race_laps`, `lap_time_s`,
    `fuel_per_lap_l`, `tank_capacity_l`, `pit_loss_s`, `refuel_rate_lps`,
    `tyre_change_s`, `tyre_life_laps` (nullable)
  - `display_units` (`liters` | `gallons`)
  - `created_at`, `updated_at`

**Results are not stored** — they are recomputed by the engine on load, so saved
plans always reflect the latest engine logic.

RLS policy: a row is readable/writable only when `user_id = auth.uid()`.

---

## Pages & Flow

- **Login page** — Supabase email + Google login.
- **Dashboard** — list of the user's saved plans; "New plan" button; rename/delete.
- **Planner** — the main screen:
  - Left: input form (race-format toggle, units toggle, all numeric inputs).
  - Right: live results panel — stint table + a simple visual timeline of stints
    and pit stops. Recomputes as inputs change.
  - Save / rename / delete the current plan.

Detailed visual layout is deferred to the implementation phase (frontend-design).

---

## Error Handling & Validation

- Numeric inputs validated as positive; lap time accepts `m:ss.mmm` and free seconds.
- Infeasible strategies produce a clear message rather than a crash or silent wrong
  answer (e.g., tank smaller than one lap's fuel).
- Auth/network errors surface friendly messages; unauthenticated access to the
  dashboard/planner redirects to login.

---

## Testing Strategy

- **Calc engine: test-first (TDD)**, with thorough unit coverage:
  - timed vs. fixed-lap races,
  - fuel-limited vs. tyre-limited stints,
  - the timed-race iterative solver converging,
  - edge cases (tank too small, sub-one-stint race, splash-and-dash final stop).
- UI/integration: lighter coverage — form validation and the save/load round-trip.

---

## Open Assumption Log

1. **iRacing pit service concurrency** — Phase 1 models stop service time as
   `max(refuel, tyre)`. Verify against actual iRacing behavior before finalizing.
