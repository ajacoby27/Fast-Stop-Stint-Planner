/** Parse "m:ss.mmm" or bare-seconds strings to seconds. NaN if invalid. */
export function parseLapTime(input: string): number {
  const s = input.trim();
  if (s === "") return NaN;
  if (s.includes(":")) {
    const [minPart, secPart] = s.split(":");
    const min = Number(minPart);
    const sec = Number(secPart);
    if (Number.isNaN(min) || Number.isNaN(sec)) return NaN;
    return min * 60 + sec;
  }
  const n = Number(s);
  return Number.isNaN(n) ? NaN : n;
}

/**
 * Format seconds as "m:ss.mmm".
 * Expects non-negative seconds; negative values are clamped to 0:00.000.
 */
export function formatLapTime(totalSeconds: number): string {
  if (totalSeconds < 0) totalSeconds = 0;
  // Round to whole milliseconds first so the seconds field stays in [0, 60).
  const totalMs = Math.round(totalSeconds * 1000);
  const min = Math.floor(totalMs / 60000);
  const remainMs = totalMs - min * 60000;
  const secStr = (remainMs / 1000).toFixed(3).padStart(6, "0");
  return `${min}:${secStr}`;
}

const LITERS_PER_US_GALLON = 3.785411784;

export function litersToGallons(liters: number): number {
  return liters / LITERS_PER_US_GALLON;
}

export function gallonsToLiters(gallons: number): number {
  return gallons * LITERS_PER_US_GALLON;
}
