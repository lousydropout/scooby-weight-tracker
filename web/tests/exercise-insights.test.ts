import { describe, it, expect } from "vitest";
import { activity } from "../src/activity";
import { type Entry } from "../src/care";
import {
  timeline,
  rolling,
  bests,
  splitRows,
  splitLabel,
  splitAmount,
  sessionRates,
  compareWeeks,
} from "../src/exerciseInsights";

const today = "2027-01-01";
const walk = (day = today, fields: Partial<Entry> = {}): Entry => ({
  id: "w",
  title: "Walk",
  kind: "exercise",
  day,
  note: "",
  deleted: false,
  version: 1,
  repeatDays: 0,
  due: "",
  seconds: 600,
  meters: 1609,
  distanceSource: "gps",
  ...fields,
});
describe("exercise rates", () => {
  it("uses true elapsed seconds on both sides of midnight", () => {
    const rows = splitRows("23:59", 135, { second: 45, meters: [15, 120] });
    expect(rows.map((r) => [r.from, r.to])).toEqual([
      ["23:59:45", "00:00:00"],
      ["00:00:00", "00:02:00"],
    ]);
    for (const r of rows) {
      expect(splitLabel(splitAmount(r, "speed"), "speed")).toBe("2.2");
      expect(splitLabel(splitAmount(r, "pace"), "pace")).toBe("26:49");
    }
  });
  it("distinguishes stationary from missing and skips a zero-length interval", () => {
    for (const metric of ["pace", "speed"] as const) {
      expect(splitAmount({ meters: null, seconds: 300 }, metric)).toBeNull();
      expect(splitAmount({ meters: 123, seconds: 0 }, metric)).toBeNull();
    }
    expect(splitAmount({ meters: 0, seconds: 300 }, "pace")).toBeNull();
    expect(splitAmount({ meters: 0, seconds: 300 }, "speed")).toBe(0);
    expect(splitLabel(null, "pace")).toBe("—");
  });
  it("rounds once and does not wrap slow paces after an hour", () => {
    expect(splitLabel(3599.9, "pace")).toBe("60:00");
    expect(splitLabel(6014, "pace")).toBe("100:14");
    expect(sessionRates(walk())).toBe("10:00 min/mi · 6.0 mph");
    expect(
      sessionRates(walk(today, { distanceSource: "partial" })),
    ).toBeUndefined();
    expect(sessionRates(walk(today, { meters: 0 }))).toBeUndefined();
  });
});
describe("calendar comparisons", () => {
  const data = activity(
    [
      walk(),
      walk(),
      walk("2026-12-31"),
      walk("2026-12-27"),
      walk("2026-12-21"),
      walk("2026-12-25"),
      walk("2026-12-30", { deleted: true }),
      walk("2027-01-02"),
    ],
    today,
  );
  it("aligns an unfinished week against the same weekdays last week across years", () => {
    const w = compareWeeks(data, today, today);
    expect(w.size).toBe(5);
    expect(w.current).toMatchObject({
      start: "2026-12-28",
      end: today,
      count: 3,
      active: 2,
    });
    expect(w.previous).toMatchObject({
      start: "2026-12-21",
      end: "2026-12-25",
      count: 2,
      active: 2,
    });
  });
  it("compares two full weeks in the past", () => {
    const w = compareWeeks(data, "2026-12-22", today);
    expect(w.size).toBe(7);
    expect(w.current).toMatchObject({ count: 3, active: 3 });
    expect(w.previous).toMatchObject({ count: 0, active: 0 });
  });
  it("averages across calendar days with multiple walks and days off", () => {
    const r = rolling(data, today, 7);
    expect(r.current).toMatchObject({
      start: "2026-12-26",
      count: 4,
      active: 3,
      secondsPerDay: 343,
      milesPerDay: "0.57",
    });
    expect(r.previous.end).toBe("2026-12-25");
    expect(r.change).toBe(1);
    expect(r.current.days.filter((d) => d.active)).toHaveLength(3);
  });
  it("distinguishes days with time only from measured zeros", () => {
    const d = activity(
      [walk(today, { meters: null, distanceSource: "none" })],
      today,
    );
    expect(rolling(d, today, 30).current).toMatchObject({
      active: 1,
      milesPerDay: "—",
      secondsPerDay: 20,
    });
    expect(
      rolling(activity([walk(today, { meters: 0 })], today), today, 30).current
        .milesPerDay,
    ).toBe("0.00");
  });
});
describe("records and timeline", () => {
  it("separates busiest and longest days and ranks only complete five-minute GPS intervals", () => {
    const split = {
      startTime: "15:01",
      seconds: 900,
      splits: { second: 0, meters: [600, 400, 300, 700] },
    };
    const data = activity(
      [
        walk(today, split),
        walk("2026-12-31", {
          ...split,
          distanceSource: "partial",
          seconds: 2100,
          splits: {
            second: 0,
            meters: [555, 555, 555, 555, 555, 555, 555, 555],
          },
        }),
        walk(),
      ],
      today,
    );
    expect(bests(data)).toMatchObject({
      busiest: { day: "2026-12-31", seconds: 2100 },
      most: { day: today, count: 2 },
      fastest: { day: today, from: "15:05", mph: "3.0", meters: 400 },
    });
  });
  it("omits records without evidence", () => {
    expect(bests(activity([], today)).most).toBeUndefined();
    expect(
      bests(
        activity(
          [
            walk(today, { distanceSource: "manual" }),
            walk(today, {
              startTime: "12:00",
              splits: { second: 0, meters: [null, 0] },
            }),
          ],
          today,
        ),
      ).fastest,
    ).toBeUndefined();
  });
  it("positions timed sessions proportionally and keeps untimed ones separate", () => {
    const t = timeline([
      walk(today, { startTime: "23:45", seconds: 1800 }),
      walk(),
    ]);
    expect(t).toMatchObject({
      start: "23:00",
      end: "01:00 +1d",
      available: true,
    });
    expect(t.rows[0].slot).toEqual({ left: 37.5, width: 25, end: "00:15 +1d" });
    expect(t.rows[1].slot).toBeNull();
    expect(timeline([walk()]).available).toBe(false);
  });
});
