import { type Activity, bounds, totals } from "./activity";
import { type Entry, type CareFields, duration, miles } from "./care";
import { dayInput, parseDay } from "./dates";

export type SplitMetric = "seconds" | "meters" | "pace" | "speed";
export function splitRows(
  time: string,
  seconds: number,
  splits: NonNullable<CareFields["splits"]>,
) {
  const [hour, minute] = time.split(":").map(Number);
  let clock = hour * 3600 + minute * 60 + splits.second;
  const end = clock + (splits.elapsed ?? seconds);
  return splits.meters.map((meters, i) => {
    const from = clock;
    clock = Math.min(end, from + 300 - (from % 300));
    return {
      from: duration(from % 86400),
      to: duration(clock % 86400),
      seconds: splits.active?.[i] ?? clock - from,
      meters,
    };
  });
}

// Derive both rates from the unrounded measurements. Short edge intervals
// must use the actual elapsed time instead of a full five minutes.
export function splitAmount(
  row: { meters: number | null; seconds: number },
  metric: SplitMetric,
) {
  if (metric === "seconds" || metric === "meters") return row[metric];
  if (row.meters === null || row.seconds <= 0) return null;
  if (metric === "pace")
    return row.meters > 0 ? (row.seconds * 1609.344) / row.meters : null;
  return (row.meters * 3600) / (1609.344 * row.seconds);
}
export function splitLabel(n: number | null, metric: SplitMetric) {
  if (n === null) return "—";
  if (metric === "seconds") return duration(n).slice(3);
  if (metric === "meters") return miles(n);
  if (metric === "speed") return n.toFixed(1);
  const seconds = Math.round(n);
  return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
}
export function sessionRates(e: Entry) {
  if (!e.meters || !e.seconds || e.distanceSource === "partial") return;
  const row = { meters: e.meters, seconds: e.seconds };
  return (
    splitLabel(splitAmount(row, "pace"), "pace") +
    " min/mi · " +
    splitLabel(splitAmount(row, "speed"), "speed") +
    " mph"
  );
}

function windowData(data: Activity, end: number, size: number) {
  const days = Array.from({ length: size }, (_, i) => {
    const day = dayInput(end - size + 1 + i);
    const entries = data.days.get(day) ?? [];
    return { day, entries };
  });
  const total = totals(days.flatMap((d) => d.entries));
  return {
    ...total,
    start: days[0].day,
    end: dayInput(end),
    days: days.map((d) => ({ day: d.day, active: d.entries.length > 0 })),
    secondsPerDay: Math.round(total.seconds / size),
    milesPerDay: total.distance === "—" ? "—" : miles(total.meters / size),
  };
}
export function compareWeeks(data: Activity, day: string, today: string) {
  const { start, end } = bounds(day, "Week");
  const through = parseDay(end > today ? today : end);
  const size = through - parseDay(start) + 1;
  return {
    current: windowData(data, through, size),
    previous: windowData(data, through - 7, size),
    size,
  };
}
export function rolling(data: Activity, day: string, size: 7 | 30) {
  const end = parseDay(day);
  const current = windowData(data, end, size);
  const previous = windowData(data, end - size, size);
  return { current, previous, change: current.active - previous.active };
}

export function bests(data: Activity) {
  let fastest:
    | { day: string; title: string; from: string; mph: string; meters: number }
    | undefined;
  let busiest: { day: string; seconds: number } | undefined;
  let most: { day: string; count: number } | undefined;
  for (const [day, entries] of data.days) {
    const seconds = entries.reduce((sum, e) => sum + e.seconds!, 0);
    if (!busiest || seconds > busiest.seconds) busiest = { day, seconds };
    if (!most || entries.length > most.count)
      most = { day, count: entries.length };
    for (const e of entries) {
      if (!e.splits || !e.startTime || e.distanceSource !== "gps") continue;
      for (const r of splitRows(e.startTime, e.seconds!, e.splits)) {
        if (
          r.seconds === 300 &&
          r.meters !== null &&
          r.meters > (fastest?.meters ?? 0)
        ) {
          fastest = {
            day,
            title: e.title,
            from: r.from.slice(0, 5),
            meters: r.meters,
            mph: splitLabel(splitAmount(r, "speed"), "speed"),
          };
        }
      }
    }
  }
  return { fastest, busiest, most };
}

function secondOfDay(e: Entry) {
  if (!e.startTime) return;
  const [h, m] = e.startTime.split(":").map(Number);
  return h * 3600 + m * 60 + (e.splits?.second ?? 0);
}
export function clockLabel(n: number) {
  const day = Math.floor(n / 86400);
  return duration(n % 86400).slice(0, 5) + (day ? " +" + day + "d" : "");
}
export function timeline(entries: Entry[]) {
  const rows = entries.map((e) => {
    const start = secondOfDay(e);
    return {
      entry: e,
      time:
        start == null
          ? null
          : { start, end: start + (e.splits?.elapsed ?? e.seconds!) },
    };
  });
  const timed = rows.flatMap((row) => (row.time ? [row.time] : []));
  const start = timed.length
    ? Math.floor(Math.min(...timed.map((r) => r.start)) / 3600) * 3600
    : 0;
  const end = timed.length
    ? Math.ceil(Math.max(...timed.map((r) => r.end)) / 3600) * 3600
    : 86400;
  const span = end - start;
  return {
    start: clockLabel(start),
    end: clockLabel(end),
    available: timed.length > 0,
    rows: rows.map(({ entry, time }) => ({
      entry,
      slot: time && {
        left: (100 * (time.start - start)) / span,
        width: (100 * (entry.splits?.elapsed ?? entry.seconds!)) / span,
        end: clockLabel(time.end),
      },
    })),
  };
}
