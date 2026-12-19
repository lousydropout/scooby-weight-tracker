import { it, expect } from "vitest";
import {
  meter,
  exerciseSummary,
  complete,
  reminders,
  type Entry,
} from "../src/care";
import { vetPdf } from "../src/vetPdf";
import { PDFDocument } from "pdf-lib";
import { reading } from "./fixtures";
const walk: Entry = {
  id: "a",
  version: 1,
  deleted: false,
  title: "Walk",
  kind: "exercise",
  day: "2025-01-04",
  seconds: 3671,
  meters: 1609,
  distanceSource: "gps",
  note: "Confidential",
  due: "2025-01-06",
  repeatDays: 7,
};
const fix = (timestamp: number, latitude: number, accuracy = 5) =>
  ({
    coords: { latitude, longitude: 0, accuracy },
    timestamp,
  }) as GeolocationPosition;

it("ignores stale locations, noise, poor accuracy and impossible speeds", () => {
  const m = meter(1000);
  expect(m.add(fix(900, 0), 1000)).toBe(false);
  expect(m.add(fix(1000, 0), 1000)).toBe(true);
  expect(m.add(fix(1500, 0.001, 70), 1500)).toBe(false);
  expect(m.add(fix(2000, 0.00001), 2000)).toBe(true);
  expect(m.summary(2000).meters).toBeNull();
  expect(m.add(fix(3000, 0.0001), 3000)).toBe(true);
  expect(m.add(fix(4000, 35), 4000)).toBe(false);
  expect(m.summary(5000)).toMatchObject({
    meters: 11,
    distanceSource: "partial",
    seconds: 4,
  });
});
it("keeps elapsed time but never bridges background or signal gaps", () => {
  const m = meter(1000);
  m.add(fix(1000, 0), 1000);
  m.add(fix(11000, 0.0001), 11000);
  m.interrupt();
  m.add(fix(12000, 1), 12000);
  m.add(fix(22000, 1.0001), 22000);
  m.add(fix(260000, 2), 260000);
  expect(m.summary(261000)).toMatchObject({
    meters: 22,
    distanceSource: "partial",
    seconds: 260,
  });
  expect(JSON.stringify(m.summary(261000))).not.toMatch(
    /latitude|longitude|coords/,
  );
});
it("distinguishes measured, manual, partial and absent distances", () => {
  expect(exerciseSummary(walk)).toBe("01:01:11 · 1.00 mi · GPS estimate");
  expect(exerciseSummary({ ...walk, meters: null })).toMatch(/Time only/);
  expect(exerciseSummary({ ...walk, distanceSource: "manual" })).toMatch(
    /Manual/,
  );
  expect(exerciseSummary({ ...walk, distanceSource: "partial" })).toMatch(
    /Partial/,
  );
});
it("orders reminders, skips deleted entries, clears one-offs and advances repeats past today", () => {
  const once = { ...walk, repeatDays: 0, due: "2025-01-01" };
  expect(
    reminders([walk, once, { ...walk, due: "" }, { ...once, deleted: true }]),
  ).toEqual([once, walk]);
  expect(complete(once, "2025-01-01").due).toBe("");
  expect(complete(walk, "2025-01-20").due).toBe("2025-01-27");
  expect(complete(walk, "2025-01-05").due).toBe("2025-01-13");
  expect(
    complete({ ...walk, repeatDays: 1, due: "2024-02-28" }, "2024-02-28").due,
  ).toBe("2024-02-29");
});
it("creates a paginated PDF with recorded weights, health events, current medications and optional notes", async () => {
  const input = {
    title: "Poppy",
    from: "2025-01-01",
    to: "2025-03-31",
    details: "Retriever",
    care: [
      walk,
      {
        ...walk,
        kind: "medication" as const,
        active: true,
        dosage: "Example",
        title: "Sample",
      },
    ],
    visits: [walk],
    notes: true,
    photos: [],
    rows: Array.from({ length: 90 }, (_, i) => ({
      ...reading("r" + i, "10", "2025-01-02"),
      note: "test note ".repeat(20),
    })),
  };
  const blob = await vetPdf(input);
  expect(blob.type).toBe("application/pdf");
  const pdf = await PDFDocument.load(await blob.arrayBuffer());
  expect(pdf.getPageCount()).toBeGreaterThan(3);
  expect(
    (
      await PDFDocument.load(
        await (
          await vetPdf({
            ...input,
            rows: [],
            care: [],
            visits: [],
            notes: false,
          })
        ).arrayBuffer(),
      )
    ).getPageCount(),
  ).toBe(1);
});

