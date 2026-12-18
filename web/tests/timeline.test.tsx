// @vitest-environment jsdom
import { render, screen, waitFor } from "./render";
import { expect, it, vi } from "vitest";
import Timeline from "../src/Timeline";
import {
  dayLabel,
  familyEvents,
  latestWalk,
  exerciseInfo,
} from "../src/timeline";
import type { Entry } from "../src/care";
import { image, reading } from "./fixtures";
import { click, input } from "./ui";
vi.mock("../src/api", () => ({ galleryPhoto: vi.fn(async () => "YWJj") }));
const today = "2026-03-09";
const walk: Entry = {
  kind: "exercise",
  day: today,
  title: "Walk",
  note: "Park",
  id: "a",
  startTime: "08:30",
  withPerson: "jackie",
  loggedBy: "vincent",
  seconds: 300,
  meters: 805,
  distanceSource: "manual",
  due: "",
  repeatDays: 0,
  version: 1,
  deleted: false,
};
const evening = { ...walk, id: "b", startTime: "17:15", withPerson: "fiona" };
const old = {
  ...walk,
  id: "old",
  day: "2026-03-08",
  startTime: undefined,
  withPerson: undefined,
  loggedBy: undefined,
};
const photo = { ...image("a", today), loggedBy: "jackie" };
const milestone = {
  id: "a",
  version: 1,
  kind: "other" as const,
  day: today,
  title: "First trail",
  note: "",
  deleted: false,
};
const props = {
  entries: [walk, evening, old],
  rows: [],
  images: [photo],
  saved: [milestone],
  today,
  profile: "scooby",
  back: vi.fn(),
  edit: vi.fn(),
  refresh: vi.fn(async () => {}),
};
it("sorts events by calendar day and clock time, keeps same IDs in separate sources", () => {
  const events = familyEvents(props);
  expect(events.map((e) => e.key)).toEqual([
    "careb",
    "photoa",
    "carea",
    "milestonea",
    "careold",
  ]);
  expect(events[2]).toMatchObject({
    title: "Walk with Jackie",
    by: "vincent",
    detail: "00:05:00 · 0.50 mi · Manual",
  });
  expect(events[4].by).toBeUndefined();
  expect(events[4].time).toBeUndefined();
  expect(centralDay()).toBe(today);
  function centralDay() {
    return familyEvents({
      ...props,
      rows: [{ ...reading(), at: new Date(2026, 2, 9, 0, 1).toISOString() }],
    }).find((e) => e.kind === "Weight")?.day;
  }
});
it("omits medication, future, and deleted data, keeps the assigned photo date and removes a mismatched capture time", () => {
  const events = familyEvents({
    ...props,
    entries: [
      { ...walk, deleted: true },
      { ...walk, kind: "medication" },
      { ...walk, day: "2027-01-01" },
      { ...old, kind: "vet" },
    ],
    rows: [{ ...reading(), deleted: true }],
    saved: [{ ...milestone, deleted: true }],
    images: [
      { ...photo, deleted: true },
      { ...photo, day: "2026-03-07" },
    ],
  });
  expect(events.map((e) => e.kind)).toEqual(["Care", "Photo"]);
  expect(events[1].time).toBeUndefined();
  expect(events[1].day).toBe("2026-03-07");
});
it("keeps last walk distinct from play and avoids guessing the order of untimed walks", () => {
  expect(latestWalk([], today)).toBe("");
  expect(latestWalk([old, { ...walk, title: "Play" }], today)).toBe(
    "Yesterday",
  );
  expect(latestWalk([evening, walk], today)).toBe(
    "Today · 5:15 PM · With Fiona",
  );
  expect(latestWalk([evening, { ...old, day: today }], today)).toBe(
    "Today · 2 walks",
  );
  expect(dayLabel("2026-03-01", today)).toBe("Mar 1, 2026");
  expect(exerciseInfo(old)).toBe("");
});
it("filters the shared feed and opens a gallery photo", async () => {
  render(() => <Timeline {...props} />);
  expect(screen.getAllByRole("article")).toHaveLength(5);
  input("Filter timeline", "Weight");
  expect(screen.getByText(/No entries match/)).toBeVisible();
  input("Filter timeline", "Photo");
  expect(screen.getByText("Uploaded by Jackie")).toBeVisible();
  click("Open photo · Sunrise");
  expect(await screen.findByRole("dialog")).toBeVisible();
});
it("loads older entries on request and handles refresh and return", async () => {
  const entries = Array.from({ length: 26 }, (_, i) => ({
    ...walk,
    id: String(i),
  }));
  render(() => (
    <Timeline {...props} entries={entries} images={[]} saved={[]} />
  ));
  expect(screen.getAllByRole("article")).toHaveLength(24);
  click("Older activities");
  expect(screen.getAllByRole("article")).toHaveLength(26);
  click("Refresh timeline");
  await waitFor(() => expect(props.refresh).toHaveBeenCalledOnce());
  click("Back to dashboard");
  expect(props.back).toHaveBeenCalledOnce();
});
