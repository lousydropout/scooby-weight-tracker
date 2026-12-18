import { test } from "vitest";
import assert from "node:assert/strict";
import {
  samples,
  defaultStart,
  timeline,
  frameDelay,
} from "../src/playback.ts";
import { dayNumber } from "../src/dates.ts";

const row = (id, day, hour = 10, photo = false, deleted = false) => ({
  id,
  at: new Date(2026, 1, day, hour).toISOString(),
  weight: "36.5",
  hasPhoto: photo,
  note: "",
  deleted,
});
test("default is one local calendar year back, clamped for leap day", () => {
  assert.equal(defaultStart(new Date(2024, 1, 29, 23, 30)), "2023-02-28");
  assert.equal(defaultStart(new Date(2026, 11, 17, 0, 1)), "2025-12-17");
});
test("start date is inclusive, same-day events play in time order, deleted rows are excluded", () => {
  const points = samples([
    row("c", 14, 19),
    row("a", 13),
    row("b", 14, 0),
    row("deleted", 15, 10, true, true),
  ]);
  assert.deepEqual(
    timeline(points, "2026-02-14").frames.map((p) => p.row.id),
    ["b", "c"],
  );
  assert.equal(timeline(points, "2026-02-16").frames.length, 0);
  assert.equal(timeline(points, "").frames.length, 0);
  assert.equal(points[1].x, dayNumber(new Date(2026, 1, 14)));
});
test("no future or pre-range photo is attributed to a weigh-in", () => {
  const rows = [
    row("before", 1, 10, true),
    row("none", 2),
    row("photo", 3, 9, true),
    row("carry", 4),
    row("end", 5, 9, true),
  ];
  const track = timeline(samples(rows), "2026-02-02");
  assert.deepEqual(
    track.pictures.map((x) => x?.id),
    [undefined, "photo", "photo", "end"],
  );
  assert.deepEqual(
    track.nextPhotos.map((x) => x?.id),
    ["photo", "end", "end", undefined],
  );
  assert.deepEqual(
    timeline(samples(rows), "2026-02-05").frames.map((x) => x.row.id),
    ["end"],
  );
});
test("dense histories play faster but give photos and notes time on screen", () => {
  const r = row("a", 1);
  assert.ok(frameDelay(r, 365, 1) < frameDelay(r, 10, 1));
  assert.ok(frameDelay({ ...r, note: "Bath day" }, 365, 1) >= 2500);
  assert.ok(frameDelay({ ...r, hasPhoto: true }, 365, 1) >= 2500);
  assert.equal(frameDelay(r, 10, 2), frameDelay(r, 10, 1) / 2);
});
