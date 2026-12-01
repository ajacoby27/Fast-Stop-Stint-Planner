import { describe, it, expect } from "vitest";
import { parseLapIds, compareHref, MAX_COMPARE } from "./compareUrl";

const A = "11111111-1111-1111-1111-111111111111";
const B = "22222222-2222-2222-2222-222222222222";

describe("parseLapIds", () => {
  it("keeps valid uuids in order, deduped", () => {
    expect(parseLapIds(`${A}, ${B},${A}`)).toEqual([A, B]);
  });
  it("drops junk and handles missing input", () => {
    expect(parseLapIds("nope,1;drop table")).toEqual([]);
    expect(parseLapIds(undefined)).toEqual([]);
  });
  it("caps at MAX_COMPARE", () => {
    const ids = Array.from({ length: 6 }, (_, i) => `0000000${i}-0000-0000-0000-000000000000`);
    expect(parseLapIds(ids.join(","))).toHaveLength(MAX_COMPARE);
  });
});

describe("compareHref", () => {
  it("builds the compare URL", () => {
    expect(compareHref("T", [A, B])).toBe(`/teams/T/telemetry/compare?laps=${A},${B}`);
  });
});
