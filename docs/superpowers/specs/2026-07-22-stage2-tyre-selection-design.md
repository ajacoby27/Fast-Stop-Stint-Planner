# Stint Planner — Stage 2: Per-Stop Tyre Selection

**Date:** 2026-07-22
**Status:** Approved (design), pending implementation plan
**Context:** Per-stop tyre selection, built after Stage 3 (drivers/schedule) at the user's
request. No backend. Next after this: driver fuel targets (a bigger planner rewrite).

---

## Goal

Let the user pick, **per stop**, whether tyres change and which corners (LF/RF/LR/RR),
with the stop's time updating accordingly — and consolidate all per-stop pit detail into
the schedule table.

---

## Scope

### In scope
- Remove the global "Change tyres" toggle and the tyre-life input.
- One **"Tyre set change (s)"** input (time to change all four).
- In the schedule, a **Tyres** column per run with **LF / RF / LR / RR** checkboxes.
- Tyre time by side; each run's Pit Time recomputed tyre-aware.
- Move per-stop pit detail out of the calculator results into the schedule (single home).

### Out of scope
- Driver fuel targets (next stage — a sequential per-driver planner rewrite).
- Tyre life / stint-length capping (dropped, per decision).
- Tyre-set inventory & SOR/EOR laps.
- Persistence.

---

## Tyre-time model

For a stop with corners `{ LF, RF, LR, RR }` and a full-set change time `fullSetTimeS`:

- `sidesChanged = (LF || LR ? 1 : 0) + (RF || RR ? 1 : 0)` (0, 1, or 2).
- `tyreTimeS = (sidesChanged / 2) × fullSetTimeS`.

So none = 0, one side = half a set, both sides = a full set. Implemented as a pure,
tested helper `tyreTimeS(corners, fullSetTimeS)`.

---

## Engine

**Unchanged.** The engine keeps its `changeTyres` / `tyreChangeS` / `tyreLifeLaps` fields,
but `buildPlanInput` now always passes `changeTyres: false`, `tyreChangeS: 0`,
`tyreLifeLaps: undefined`, so the engine's own tyre logic is inert. Tyre timing lives
entirely in the schedule layer. (The dead engine tyre paths get cleaned up in the later
driver-fuel-target rewrite — not now.)

---

## Schedule (where tyres live now)

`buildSchedule` becomes tyre-aware. New options:

```
buildSchedule(stints, {
  raceStartSecondsOfDay,
  totalRaceTimeS,
  pitLaneTransitS,
  tyreSetChangeS,
  tyresByRun,           // Record<run, TyreCorners>
})
```

Per stint `i` (run `i+1`):
- run 1 (`i === 0`): no stop → `pitTimeS = 0`.
- otherwise: `tyre = tyreTimeS(tyresByRun[run] ?? none, tyreSetChangeS)`;
  `pitTimeS = pitLaneTransitS + max(stint.refuelTimeS, tyre)`.
- clock advances by `pitTimeS` then `stintTimeS` as before; `timeRemainingS` unchanged.

`stint.refuelTimeS` (engine-provided, tyre-free) supplies the refuel component;
`stint.pitTimeS` from the engine is no longer used by the schedule.

`totalRaceTimeS` passed by the caller: `durationS` for timed races; the engine's
`estimatedTotalTimeS` for fixed-lap (a tyre-free approximation for the Time-Remaining
column only — acceptable; enduros are timed in practice).

---

## UI

### Inputs (left)
- Delete the "Change tyres at stops" section (toggle + tyre-change + tyre-life).
- Add **"Tyre set change (s)"** near the fuel fields.

### Results (calculator, right)
- **Simplified:** drop the Refuel / Tyre / Pit columns, the Tyres ✓ column, and the
  "Total pit time" and "Est. finish" chips (all now shown tyre-aware in the schedule).
- Keeps: Total laps / Pit stops / Total fuel chips, timeline, and a clean stint table
  (# / Laps / Time / Fuel add).

### Schedule (below)
- New **Tyres** column: a compact 2×2 grid of LF · RF / LR · RR checkboxes per run
  (Run 1 has none — it is the start).
- **Pit Time** column reflects the tyre selection live.
- A small summary line under the table: **Total pit time** (sum of run pit times) and
  **Est. finish** (last run's end − race start), both tyre-aware.
- New state `tyresByRun: Record<number, TyreCorners>` alongside `driverByRun`.

---

## Testing

- `tyreTimeS` / `sidesChanged`: pure unit tests (none/one-side/both/single-corner).
- `buildSchedule`: updated tests — no-tyre stop reproduces the prior pit time (25 + refuel);
  a both-sides stop adds the full set time via the `max`.
- `buildPlanInput`: confirms it passes `changeTyres: false` (engine tyres inert).
- Components: light; verified live.

---

## Open assumptions

1. Fixed-lap "time remaining" uses the engine's tyre-free estimate (minor; timed races
   are exact).
2. Tyre selection and roster remain in-memory (persistence arrives with accounts).
