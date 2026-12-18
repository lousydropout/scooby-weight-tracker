import { it, expect } from "vitest";
import {
  markers,
  photoMemories,
  milestones,
  type Milestone,
} from "../src/memoryData";
import { makeStory, reviewYears, yearTimeline } from "../src/story";
import { samples } from "../src/playback";
import { image, reading } from "./fixtures";

const pet = {
  name: "Poppy",
  archived: false,
  version: 3,
  breed: "",
  birthday: "2020-02-29",
  adopted: "2020-05-05",
};
const event: Milestone = {
  id: "e",
  day: "2024-05-05",
  kind: "other",
  title: "First swim",
  note: "Private family note",
  deleted: false,
  version: 1,
};
const options = {
  year: "2024",
  weights: false,
  captions: false,
  title: "Poppy",
  speed: 1,
};

it("chooses favorites by assigned date, ignoring deleted images and upload order", () => {
  const photos = [
    image("future", "2026-05-05"),
    image("recent", "2025-05-05"),
    image("early", "2024-05-01"),
    image("a", "2024-05-05"),
    { ...image("b", "2024-05-05"), favorite: true },
    { ...image("hidden", "2021-05-05"), deleted: true },
    image("c", "2022-05-05"),
  ];
  const m = photoMemories(photos, "2025-05-05");
  expect(m.thenNow.map((p) => p.id)).toEqual(["c", "future"]);
  expect(m.onThisDay.map((p) => p.id)).toEqual(["b", "c"]);
  expect(m.monthly.map((p) => p.id)).toEqual(["future", "recent", "b", "c"]);
  expect(m.days.get("2024-05-05")).toHaveLength(2);
});
it("only compares distinct days", () => {
  expect(
    photoMemories([image("one"), image("two")], "2025-01-01").thenNow,
  ).toEqual([]);
  expect(photoMemories([], "2026-01-01").monthly).toEqual([]);
});
it("uses Feb 28 between leap years and shows today's anniversary once", () => {
  const { events, upcoming } = milestones([], pet, "2025-02-28");
  expect(upcoming.map((e) => e.day)).toEqual(["2025-02-28", "2025-05-05"]);
  expect(events.filter((e) => e.day === "2025-02-28")).toHaveLength(1);
  expect(events.some((e) => e.day === "2024-02-29")).toBe(true);
  expect(events.filter((e) => e.kind === "birthday")).toHaveLength(6);
  expect(events.at(-1)?.title).toBe("Born");
});
it("uses a custom anniversary in place of the profile label without exposing its note", () => {
  const { events, upcoming } = milestones(
    [{ ...event, kind: "adoption" }],
    pet,
    event.day,
  );
  expect(events.filter((e) => e.day === event.day)).toHaveLength(1);
  expect(upcoming[0].title).toBe(event.title);
  expect(upcoming[1].day).toBe("2025-02-28");
  expect(JSON.stringify({ events, upcoming })).not.toContain(event.note);
});
it("allows independent events and omits deleted ones", () => {
  expect(
    milestones(
      [event, { ...event, id: "f", deleted: true }],
      undefined,
      event.day,
    ).events.map((e) => e.id),
  ).toEqual(["e"]);
  expect(
    milestones([], { ...pet, birthday: "", adopted: "" }, "2024-01-01"),
  ).toEqual({ events: [], upcoming: [] });
});
it("groups same-day markers, aligns to the line and never extrapolates", () => {
  const points = samples([
    reading("a", "10", "2024-05-01"),
    reading("b", "20", "2024-05-09"),
  ]);
  const pins = markers(
    [
      event,
      { ...event, title: "Vet visit" },
      { ...event, day: "2024-05-10" },
      { ...event, day: "2024-05-01" },
    ],
    points,
  );
  expect(pins).toHaveLength(2);
  expect(pins[0].x).toBeCloseTo((points[0].x + points[1].x) / 2);
  expect(pins[0].titles).toEqual(["First swim", "Vet visit"]);
  expect(pins[1].x).toBe(points[0].x);
  expect(points).toHaveLength(2);
});
it("includes years with only milestones and requires explicit inclusion", () => {
  const empty = yearTimeline([], [], "2024");
  expect(reviewYears([], [], [event])).toEqual(["2024"]);
  expect(makeStory(empty, options).cards).toEqual([]);
  const story = makeStory(empty, { ...options, events: [event] });
  expect(story.cards.map((c) => c.headline)).toEqual([
    "Year in Review",
    event.title,
    "1 milestone",
  ]);
  expect(JSON.stringify(story)).not.toContain(event.note);
  expect(
    makeStory(empty, { ...options, events: [event], year: undefined }).cards,
  ).toEqual([]);
});
it("interleaves event cards by year and day with the matching favorite", () => {
  const show = yearTimeline(
    [],
    [
      image("a", "2024-05-01"),
      image("b", event.day),
      { ...image("c", event.day), favorite: true },
    ],
    "2024",
  );
  const events = [
    { ...event, id: "old", day: "2023-05-05" },
    event,
    { ...event, id: "other", day: "2024-01-06" },
  ];
  const story = makeStory(show, { ...options, events });
  expect(story.cards.slice(1, -1).map((c) => c.day)).toEqual([
    "2024-01-06",
    "2024-05-05",
    "2024-05-05",
  ]);
  expect(story.cards[3].picture?.id).toBe("c");
  expect(story.cards[3].caption).toBe("");
  expect(
    makeStory(show, { ...options, events, captions: true }).cards[3].caption,
  ).toBe("Sunrise");
});
