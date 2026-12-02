import { describe, it, expect } from "vitest";
import { validateSegment, sortSegments, SEGMENT_NAME_MAX, type Segment } from "./segments";

function seg(p: Partial<Segment>): Segment {
  return { id: "s", team_id: "T", track: "monza|Full", name: "T1", start_m: 0, end_m: 10, created_by: "U", created_at: "2026-12-02T00:00:00+00:00", ...p };
}

describe("validateSegment", () => {
  it("accepts a named, forward range", () => {
    expect(validateSegment({ name: " T1–T2 ", start_m: 600, end_m: 1100 })).toBeNull();
  });
  it("rejects empty or too-long names", () => {
    expect(SEGMENT_NAME_MAX).toBe(40);
    expect(validateSegment({ name: "   ", start_m: 0, end_m: 1 })).toBe("segNameInvalid");
    expect(validateSegment({ name: "x".repeat(41), start_m: 0, end_m: 1 })).toBe("segNameInvalid");
  });
  it("rejects empty, backwards or negative ranges", () => {
    expect(validateSegment({ name: "a", start_m: 5, end_m: 5 })).toBe("segRangeInvalid");
    expect(validateSegment({ name: "a", start_m: 9, end_m: 5 })).toBe("segRangeInvalid");
    expect(validateSegment({ name: "a", start_m: -1, end_m: 5 })).toBe("segRangeInvalid");
  });
});

describe("sortSegments", () => {
  it("orders by start, then name, without mutating", () => {
    const list = [seg({ id: "b", start_m: 900, name: "B" }), seg({ id: "c", start_m: 100, name: "Z" }), seg({ id: "a", start_m: 100, name: "A" })];
    expect(sortSegments(list).map((s) => s.id)).toEqual(["a", "c", "b"]);
    expect(list.map((s) => s.id)).toEqual(["b", "c", "a"]);
  });
});
