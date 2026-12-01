import { describe, it, expect } from "vitest";
import { fetchAllPages } from "./paging";

function source(total: number) {
  const calls: [number, number][] = [];
  const fetchPage = async (from: number, to: number) => {
    calls.push([from, to]);
    const data: number[] = [];
    for (let i = from; i <= to && i < total; i++) data.push(i);
    return { data, error: null };
  };
  return { calls, fetchPage };
}

describe("fetchAllPages", () => {
  it("stops on a short page", async () => {
    const s = source(25);
    const out = await fetchAllPages(s.fetchPage, 10);
    expect(out).toHaveLength(25);
    expect(s.calls).toEqual([[0, 9], [10, 19], [20, 29]]);
  });
  it("exact multiple stops on the following empty page", async () => {
    const s = source(20);
    const out = await fetchAllPages(s.fetchPage, 10);
    expect(out).toHaveLength(20);
    expect(s.calls).toEqual([[0, 9], [10, 19], [20, 29]]);
  });
  it("treats null data as empty", async () => {
    const out = await fetchAllPages(async () => ({ data: null, error: null }), 10);
    expect(out).toEqual([]);
  });
  it("throws with the error message", async () => {
    await expect(
      fetchAllPages(async () => ({ data: null, error: { message: "boom" } }), 10),
    ).rejects.toThrow("Could not load laps: boom");
  });
});
