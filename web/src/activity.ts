import { type Entry, miles } from "./care";
import { dayInput, parseDay } from "./dates";

export type Goals = {
  walks?: number;
  hundredths: number;
  minutes: number;
  version: number;
};
export const noGoals: Goals = { hundredths: 0, minutes: 0, version: 0 };
export type Period = "Day" | "Week" | "Month";
export function bounds(day: string, period: Period) {
  const n = parseDay(day);
  // 1970-01-01 was a Thursday. Work in day numbers, including before 1970.
  const monday = n - ((((n + 3) % 7) + 7) % 7);
  const month = day.slice(0, 7) + "-01";
  const first =
    period === "Day" ? n : period === "Week" ? monday : parseDay(month);
  const next =
    period === "Day"
      ? n + 1
      : period === "Week"
        ? monday + 7
        : parseDay(dayInput(first + 32).slice(0, 7) + "-01");
  return {
    start: dayInput(first),
    end: dayInput(next - 1),
    days: Array.from({ length: next - first }, (_, i) => dayInput(first + i)),
  };
}
export function totals(list: Entry[]) {
  let seconds = 0,
    meters = 0,
    missing = 0,
    partial = 0;
  const dates = new Set<string>();
  for (const e of list) {
    seconds += e.seconds!;
    if (e.meters == null) missing++;
    else meters += e.meters;
    if (e.distanceSource === "partial") partial++;
    dates.add(e.day);
  }
  const count = list.length;
  return {
    seconds,
    meters,
    missing,
    partial,
    count,
    active: dates.size,
    distance: count > 0 && missing === count ? "—" : miles(meters),
  };
}
export function activity(entries: Entry[], today: string) {
  const sessions = entries
    .filter((e) => !e.deleted && e.kind === "exercise" && e.day <= today)
    .sort((a, b) => b.day.localeCompare(a.day));
  const days = new Map<string, Entry[]>();
  let longest: Entry | undefined, furthest: Entry | undefined;
  for (const e of sessions) {
    if (!days.has(e.day)) days.set(e.day, []);
    days.get(e.day)!.push(e);
    if (!longest || e.seconds! > longest.seconds!) longest = e;
    if (
      e.distanceSource !== "partial" &&
      e.meters != null &&
      e.meters > (furthest?.meters ?? 0)
    )
      furthest = e;
  }
  let run = 0,
    streak = 0,
    best = 0,
    previous: number | undefined;
  let current = true;
  for (const date of days.keys()) {
    const n = parseDay(date);
    run = previous === n + 1 ? run + 1 : 1;
    best = Math.max(best, run);
    // A streak stays alive until the end of the next day.
    if (previous === undefined ? parseDay(today) - n > 1 : run === 1)
      current = false;
    if (current) streak = run;
    previous = n;
  }
  return { sessions, days, longest, furthest, streak, best };
}
export type Activity = ReturnType<typeof activity>;
export function periodData(data: Activity, day: string, period: Period) {
  const range = bounds(day, period);
  const daily = range.days.map((d) => ({
    day: d,
    ...totals(data.days.get(d) ?? []),
  }));
  const sessions = range.days
    .slice()
    .reverse()
    .flatMap((d) => data.days.get(d) ?? []);
  return { ...range, daily, sessions, ...totals(sessions) };
}
export function minutes(seconds: number) {
  return seconds > 0 && seconds < 60 ? "<1" : String(Math.floor(seconds / 60));
}
export function progress(goals: Goals, meters: number, seconds: number) {
  // Compare at the same precision as the displayed total. A pair of quarter-mile
  // sessions stores 804 meters, one meter shy of a rounded half mile.
  const hundredths = Math.round(Number(miles(meters)) * 100);
  return {
    distance: goals.hundredths
      ? Math.min(1, hundredths / goals.hundredths)
      : undefined,
    time: goals.minutes
      ? Math.min(1, seconds / (goals.minutes * 60))
      : undefined,
  };
}
