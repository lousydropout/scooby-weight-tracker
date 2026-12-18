import { expect, it } from "vitest";
import { closestDates } from "../src/PhotoDate";

it("skips suggestions for exact matches, unknown capture days and empty histories", () => {
  const dates = ["2025-01-01", "2025-01-02"];
  expect(closestDates(dates, dates[1])).toEqual([]);
  expect(closestDates(dates, "")).toEqual([]);
  expect(closestDates([], dates[0])).toEqual([]);
});

it("finds the closest day on each side of a daylight-saving change in distance order", () => {
  expect(
    closestDates(
      ["2025-03-05", "2025-03-07", "2025-03-10", "2025-03-12"],
      "2025-03-09",
    ),
  ).toEqual([
    { date: "2025-03-10", delta: 1 },
    { date: "2025-03-07", delta: -2 },
  ]);
});

it("includes both ends of a seven-day window across New Year, earlier first on ties", () => {
  expect(closestDates(["2024-12-25", "2025-01-08"], "2025-01-01")).toEqual([
    { date: "2024-12-25", delta: -7 },
    { date: "2025-01-08", delta: 7 },
  ]);
});

it("shows only the closest day for sparse histories including leap years and dates outside history", () => {
  const dates = ["2024-02-20", "2024-03-12"];
  expect(closestDates(dates, "2024-03-01")).toEqual([
    { date: dates[0], delta: -10 },
  ]);
  expect(closestDates(dates, "2024-01-31")).toEqual([
    { date: dates[0], delta: 20 },
  ]);
  expect(closestDates(dates, "2024-03-20")).toEqual([
    { date: dates[1], delta: -8 },
  ]);
});
