export interface TyreCorners {
  LF: boolean;
  RF: boolean;
  LR: boolean;
  RR: boolean;
}

export const NO_TYRES: TyreCorners = { LF: false, RF: false, LR: false, RR: false };

/** Number of sides (0–2) that have at least one changed corner. */
export function sidesChanged(c: TyreCorners): number {
  const left = c.LF || c.LR ? 1 : 0;
  const right = c.RF || c.RR ? 1 : 0;
  return left + right;
}

/**
 * Stationary tyre time: (sides changed ÷ 2) × full-set time.
 * A non-finite full-set time (e.g. a blank/garbage input) yields 0 so it can
 * never poison the schedule clock with NaN.
 */
export function tyreTimeS(c: TyreCorners, fullSetTimeS: number): number {
  if (!Number.isFinite(fullSetTimeS)) return 0;
  return (sidesChanged(c) / 2) * fullSetTimeS;
}
