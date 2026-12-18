import { expect, it } from "vitest";
import { compare, movingAverage, signed, targetFrom } from "../src/insightData";
import { samples } from "../src/playback";
import { reading } from "./fixtures";
import { dayInput } from "../src/dates";
const history = samples([
  reading("latest", "39", "2024-04-07"),
  reading("low", "30", "2024-01-08"),
  reading("march", "36", "2024-03-08"),
  reading("previous", "38", "2024-03-31"),
  { ...reading("deleted", "120", "2024-05-08"), deleted: true },
]);
it("handles an empty history or a single recorded weight", () => {
  expect(compare([], 30)).toBeUndefined();
  expect(compare(history.slice(0, 1), 30)).toMatchObject({
    change: 0,
    percent: 0,
    partial: true,
  });
});
it.each([
  [7, "previous", 1],
  [30, "march", 3],
  [90, "low", 9],
  [0, "low", 9],
] as const)("anchors %i days on the latest live reading", (days, id, delta) => {
  const result = compare(history, days)!;
  expect(result.baseline.row?.id).toBe(id);
  expect(result.change).toBe(delta);
  expect(result.partial).toBe(false);
  expect(result.latest.row.id).toBe("latest");
  expect(result.percent).toBeCloseTo((delta / (39 - delta)) * 100);
  expect(result.measurements[0].row.id).toBe(id);
});
it("interpolates across local dates including the spring clock change and never counts an estimate", () => {
  const points = samples([
    reading("a", "30", "2024-03-03"),
    reading("b", "40", "2024-03-17"),
  ]);
  const result = compare(points, 7)!;
  expect(result.baseline.row).toBeUndefined();
  expect(dayInput(result.baseline.day)).toBe("2024-03-10");
  expect(result.change).toBe(5);
  expect(result.baseline.y).toBe(35);
  expect(result.measurements).toEqual([points[1]]);
  expect(result.lowest).toBe(points[0]);
  expect(result.highest).toBe(points[1]);
});
it("compares the first real reading when history is shorter and uses the last reading on the exact starting day", () => {
  const points = samples([
    reading("later", "110", "2025-04-02"),
    {
      ...reading("earlier", "120", "2025-04-02"),
      at: "2025-04-02T10:00:00.000Z",
    },
    reading("most recent", "110", "2025-04-09"),
  ]);
  expect(compare(points, 7)).toMatchObject({
    change: 0,
    baseline: { row: { id: "later" } },
  });
  expect(compare(points, 30)).toMatchObject({
    change: -10,
    partial: true,
    lowest: { row: { id: "later" } },
    highest: { row: { id: "earlier" } },
  });
  expect(compare(points, 0)?.change).toBe(-10);
});
it("uses the current and two prior measurements even if the chart starts later", () => {
  expect(movingAverage(history.slice(0, 2))).toEqual([]);
  expect(movingAverage(history)).toEqual([
    { x: history[2].x, y: 104 / 3 },
    { x: history[3].x, y: 113 / 3 },
  ]);
});
it.each([
  [0, "0.0"],
  [-0, "0.0"],
  [3.149, "+3.1"],
  [-3.15, "−3.2"],
  [0.01, "↑ <0.1"],
  [-0.032, "↓ <0.1"],
  [30.05 - 30, "+0.1"],
] as const)("formats %f without implying rounded changes are zero", (n, text) =>
  expect(signed(n)).toBe(text),
);
it("accepts a single target or an ordered range in pounds", () => {
  expect(targetFrom("32,6", "")).toEqual({ min: 32.6, max: 32.6 });
  expect(targetFrom(" .5", "1.25")).toEqual({ min: 0.5, max: 1.25 });
});
it.each([
  ["", ""],
  ["23", "20"],
  ["-1", "4"],
  ["12,1234", ""],
  ["1", "1e3"],
  ["0", "1"],
  ["12", "abc"],
  ["1000", ""],
])("rejects invalid targets %s to %s", (a, b) =>
  expect(targetFrom(a, b)).toBeUndefined(),
);
