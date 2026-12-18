import { test } from "vitest";
import assert from "node:assert/strict";
import { fields, trendData, localInput, newest } from "../src/data.ts";
const jan = new Date("2026-01-04T01:00:00.000Z");
const before = { id: "abc", at: "2026-01-04T01:00:09.123456Z", deleted: false };
test("weight-only corrections keep microsecond reading times", () => {
  assert.equal(fields("35.8", localInput(jan), "", before).at, before.at);
});
test("reject invalid weights and future dates", () => {
  for (const n of [
    "",
    "0",
    "Infinity",
    "-10",
    "1e10",
    "nan",
    "12345",
    "16.0856",
  ])
    assert.throws(() => fields(n, localInput(jan), ""));
  assert.throws(() => fields("20", "2099-01-01T00:00", ""));
  assert.equal(fields("25,6", localInput(jan), "note").weight, "25.6");
});
test("trend window excludes deleted and old measurements", () => {
  const rows = [
    before,
    { ...before, deleted: true },
    { at: "2025-11-10T00:00:00Z" },
  ];
  assert.deepEqual(trendData(rows, 1, new Date("2026-01-31T23:00Z")), [before]);
  assert.deepEqual(trendData(rows, 0).sort(newest), [before, rows[2]]);
});
test("editing only a note omits the legacy weight from the update", () => {
  const row = { ...before, weight: "31.800000000000004" };
  assert.equal(fields("31.8", localInput(jan), "note", row).weight, undefined);
  assert.equal(fields("31.9", localInput(jan), "note", row).weight, "31.9");
});

import { pairedWeights } from "../src/data.ts";
test("combined weights subtract in thousandths without floating point noise", () => {
  assert.deepEqual(pairedWeights("171.6", "135,4"), {
    combined: "171.6",
    human: "135.4",
    pet: "36.2",
  });
  assert.equal(pairedWeights("123.168", "91.167").pet, "32.001");
  for (const human of ["", "-45", "120.2", "120.201", "12kg", "0", "1.2345"])
    assert.throws(() => pairedWeights("120.2", human));
});
