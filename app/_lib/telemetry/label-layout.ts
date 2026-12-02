// Pure layout helpers for on-chart marker arrows and labels (pixel space).

export interface LabelItem { px: number; py: number; w: number; dir: "up" | "down" }
export interface Box { x: number; y: number; w: number; h: number }
export interface Bounds { left: number; right: number; top: number; bottom: number }

export const LABEL_H = 12;
export const ARROW_H = 6;
export const MAX_ROWS = 4;
const NUDGE = 8;

/** Extra vertical offset (px, >= 0) per item so same-direction arrows within 8 px don't overlap. */
export function arrowOffsets(items: LabelItem[]): number[] {
  const out: number[] = [];
  items.forEach((it, i) => {
    let k = 0;
    for (;;) {
      const clash = items.some((o, j) => j < i && o.dir === it.dir && Math.abs(o.px - it.px) < NUDGE && out[j] === k * NUDGE);
      if (!clash) break;
      k++;
    }
    out.push(k * NUDGE);
  });
  return out;
}

const hit = (a: Box, b: Box): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Greedy label placement; null means the label is hidden. Boxes are returned in the original item order. */
export function layoutLabels(items: LabelItem[], b: Bounds): (Box | null)[] {
  const result: (Box | null)[] = items.map(() => null);
  const arrows: Box[] = items.map((it) => ({
    x: it.px - 4,
    y: it.dir === "down" ? it.py - ARROW_H : it.py,
    w: 8,
    h: ARROW_H,
  }));
  const placed: Box[] = [];
  const order = items.map((_, i) => i).sort((a, c) => items[a]!.px - items[c]!.px || a - c);
  for (const i of order) {
    const it = items[i]!;
    if (it.w === 0) continue;
    const above = (r: number) => it.py - ARROW_H - (r + 1) * LABEL_H;
    const below = (r: number) => (it.dir === "down" ? it.py + 2 + r * LABEL_H : it.py + ARROW_H + r * LABEL_H);
    const sides = it.dir === "down" ? [above, below] : [below, above];
    search: for (const yOf of sides) {
      for (let r = 0; r < MAX_ROWS; r++) {
        const y = yOf(r);
        if (y < b.top || y > b.bottom - LABEL_H) continue;
        const box: Box = { x: Math.max(b.left, Math.min(it.px - it.w / 2, b.right - it.w)), y, w: it.w, h: LABEL_H };
        if (placed.some((p) => hit(box, p)) || arrows.some((a) => hit(box, a))) continue;
        placed.push(box);
        result[i] = box;
        break search;
      }
    }
  }
  return result;
}
