import { it, expect } from "vitest";
import {
  activity,
  bounds,
  minutes,
  periodData,
  progress,
  noGoals,
} from "../src/activity";
import type { Entry } from "../src/care";
const walk = (day: string, over: Partial<Entry> = {}): Entry => ({
  id: day,
  kind: "exercise",
  title: "Walk",
  note: "",
  day,
  version: 1,
  deleted: false,
  due: "",
  repeatDays: 0,
  seconds: 1200,
  meters: 402,
  distanceSource: "manual",
  ...over,
});
const today = "2026-03-09";
it("keeps same-day sessions independent but counts one active day", () => {
  const entries = [
    walk(today),
    walk(today, { id: "second", seconds: 600 }),
    walk(today, { id: "gone", deleted: true }),
    walk(today, { kind: "appointment" }),
    walk("2026-03-10"),
  ];
  const data = activity(entries, today);
  const day = periodData(data, today, "Day");
  expect(day).toMatchObject({
    seconds: 1800,
    meters: 804,
    distance: "0.50",
    count: 2,
    active: 1,
  });
  expect(day.sessions.map((e) => e.id)).toEqual([today, "second"]);
  expect(data.streak).toBe(1);
  expect(
    progress(
      { version: 2, hundredths: 50, minutes: 30 },
      day.meters,
      day.seconds,
    ),
  ).toEqual({ time: 1, distance: 1 });
  expect(
    periodData(activity(entries.slice(1), today), today, "Day"),
  ).toMatchObject({ count: 1, seconds: 600 });
});
it("starts weeks on Monday including DST, Sundays and cross-year dates", () => {
  expect(bounds("2026-03-08", "Week")).toMatchObject({
    start: "2026-03-02",
    end: "2026-03-08",
  });
  expect(bounds(today, "Week").days).toHaveLength(7);
  expect(bounds("2026-01-01", "Week")).toMatchObject({
    start: "2025-12-29",
    end: "2026-01-04",
  });
  expect(bounds("1969-12-29", "Week").start).toBe("1969-12-29");
});
it("uses full calendar months and excludes neighboring days", () => {
  expect(bounds("2024-02-29", "Month").days).toHaveLength(29);
  expect(bounds("2025-02-28", "Month").days).toHaveLength(28);
  expect(bounds("2025-12-30", "Month").end).toBe("2025-12-31");
  const data = activity(
    [walk("2026-02-28"), walk("2026-03-01"), walk("2026-03-08"), walk(today)],
    today,
  );
  expect(periodData(data, today, "Month").count).toBe(3);
  expect(periodData(data, today, "Week").count).toBe(1);
});
it("distinguishes current and best streaks across gaps, duplicates and rest days", () => {
  const entries = ["08", "07", "07", "05", "04", "03", "02"].map((d) =>
    walk("2026-03-" + d),
  );
  expect(activity(entries, today)).toMatchObject({ streak: 2, best: 4 });
  expect(activity([...entries, walk(today)], today)).toMatchObject({
    streak: 3,
    best: 4,
  });
  expect(activity(entries, "2026-03-10")).toMatchObject({ streak: 0, best: 4 });
  expect(activity([], today)).toMatchObject({ streak: 0, best: 0 });
});
it("separates time-only, partial GPS and complete distance records", () => {
  const timed = walk(today, {
    id: "timer",
    meters: null,
    distanceSource: "none",
    seconds: 5400,
  });
  const partial = walk(today, {
    id: "partial",
    meters: 4000,
    distanceSource: "partial",
  });
  const full = walk("2026-03-08", { meters: 1200, distanceSource: "gps" });
  const data = activity([timed, partial, full], today);
  expect(data.furthest).toEqual(full);
  expect(data.longest).toEqual(timed);
  expect(periodData(data, today, "Month")).toMatchObject({
    partial: 1,
    missing: 1,
    count: 3,
    meters: 5200,
    seconds: 7800,
  });
  expect(periodData(activity([timed], today), today, "Day").distance).toBe("—");
  expect(activity([timed, partial], today).furthest).toBeUndefined();
});
it("caps completed goals, preserves disabled ones and shows short sessions", () => {
  expect(progress(noGoals, 200, 100)).toEqual({
    time: undefined,
    distance: undefined,
  });
  expect(
    progress({ ...noGoals, hundredths: 100, minutes: 30 }, 804, 2700),
  ).toEqual({ distance: 0.5, time: 1 });
  expect(
    progress({ ...noGoals, hundredths: 100, minutes: 30 }, 5000, 900),
  ).toEqual({ distance: 1, time: 0.5 });
  expect([0, 1, 59, 60, 119, 120].map(minutes)).toEqual([
    "0",
    "<1",
    "<1",
    "1",
    "1",
    "2",
  ]);
});
