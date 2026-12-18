import { formatDay } from "./data.ts";
import { dayInput, dayNumber, parseDay } from "./dates.ts";
export type Original = { filename: string; size: number; sha256: string };
export type PhotoMeta = {
  original?: Original;
  loggedBy?: string;
  id: string;
  day: string;
  captured: string;
  created: string;
  caption: string;
  version: number;
  favorite: boolean;
  deleted: boolean;
};
export type Prepared = {
  file?: File;
  medium?: string;
  jpeg: string;
  thumb: string;
  captured: string;
};
export type PhotoWrite = Prepared & { day: string; caption: string };
export const dayOf = (date: Date) => dayInput(dayNumber(date));
export const dayDate = (day: string) => new Date(day + "T12:00:00");
export const jpegUrl = (s: string) => "data:image/jpeg;base64," + s;

export function captureDate(raw: unknown, offset: unknown) {
  if (typeof raw !== "string") return "";
  const m = raw
    .trim()
    .match(
      /^(\d{4})[:-](\d\d)[:-](\d\d)[ T](\d\d):(\d\d):(\d\d)(?:\.\d+)?(Z|[+-]\d\d:\d\d)?$/,
    );
  if (!m) return "";
  const date = m[1] + "-" + m[2] + "-" + m[3];
  const day = parseDay(date);
  if (
    Number(m[1]) < 1900 ||
    !Number.isFinite(day) ||
    dayInput(day) !== date ||
    Number(m[4]) >= 24 ||
    Number(m[5]) > 59 ||
    Number(m[6]) > 59
  )
    return "";
  const zone =
    m[7] ??
    (typeof offset === "string" && /^[+-](0\d|1\d|2[0-3]):[0-5]\d$/.test(offset)
      ? offset
      : "");
  const stamp = date + "T" + m.slice(4, 7).join(":") + zone;
  return Number.isFinite(Date.parse(stamp)) ? stamp : "";
}

export function chronological(a: PhotoMeta, b: PhotoMeta) {
  const x = a.captured || a.created,
    y = b.captured || b.created;
  const delta = Date.parse(x) - Date.parse(y);
  return delta || a.id.localeCompare(b.id);
}

export function byDay(images: PhotoMeta[], deleted = false) {
  const groups = new Map<string, PhotoMeta[]>();
  for (const image of images) {
    if (image.deleted !== deleted) continue;
    if (!groups.has(image.day)) groups.set(image.day, []);
    groups.get(image.day)!.push(image);
  }
  for (const group of groups.values())
    group.sort(
      (a, b) => Number(b.favorite) - Number(a.favorite) || chronological(a, b),
    );
  return groups;
}
export function proposedDate(captured: string, explicitDay = "") {
  return explicitDay || captured.slice(0, 10);
}
export type Draft = {
  id: string;
  name: string;
  day: string;
  caption: string;
  photo?: Prepared;
  failure?: string;
  attempted?: boolean;
};
export function fillMissing(drafts: Draft[], day: string) {
  return drafts.map((d) => (d.photo && !d.day ? { ...d, day } : d));
}
export const captureLabel = (value: string) =>
  value
    ? "Taken " +
      formatDay(dayDate(value.slice(0, 10))) +
      " · " +
      value.slice(11, 16)
    : "No capture date found";
