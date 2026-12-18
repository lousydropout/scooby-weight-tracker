import { categories, exerciseSummary, type Entry } from "./care";
import {
  dateOf,
  formatTime,
  formatDay,
  localInput,
  nameOf,
  weightText,
  type Reading,
} from "./data";
import { dayDate, dayOf, type PhotoMeta } from "./gallery";
import type { Milestone } from "./memoryData";
import { dayInput, parseDay } from "./dates";

export type FamilyHistory = {
  entries: Entry[];
  rows: Reading[];
  images: PhotoMeta[];
  saved: Milestone[];
  today: string;
};
export type EventKind = "Exercise" | "Weight" | "Photo" | "Milestone" | "Care";
export type FamilyEvent = {
  key: string;
  kind: EventKind;
  day: string;
  time?: string;
  title: string;
  detail?: string;
  note?: string;
  by?: string;
  photo?: PhotoMeta;
};

export function clock(time: string) {
  const [hour, minute] = time.split(":").map(Number);
  return formatTime(new Date(2000, 0, 1, hour, minute));
}
export function dayLabel(day: string, today: string) {
  if (day === today) return "Today";
  if (day === dayInput(parseDay(today) - 1)) return "Yesterday";
  return formatDay(dayDate(day));
}
export function exerciseInfo(e: Entry) {
  return [
    e.startTime && clock(e.startTime),
    e.withPerson && "With " + nameOf(e.withPerson),
  ]
    .filter(Boolean)
    .join(" · ");
}
export function latestWalk(entries: Entry[], today: string) {
  const walks = entries
    .filter(
      (e) =>
        e.kind === "exercise" &&
        !e.deleted &&
        e.day <= today &&
        /\bwalk(?:ing)?\b/i.test(e.title),
    )
    .sort(
      (a, b) =>
        b.day.localeCompare(a.day) ||
        (b.startTime ?? "").localeCompare(a.startTime ?? ""),
    );
  const first = walks[0];
  if (!first) return "";
  const sameDay = walks.filter((w) => w.day === first.day);
  if (sameDay.length > 1 && sameDay.some((w) => !w.startTime))
    return dayLabel(first.day, today) + " · " + sameDay.length + " walks";
  return [dayLabel(first.day, today), exerciseInfo(first)]
    .filter(Boolean)
    .join(" · ");
}
export function familyEvents({
  entries,
  rows,
  images,
  saved,
  today,
}: FamilyHistory) {
  const result: FamilyEvent[] = [];
  for (const e of entries) {
    if (e.deleted || e.kind === "medication") continue;
    const exercise = e.kind === "exercise";
    result.push({
      key: "care" + e.id,
      kind: exercise ? "Exercise" : "Care",
      day: e.day,
      time: e.startTime,
      title: e.title + (e.withPerson ? " with " + nameOf(e.withPerson) : ""),
      detail: exercise ? exerciseSummary(e) : categories[e.kind],
      note: e.note,
      by: e.loggedBy,
    });
  }
  for (const r of rows) {
    if (r.deleted) continue;
    const date = dateOf(r);
    result.push({
      key: "weight" + r.id,
      kind: "Weight",
      day: dayOf(date),
      time: localInput(date).slice(11, 16),
      title: weightText(Number(r.weight)) + " lb",
      detail: r.hasPhoto ? "Weigh-in with photo" : "Weigh-in",
      note: r.note,
      by: r.loggedBy,
    });
  }
  for (const p of images) {
    if (p.deleted) continue;
    // A photo's gallery date can be intentionally reassigned. Never use its upload time.
    const time =
      p.captured?.slice(0, 10) === p.day ? p.captured.slice(11, 16) : undefined;
    result.push({
      key: "photo" + p.id,
      kind: "Photo",
      day: p.day,
      time,
      title: p.caption || "Photo",
      photo: p,
      by: p.loggedBy,
    });
  }
  for (const m of saved) {
    if (!m.deleted)
      result.push({
        key: "milestone" + m.id,
        kind: "Milestone",
        day: m.day,
        title: m.title,
        note: m.note,
        by: m.loggedBy,
      });
  }
  return result
    .filter((e) => e.day <= today)
    .sort(
      (a, b) =>
        b.day.localeCompare(a.day) ||
        (b.time ?? "").localeCompare(a.time ?? "") ||
        a.key.localeCompare(b.key),
    );
}
