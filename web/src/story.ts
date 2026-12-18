import { type Moment } from "./memoryData";
import { dayInput } from "./dates";
import { dayDate, type PhotoMeta } from "./gallery";
import { formatDay } from "./data";
import {
  chartWeight,
  frameDelay,
  pointOnDay,
  timeline,
  type Sample,
  type Picture,
  type ChartPoint,
} from "./playback";
import { ageAt } from "./pets";
import { signed } from "./insightData";

export type Timeline = ReturnType<typeof timeline>;
export type Card = {
  kind: "opening" | "moment" | "closing";
  day?: string;
  milestone?: { id: string; version: number };
  label: string;
  headline: string;
  detail: string;
  picture?: Picture;
  caption: string;
  point?: ChartPoint;
  duration: number;
};
export type Story = {
  title: string;
  period: string;
  cards: Card[];
  points: Sample[];
};
export function reviewYears(
  points: Sample[],
  images: PhotoMeta[],
  events: Moment[] = [],
) {
  return [
    ...new Set([
      ...events.map((e) => e.day.slice(0, 4)),
      ...points.map((p) => dayInput(p.day).slice(0, 4)),
      ...images.filter((i) => !i.deleted).map((i) => i.day.slice(0, 4)),
    ]),
  ]
    .sort()
    .reverse();
}
export function yearTimeline(
  points: Sample[],
  images: PhotoMeta[],
  year: string,
) {
  return timeline(
    points,
    year + "-01-01",
    images,
    "chronological",
    0,
    year + "-12-31",
  );
}

// Choose one moment per month. Within each priority, take the earliest photo
// or the final recorded weight if the month has no pictures.
export function highlights(show: Timeline, weights: boolean) {
  const months = new Map<string, number>();
  const score = (i: number) =>
    show.frames[i].newPhoto ? (show.pictures[i]?.favorite ? 2 : 1) : 0;
  show.frames.forEach((f, i) => {
    if (!weights && !f.newPhoto) return;
    const key = dayInput(f.day).slice(0, 7);
    const prev = months.get(key);
    if (prev === undefined || score(i) > score(prev) || !score(prev))
      months.set(key, i);
  });
  return [...months.values()];
}

export function changeLabel(point: ChartPoint | undefined, first?: Sample) {
  if (!point || !first || point === first) return "";
  return (point.row ? "" : "≈") + signed(point.y - first.y) + " lb since start";
}
export function makeStory(
  show: Timeline,
  options: {
    title: string;
    birthday?: string;
    year?: string;
    weights: boolean;
    captions: boolean;
    events?: Moment[];
    speed: number;
  },
): Story {
  const { title, birthday, year, weights, captions, speed } = options;
  const { readings, frames, pictures } = show;
  const points = weights ? readings : [];
  const list = year
    ? highlights(show, weights)
    : frames.flatMap((f, i) => (weights || f.newPhoto ? [i] : []));
  const moments: Card[] = list.map((i) => {
    const frame = frames[i];
    const picture = year && !frame.newPhoto ? undefined : pictures[i];
    const day = dayInput(frame.day);
    const point = weights
      ? frame.row
        ? points[frame.through]
        : pointOnDay(points, frame.day)
      : undefined;
    const age = ageAt(birthday, day);
    const date = formatDay(dayDate(day));
    const caption = captions ? picture?.caption || "" : "";
    const earlier =
      picture && picture.day !== day
        ? "Photo · " + formatDay(dayDate(picture.day))
        : "";
    return {
      kind: "moment",
      day,
      label: point ? date : year || "Photo",
      headline: point
        ? (point.row ? "" : "≈") + chartWeight(point.y) + " lb"
        : date,
      detail: [
        point && !point.row ? "Estimated" : "",
        age && "Age " + age,
        changeLabel(point, points[0]),
      ]
        .filter(Boolean)
        .join("  ·  "),
      picture,
      point,
      caption: [earlier, caption].filter(Boolean).join("  ·  "),
      duration:
        (year
          ? 3200
          : Math.max(
              600,
              frameDelay(undefined, points.length, 1, frame.newPhoto, caption),
            )) / speed,
    };
  });
  const events = year
    ? (options.events?.filter((e) => e.day.startsWith(year + "-")) ?? [])
    : [];
  if (events.length) {
    const photos = new Map<string, Picture>();
    for (const p of pictures)
      if (p && (!photos.has(p.day) || p.favorite)) photos.set(p.day, p);
    for (const e of events) {
      const picture = photos.get(e.day);
      moments.push({
        kind: "moment",
        day: e.day,
        label: formatDay(dayDate(e.day)),
        headline: e.title,
        detail: "Milestone",
        picture,
        caption: captions ? (picture?.caption ?? "") : "",
        duration: 3200 / speed,
        milestone: { id: e.id, version: e.version },
      });
    }
    moments.sort((a, b) => a.day!.localeCompare(b.day!));
  }
  const period = year ? year + " · Year in Review" : "Through the years";
  const story: Story = { title, period, points, cards: [] };
  if (!moments.length) return story;
  const photos = frames.filter((f) => f.newPhoto).length;
  const first = points[0],
    last = points.at(-1);
  const count =
    events.length + (events.length === 1 ? " milestone" : " milestones");
  const totals = [
    events.length && count,
    photos && photos + (photos === 1 ? " photo" : " photos"),
    points.length &&
      points.length + (points.length === 1 ? " weigh-in" : " weigh-ins"),
  ]
    .filter(Boolean)
    .join("  ·  ");
  const cover =
    moments.find((m) => m.picture?.favorite) ?? moments.find((m) => m.picture);
  const start = formatDay(dayDate(moments[0].day!));
  const end = formatDay(dayDate(moments.at(-1)!.day!));
  story.cards = [
    {
      kind: "opening",
      label: year || "Timeline",
      headline: year ? "Year in Review" : title,
      detail: year ? title : start + (start !== end ? " – " + end : ""),
      caption: totals,
      picture: cover?.picture,
      duration: 2200 / speed,
    },
    ...moments,
    {
      kind: "closing",
      label: year ? year + " in numbers" : "In numbers",
      headline:
        last && points.length > 1
          ? signed(last.y - first.y) + " lb"
          : last
            ? chartWeight(last.y) + " lb"
            : !photos
              ? count
              : photos + (photos === 1 ? " photo" : " photos"),
      detail:
        last && points.length > 1
          ? chartWeight(first.y) +
            " → " +
            chartWeight(last.y) +
            " lb · recorded"
          : title,
      caption: last
        ? totals
        : year
          ? "Year in Review · " + year
          : "In pictures",
      point: last,
      picture: !last ? moments.at(-1)?.picture : undefined,
      duration: 3000 / speed,
    },
  ];
  return story;
}
