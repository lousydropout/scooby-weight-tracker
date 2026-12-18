// Count local calendar days without assuming a daylight-saving day is 24 hours.
const unit = 86400000;
export type WindowDays = { start: number; end: number };
export const dayNumber = (d: Date) =>
  Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / unit;
export const dayInput = (day: number) =>
  new Date(day * unit).toISOString().slice(0, 10);
export const parseDay = (text: string) =>
  Date.parse(text + "T00:00:00Z") / unit;
export const days = (w: WindowDays) => w.end - w.start + 1;
export function viewport(
  bounds: WindowDays,
  start: number,
  count: number,
): WindowDays {
  const width = Math.max(1, Math.min(days(bounds), Math.round(count)));
  const first = Math.max(
    bounds.start,
    Math.min(bounds.end - width + 1, Math.round(start)),
  );
  return { start: first, end: first + width - 1 };
}
export function zoom(
  bounds: WindowDays,
  w: WindowDays,
  factor: number,
  pivot = 1,
) {
  const next = Math.max(
    1,
    Math.min(days(bounds), Math.round(days(w) * factor)),
  );
  return viewport(bounds, w.start + (days(w) - next) * pivot, next);
}
export function preset(bounds: WindowDays, months: number) {
  if (!months) return bounds;
  const end = new Date(bounds.end * unit);
  const last = new Date(
    Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - months + 1, 0),
  );
  const start =
    Date.UTC(
      last.getUTCFullYear(),
      last.getUTCMonth(),
      Math.min(end.getUTCDate(), last.getUTCDate()),
    ) / unit;
  return { start: Math.max(bounds.start, start), end: bounds.end };
}
