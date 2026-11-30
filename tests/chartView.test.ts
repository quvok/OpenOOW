import { describe, expect, it } from "vitest";
import { chartScreenToPosition } from "../src/core/chartView";

describe("chart pointer projection", () => {
  it("keeps the followed ship centered and rotates Head Up clicks into true coordinates", () => {
    const center = { eastNm: 4, northNm: 6 };
    const view = { center, headingDeg: 90, width: 1000, height: 720, pixelsPerMile: 100 };
    expect(chartScreenToPosition(500, 360, view)).toEqual(center);
    expect(chartScreenToPosition(500, 260, view)).toEqual({ eastNm: 5, northNm: 6 });
    expect(chartScreenToPosition(600, 360, view)).toEqual({ eastNm: 4, northNm: 5 });
  });
});
