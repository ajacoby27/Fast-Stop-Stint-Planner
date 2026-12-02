"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { nearestIndex } from "@/app/_lib/telemetry/align";
import {
  fitView,
  markerStep,
  markers,
  nearestPoint,
  normalizePicks,
  originOf,
  projectLap,
  toScreen,
  zoomAt,
  MARKER_MIN_PX,
  type GeoPoint,
  type View,
} from "@/app/_lib/telemetry/map-geometry";
import type { Segment } from "@/app/_lib/telemetry/segments";

export interface MapLap {
  color: string;
  lat: number[];
  lon: number[];
  dist: number[];
}

const HEIGHT = 440;
const HOVER_PX = 12;
const MAX_ZOOM = 200;
const SEGMENT_STROKE = "rgba(167, 139, 250, 0.6)";

export default function TrackMap({
  laps,
  cursorX,
  onCursor,
  segments,
  onSegmentClick,
  creating,
  onCreateRange,
  resetLabel,
  hint,
}: {
  laps: MapLap[];
  cursorX: number | null;
  onCursor: (d: number | null) => void;
  segments: Segment[];
  onSegmentClick: (s: Segment) => void;
  creating: boolean;
  onCreateRange: (start: number, end: number) => void;
  resetLabel: string;
  hint: string;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const userMoved = useRef(false);
  const lastPoints = useRef<GeoPoint[] | null>(null);
  const drag = useRef<{ x: number; y: number; moved: boolean; start: View } | null>(null);
  const [width, setWidth] = useState(600);
  const [view, setView] = useState<View | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [startIdx, setStartIdx] = useState<number | null>(null);

  const ref = laps[0];
  const refLat = ref?.lat;
  const refLon = ref?.lon;
  const refDist = ref?.dist;
  const origin = useMemo(() => (refLat && refLon ? originOf(refLat, refLon) : null), [refLat, refLon]);
  const points = useMemo<GeoPoint[]>(
    () => (refLat && refLon && refDist && origin ? projectLap(refLat, refLon, refDist, origin) : []),
    [refLat, refLon, refDist, origin],
  );
  const lapPoints = useMemo(
    () =>
      origin
        ? laps.map((l) => {
            const pts = projectLap(l.lat, l.lon, l.dist, origin);
            return { color: l.color, pts, ds: pts.map((p) => p.d) };
          })
        : [],
    [laps, origin],
  );
  const lapLength = useMemo(() => points.reduce((m, p) => Math.max(m, p.d), 0), [points]);
  const fitted = useMemo(() => fitView(points, width, HEIGHT), [points, width]);
  const step = view ? markerStep(view.scale) : 100;
  const marks = useMemo(() => markers(points, step), [points, step]);
  const ready = points.length >= 10;

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.max(240, Math.floor(entry.contentRect.width)));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (lastPoints.current !== points) {
      lastPoints.current = points;
      userMoved.current = false;
    }
    if (!userMoved.current) setView(fitted);
  }, [fitted, points]);

  useEffect(() => {
    if (!creating) setStartIdx(null);
  }, [creating]);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      userMoved.current = true;
      const r = c.getBoundingClientRect();
      const f = e.deltaY < 0 ? 1.2 : 1 / 1.2;
      setView((v) => (v ? zoomAt(v, e.clientX - r.left, e.clientY - r.top, f, fitted.scale, fitted.scale * MAX_ZOOM) : v));
    };
    c.addEventListener("wheel", onWheel, { passive: false });
    return () => c.removeEventListener("wheel", onWheel);
  }, [fitted, ready]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !view || !ready) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = width * dpr;
    canvas.height = HEIGHT * dpr;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, HEIGHT);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";

    const line = (from: number, to: number) => {
      ctx.beginPath();
      let started = false;
      for (let i = from; i <= to; i++) {
        const p = points[i];
        if (!p) continue;
        const [x, y] = toScreen(p, view);
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else ctx.lineTo(x, y);
      }
      ctx.stroke();
    };

    ctx.strokeStyle = "#525252";
    ctx.lineWidth = 6;
    line(0, points.length - 1);

    for (const s of segments) {
      const runs: [number, number][] = [];
      points.forEach((p, i) => {
        if (p.d < s.start_m || p.d > s.end_m) return;
        const last = runs[runs.length - 1];
        if (last && last[1] === i - 1) last[1] = i;
        else runs.push([i, i]);
      });
      if (runs.length === 0) continue;
      ctx.strokeStyle = SEGMENT_STROKE;
      ctx.lineWidth = 10;
      let longest = runs[0]!;
      for (const r of runs) {
        line(r[0], r[1]);
        if (r[1] - r[0] > longest[1] - longest[0]) longest = r;
      }
      const mid = points[Math.floor((longest[0] + longest[1]) / 2)];
      if (mid) {
        const [x, y] = toScreen(mid, view);
        ctx.font = "bold 11px ui-sans-serif, system-ui";
        ctx.fillStyle = "#ddd6fe";
        ctx.fillText(s.name, x + 8, y - 8);
      }
    }

    if (creating && startIdx !== null) {
      ctx.strokeStyle = "#34d399";
      ctx.lineWidth = 8;
      if (hover !== null) line(Math.min(startIdx, hover), Math.max(startIdx, hover));
      const sp = points[startIdx];
      if (sp) {
        const [x, y] = toScreen(sp, view);
        ctx.fillStyle = "#34d399";
        ctx.beginPath();
        ctx.arc(x, y, 6, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    const labelAll = step * view.scale >= MARKER_MIN_PX;
    for (const m of marks) {
      const p = points[m.index];
      if (!p) continue;
      const [x, y] = toScreen(p, view);
      if (x < -20 || y < -20 || x > width + 20 || y > HEIGHT + 20) continue;
      const major = m.d % 500 === 0;
      ctx.fillStyle = major ? "#e5e5e5" : "#a3a3a3";
      ctx.beginPath();
      ctx.arc(x, y, major ? 3 : 2, 0, Math.PI * 2);
      ctx.fill();
      if (labelAll || major) {
        ctx.font = major ? "bold 11px ui-sans-serif, system-ui" : "10px ui-sans-serif, system-ui";
        ctx.fillText(`${m.d.toLocaleString("en-US")} m`, x + 6, y + 12);
      }
    }

    if (cursorX !== null) {
      for (const l of lapPoints) {
        const i = nearestIndex(l.ds, cursorX);
        const p = l.pts[i];
        if (!p) continue;
        const [x, y] = toScreen(p, view);
        ctx.fillStyle = l.color;
        ctx.beginPath();
        ctx.arc(x, y, 5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    if (hover !== null) {
      const p = points[hover];
      if (p) {
        const [x, y] = toScreen(p, view);
        const txt = `${Math.round(p.d).toLocaleString("en-US")} m`;
        ctx.font = "bold 12px ui-sans-serif, system-ui";
        const w = ctx.measureText(txt).width + 10;
        ctx.fillStyle = "rgba(10, 10, 10, 0.85)";
        ctx.fillRect(x + 10, y - 26, w, 20);
        ctx.fillStyle = "#fafafa";
        ctx.fillText(txt, x + 15, y - 12);
      }
    }
  }, [points, lapPoints, view, width, segments, creating, startIdx, hover, cursorX, marks, step, ready]);

  function pos(e: React.MouseEvent<HTMLCanvasElement>): [number, number] {
    const r = e.currentTarget.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  function handleClick(sx: number, sy: number) {
    if (!view) return;
    const i = nearestPoint(points, view, sx, sy, HOVER_PX);
    if (i === null) return;
    const p = points[i];
    if (!p) return;
    if (creating) {
      if (startIdx === null) {
        setStartIdx(i);
        return;
      }
      const a = points[startIdx]?.d ?? p.d;
      setStartIdx(null);
      const [s, e] = normalizePicks(a, p.d, lapLength);
      if (e - s < 1) return;
      onCreateRange(s, e);
      return;
    }
    const seg = segments.find((s) => p.d >= s.start_m && p.d <= s.end_m);
    if (seg) onSegmentClick(seg);
  }

  return (
    <div ref={wrapRef} className="relative w-full">
      {ready && (
        <>
          <canvas
            ref={canvasRef}
            style={{ width: "100%", height: HEIGHT }}
            className={`rounded-lg ring-1 ring-neutral-800 bg-neutral-950 ${creating ? "cursor-crosshair" : "cursor-grab"}`}
            onMouseDown={(e) => {
              if (!view) return;
              const [x, y] = pos(e);
              drag.current = { x, y, moved: false, start: view };
            }}
            onMouseMove={(e) => {
              const [x, y] = pos(e);
              const d = drag.current;
              if (d) {
                const dx = x - d.x;
                const dy = y - d.y;
                if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true;
                if (d.moved) {
                  userMoved.current = true;
                  setView({ ...d.start, tx: d.start.tx + dx, ty: d.start.ty + dy });
                  return;
                }
              }
              if (!view) return;
              const i = nearestPoint(points, view, x, y, HOVER_PX);
              setHover(i);
              onCursor(i === null ? null : points[i]?.d ?? null);
            }}
            onMouseUp={(e) => {
              const d = drag.current;
              drag.current = null;
              if (d && !d.moved) {
                const [x, y] = pos(e);
                handleClick(x, y);
              }
            }}
            onMouseLeave={() => {
              drag.current = null;
              setHover(null);
              onCursor(null);
            }}
          />
          <button
            type="button"
            onClick={() => {
              userMoved.current = false;
              setView(fitted);
            }}
            className="absolute right-2 top-2 rounded border border-neutral-700 bg-neutral-900/80 px-2 py-1 text-xs text-neutral-300 hover:text-white"
          >
            {resetLabel}
          </button>
          <p className="mt-1 text-xs text-neutral-500">{hint}</p>
        </>
      )}
    </div>
  );
}
