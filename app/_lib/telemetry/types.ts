export type SessionFilter = "all" | "practice" | "qualify" | "race";

export interface LapRow {
  id: string;
  user_id: string;
  driver_name: string;
  car: string;
  car_name: string;
  track: string;
  track_name: string;
  session_type: string;
  lap_number: number;
  lap_time_ms: number;
  sectors_ms: number[];
  is_session_best: boolean;
  storage_path: string;
  driven_at: string;
}

export interface LapFile {
  format: "fast-stop-lap-v1";
  meta: {
    car: string;
    carName: string;
    track: string;
    trackName: string;
    driver: string;
    sessionType: string;
    lapNumber: number;
    iracingLap: number;
    lapTimeMs: number;
    sectorsPct: number[];
  };
  axis: { dist: number[]; time: number[] };
  channels: Record<string, number[] | Record<string, number[]>>;
}

export interface TeamRef {
  id: string;
  name: string;
}

export const LAP_COLUMNS =
  "id, user_id, driver_name, car, car_name, track, track_name, session_type, lap_number, lap_time_ms, sectors_ms, is_session_best, storage_path, driven_at";
