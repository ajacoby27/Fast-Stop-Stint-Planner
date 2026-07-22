import { litersToGallons } from "@/src/calc/units";
import type { Units } from "./form";

/** Returns the class string for a segmented-toggle button. */
export function segButtonClass(active: boolean): string {
  return (
    "px-3 py-1 text-sm " +
    (active ? "bg-emerald-600 text-white" : "bg-neutral-800 text-neutral-300")
  );
}

export function fuelUnitLabel(units: Units): string {
  return units === "gallons" ? "gal" : "L";
}

/** Format a liter amount in the chosen display units, to one decimal. */
export function formatFuel(liters: number, units: Units): string {
  if (!Number.isFinite(liters)) return "—";
  const value = units === "gallons" ? litersToGallons(liters) : liters;
  return value.toFixed(1);
}

/** Format a duration as "2h 41m" (or "41m" under an hour). */
export function formatBigDuration(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds)) return "—";
  const totalMinutes = Math.round(totalSeconds / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes - hours * 60;
  return hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;
}

/** Format a duration as "mm:ss" (used for stint times). */
export function formatMinSec(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds)) return "—";
  const whole = Math.round(totalSeconds);
  const minutes = Math.floor(whole / 60);
  const seconds = whole - minutes * 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

/** Format a short pit/service duration: "49s" under a minute, else "m:ss". */
export function formatSeconds(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds)) return "—";
  const whole = Math.round(totalSeconds);
  if (whole < 60) return `${whole}s`;
  const minutes = Math.floor(whole / 60);
  const seconds = whole - minutes * 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

/** Format a duration/clock as zero-padded "HH:MM:SS". */
export function formatHMS(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds)) return "—";
  const whole = Math.round(totalSeconds);
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const seconds = whole % 60;
  const pad = (n: number) => n.toString().padStart(2, "0");
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
}
