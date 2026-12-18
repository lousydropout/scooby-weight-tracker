import { dayInput, parseDay } from "./dates";
export const categories = {
  vet: "Vet visit",
  appointment: "Appointment",
  medication: "Medication",
  vaccination: "Vaccination",
  symptom: "Symptom",
  grooming: "Grooming",
  weighIn: "Weigh-in reminder",
  other: "Other",
  exercise: "Exercise",
};
export type Source = "gps" | "manual" | "partial" | "none";
export type CareFields = {
  kind: keyof typeof categories;
  title: string;
  day: string;
  note: string;
  due: string;
  repeatDays: number;
  dosage?: string;
  active?: boolean;
  startTime?: string;
  withPerson?: string;
  seconds?: number;
  meters?: number | null;
  distanceSource?: Source;
  splits?: { second: number; meters: (number | null)[] };
};
export type Entry = CareFields & {
  loggedBy?: string;
  id: string;
  version: number;
  deleted: boolean;
};
export function reminders(entries: Entry[]) {
  return entries
    .filter((e) => !e.deleted && e.due)
    .sort((a, b) => a.due.localeCompare(b.due));
}
export function complete(e: Entry, today: string) {
  const due = parseDay(e.due),
    step = e.repeatDays;
  return {
    ...e,
    due: step
      ? dayInput(
          due +
            Math.max(1, Math.floor((parseDay(today) - due) / step) + 1) * step,
        )
      : "",
  };
}
export const duration = (seconds: number) =>
  [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
export const miles = (m: number) => (m / 1609.344).toFixed(2);
export function exerciseSummary(e: CareFields) {
  return (
    duration(e.seconds!) +
    (e.meters == null
      ? " · Time only"
      : " · " +
        miles(e.meters) +
        " mi · " +
        {
          manual: "Manual",
          gps: "GPS estimate",
          partial: "Partial GPS",
          none: "",
        }[e.distanceSource!])
  );
}

type Fix = {
  latitude: number;
  longitude: number;
  accuracy: number;
  time: number;
};
function separation(a: Fix, b: Fix) {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.latitude - a.latitude) * rad) / 2) ** 2 +
    Math.cos(a.latitude * rad) *
      Math.cos(b.latitude * rad) *
      Math.sin(((b.longitude - a.longitude) * rad) / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(Math.min(1, h)));
}
// Keep just one accepted fix in memory. A gap must never become a straight-line route.
export function meter(start: number, previous?: CareFields["splits"]) {
  const first = new Date(start);
  const offset = (first.getMinutes() % 5) * 60 + first.getSeconds();
  const boundary = start - first.getMilliseconds() - offset * 1000;
  const distances = new Map<number, number>();
  function distribute(from: number, to: number, meters: number) {
    // Apportion accepted GPS segments that straddle a clock boundary.
    for (let t = from; t < to;) {
      const index = Math.floor((t - boundary) / 300000);
      const until = Math.min(to, boundary + (index + 1) * 300000);
      distances.set(
        index,
        (distances.get(index) ?? 0) + (meters * (until - t)) / (to - from),
      );
      t = until;
    }
  }
  let anchor: Fix | undefined,
    lastSignal = start,
    total = 0,
    partial = false,
    segments = 0;
  // Resume without a prior GPS fix. Never bridge the time the app was closed.
  if (previous) {
    partial = true;
    previous.meters.forEach((value, index) => {
      if (value === null) return;
      distances.set(index, value);
      total += value;
      segments++;
    });
  }
  function interrupt() {
    partial = true;
    anchor = undefined;
  }
  function add(p: GeolocationPosition, now: number) {
    const { latitude, longitude, accuracy } = p.coords;
    const time = p.timestamp;
    if (
      ![latitude, longitude, accuracy, time].every(Number.isFinite) ||
      Math.abs(latitude) > 90 ||
      Math.abs(longitude) > 180 ||
      accuracy <= 0 ||
      accuracy > 35 ||
      time < start ||
      time > now + 2000 ||
      time < now - 15000 ||
      (time <= lastSignal && anchor)
    )
      return false;
    if (time - lastSignal > 30000) interrupt();
    lastSignal = time;
    const next = { latitude, longitude, accuracy, time };
    if (anchor) {
      const meters = separation(anchor, next);
      if (meters < Math.max(4, (accuracy + anchor.accuracy) / 2)) return true;
      if (
        meters >
        (12 * (time - anchor.time)) / 1000 + Math.max(accuracy, anchor.accuracy)
      ) {
        interrupt();
        return false;
      }
      distribute(anchor.time, time, meters);
      total += meters;
      segments++;
    }
    anchor = next;
    return true;
  }
  function summary(now: number) {
    const gap = partial || now - lastSignal > 30000;
    return {
      seconds: Math.max(1, Math.floor((now - start) / 1000)),
      meters: segments ? Math.round(total) : null,
      distanceSource: (!segments ? "none" : gap ? "partial" : "gps") as Source,
      partial: gap,
    };
  }
  function splits(seconds: number) {
    const count = Math.ceil((seconds + offset) / 300);
    const values = Array<number | null>(Math.min(count, 2017)).fill(null);
    // Rounding cumulative distances keeps the sum identical to the session.
    for (const [index, d] of distances) {
      const i = Math.min(index, values.length - 1);
      values[i] = (values[i] ?? 0) + d;
    }
    let cumulative = 0;
    return {
      second: first.getSeconds(),
      meters: values.map((d) => {
        if (d === null) return null;
        const before = Math.round(cumulative);
        cumulative += d;
        return Math.round(cumulative) - before;
      }),
    };
  }
  return { add, interrupt, summary, splits };
}
