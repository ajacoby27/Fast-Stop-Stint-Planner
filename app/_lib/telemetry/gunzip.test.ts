import { describe, it, expect } from "vitest";
import { gzipSync } from "node:zlib";
import { gunzipJson } from "./gunzip";

describe("gunzipJson", () => {
  it("decodes a gzip Blob to JSON", async () => {
    const blob = new Blob([gzipSync(JSON.stringify({ a: [1, 2, 3] }))]);
    expect(await gunzipJson<{ a: number[] }>(blob)).toEqual({ a: [1, 2, 3] });
  });
});
