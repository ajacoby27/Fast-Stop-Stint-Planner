"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useT } from "@/app/_components/LanguageProvider";
import type { LapFile, LapRow } from "@/app/_lib/telemetry/types";
import { gunzipJson } from "@/app/_lib/telemetry/gunzip";
import { deltaSeries } from "@/app/_lib/telemetry/align";
import { fmtLapMs } from "@/app/_lib/telemetry/leaderboard";
import TraceChart, { type Series } from "./TraceChart";
import TrackMap from "./TrackMap";

const COLORS = ["#34d399", "#60a5fa", "#f472b6", "#fbbf24"];
const colorAt = (i: number) => COLORS[i % COLORS.length] ?? "#34d399";

const CHANNELS: { key: string; label: string; unit: string; yFixed?: [number, number]; decimals: number }[] = [
  { key: "speed", label: "chSpeed", unit: "km/h", decimals: 0 },
  { key: "throttle", label: "chThrottle", unit: "", yFixed: [0, 1], decimals: 2 },
  { key: "brake", label: "chBrake", unit: "", yFixed: [0, 1], decimals: 2 },
  { key: "gear", label: "chGear", unit: "", decimals: 0 },
  { key: "steering", label: "chSteering", unit: "°", decimals: 0 },
];

function channel(f: LapFile, key: string): number[] | null {
  const c = f.channels[key];
  return Array.isArray(c) ? c : null;
}

export default function CompareView({ rows }: { rows: LapRow[] }) {
  const t = useT();
  const [files, setFiles] = useState<LapFile[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState<[number, number] | null>(null);
  const [cursor, setCursor] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();
    Promise.all(
      rows.map(async (r) => {
        const { data, error } = await supabase.storage.from("laps").download(r.storage_path);
        if (error || !data) throw new Error(error?.message ?? "missing file");
        return gunzipJson<LapFile>(data);
      }),
    )
      .then((f) => !cancelled && setFiles(f))
      .catch((e: Error) => !cancelled && setError(e.message));
    return () => {
      cancelled = true;
    };
  }, [rows]);

  const fullRange = useMemo<[number, number]>(() => {
    if (!files) return [0, 1];
    return [0, Math.max(...files.map((f) => f.axis.dist[f.axis.dist.length - 1] ?? 1))];
  }, [files]);
  const xRange = zoom ?? fullRange;

  const traces = useMemo(() => {
    if (!files) return [];
    return CHANNELS.map((c) => ({
      ...c,
      series: files
        .map((f, i): Series | null => {
          const y = channel(f, c.key);
          return y ? { color: colorAt(i), x: f.axis.dist, y } : null;
        })
        .filter((s): s is Series => s !== null),
    })).filter((c) => c.series.length > 0);
  }, [files]);

  const delta = useMemo<Series[]>(() => {
    const ref = files?.[0]?.axis;
    if (!files || files.length < 2 || !ref) return [];
    return files.slice(1).map((f, i) => ({ color: colorAt(i + 1), x: f.axis.dist, y: deltaSeries(ref, f.axis) }));
  }, [files]);

  const mapLaps = useMemo(() => {
    if (!files) return [];
    return files
      .map((f, i) => {
        const lat = channel(f, "lat");
        const lon = channel(f, "lon");
        return lat && lon ? { color: colorAt(i), lat, lon, dist: f.axis.dist } : null;
      })
      .filter((m): m is NonNullable<typeof m> => m !== null);
  }, [files]);

  if (error) return <p className="rounded bg-red-950/50 px-3 py-2 text-sm text-red-300">{t("lapLoadFailed")} {error}</p>;
  if (!files) return <p className="text-neutral-500">{t("loadingLaps")}</p>;

  const common = { xRange, cursorX: cursor, onCursor: setCursor, onZoom: setZoom };

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
      <div className="space-y-1">
        <p className="mb-2 text-xs text-neutral-500">{t("zoomHint")}</p>
        {delta.length > 0 && (
          <TraceChart
            {...common}
            label={`${t("deltaVs")} ${rows[0]?.driver_name ?? ""} (s)`}
            series={delta}
            zeroLine
            decimals={3}
          />
        )}
        {traces.map((c) => (
          <TraceChart
            key={c.key}
            {...common}
            label={`${t(c.label)}${c.unit ? ` (${c.unit})` : ""}`}
            series={c.series}
            yFixed={c.yFixed}
            decimals={c.decimals}
          />
        ))}
      </div>
      <aside className="space-y-4">
        <ul className="space-y-2">
          {rows.map((r, i) => (
            <li key={r.id} className="flex items-center gap-2 text-sm">
              <span className="inline-block h-3 w-3 rounded-sm" style={{ background: colorAt(i) }} />
              <span className="font-medium text-neutral-100">{r.driver_name}</span>
              <span className="font-mono text-neutral-300">{fmtLapMs(r.lap_time_ms)}</span>
              {i === 0 && rows.length > 1 && <span className="text-xs text-neutral-500">({t("referenceLap")})</span>}
            </li>
          ))}
        </ul>
        {mapLaps.length > 0 && <TrackMap laps={mapLaps} cursorX={cursor} />}
      </aside>
    </div>
  );
}
