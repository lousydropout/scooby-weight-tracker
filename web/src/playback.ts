import { byDay, type PhotoMeta } from "./gallery.ts";
import type { Reading } from "./data";
import { dayNumber, dayInput, parseDay, preset } from "./dates.ts";

export type Sample = { row: Reading; day: number; x: number; y: number };
export function samples(rows: Reading[]): Sample[] {
  return rows
    .filter((row) => !row.deleted)
    .map((row) => {
      const at = new Date(row.at);
      const day = dayNumber(at);
      const start = new Date(at).setHours(0, 0, 0, 0);
      const end = new Date(at).setHours(24, 0, 0, 0);
      // A local day can be 23 or 25 hours. Keep repeated clock times in order.
      return {
        row,
        day,
        x: day + (at.getTime() - start) / (end - start),
        y: Number(row.weight),
      };
    })
    .sort((a, b) => a.x - b.x || a.row.at.localeCompare(b.row.at));
}

export function defaultStart(today = new Date()) {
  return dayInput(
    preset({ start: -Infinity, end: dayNumber(today) }, 12).start,
  );
}

export type Mode = "shuffle" | "chronological";
export type Picture = PhotoMeta & { legacy?: boolean };
type Step = {
  id: string;
  day: number;
  through: number;
  row?: Reading;
  newPhoto: boolean;
};

// Recreate the same order when scrubbing or refreshing data during playback.
function shuffle(list: Picture[], seed: number) {
  const first = list[0]?.favorite ? 1 : 0;
  for (let i = list.length - 1; i > first; i--) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    const j = first + Math.floor(((i - first + 1) * seed) / 4294967296);
    [list[i], list[j]] = [list[j], list[i]];
  }
}

export type Estimate = {
  day: number;
  x: number;
  y: number;
  row?: undefined;
  before: Sample;
  after: Sample;
};
export type ChartPoint = Sample | Estimate;
const pounds = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
export const chartWeight = (value: number) => pounds.format(value);

// Samples are ordered by local time. Use calendar days for the fraction so
// a clock change cannot move the estimate. Use that same fraction on both
// axes so the marker stays on the straight line between the measurements.
export function pointOnDay(
  points: Sample[],
  day: number,
  preferred?: string | null,
): ChartPoint | undefined {
  const i = points.findIndex((p) => p.day >= day);
  if (i < 0) return;
  const after = points[i];
  if (after.day === day) {
    let exact = after;
    for (let j = i; j < points.length && points[j].day === day; j++) {
      exact = points[j];
      if (exact.row.id === preferred) break;
    }
    return exact;
  }
  if (!i) return;
  const before = points[i - 1];
  const fraction = (day - before.day) / (after.day - before.day);
  return {
    day,
    before,
    after,
    x: before.x + (after.x - before.x) * fraction,
    y: before.y + (after.y - before.y) * fraction,
  };
}

export function photoPoint(
  points: Sample[],
  photo: Picture,
  preferred?: string | null,
) {
  return pointOnDay(
    points,
    parseDay(photo.day),
    photo.legacy ? photo.id : preferred,
  );
}

export function pictureDays(rows: Reading[], images: PhotoMeta[]) {
  const photos: Picture[] = [...images];
  for (const row of rows) {
    // Keep attachments from older installed versions visible.
    if (row.hasPhoto && !row.deleted)
      photos.push({
        legacy: true,
        id: row.id,
        day: dayInput(dayNumber(new Date(row.at))),
        captured: row.at,
        created: row.at,
        version: row.version,
        deleted: false,
        favorite: false,
        caption: "",
      });
  }
  return byDay(photos);
}

export function timeline(
  points: Sample[],
  start: string,
  images: PhotoMeta[] = [],
  mode: Mode = "shuffle",
  seed = 0,
  end = "",
) {
  const first = parseDay(start);
  const last = end ? parseDay(end) : Infinity;
  const readings = points.filter((p) => p.day >= first && p.day <= last);
  const groups = new Map<number, Reading[]>();
  for (const { row, day } of readings) {
    if (!groups.has(day)) groups.set(day, []);
    groups.get(day)!.push(row);
  }
  const dates = pictureDays(
    readings.map((p) => p.row),
    images,
  );
  for (const date of dates.keys()) {
    const n = parseDay(date);
    if (n >= first && n <= last && !groups.has(n)) groups.set(n, []);
  }
  const frames: Step[] = [];
  const pictures: (Picture | undefined)[] = [];
  let photo: Picture | undefined,
    through = -1;
  for (const day of [...groups.keys()].sort((a, b) => a - b)) {
    const daily = groups.get(day)!;
    const list = dates.get(dayInput(day)) ?? [];
    if (mode === "shuffle") shuffle(list, seed ^ Math.imul(day, 2654435761));
    for (let i = 0; i < Math.max(daily.length, list.length); i++) {
      const row = daily[i];
      if (row) through++;
      if (list[i]) photo = list[i];
      frames.push({
        day,
        row,
        through,
        newPhoto: !!list[i],
        id: row ? "r" + row.id : "p" + list[i].id,
      });
      pictures.push(photo);
    }
  }
  const nextPhotos: (Picture | undefined)[] = [];
  let next: Picture | undefined;
  for (let i = frames.length - 1; i >= 0; i--) {
    nextPhotos[i] = next;
    if (frames[i].newPhoto) next = pictures[i];
  }
  return { readings, frames, pictures, nextPhotos };
}
export function frameDelay(
  row: Reading | undefined,
  count: number,
  speed: number,
  newPhoto = false,
  caption = "",
) {
  const ordinary = Math.max(125, Math.min(1500, 40000 / count));
  const length = Math.max(row?.note.length ?? 0, newPhoto ? caption.length : 0);
  const hold =
    newPhoto || row?.hasPhoto || length
      ? Math.max(2500, Math.min(6500, length * 45))
      : ordinary;
  return Math.round(hold / speed);
}
