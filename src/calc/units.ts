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

/** Format seconds as "m:ss.mmm". */
export function formatLapTime(totalSeconds: number): string {
  const min = Math.floor(totalSeconds / 60);
  const sec = totalSeconds - min * 60;
  const secStr = sec.toFixed(3).padStart(6, "0");
  return `${min}:${secStr}`;
}

const LITERS_PER_US_GALLON = 3.785411784;

export function litersToGallons(liters: number): number {
  return liters / LITERS_PER_US_GALLON;
}

export function gallonsToLiters(gallons: number): number {
  return gallons * LITERS_PER_US_GALLON;
}
