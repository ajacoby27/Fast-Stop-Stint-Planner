export function interpAtDist(dist: number[], vals: number[], d: number): number {
  const n = dist.length;
  if (n === 0) return NaN;
  if (d <= dist[0]!) return vals[0]!;
  if (d >= dist[n - 1]!) return vals[n - 1]!;
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (dist[mid]! <= d) lo = mid;
    else hi = mid;
  }
  const span = dist[hi]! - dist[lo]!;
  return span > 0 ? vals[lo]! + ((vals[hi]! - vals[lo]!) * (d - dist[lo]!)) / span : vals[lo]!;
}

/** Time gained/lost vs the reference at each of `lap`'s distances (s, + = slower). */
export function deltaSeries(
  ref: { dist: number[]; time: number[] },
  lap: { dist: number[]; time: number[] },
): number[] {
  return lap.dist.map((d, i) => Math.round((lap.time[i]! - interpAtDist(ref.dist, ref.time, d)) * 1000) / 1000);
}

export function nearestIndex(dist: number[], d: number): number {
  const n = dist.length;
  if (n === 0) return -1;
  if (d <= dist[0]!) return 0;
  if (d >= dist[n - 1]!) return n - 1;
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (dist[mid]! <= d) lo = mid;
    else hi = mid;
  }
  return d - dist[lo]! <= dist[hi]! - d ? lo : hi;
}
