import { describe, it, expect } from "vitest";
import { sidesChanged, tyreTimeS, NO_TYRES } from "./tyres";

describe("sidesChanged", () => {
  it("counts left and right sides that have any changed corner", () => {
    expect(sidesChanged(NO_TYRES)).toBe(0);
    expect(sidesChanged({ LF: true, RF: false, LR: false, RR: false })).toBe(1); // left only
    expect(sidesChanged({ LF: false, RF: true, LR: false, RR: true })).toBe(1); // right only
    expect(sidesChanged({ LF: true, RF: true, LR: false, RR: false })).toBe(2); // both
    expect(sidesChanged({ LF: true, RF: false, LR: false, RR: true })).toBe(2); // one each side
  });
});

describe("tyreTimeS", () => {
  it("scales by side: none 0, one side half, both full", () => {
    expect(tyreTimeS(NO_TYRES, 40)).toBe(0);
    expect(tyreTimeS({ LF: true, RF: false, LR: true, RR: false }, 40)).toBe(20); // left side
    expect(tyreTimeS({ LF: true, RF: true, LR: true, RR: true }, 40)).toBe(40); // all four
  });

  it("returns 0 for a non-finite full-set time", () => {
    expect(tyreTimeS({ LF: true, RF: true, LR: true, RR: true }, NaN)).toBe(0);
    expect(tyreTimeS({ LF: true, RF: false, LR: false, RR: false }, Infinity)).toBe(0);
  });
});
