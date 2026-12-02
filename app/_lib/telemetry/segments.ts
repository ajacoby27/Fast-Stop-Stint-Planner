// Team track segments: shared type, validation and ordering (pure).

export interface Segment {
  id: string;
  team_id: string;
  track: string;
  name: string;
  start_m: number;
  end_m: number;
  created_by: string;
  created_at: string;
}

export const SEGMENT_COLUMNS = "id, team_id, track, name, start_m, end_m, created_by, created_at";
export const SEGMENT_NAME_MAX = 40;

export function validateSegment(input: { name: string; start_m: number; end_m: number }): "segNameInvalid" | "segRangeInvalid" | null {
  const name = input.name.trim();
  if (name.length < 1 || name.length > SEGMENT_NAME_MAX) return "segNameInvalid";
  if (!(input.start_m >= 0) || !(input.end_m > input.start_m)) return "segRangeInvalid";
  return null;
}

export function sortSegments(list: Segment[]): Segment[] {
  return [...list].sort((a, b) => a.start_m - b.start_m || a.name.localeCompare(b.name));
}
