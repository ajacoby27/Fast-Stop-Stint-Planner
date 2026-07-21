# Stint Planner — Stage 1: Real Pit-Stop Timing + Fuel Margin

**Date:** 2026-07-21
**Status:** Approved (design), pending implementation plan
**Context:** Evolves the existing local planner (calc engine + UI). Part of a 3-stage
"team stint schedule" effort. No backend.

---

## Where this fits

The planner currently models a pit stop as a single flat `pitLossS` number. The user
wants pit-stop duration **computed from its parts** and a **fuel margin**. This is the
first of three staged pieces:

- **Stage 1 (this spec):** real pit-stop timing (refuel vs tyre vs pit-lane, concurrent
  model) + fuel margin in laps.
- **Stage 2 (later spec):** per-stop tyre selection — a 4-tyre graphic, one-side-only,
  by-side timing, and choosing which stops take tyres.
- **Stage 3 (later spec):** driver roster + manual per-stint assignment + the wall-clock
  schedule table (race start time, timezone, Start/End, Time Remaining, tyre-set laps
  SOR/EOR), matching the user's reference screenshot.

Stage 1 keeps the current whole-set tyre toggle; Stage 2 refines tyre time to per-side.

---

## Scope

### In scope
- Engine: replace flat pit-loss with a computed pit-stop time from components.
- Engine: expose the per-stop breakdown (refuel / tyre / service / total pit time) and a
  fuel-vs-tyre **limiter** flag.
- Engine: fuel margin expressed in **laps of reserve fuel**.
- UI: relabeled pit-lane input, new fuel-margin input, and a results breakdown that
  highlights the limiter.

### Out of scope (later stages / YAGNI)
- Per-corner / per-side tyre selection and its graphic (Stage 2).
- Choosing which specific stops change tyres (Stage 2).
- Drivers, wall-clock schedule, timezone, tyre-set tracking (Stage 3).
- Any backend / accounts.

---

## Pit-stop timing model

For a given stop that adds `fuelAddedL` litres:

- `refuelTimeS = fuelAddedL / refuelRateLps`
- `tyreTimeS   = changeTyres ? tyreChangeS : 0`   (whole-set for now)
- `serviceTimeS = max(refuelTimeS, tyreTimeS)`    ← concurrent service (iRacing model)
- `pitTimeS     = pitLaneTransitS + serviceTimeS` ← total time in the pit lane ("Pit Time")
- `limiter`: `"fuel"` if `refuelTimeS >= tyreTimeS`, else `"tyre"` (only meaningful when a
  stop occurs; when no tyres are changed the limiter is always `"fuel"`).

**Input change:** the engine's `pitLossS` field is **replaced** by `pitLaneTransitS`
(the fixed drive-through time, in → out). The old flat-loss concept goes away.

**Lap-count solver:** the timed-race solver subtracts **total pit time** per stop
(`pitTimeS`) instead of a flat loss. Because `pitTimeS` now depends on the fuel added at
a stop (which depends on stint length), the solver uses a **representative stop** — a
full-usable-stint refuel — as its per-stop time, consistent with how the current solver
already uses a representative full-stint refuel. The final assembled plan computes each
stop's exact `pitTimeS` from its actual fuel added.

**Assumption (documented):** total pit time is treated as fully "lost" — no racing-lap
progress is credited during the stop. Standard for stint planning and matches the
reference sheet's Start/End + Pit-Time gap structure.

**Assumption carried over:** fuel and tyres are serviced concurrently (`max`), the same
assumption flagged in the original engine spec.

---

## Fuel margin

- New input `fuelMarginLaps` (integer ≥ 0): laps of fuel to always keep in reserve.
- **Usable stint length** shrinks by the margin:
  `usableStintLaps = max(1, floor(tankCapacityL / fuelPerLapL) − fuelMarginLaps)`,
  still also capped by tyre life when changing tyres.
- Every fill carries the reserve, and **total fuel includes** `fuelMarginLaps × fuelPerLapL`
  so the plan never dips below the buffer.
- The existing `finalStintFuelMarginLaps` output (spare tank capacity on the last stint)
  is retained and continues to reflect `usableStintMax − lastStintLaps`.

---

## Engine output additions

Each `Stint` for a stop (index ≥ 1) gains: `refuelTimeS`, `tyreTimeS`, `serviceTimeS`,
`pitTimeS`, and `limiter` (`"fuel" | "tyre"`). For the first stint (race start, no stop)
these are `0` / `"fuel"`. The `StintPlan` gains `totalPitTimeS` (sum of all `pitTimeS`).

All existing outputs remain. `estimatedTotalTimeS` continues to equal driving time plus
the sum of all stops' `pitTimeS` (which it already did, now via the new component model).

---

## UI changes

- **Input form:** relabel the pit input to **"Pit-lane time (s)"** (transit, in → out);
  add **"Fuel margin (laps)"** (integer input, default a small value like `1`).
- **Results:** add a per-stop breakdown — for each stop show **Refuel**, **Tyre**,
  **Service**, and **Pit time**, with the **limiter** visually highlighted (fuel vs tyre),
  echoing the reference sheet's colour cues. Show **total pit time** in the summary.
- Units toggle and live recompute behaviour unchanged; the new numeric inputs follow the
  existing form/format patterns (`buildPlanInput`, formatters).

---

## Testing

- Engine, test-first: component breakdown math (refuel/tyre/service/pit time), the limiter
  flag (fuel- vs tyre-limited), fuel-margin effect on usable stint length and total fuel,
  and the solver still converging with the representative-stop change. Reuse the existing
  worked-example style with hand-computed expected numbers.
- UI: light coverage of the new inputs feeding `buildPlanInput`, plus formatters for the
  new time fields.

---

## Open assumption log

1. Concurrent fuel/tyre service (`max`) — carried from the original engine spec.
2. Total pit time treated as fully lost (no lap progress during a stop).
