import { test } from "vitest";
import assert from "node:assert/strict";
import exifr from "exifr";
import {
  byDay,
  captureDate,
  fillMissing,
  proposedDate,
} from "../src/gallery.ts";
import { timeline, samples, frameDelay } from "../src/playback.ts";

const d = "2026-04-05",
  later = "2026-04-06";
const img = (id, hour, day = d, favorite = false, deleted = false) => ({
  id,
  day,
  captured: d + "T" + hour + ":00:00",
  created: later + "T10:20:00Z",
  favorite,
  deleted,
  caption: "",
});
const point = (id, day, hour) => ({
  id,
  at: new Date(day + "T" + hour + ":10:00").toISOString(),
  weight: "34",
  note: "",
});
const order = (t) => t.pictures.map((p) => p?.id);

test("read raw camera date and UTC offset, preserving the photographer's local day", async () => {
  // Tiny JPEG header with TIFF/Exif directories and no pixel payload.
  const raw = Buffer.alloc(100);
  raw.write("II");
  raw.writeUInt16LE(42, 2);
  raw.writeUInt32LE(8, 4);
  raw.writeUInt16LE(1, 8);
  function tag(i, code, type, count, value) {
    raw.writeUInt16LE(code, i);
    raw.writeUInt16LE(type, i + 2);
    raw.writeUInt32LE(count, i + 4);
    raw.writeUInt32LE(value, i + 8);
  }
  tag(10, 0x8769, 4, 1, 26);
  raw.writeUInt16LE(2, 26);
  tag(28, 0x9003, 2, 20, 56);
  tag(40, 0x9011, 2, 7, 76);
  raw.write("2026:04:05 23:57:10", 56);
  raw.write("-07:00", 76);
  const file = Buffer.concat([
    Buffer.from("ffd8ffe1006c457869660000", "hex"),
    raw,
    Buffer.from("ffd9", "hex"),
  ]);
  const tags = await exifr.parse(file, {
    pick: ["DateTimeOriginal", "OffsetTimeOriginal", "CreateDate"],
    reviveValues: false,
    gps: false,
  });
  const captured = captureDate(tags.DateTimeOriginal, tags.OffsetTimeOriginal);
  assert.equal(captured, d + "T23:57:10-07:00");
  assert.equal(proposedDate(captured), d);
  assert.equal(proposedDate(captured, later), later);
});
test("bad or absent dates require review, batch edit only fills readable undated files", () => {
  for (const v of [
    "2023:02:29 00:00:00",
    "2026:02:30 15:00:00",
    "2024:02:29 24:30:00",
    "0000:00:00 00:00:00",
    undefined,
    "",
  ])
    assert.equal(captureDate(v), "");
  assert.equal(captureDate("2024:02:29 01:10:00"), "2024-02-29T01:10:00");
  assert.deepEqual(
    fillMissing(
      [{ photo: {}, day: "" }, { photo: {}, day: d }, { day: "" }],
      later,
    ).map((x) => x.day),
    [later, d, ""],
  );
});
test("favorite first then capture order, gallery calendar takes precedence over capture day", () => {
  const photos = [
    img("z", "21"),
    img("e", "09"),
    img("m", "12", d, true),
    img("old", "05", later),
    img("gone", "07", d, false, true),
  ];
  assert.deepEqual(
    byDay(photos, true)
      .get(d)
      .map((i) => i.id),
    ["gone"],
  );
  const t = timeline([], d, photos, "chronological");
  assert.deepEqual(order(t), ["m", "e", "z", "old"]);
  assert.deepEqual(
    t.frames.map((i) => i.through),
    [-1, -1, -1, -1],
  );
  assert.deepEqual(order(timeline([], later, photos)), ["old"]);
  assert.equal(t.readings.length, 0);
});
test("shuffle uses all photos exactly once, stable within a replay with favorite pinned", () => {
  const photos = Array.from({ length: 20 }, (_, i) =>
    img(String(i), "11", d, i === 3),
  );
  const run = (seed) => order(timeline([], d, photos, "shuffle", seed));
  assert.deepEqual(run(41), run(41));
  assert.notDeepEqual(run(41), run(42));
  assert.equal(run(41)[0], "3");
  assert.equal(new Set(run(41)).size, 20);
  assert.equal(byDay(photos).get(d)[0].id, "3");
});
test("extra slides hold the graph, more readings retain prior dated image and never invent a reading", () => {
  const rows = samples([
    point("d", "2026-04-07", "09"),
    point("c", later, "16"),
    point("b", later, "08"),
    point("a", d, "11"),
  ]);
  const photos = [
    img("first", "08", "2026-04-04"),
    img("1", "12"),
    img("2", "13"),
    img("3", "14"),
    img("4", "15", later),
  ];
  const t = timeline(rows, "2026-04-04", photos, "chronological");
  assert.deepEqual(order(t), ["first", "1", "2", "3", "4", "4", "4"]);
  assert.deepEqual(
    t.frames.map((f) => f.through),
    [-1, 0, 0, 0, 1, 2, 3],
  );
  assert.deepEqual(
    t.frames.map((f) => f.row?.id),
    [undefined, "a", undefined, undefined, "b", "c", "d"],
  );
  assert.deepEqual(
    t.nextPhotos.map((p) => p?.id),
    ["1", "2", "3", "4", undefined, undefined, undefined],
  );
  assert.equal(t.pictures.at(-1).day, later);
  assert.equal(new Set(t.frames.map((f) => f.id)).size, 7);
  assert.ok(frameDelay(undefined, 300, 1, true) >= 2500);
});
