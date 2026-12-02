import { describe, it, expect } from "vitest";
import { arrowOffsets, layoutLabels, LABEL_H, ARROW_H, type Bounds } from "./label-layout";

const B: Bounds = { left: 0, right: 500, top: 0, bottom: 200 };

describe("layoutLabels", () => {
  it("places far-apart labels in row 0", () => {
    const r = layoutLabels([{ px: 100, py: 100, w: 40, dir: "down" }, { px: 300, py: 100, w: 40, dir: "down" }], B);
    expect(r[0]).toEqual({ x: 80, y: 100 - ARROW_H - LABEL_H, w: 40, h: LABEL_H });
    expect(r[1]).toEqual({ x: 280, y: 100 - ARROW_H - LABEL_H, w: 40, h: LABEL_H });
  });
  it("stacks same-px labels into rows 0 and 1", () => {
    const r = layoutLabels([{ px: 100, py: 100, w: 40, dir: "down" }, { px: 100, py: 100, w: 40, dir: "down" }], B);
    expect(r[0]!.y).toBe(100 - ARROW_H - LABEL_H);
    expect(r[1]!.y).toBe(100 - ARROW_H - 2 * LABEL_H);
  });
  it("caps at 2 * MAX_ROWS labels per px when both sides are free", () => {
    const it = { px: 100, py: 100, w: 40, dir: "down" as const };
    const r = layoutLabels(Array.from({ length: 9 }, () => it), B);
    expect(r.slice(0, 8).every((x) => x !== null)).toBe(true);
    expect(r[8]).toBeNull();
  });
  it("down label near the top flips below the arrow instead of clamping", () => {
    const r = layoutLabels([{ px: 100, py: 5, w: 40, dir: "down" }], B);
    expect(r[0]!.y).toBe(5 + 2);
  });
  it("up label near the bottom goes above", () => {
    const r = layoutLabels([{ px: 100, py: 195, w: 40, dir: "up" }], B);
    expect(r[0]!.y).toBe(195 - ARROW_H - LABEL_H);
  });
  it("clamps near the right edge", () => {
    const r = layoutLabels([{ px: 495, py: 100, w: 60, dir: "down" }], B);
    expect(r[0]!.x + r[0]!.w).toBeLessThanOrEqual(500);
  });
  it("up label goes below its arrow, down above", () => {
    const r = layoutLabels([{ px: 100, py: 100, w: 40, dir: "up" }, { px: 300, py: 100, w: 40, dir: "down" }], B);
    expect(r[0]!.y).toBe(100 + ARROW_H);
    expect(r[1]!.y + LABEL_H).toBeLessThanOrEqual(100 - ARROW_H);
  });
  it("w === 0 gives null and does not block", () => {
    const r = layoutLabels([{ px: 100, py: 100, w: 0, dir: "down" }, { px: 100, py: 100, w: 40, dir: "down" }], B);
    expect(r[0]).toBeNull();
    expect(r[1]!.y).toBe(100 - ARROW_H - LABEL_H);
  });
  it("returns boxes in original order", () => {
    const r = layoutLabels([{ px: 300, py: 100, w: 40, dir: "down" }, { px: 100, py: 100, w: 40, dir: "down" }], B);
    expect(r[0]!.x).toBe(280);
    expect(r[1]!.x).toBe(80);
  });
});

describe("arrowOffsets", () => {
  it("nudges close same-direction arrows", () => {
    expect(arrowOffsets([{ px: 100, py: 50, w: 0, dir: "down" }, { px: 104, py: 50, w: 0, dir: "down" }])).toEqual([0, 8]);
  });
  it("leaves distant arrows alone", () => {
    expect(arrowOffsets([{ px: 100, py: 50, w: 0, dir: "down" }, { px: 120, py: 50, w: 0, dir: "down" }])).toEqual([0, 0]);
  });
  it("ignores opposite directions", () => {
    expect(arrowOffsets([{ px: 100, py: 50, w: 0, dir: "up" }, { px: 100, py: 50, w: 0, dir: "down" }])).toEqual([0, 0]);
  });
});
