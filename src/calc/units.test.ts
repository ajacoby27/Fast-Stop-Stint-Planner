import { describe, it, expect } from "vitest";
import { sanity } from "./units";

describe("scaffold", () => {
  it("runs vitest", () => {
    expect(sanity()).toBe(true);
  });
});
