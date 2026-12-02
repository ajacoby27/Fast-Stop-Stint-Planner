"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useT } from "@/app/_components/LanguageProvider";
import type { LapFile, LapRow } from "@/app/_lib/telemetry/types";
import { gunzipJson } from "@/app/_lib/telemetry/gunzip";
import { deltaSeries } from "@/app/_lib/telemetry/align";
import { fmtLapMs } from "@/app/_lib/telemetry/leaderboard";
import { fmtM, type LapChannels } from "@/app/_lib/telemetry/segment-metrics";
import { buildMarkers, segmentDeltaMarkers, type MarkerChannel } from "@/app/_lib/telemetry/chart-markers";
import { sortSegments, validateSegment, SEGMENT_NAME_MAX, type Segment } from "@/app/_lib/telemetry/segments";
import { createSegment, deleteSegment, renameSegment } from "@/app/_lib/telemetry/segments-client";
import TraceChart, { type Series } from "./TraceChart";
import TrackMap from "./TrackMap";
import SegmentList from "./SegmentList";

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

function lapChannels(f: LapFile): LapChannels {
  const pick = (k: string) => channel(f, k) ?? undefined;
  return { dist: f.axis.dist, speed: pick("speed"), throttle: pick("throttle"), brake: pick("brake"), gear: pick("gear"), steering: pick("steering") };
}

