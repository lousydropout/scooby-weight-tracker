import { expect, it } from "vitest";
import { reading, image } from "./fixtures";
import { samples, timeline } from "../src/playback";
import { yearTimeline, makeStory, reviewYears, highlights } from "../src/story";

const points = samples([
  reading("old", "99", "2023-12-31"),
  { ...reading("a", "30", "2024-01-01"), note: "private note" },
  reading("b", "32", "2024-01-11"),
  reading("c", "33.35", "2024-02-01"),
  reading("d", "34", "2024-02-29"),
  reading("e", "36", "2024-12-31"),
  reading("f", "37", "2025-01-01"),
  { ...reading("deleted", "888", "2026-01-01"), deleted: true },
]);
const images = [
  image("early", "2024-01-02"),
  { ...image("star", "2024-01-06"), favorite: true },
  image("next", "2024-03-09"),
  image("old", "2019-07-20"),
  { ...image("hidden", "2027-01-01"), deleted: true },
];
const review = yearTimeline(points, images, "2024");
const options = {
  title: "Scout",
  birthday: "2023-01-05",
  weights: true,
  captions: false,
  speed: 1,
  year: "2024",
};

it("offers only years with real activity, excluding deleted photos and readings", () => {
  expect(reviewYears(points, images)).toEqual(["2025", "2024", "2023", "2019"]);
  expect(review.readings.map((p) => p.row.id)).toEqual([
    "a",
    "b",
    "c",
    "d",
    "e",
  ]);
  expect(review.frames).toHaveLength(8);
});
it("keeps both chart endpoints and includes same-day photos even if they are outside the readings", () => {
  const data = timeline(
    points,
    "2024-01-06",
    images,
    "chronological",
    0,
    "2024-01-11",
  );
  expect(data.frames.map((f) => f.id)).toEqual(["pstar", "rb"]);
  const story = makeStory(data, {
    ...options,
    year: undefined,
    captions: true,
  });
  expect(story.cards[1].point).toBeUndefined();
  expect(story.cards[1].caption).toBe("Sunrise");
  expect(story.cards[2].caption).toContain("Photo · Jan 6, 2024");
  expect(story.cards.at(-1)?.headline).toBe("32.0 lb");
});
it("chooses starred photos and the last weigh-in of otherwise photo-free months", () => {
  expect(highlights(review, true).map((i) => review.frames[i].id)).toEqual([
    "pstar",
    "rd",
    "pnext",
    "re",
  ]);
  const story = makeStory(review, options);
  expect(story.cards).toHaveLength(6);
  expect(story.cards[0].picture?.id).toBe("star");
  expect(story.cards[1].headline).toBe("≈31.0 lb");
  expect(story.cards[1].detail).toContain(
    "Estimated  ·  Age 1 yr  ·  ≈+1.0 lb since start",
  );
  expect(story.cards[2].picture).toBeUndefined();
  expect(story.cards.at(-1)?.headline).toBe("+6.0 lb");
  expect(story.cards.at(-1)?.detail).toContain("30.0 → 36.0 lb");
  expect(story.cards.map((c) => c.caption).join()).not.toContain("Sunrise");
});
it("shows no weight-only cards, chart, estimates or counts when weights are off", () => {
  const story = makeStory(review, {
    ...options,
    weights: false,
    captions: true,
  });
  expect(story.points).toEqual([]);
  expect(story.cards).toHaveLength(4);
  expect(story.cards.every((c) => !c.point)).toBe(true);
  expect(story.cards[1].caption).toBe("Sunrise");
  expect(story.cards.at(-1)?.headline).toBe("3 photos");
  expect(JSON.stringify(story)).not.toMatch(
    /Estimated|weigh-in|private note| lb/,
  );
});
it("supports the full ordered sequence, no photos, no weights and variable speeds", () => {
  const slides = makeStory(review, { ...options, year: undefined, speed: 2 });
  expect(slides.cards).toHaveLength(10);
  expect(slides.cards[1].caption).toBe("");
  expect(slides.cards[2].duration).toBe(1250);
  expect(slides.cards[0].duration).toBe(1100);
  expect(
    makeStory(yearTimeline(points, [], "2023"), { ...options, weights: false })
      .cards,
  ).toEqual([]);
  expect(
    makeStory(yearTimeline([], images, "2019"), options).cards.at(-1)?.headline,
  ).toBe("1 photo");
  expect(makeStory(yearTimeline([], [], "2024"), options).cards).toEqual([]);
});
it("counts older weigh-in attachments, skips extrapolation and honors same-day priority", () => {
  const track = yearTimeline(
    samples([{ ...reading("r", "10", "2024-02-10"), hasPhoto: true }]),
    [image("jan", "2024-01-11"), image("mar", "2024-03-05")],
    "2024",
  );
  const story = makeStory(track, options);
  expect(story.cards[2].picture?.legacy).toBe(true);
  expect(story.cards[2].headline).toBe("10.0 lb");
  expect(story.cards[1].point).toBeUndefined();
  expect(story.cards[3].point).toBeUndefined();
});
