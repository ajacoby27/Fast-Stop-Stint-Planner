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