export default function CompareView({
  rows,
  teamId,
  track,
  isManager,
  initialSegments,
}: {
  rows: LapRow[];
  teamId: string;
  track: string;
  isManager: boolean;
  initialSegments: Segment[];
}) {
  const t = useT();
  const [files, setFiles] = useState<LapFile[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState<[number, number] | null>(null);
  const [cursor, setCursor] = useState<number | null>(null);
  const [colors, setColors] = useState<string[]>(() => rows.map((_, i) => colorAt(i)));
  const [segments, setSegments] = useState<Segment[]>(() => sortSegments(initialSegments));
  const [creating, setCreating] = useState(false);
  const [pending, setPending] = useState<{ start_m: number; end_m: number } | null>(null);
  const [segName, setSegName] = useState("");
  const [segError, setSegError] = useState<string | null>(null);
  const [showMarkers, setShowMarkers] = useState(true);

  const colorOf = (i: number) => colors[i] ?? colorAt(i);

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
          return y ? { color: colors[i] ?? colorAt(i), x: f.axis.dist, y } : null;
        })
        .filter((s): s is Series => s !== null),
    })).filter((c) => c.series.length > 0);
  }, [files, colors]);

  const delta = useMemo<Series[]>(() => {
    const ref = files?.[0]?.axis;
    if (!files || files.length < 2 || !ref) return [];
    return files.slice(1).map((f, i) => ({ color: colors[i + 1] ?? colorAt(i + 1), x: f.axis.dist, y: deltaSeries(ref, f.axis) }));
  }, [files, colors]);

  const mapLaps = useMemo(() => {
    if (!files) return [];
    return files
      .map((f, i) => {
        const lat = channel(f, "lat");
        const lon = channel(f, "lon");
        return lat && lon ? { color: colors[i] ?? colorAt(i), lat, lon, dist: f.axis.dist } : null;
      })
      .filter((m): m is NonNullable<typeof m> => m !== null);
  }, [files, colors]);

  const markers = useMemo(
    () =>
      showMarkers && files
        ? buildMarkers(segments, files.map((f, i) => ({ color: colors[i] ?? colorAt(i), lap: lapChannels(f) })))
        : null,
    [showMarkers, files, colors, segments],
  );

  const deltaMarkers = useMemo(
    () =>
      showMarkers && files && files.length >= 2 && files[0]
        ? segmentDeltaMarkers(
            segments,
            files[0].axis,
            files.slice(1).map((f, i) => ({ color: colors[i + 1] ?? colorAt(i + 1), axis: f.axis })),
          )
        : undefined,
    [showMarkers, files, colors, segments],
  );

  function stopCreating() {
    setCreating(false);
    setPending(null);
    setSegName("");
    setSegError(null);
  }

  async function saveSegment() {
    if (!pending) return;
    const input = { name: segName, start_m: pending.start_m, end_m: pending.end_m };
    const invalid = validateSegment(input);
    if (invalid) {
      setSegError(t(invalid));
      return;
    }
    try {
      const seg = await createSegment({ teamId, track, ...input });
      setSegments((s) => sortSegments([...s, seg]));
      setSegError(null);
      stopCreating();
    } catch (e) {
      setSegError(t((e as Error).message));
    }
  }

  async function rename(seg: Segment, name: string): Promise<boolean> {
    const invalid = validateSegment({ name, start_m: seg.start_m, end_m: seg.end_m });
    if (invalid) {
      setSegError(t(invalid));
      return false;
    }
    try {
      const updated = await renameSegment(seg.id, name);
      setSegments((s) => sortSegments(s.map((x) => (x.id === seg.id ? updated : x))));
      setSegError(null);
      return true;
    } catch (e) {
      setSegError(t((e as Error).message));
      return false;
    }
  }

  async function remove(seg: Segment) {
    try {
      await deleteSegment(seg.id);
      setSegments((s) => s.filter((x) => x.id !== seg.id));
      setSegError(null);
    } catch (e) {
      setSegError(t((e as Error).message));
    }
  }

  if (error) return <p className="rounded bg-red-950/50 px-3 py-2 text-sm text-red-300">{t("lapLoadFailed")} {error}</p>;
  if (!files) return <p className="text-neutral-500">{t("loadingLaps")}</p>;

  const big = showMarkers && segments.length > 0;
  const common = {
    xRange,
    cursorX: cursor,
    onCursor: setCursor,
    onZoom: setZoom,
    ...(big ? { height: 190, padTop: 30, padBottom: 18 } : {}),
  };

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        {mapLaps.length > 0 ? (
          <TrackMap
            laps={mapLaps}
            cursorX={cursor}
            onCursor={setCursor}
            segments={segments}
            onSegmentClick={(s) => setZoom([s.start_m, s.end_m])}
            creating={creating && pending === null}
            onCreateRange={(start_m, end_m) => setPending({ start_m, end_m })}
            resetLabel={t("mapReset")}
            hint={t("mapHint")}
          />
        ) : (
          <div />
        )}
        <div className="space-y-5">
          <ul className="space-y-2">
            {rows.map((r, i) => (
              <li key={r.id} className="flex items-center gap-2 text-sm">
                <input
                  type="color"
                  aria-label={t("changeColour")}
                  title={t("changeColour")}
                  value={colorOf(i)}
                  onChange={(e) => {
                    const value = e.target.value;
                    setColors((c) => {
                      const next = rows.map((_, k) => c[k] ?? colorAt(k));
                      next[i] = value;
                      return next;
                    });
                  }}
                  className="h-5 w-5 cursor-pointer rounded border-0 bg-transparent p-0"
                />
                <span className="font-medium text-neutral-100">{r.driver_name}</span>
                <span className="font-mono text-neutral-300">{fmtLapMs(r.lap_time_ms)}</span>
                {i === 0 && rows.length > 1 && <span className="text-xs text-neutral-500">({t("referenceLap")})</span>}
              </li>
            ))}
          </ul>

          <section>
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-neutral-400">{t("segTitle")}</h2>
              {creating ? (
                <button type="button" onClick={stopCreating} className="text-xs text-neutral-400 hover:text-neutral-200">
                  {t("segCancel")}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setCreating(true);
                    setPending(null);
                    setSegError(null);
                  }}
                  className="text-sm text-emerald-400 hover:underline"
                >
                  {t("segNew")}
                </button>
              )}
            </div>
            {creating && pending === null && <p className="mb-2 text-xs text-amber-300">{t("segPickStart")}</p>}
            {creating && pending !== null && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void saveSegment();
                }}
                className="mb-2 flex flex-wrap items-center gap-2"
              >
                <span className="text-xs text-neutral-400">
                  {fmtM(pending.start_m)}–{fmtM(pending.end_m)} ({fmtM(pending.end_m - pending.start_m)})
                </span>
                <input
                  autoFocus
                  value={segName}
                  maxLength={SEGMENT_NAME_MAX}
                  onChange={(e) => setSegName(e.target.value)}
                  placeholder={t("segNamePh")}
                  className="rounded border border-neutral-700 bg-neutral-800 px-2 py-1 text-sm text-neutral-100"
                />
                <button className="rounded bg-emerald-600 px-3 py-1 text-sm font-semibold text-white hover:bg-emerald-500">
                  {t("segSave")}
                </button>
              </form>
            )}
            {segError && <p className="mb-2 text-xs text-red-300">{segError}</p>}
            <SegmentList
              segments={segments}
              isManager={isManager}
              onSelect={(s) => setZoom([s.start_m, s.end_m])}
              onRename={(s, name) => rename(s, name)}
              onDelete={(s) => void remove(s)}
            />
          </section>
        </div>
      </div>

      <section>
        <label className="flex items-center gap-2 text-sm text-neutral-200">
          <input
            type="checkbox"
            className="accent-emerald-500"
            checked={showMarkers}
            onChange={(e) => setShowMarkers(e.target.checked)}
          />
          {t("showMarkers")}
        </label>
        {showMarkers && segments.length === 0 && <p className="mt-1 text-xs text-neutral-500">{t("markersHint")}</p>}
      </section>

      <div className="space-y-1">
        <p className="mb-2 text-xs text-neutral-500">{t("zoomHint")}</p>
        {delta.length > 0 && (
          <TraceChart
            {...common}
            label={`${t("deltaVs")} ${rows[0]?.driver_name ?? ""} (s)`}
            series={delta}
            zeroLine
            decimals={3}
            markers={deltaMarkers}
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
            markers={markers ? markers[c.key as MarkerChannel] : undefined}
          />
        ))}
      </div>
    </div>
  );
}
