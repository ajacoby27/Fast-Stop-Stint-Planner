"use client";

import { useEffect, useMemo, useRef } from "react";
import { nearestIndex } from "@/app/_lib/telemetry/align";

export interface MapLap {
  color: string;
  lat: number[];
  lon: number[];
  dist: number[];
}

export default function TrackMap({ laps, cursorX, size = 280 }: { laps: MapLap[]; cursorX: number | null; size?: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const ref = laps[0];

  const proj = useMemo(() => {
    if (!ref) return null;
    const pts: number[] = [];
    for (let i = 0; i < ref.lat.length; i++) if (ref.lat[i] !== 0 || ref.lon[i] !== 0) pts.push(i);
    if (pts.length < 10) return null;
    const lat0 = pts.reduce((a, i) => a + (ref.lat[i] ?? 0), 0) / pts.length;
    const kx = Math.cos((lat0 * Math.PI) / 180);
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const i of pts) {
      const x = (ref.lon[i] ?? 0) * kx;
      const y = -(ref.lat[i] ?? 0);
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
    const pad = 12;
    const scale = (size - 2 * pad) / Math.max(maxX - minX, maxY - minY, 1e-9);
    const ox = pad + (size - 2 * pad - (maxX - minX) * scale) / 2;
    const oy = pad + (size - 2 * pad - (maxY - minY) * scale) / 2;
    return {
      pts,
      xy: (lat: number, lon: number): [number, number] => [ox + (lon * kx - minX) * scale, oy + (-lat - minY) * scale],
    };
  }, [ref, size]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !proj || !ref) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);
    ctx.strokeStyle = "#525252";
    ctx.lineWidth = 4;
    ctx.lineJoin = "round";
    ctx.beginPath();
    proj.pts.forEach((i, k) => {
      const [x, y] = proj.xy(ref.lat[i] ?? 0, ref.lon[i] ?? 0);
      if (k === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
    if (cursorX === null) return;
    for (const lap of laps) {
      const i = nearestIndex(lap.dist, cursorX);
      const la = lap.lat[i];
      const lo = lap.lon[i];
      if (i < 0 || la === undefined || lo === undefined || (la === 0 && lo === 0)) continue;
      const [x, y] = proj.xy(la, lo);
      ctx.fillStyle = lap.color;
      ctx.beginPath();
      ctx.arc(x, y, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }, [proj, ref, laps, cursorX, size]);

  if (!proj) return null;
  return <canvas ref={canvasRef} style={{ width: size, height: size }} />;
}
