import { describe, expect, it } from "vitest";
import { createObservations, observeRanges } from "../src/core/trainingRun";

describe("scenario observations", () => {
  it("keeps the first observed minimum for each contact, including a zero range", () => {
    const ownShip = { xNm: 0, yNm: 0 };
    const targets = [{ id: "T1", xNm: 3, yNm: 4 }, { id: "T2", xNm: 0, yNm: 2 }];
    const initial = createObservations(ownShip, targets);
    const closest = observeRanges(initial, ownShip, [{ ...targets[0], xNm: 0, yNm: 0 }, targets[1]], 10);
    const departing = observeRanges(closest, ownShip, targets, 20);

    expect(departing).toEqual([
      { id: "T1", initialRangeNm: 5, currentRangeNm: 5, minimumRangeNm: 0, minimumAtSeconds: 10 },
      { id: "T2", initialRangeNm: 2, currentRangeNm: 2, minimumRangeNm: 2, minimumAtSeconds: 0 },
    ]);
    expect(initial[0].minimumRangeNm).toBe(5);
    expect(createObservations(ownShip, [])).toEqual([]);
  });
});
