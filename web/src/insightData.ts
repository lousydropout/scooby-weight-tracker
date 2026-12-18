import { pointOnDay, type Sample } from "./playback";

export const periods = [7, 30, 90, 0] as const;
export type Period = (typeof periods)[number];

// Use calendar days, as on the photo timeline. An estimate never enters the
// measurement series, the record count, or the moving average.
export function compare(points: Sample[], period: Period) {
  const first = points[0],
    latest = points.at(-1);
  if (!latest) return;
  const requested = period ? latest.day - period : first.day;
  const baseline = (period && pointOnDay(points, requested)) || first;
  const measurements = points.filter((p) => p.day >= baseline.day);
  const change = latest.y - baseline.y;
  const lowest = points.reduce((a, b) => (a.y <= b.y ? a : b));
  const highest = points.reduce((a, b) => (a.y >= b.y ? a : b));
  return {
    first,
    latest,
    baseline,
    lowest,
    highest,
    measurements,
    partial: requested < first.day,
    change,
    percent: (change / baseline.y) * 100,
    window: { start: baseline.day, end: latest.day },
  };
}

export function movingAverage(points: Sample[]) {
  return points.slice(2).map((p, i) => ({
    x: p.x,
    y: (points[i].y + points[i + 1].y + p.y) / 3,
  }));
}

export function signed(value: number) {
  const amount = Math.abs(value);
  if (amount < 1e-9) return "0.0";
  const sign = value < 0 ? "−" : "+";
  if (amount < 0.05 - 1e-9) return (value < 0 ? "↓ " : "↑ ") + "<0.1";
  return sign + (Math.round((amount + 1e-10) * 10) / 10).toFixed(1);
}

export type Target = { min: number; max: number };
export function targetFrom(low: string, high: string): Target | undefined {
  function value(input: string) {
    const number = input.trim().replace(",", ".");
    return /^(?:\d{1,3}(?:\.\d{1,3})?|\.\d{1,3})$/.test(number)
      ? Number(number)
      : NaN;
  }
  const min = value(low),
    max = high.trim() ? value(high) : min;
  if (min > 0 && max >= min) return { min, max };
}
