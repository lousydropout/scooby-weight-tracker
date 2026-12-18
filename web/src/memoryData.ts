import { dayInput, parseDay } from "./dates";
import { byDay, type PhotoMeta } from "./gallery";
import type { PetDetails } from "./pets";
import { pointOnDay, type Sample } from "./playback";

export const kinds = {
  other: "Other",
  adoption: "Adoption",
  birthday: "Birthday",
  vet: "Vet visit",
  grooming: "Grooming",
};
export type Fields = {
  day: string;
  kind: keyof typeof kinds;
  title: string;
  note: string;
};
export type Milestone = Fields & {
  loggedBy?: string;
  id: string;
  version: number;
  deleted: boolean;
};
export type Moment = Pick<
  Milestone,
  "id" | "version" | "day" | "title" | "kind"
>;
export type Mutation = { requestId: string } & (
  | ({ action: "addMilestone" } & Fields)
  | ({ id: string; version: number } & (
      | ({ action: "editMilestone" } & Fields)
      | { action: "deleteMilestone" | "restoreMilestone" }
    ))
);

export function photoMemories(images: PhotoMeta[], today: string) {
  const days = byDay(images);
  const picks = [...days.keys()].sort().map((day) => days.get(day)![0]);
  const monthly = new Map<string, PhotoMeta>();
  for (const p of picks) {
    const month = p.day.slice(0, 7);
    if (!monthly.has(month) || (p.favorite && !monthly.get(month)!.favorite))
      monthly.set(month, p);
  }
  return {
    days,
    monthly: [...monthly.values()].reverse(),
    thenNow: picks.length > 1 ? [picks[0], picks.at(-1)!] : [],
    onThisDay: picks
      .filter((p) => p.day < today && p.day.slice(4) === today.slice(4))
      .reverse(),
  };
}

function anniversary(source: string, year: number) {
  const value = year + source.slice(4);
  return dayInput(parseDay(value)) === value ? value : year + "-02-28";
}
export function milestones(
  saved: Milestone[],
  pet: PetDetails | undefined,
  today: string,
) {
  const events: Moment[] = saved
    .filter((e) => !e.deleted)
    .map(({ id, version, day, title, kind }) => ({
      id,
      version,
      day,
      title,
      kind,
    }));
  const upcoming: Moment[] = [];
  if (!pet)
    return {
      events: events.sort((a, b) => b.day.localeCompare(a.day)),
      upcoming,
    };
  const now = Number(today.slice(0, 4));
  for (const kind of ["birthday", "adoption"] as const) {
    const source = kind === "birthday" ? pet.birthday : pet.adopted;
    if (!source) continue;
    const first = Number(source.slice(0, 4));
    for (let year = first; year <= Math.max(now + 1, first); year++) {
      const day = anniversary(source, year);
      const n = year - first;
      const title =
        kind === "birthday"
          ? n
            ? "Birthday · " + n + " " + (n === 1 ? "year" : "years") + " old"
            : "Born"
          : n
            ? "Adoption · " +
              n +
              " " +
              (n === 1 ? "year" : "years") +
              " together"
            : "Adoption day";
      const match = events.find((e) => e.kind === kind && e.day === day);
      const event = match ?? {
        id: kind + day,
        version: pet.version,
        kind,
        day,
        title,
      };
      if (day <= today && !match) events.push(event);
      if (day >= today) {
        upcoming.push(event);
        break;
      }
    }
  }
  return {
    events: events.sort((a, b) => b.day.localeCompare(a.day)),
    upcoming: upcoming.sort((a, b) => a.day.localeCompare(b.day)),
  };
}

export function markers(events: Moment[], points: Sample[]) {
  const result = new Map<string, { x: number; titles: string[] }>();
  for (const e of events) {
    const existing = result.get(e.day);
    if (existing) existing.titles.push(e.title);
    else {
      const p = pointOnDay(points, parseDay(e.day));
      if (p) result.set(e.day, { x: p.x, titles: [e.title] });
    }
  }
  return [...result].map(([day, p]) => ({ day, ...p }));
}
