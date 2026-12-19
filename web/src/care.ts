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
// Integer degrees × 100,000. Each segment is independent across GPS gaps.
export type Trail = [number, number][][];
// Local checkpoint and review only. No positions, timestamps or device identifiers.
export type GpsReport = {
  fixes: number;
  rejected: number;
  interruptions: number;
  hidden: number;
  retries: number;
  denied: boolean;
};
export type CareFields = {
  gpsReport?: GpsReport;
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
  movingSeconds?: number;
  route?: Trail;
  saveRoute?: boolean;
  hasRoute?: boolean;
  removeRoute?: boolean;
  splits?: {
    second: number;
    elapsed?: number;
    active?: number[];
    meters: (number | null)[];
  };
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
export function timing(e: CareFields) {
  return [
    e.splits?.elapsed && duration(e.splits.elapsed) + " elapsed",
    e.movingSeconds != null &&
      duration(e.movingSeconds) + " moving (GPS estimate)",
  ]
    .filter(Boolean)
    .join(" · ");
}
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
// A separate, opt-in trail keeps accepted fixes only. Pauses and lost
// signals break the trace, even if the next fix is nearby.
export function meter(
  start: number,
  previous?: CareFields["splits"],
  options: {
    route?: boolean;
    prior?: Trail;
    moving?: number;
    pausedAt?: number;
  } = {},
) {
  const first = new Date(start);
  const offset = (first.getMinutes() % 5) * 60 + first.getSeconds();
  const boundary = start - first.getMilliseconds() - offset * 1000;
  const distances = new Map<number, number>();
  const trail: Trail = options.prior?.map((path) => path.slice()) ?? [];
  let path: Trail[number] | undefined;
  let moving = options.moving ?? 0,
    currentSpeed = 0,
    lastMovement = 0;
  function append(a: Fix, b: Fix) {
    if (!options.route) return;
    const point = (p: Fix): [number, number] => [
      Math.round(p.latitude * 1e5),
      Math.round(p.longitude * 1e5),
    ];
    if (!path) {
      path = [point(a)];
      trail.push(path);
    }
    path.push(point(b));
    if (trail.reduce((n, p) => n + p.length, 0) > 1000) {
      // Retain the endpoints of each segment. Never join gaps to save space.
      for (const p of trail)
        if (p.length > 2)
          p.splice(1, p.length - 2, ...p.slice(1, -1).filter((_, i) => i % 2));
      if (trail.reduce((n, p) => n + p.length, 0) > 1000) trail.shift();
    }
  }
  function route() {
    return !options.route ? undefined : trail.map((p) => p.slice());
  }
  const paused = new Map<number, number>();
  let pausedAt = options.pausedAt;
  const wall = (now: number) => Math.max(0, Math.floor((now - start) / 1000));
  const span = (i: number, end: number) =>
    Math.max(
      0,
      Math.min(end + offset, (i + 1) * 300) - Math.max(offset, i * 300),
    );
  if (previous?.active && previous.elapsed)
    previous.active.forEach((value, i) =>
      paused.set(i, span(i, previous.elapsed!) - value),
    );
  function pause(now: number) {
    if (pausedAt !== undefined) return;
    pausedAt = Math.max(1, wall(now));
    anchor = undefined;
    path = undefined;
    currentSpeed = 0;
  }
  function resume(now: number) {
    if (pausedAt === undefined) return;
    const end = Math.min(604800, wall(now));
    for (
      let i = Math.floor((pausedAt + offset) / 300);
      i < Math.ceil((end + offset) / 300);
      i++
    )
      paused.set(i, (paused.get(i) ?? 0) + span(i, end) - span(i, pausedAt));
    pausedAt = undefined;
    lastSignal = now;
  }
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
    path = undefined;
    currentSpeed = 0;
  }
  // A transient "position unavailable" can arrive immediately before a
  // valid fix. Keep the last reference only for a short, continuous stream.
  let transient = false;
  function unavailable() {
    transient = true;
  }
  function add(p: GeolocationPosition, now: number, listeningSince = start) {
    if (pausedAt !== undefined) return false;
    const { latitude, longitude, accuracy } = p.coords;
    // Geolocation normally uses epoch milliseconds. Some providers return
    // microseconds. Apply the same freshness checks after conversion.
    const time = p.timestamp >= 1e15 ? p.timestamp / 1000 : p.timestamp;
    if (
      ![latitude, longitude, accuracy, time].every(Number.isFinite) ||
      Math.abs(latitude) > 90 ||
      Math.abs(longitude) > 180 ||
      accuracy <= 0 ||
      accuracy > 35 ||
      time < listeningSince ||
      time > now + 2000 ||
      time < now - 15000 ||
      (time <= lastSignal && anchor)
    )
      return false;
    if (time - lastSignal > (transient ? 10000 : 30000)) interrupt();
    transient = false;
    const last = lastSignal;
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
      // GPS motion estimate excludes long stationary periods between fixes.
      const from =
        time - anchor.time > 15000 ? Math.max(last, anchor.time) : anchor.time;
      const dt = (time - from) / 1000;
      if (dt <= 0) return false;
      moving += dt;
      currentSpeed = meters / dt;
      lastMovement = time;
      append(anchor, next);
      distribute(from, time, meters);
      total += meters;
      segments++;
    }
    anchor = next;
    return true;
  }
  function summary(now: number) {
    const gap = partial || (pausedAt === undefined && now - lastSignal > 30000);
    const seconds = Math.max(
      1,
      (pausedAt ?? wall(now)) -
        [...paused.values()].reduce((sum, n) => sum + n, 0),
    );
    return {
      seconds,
      ...(segments
        ? {
            movingSeconds: Math.min(seconds, Math.round(moving)),
            speed: now - lastMovement < 15000 ? currentSpeed : 0,
          }
        : {}),
      meters: segments ? Math.round(total) : null,
      distanceSource: (!segments ? "none" : gap ? "partial" : "gps") as Source,
      partial: gap,
    };
  }
  function splits(seconds: number, elapsed = seconds) {
    const count = Math.ceil((elapsed + offset) / 300);
    const active = Array.from(
      { length: Math.min(count, 2017) },
      (_, i) => span(i, pausedAt ?? elapsed) - (paused.get(i) ?? 0),
    );
    const values = Array<number | null>(Math.min(count, 2017)).fill(null);
    // Rounding cumulative distances keeps the sum identical to the session.
    for (const [index, d] of distances) {
      const i = Math.min(index, values.length - 1);
      values[i] = (values[i] ?? 0) + d;
    }
    let cumulative = 0;
    return {
      second: first.getSeconds(),
      ...(elapsed > seconds ? { elapsed, active } : {}),
      meters: values.map((d) => {
        if (d === null) return null;
        const before = Math.round(cumulative);
        cumulative += d;
        return Math.round(cumulative) - before;
      }),
    };
  }
  return { add, interrupt, unavailable, summary, splits, pause, resume, route };
}