import { splitRows } from "../src/Splits";
it("divides a 09:03:17 walk at clock boundaries with partial first and last splits", () => {
  const t = new Date(2026, 11, 1, 9, 3, 17).getTime();
  const tracker = meter(t);
  const seconds = 14 * 60;
  const splits = tracker.splits(seconds);
  expect(splits).toEqual({ second: 17, meters: [null, null, null, null] });
  const rows = splitRows("09:03", seconds, splits);
  expect(rows.map((s) => s.from)).toEqual([
    "09:03:17",
    "09:05:00",
    "09:10:00",
    "09:15:00",
  ]);
  expect(rows.map((s) => s.seconds)).toEqual([103, 300, 300, 137]);
  expect(rows.at(-1)?.to).toBe("09:17:17");
});
it("splits a measured segment across midnight and keeps rounding consistent", () => {
  const t = new Date(2026, 11, 1, 23, 59, 55).getTime();
  const tracker = meter(t);
  tracker.add(fix(t, 0), t);
  tracker.add(fix(t + 10000, 0.0001), t + 10000);
  const values = tracker.splits(10);
  expect(values.meters).toEqual([6, 5]);
  expect(splitRows("23:59", 10, values).map((r) => r.to)).toEqual([
    "00:00:00",
    "00:00:05",
  ]);
  expect(values.meters.reduce<number>((sum, m) => sum + (m ?? 0), 0)).toBe(
    tracker.summary(t + 10000).meters,
  );
  expect(JSON.stringify(values)).not.toMatch(/latitude|longitude/);
});
it("does not invent distance during missing intervals or append zero-length splits", () => {
  const t = new Date(2026, 11, 1, 12, 5, 0).getTime();
  const tracker = meter(t);
  tracker.add(fix(t, 0), t);
  tracker.add(fix(t + 10000, 0.0001), t + 10000);
  tracker.interrupt();
  tracker.add(fix(t + 601000, 1), t + 601000);
  tracker.add(fix(t + 611000, 1.0001), t + 611000);
  expect(tracker.splits(900).meters).toEqual([11, null, 11]);
  expect(meter(t).splits(300).meters).toEqual([null]);
});

it("resumes measured splits without connecting positions across a gap", () => {
  const start = new Date(2026, 1, 1, 10, 0, 0).valueOf();
  const saved = { second: 0, meters: [100, null, 120] };
  const resumed = meter(start, saved);
  const point = (time: number, latitude: number) =>
    ({
      timestamp: start + time,
      coords: { latitude, longitude: 1, accuracy: 4 },
    }) as GeolocationPosition;
  resumed.add(point(1500000, 48), start + 1500000);
  expect(resumed.summary(start + 1500000)).toMatchObject({
    meters: 220,
    distanceSource: "partial",
  });
  resumed.add(point(1510000, 48.0001), start + 1510000);
  expect(resumed.splits(1510).meters).toEqual([100, null, 120, null, null, 11]);
  expect(saved.meters).toEqual([100, null, 120]);
});

it.each([1, 1000])(
  "accepts fresh epoch fixes at %ix millisecond scale without relaxing age checks",
  (scale) => {
    const t = Date.UTC(2026, 11, 18, 20);
    const m = meter(t);
    expect(m.add(fix(t * scale, 47), t)).toBe(true);
    expect(m.add(fix((t + 2000) * scale, 47.0001), t + 2000)).toBe(true);
    expect(m.add(fix((t + 3000) * scale, 47.0002), t + 20000)).toBe(false);
    expect(m.add(fix((t + 27000) * scale, 47.0002), t + 21000)).toBe(false);
    expect(m.add(fix((t + 1000) * scale, 47.0002), t + 2500)).toBe(false);
    expect(m.summary(t + 20000).meters).toBe(11);
  },
);
it("preserves walking distance through brief errors but starts a new path after a real gap", () => {
  const t = Date.UTC(2026, 11, 18, 20);
  const m = meter(t, undefined, { route: true });
  for (let i = 0; i <= 8; i++) {
    m.unavailable();
    m.add(fix(t + i * 1000, 47 + i * 0.000012), t + i * 1000);
  }
  expect(m.summary(t + 8000).meters).toBe(11);
  m.unavailable();
  m.add(fix(t + 20000, 47.001), t + 20000);
  m.add(fix(t + 30000, 47.0011), t + 30000);
  expect(m.summary(t + 30000)).toMatchObject({
    meters: 22,
    distanceSource: "partial",
  });
  expect(m.route()?.length).toBe(2);
  expect(m.splits(30).meters).toEqual([22]);
});
