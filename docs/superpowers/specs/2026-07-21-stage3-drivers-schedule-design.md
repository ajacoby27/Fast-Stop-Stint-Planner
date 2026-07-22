# Stint Planner — Stage 3: Drivers + Wall-Clock Schedule

**Date:** 2026-07-21
**Status:** Approved (design), pending implementation plan
**Context:** Third staged piece of the "team stint schedule" effort, built ahead of
Stage 2 (tyre selection) at the user's request. No backend.

---

## Where this fits

The user wants the planner to produce the driver/schedule view from their reference
screenshot (Run #, Pit Time, Start, End, Time Remaining, Driver, # Laps, Tyre Set,
Tyre-Laps SOR/EOR). This stage delivers that table **minus the tyre-set columns**
(deferred to a follow-up), plus a driver roster, plus a small refuel-input change.

- **Stage 1 (done):** real pit-stop timing + fuel margin.
- **Stage 2 (deferred):** per-stop tyre selection (4-tyre graphic, by-side timing).
- **Stage 3 (this spec):** refuel-by-time input change; driver roster; wall-clock
  schedule table.
- **Follow-up:** tyre-set laps tracking (SOR/EOR) columns.

---

## Scope

### In scope
- Refuel input: replace "refuel rate (L/s)" with **"Full refuel time (s)"**.
- Driver roster (add/remove; name + colour).
- Race **start time** + **timezone** inputs.
- A **schedule table**: Run #, Pit Time, Start, End, Time Remaining, Driver, # Laps.

### Out of scope (later / YAGNI)
- Tyre Set + Tyre-Laps SOR/EOR columns.
- Cross-timezone conversion / DST math (timezone is a display label this pass).
- Driver persistence across refresh (arrives with accounts).
- Per-corner tyre selection (Stage 2).
- Auto driver rotation / driving-time-limit rules.

---

## Refuel-by-time change

Currently the engine takes `refuelRateLps` and computes a stop's refuel time as
`fuelAdded ÷ rate`. The user prefers to enter **how long a full-tank fill takes**.

- **UI only** — the engine is unchanged. The form field becomes **"Full refuel time (s)"**
  (`fullRefuelTime`, in seconds, unit-independent).
- `buildPlanInput` derives the engine's rate: `refuelRateLps = tankCapacityL ÷ fullRefuelTimeS`.
  Then a stop's refuel time = `fuelAdded ÷ rate = fuelAdded × fullRefuelTime ÷ tank`, which
  scales with fuel added (a splash is quicker than a full fill). A full fill takes exactly
  `fullRefuelTime`.
- Because it is now a time, `fullRefuelTime` is **removed** from the unit-conversion set in
  `convertFormFuelUnits` (only `fuelPerLap` and `tankCapacity` remain unit-dependent).
- Blank/zero `fullRefuelTime` → derived rate is `Infinity`/`NaN`, which the engine's
  existing guard already rejects as infeasible. No new failure path.

---

## Drivers

- `Driver = { id: string; name: string; color: string }`.
- A **roster editor**: add a driver (auto-id, a cycling default colour), edit its name and
  colour, remove it. Held in React state (not persisted this pass).
- **Assignment:** each schedule run has a driver `<select>` (roster names + an unassigned
  "—"). Manual. Stored as a map from stint index → driver id; assignments for indices that
  no longer exist (when the plan shrinks) are simply ignored.

---

## Race start + timezone

- **Start time** input (time-of-day, `HH:MM`) and a **timezone** dropdown (populated from
  `Intl.supportedValuesOf("timeZone")` when available, else a curated common list;
  defaulting to the browser's `Intl.DateTimeFormat().resolvedOptions().timeZone`).
- The schedule is computed entirely within that one timezone by advancing a clock from the
  start time; the timezone is shown as **context only** (no conversion). Times that cross
  midnight wrap (mod 24h).

---

## Schedule computation (pure)

A pure, test-driven function turns the plan's stints into schedule rows:

```
buildSchedule(stints, { raceStartSecondsOfDay, totalRaceTimeS }) -> ScheduleRow[]
```

- Iterate stints in order, carrying a `clock` (seconds) initialised to
  `raceStartSecondsOfDay`:
  - `pitTimeS` = the stint's `pitTimeS` (the stop **before** this run; 0 for run 1).
  - advance `clock += pitTimeS`; `startS = clock`; advance `clock += stintTimeS`;
    `endS = clock`.
  - `timeRemainingS = max(0, totalRaceTimeS − (startS − raceStartSecondsOfDay))`.
- `ScheduleRow = { run, pitTimeS, startS, endS, timeRemainingS, laps }` (run is 1-based;
  `startS`/`endS` are seconds-of-day and may exceed 86400 before formatting wraps them).
- `totalRaceTimeS` = the race duration for timed races, or the plan's
  `estimatedTotalTimeS` for fixed-lap races (supplied by the caller).
- Driver identity is **not** part of this function — the UI joins it from roster state by
  stint index, keeping the schedule math pure and driver-agnostic.

---

## Formatting

- `formatHMS(seconds)` → `"HH:MM:SS"` (2-digit hour) for pit time, time remaining.
- Clock-of-day cells use `formatHMS(startS mod 86400)` → e.g. `"10:50:00"`.

---

## UI layout

- Inputs (left) and the existing calculator results (right) stay.
- A new full-width **Schedule** section below:
  - a header row with **Start time**, **Timezone**, and the **driver roster editor**;
  - the **schedule table** with a colour-coded driver `<select>` per run.
- Dark theme, consistent with the app. The table lives in an `overflow-x-auto` wrapper.

---

## Testing

- `buildSchedule`: test-first — clock advance across stints (start/end/pit gaps),
  time-remaining at each run, timed vs fixed-lap `totalRaceTimeS`, and the run-1 zero-pit
  case. Hand-computed expected values echoing the reference screenshot's structure.
- `formatHMS` / clock wrapping: unit tests including midnight wrap.
- `buildPlanInput`: the refuel-time → rate derivation.
- Components: light coverage; verified live in the browser.

---

## Open assumption log

1. Timezone is display context only (no cross-zone/DST conversion) this pass.
2. Driver assignments and roster are in-memory (persistence arrives with accounts).
