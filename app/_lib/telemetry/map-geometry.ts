// Track-map geometry: GPS → local metres, screen view (zoom/pan), hit-testing,
// distance markers. Pure and unit-tested; TrackMap draws with it.

export interface GeoPoint {
  x: number;
  y: number;
  d: number;
}

export interface Origin {
  lat0: number;
  lon0: number;
  kx: number;
}

/** screen = world * scale + (tx, ty) */
export interface View {
  scale: number;
  tx: number;
  ty: number;
}

const M_PER_DEG_LAT = 110_540;
const M_PER_DEG_LON = 111_320;
export const MARKER_MIN_PX = 60;
const MARKER_STEPS = [25, 50, 100];

export function originOf(lat: number[], lon: number[]): Origin | null {
  let n = 0;
  let sLat = 0;
  let sLon = 0;
  for (let i = 0; i < lat.length; i++) {
    const a = lat[i] ?? 0;
    const b = lon[i] ?? 0;
    if (a === 0 && b === 0) continue;
    n++;
    sLat += a;
    sLon += b;
  }
  if (n === 0) return null;
  const lat0 = sLat / n;
  return { lat0, lon0: sLon / n, kx: Math.cos((lat0 * Math.PI) / 180) };
}

export function projectLap(lat: number[], lon: number[], dist: number[], o: Origin): GeoPoint[] {
  const out: GeoPoint[] = [];
  for (let i = 0; i < lat.length; i++) {
    const a = lat[i] ?? 0;
    const b = lon[i] ?? 0;
    if (a === 0 && b === 0) continue;
    out.push({ x: (b - o.lon0) * o.kx * M_PER_DEG_LON, y: -(a - o.lat0) * M_PER_DEG_LAT, d: dist[i] ?? 0 });
  }
  return out;
}

export function fitView(points: GeoPoint[], width: number, height: number, pad = 16): View {
  if (points.length === 0) return { scale: 1, tx: 0, ty: 0 };
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  const w = Math.max(maxX - minX, 1e-9);
  const h = Math.max(maxY - minY, 1e-9);
  const usableW = Math.max(1, width - 2 * pad);
  const usableH = Math.max(1, height - 2 * pad);
  const scale = Math.min(usableW / w, usableH / h);
  return { scale, tx: (width - w * scale) / 2 - minX * scale, ty: (height - h * scale) / 2 - minY * scale };
}

export function toScreen(p: { x: number; y: number }, v: View): [number, number] {
  return [p.x * v.scale + v.tx, p.y * v.scale + v.ty];
}

export function toWorld(sx: number, sy: number, v: View): [number, number] {
  return [(sx - v.tx) / v.scale, (sy - v.ty) / v.scale];
}

export function zoomAt(v: View, sx: number, sy: number, factor: number, minScale: number, maxScale: number): View {
  const scale = Math.min(maxScale, Math.max(minScale, v.scale * factor));
  const [wx, wy] = toWorld(sx, sy, v);
  return { scale, tx: sx - wx * scale, ty: sy - wy * scale };
}

export function nearestPoint(points: GeoPoint[], v: View, sx: number, sy: number, maxPx: number): number | null {
  let best: number | null = null;
  let bestD2 = maxPx * maxPx;
  for (let i = 0; i < points.length; i++) {
    const [x, y] = toScreen(points[i]!, v);
    const d2 = (x - sx) ** 2 + (y - sy) ** 2;
    if (d2 <= bestD2) {
      bestD2 = d2;
      best = i;
    }
  }
  return best;
}

/**
 * Order two picked distances. Lap start (d~0) and end (d~lapLength) are the same spot, so when the
 * picks are more than half a lap apart, the one near the line is treated as the lap end.
 */
export function normalizePicks(a: number, b: number, lapLength: number, nearLineM = 50): [number, number] {
  if (Math.abs(a - b) > lapLength / 2) {
    if (a <= nearLineM) a = lapLength;
    else if (b <= nearLineM) b = lapLength;
    else if (a >= lapLength - nearLineM) a = 0;
    else if (b >= lapLength - nearLineM) b = 0;
  }
  return [Math.min(a, b), Math.max(a, b)];
}

export function markerStep(scale: number): number {
  for (const s of MARKER_STEPS) if (s * scale >= MARKER_MIN_PX) return s;
  return 100;
}

/**
 * One marker per distance band (band = floor(d / step)), at the first sample of each band.
 * A LapDist wrap (d drops back to ~0 near the start) is skipped: the scan starts after it.
 */
export function markers(points: GeoPoint[], step: number): { index: number; d: number }[] {
  const out: { index: number; d: number }[] = [];
  let maxD = 0;
  for (let i = 0; i < points.length; i++) maxD = Math.max(maxD, points[i]!.d);
  let start = 0;
  for (let i = 1; i <= Math.floor(points.length / 10); i++) {
    if (points[i]!.d < points[i - 1]!.d - 0.5 * maxD) {
      start = i;
      break;
    }
  }
  let lastBand = -1;
  for (let i = start; i < points.length; i++) {
    const band = Math.floor(points[i]!.d / step);
    if (band > lastBand) {
      out.push({ index: i, d: band * step });
      lastBand = band;
    }
  }
  return out;
}
