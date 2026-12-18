import { test } from "vitest";
import assert from "node:assert/strict";
import {
  dayNumber,
  parseDay,
  days,
  viewport,
  preset,
  zoom,
} from "../src/dates.ts";
test("month zoom clamps to a real calendar date", () => {
  const bounds = { start: parseDay("2020-01-01"), end: parseDay("2024-03-31") };
  assert.equal(preset(bounds, 1).start, parseDay("2024-02-29"));
  assert.equal(preset(bounds, 0), bounds);
  assert.equal(
    dayNumber(new Date(2026, 2, 9)) - dayNumber(new Date(2026, 2, 8)),
    1,
  );
});
test("zoom and pan keep an inclusive range within history", () => {
  const b = { start: 1, end: 100 };
  assert.deepEqual(zoom(b, b, 0.5), { start: 51, end: 100 });
  assert.deepEqual(zoom(b, b, 0.5, 0.5), { start: 26, end: 75 });
  assert.deepEqual(zoom(b, zoom(b, b, 0.5), 2), b);
  assert.deepEqual(viewport(b, -4, 20), { start: 1, end: 20 });
  assert.deepEqual(viewport(b, 90, 20), { start: 81, end: 100 });
  assert.equal(days(zoom(b, b, 0)), 1);
  assert.equal(days(zoom(b, b, 100)), 100);
});
