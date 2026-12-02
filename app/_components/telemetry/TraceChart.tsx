"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { nearestIndex } from "@/app/_lib/telemetry/align";
import type { ChartMarker } from "@/app/_lib/telemetry/chart-markers";
import { arrowOffsets, layoutLabels, ARROW_H, type LabelItem } from "@/app/_lib/telemetry/label-layout";

export interface Series {
  color: string;
  x: number[];
  y: number[];
}

const PAD_L = 48;
const PAD_R = 8;
const PAD_T = 16;
const PAD_B = 4;

export default function TraceChart({
  label,
  series,
  xRange,
  cursorX,
  onCursor,
  onZoom,
  height = 120,
  yFixed,
  zeroLine = false,
  decimals = 0,
  markers,
  padTop = PAD_T,
  padBottom = PAD_B,
}: {
  label: string;
  series: Series[];
  xRange: [number, number];
  cursorX: number | null;
  onCursor: (x: number | null) => void;
  onZoom: (r: [number, number] | null) => void;
  height?: number;
  yFixed?: [number, number];
  zeroLine?: boolean;
  decimals?: number;
  markers?: ChartMarker[];
  padTop?: number;
  padBottom?: number;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(800);
  const [drag, setDrag] = useState<{ a: number; b: number } | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const e = entries[0];
      if (e) setWidth(Math.max(200, Math.floor(e.contentRect.width)));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const [x0, x1] = xRange;
  const plotW = width - PAD_L - PAD_R;
  const plotH = height - padTop - padBottom;
  const toPx = (x: number) => PAD_L + ((x - x0) / (x1 - x0 || 1)) * plotW;
  const toX = (px: number) => x0 + ((px - PAD_L) / plotW) * (x1 - x0);

  const [yMin, yMax] = useMemo((): [number, number] => {
    if (yFixed) return yFixed;
    let lo = Infinity;
    let hi = -Infinity;
    for (const s of series)
      for (let i = 0; i < s.x.length; i++) {
        const xi = s.x[i] ?? NaN;
        if (xi < x0 || xi > x1) continue;
        const v = s.y[i] ?? NaN;
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
    if (!Number.isFinite(lo)) return [0, 1];
    if (zeroLine) {
      lo = Math.min(lo, 0);
      hi = Math.max(hi, 0);
    }
    if (hi - lo < 1e-9) return [lo - 1, hi + 1];
    const pad = (hi - lo) * 0.05;
    return [lo - pad, hi + pad];
  }, [series, x0, x1, yFixed, zeroLine]);
  const toPy = (y: number) => padTop + (1 - (y - yMin) / (yMax - yMin)) * plotH;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    ctx.font = "11px ui-sans-serif, system-ui";
    ctx.fillStyle = "#a3a3a3";
    ctx.fillText(label, PAD_L, 11);
    ctx.fillStyle = "#737373";
    ctx.fillText(yMax.toFixed(decimals), 4, padTop + 8);
    ctx.fillText(yMin.toFixed(decimals), 4, padTop + plotH);

    ctx.strokeStyle = "#262626";
    ctx.lineWidth = 1;
    ctx.strokeRect(PAD_L, padTop, plotW, plotH);
    if (zeroLine && yMin < 0 && yMax > 0) {
      ctx.strokeStyle = "#525252";
      ctx.beginPath();
      ctx.moveTo(PAD_L, toPy(0));
      ctx.lineTo(PAD_L + plotW, toPy(0));
      ctx.stroke();
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(PAD_L, padTop, plotW, plotH);
    ctx.clip();
    for (const s of series) {
      let visible = 0;
      for (let i = 0; i < s.x.length; i++) {
        const xi = s.x[i] ?? NaN;
        if (xi >= x0 && xi <= x1) visible++;
      }
      const step = Math.max(1, Math.floor(visible / (plotW * 2)));
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < s.x.length; i += step) {
        const xi = s.x[i] ?? NaN;
        if (xi < x0 || xi > x1) {
          started = false;
          continue;
        }
        const px = toPx(xi);
        const py = toPy(s.y[i] ?? 0);
        if (!started) {
          ctx.moveTo(px, py);
          started = true;
        } else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
    ctx.restore();

    if (markers) {
      ctx.font = "10px ui-sans-serif, system-ui";
      const vis = markers.filter((mk) => mk.x >= x0 && mk.x <= x1);
      const base: LabelItem[] = vis.map((mk) => ({
        px: toPx(mk.x),
        py: Math.min(padTop + plotH, Math.max(padTop, toPy(mk.y))),
        w: mk.label ? ctx.measureText(mk.label).width + 6 : 0,
        dir: mk.dir,
      }));
      const offs = arrowOffsets(base);
      const items = base.map((it, i) => ({ ...it, py: it.dir === "down" ? it.py - (offs[i] ?? 0) : it.py + (offs[i] ?? 0) }));
      items.forEach((it, i) => {
        ctx.fillStyle = vis[i]!.color;
        ctx.beginPath();
        if (it.dir === "down") {
          ctx.moveTo(it.px, it.py);
          ctx.lineTo(it.px - 3.5, it.py - ARROW_H);
          ctx.lineTo(it.px + 3.5, it.py - ARROW_H);
        } else {
          ctx.moveTo(it.px, it.py);
          ctx.lineTo(it.px - 3.5, it.py + ARROW_H);
          ctx.lineTo(it.px + 3.5, it.py + ARROW_H);
        }
        ctx.closePath();
        ctx.fill();
      });
      const boxes = layoutLabels(items, { left: PAD_L, right: width - PAD_R, top: padTop, bottom: padTop + plotH });
      boxes.forEach((box, i) => {
        if (!box) return;
        ctx.fillStyle = "rgba(10,10,10,0.8)";
        ctx.fillRect(box.x, box.y, box.w, box.h);
        ctx.fillStyle = vis[i]!.color;
        ctx.fillText(vis[i]!.label, box.x + 3, box.y + 9);
      });
    }

    if (cursorX !== null && cursorX >= x0 && cursorX <= x1) {
      const cx = toPx(cursorX);
      ctx.strokeStyle = "#e5e5e5";
      ctx.beginPath();
      ctx.moveTo(cx, padTop);
      ctx.lineTo(cx, padTop + plotH);
      ctx.stroke();
      let tx = width - PAD_R;
      ctx.textAlign = "right";
      for (let k = series.length - 1; k >= 0; k--) {
        const s = series[k];
        if (!s) continue;
        const i = nearestIndex(s.x, cursorX);
        const yv = s.y[i];
        if (i < 0 || yv === undefined) continue;
        const txt = yv.toFixed(decimals);
        ctx.fillStyle = s.color;
        ctx.fillText(txt, tx, 11);
        tx -= ctx.measureText(txt).width + 10;
      }
      ctx.textAlign = "left";
    }

    if (drag) {
      ctx.fillStyle = "rgba(52, 211, 153, 0.15)";
      ctx.fillRect(Math.min(drag.a, drag.b), padTop, Math.abs(drag.b - drag.a), plotH);
    }
  }, [series, x0, x1, yMin, yMax, cursorX, drag, width, height, label, zeroLine, decimals, markers, padTop]);

  function pxOf(e: React.MouseEvent) {
    const r = (e.currentTarget as HTMLCanvasElement).getBoundingClientRect();
    return Math.min(PAD_L + plotW, Math.max(PAD_L, e.clientX - r.left));
  }

  return (
    <div ref={wrapRef} className="w-full">
      <canvas
        ref={canvasRef}
        style={{ width: "100%", height }}
        className="cursor-crosshair select-none"
        onMouseMove={(e) => {
          const px = pxOf(e);
          if (drag) setDrag({ a: drag.a, b: px });
          onCursor(toX(px));
        }}
        onMouseLeave={() => {
          onCursor(null);
          setDrag(null);
        }}
        onMouseDown={(e) => {
          const px = pxOf(e);
          setDrag({ a: px, b: px });
        }}
        onMouseUp={() => {
          if (drag && Math.abs(drag.b - drag.a) > 5) {
            onZoom([toX(Math.min(drag.a, drag.b)), toX(Math.max(drag.a, drag.b))]);
          }
          setDrag(null);
        }}
        onDoubleClick={() => onZoom(null)}
      />
    </div>
  );
}
