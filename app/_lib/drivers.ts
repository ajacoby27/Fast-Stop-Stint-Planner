export interface Driver {
  id: string;
  name: string;
  color: string;
}

export const DRIVER_COLORS = [
  "#ef4444", // red
  "#3b82f6", // blue
  "#eab308", // yellow
  "#22c55e", // green
  "#a855f7", // purple
  "#f97316", // orange
] as const;

let counter = 0;

/** Create a blank driver with a palette colour chosen by index. */
export function newDriver(index: number): Driver {
  counter += 1;
  return {
    id: `driver-${Date.now()}-${counter}`,
    name: "",
    color: DRIVER_COLORS[index % DRIVER_COLORS.length]!,
  };
}

/**
 * Pick near-black or near-white text for legibility on a given hex background,
 * using perceived (sRGB-weighted) luminance. Falls back to dark text on a
 * malformed colour.
 */
export function readableTextColor(hex: string): string {
  const match = /^#?([0-9a-fA-F]{6})$/.exec(hex.trim());
  if (!match) return "#0a0a0a";
  const int = parseInt(match[1]!, 16);
  const r = (int >> 16) & 255;
  const g = (int >> 8) & 255;
  const b = int & 255;
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.55 ? "#0a0a0a" : "#f5f5f5";
}
