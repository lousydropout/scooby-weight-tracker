// @vitest-environment jsdom
import { render, screen, waitFor } from "./render";
import { it, expect, vi, beforeEach } from "vitest";
import { activity, noGoals } from "../src/activity";
import { Dashboard, ActivityPanel } from "../src/ActivityPanel";
import { type Entry } from "../src/care";
import { click, input, button } from "./ui";
import { image } from "./fixtures";
import * as api from "../src/api";
vi.mock("../src/api", () => ({ setGoals: vi.fn(), galleryPhoto: vi.fn() }));
const today = "2026-12-18";
const walk: Entry = {
  id: "one",
  title: "Walk",
  kind: "exercise",
  day: today,
  note: "",
  deleted: false,
  version: 1,
  repeatDays: 0,
  due: "",
  seconds: 1200,
  meters: 1609,
  distanceSource: "gps",
};
const play: Entry = {
  ...walk,
  id: "two",
  title: "Play",
  day: "2026-12-11",
  seconds: 60,
  meters: null,
  distanceSource: "none",
};
const props = {
  data: activity([walk, play], today),
  today,
  goals: noGoals,
  entries: [walk, play],
  images: [],
  rows: [],
  profile: "pet-1",
  title: "Clover",
  authFailed: vi.fn(() => false),
  health: vi.fn(),
  onGoals: vi.fn(),
  edit: vi.fn(),
  analytics: vi.fn(),
};
const save = vi.mocked(api.setGoals);
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(api.galleryPhoto).mockResolvedValue("YWJj");
});
it("opens analytics and reminders, loads four recent photos by assigned date and skips deleted ones", async () => {
  const due = {
    ...walk,
    title: "Visit",
    due: "2026-12-17",
    kind: "vet" as const,
  };
  const images = [1, 5, 2, 3, 4, 6].map((d) => ({
    ...image("p" + d, "2026-12-0" + d),
    deleted: d === 6,
  }));
  render(() => <Dashboard {...props} images={images} entries={[due]} />);
  expect(screen.getAllByRole("button", { name: /View photo/ })).toHaveLength(4);
  expect(vi.mocked(api.galleryPhoto).mock.calls.map((c) => c[1])).toEqual([
    "p2",
    "p3",
    "p4",
    "p5",
  ]);
  click(/Visit.*Overdue/);
  click("View exercise analytics");
  expect(props.health).toHaveBeenCalledOnce();
  expect(props.analytics).toHaveBeenCalledOnce();
  click(/View photo · Dec 5/);
  expect(await screen.findByRole("dialog")).toBeVisible();
});
it("retries with the same request ID and saves fractional mile targets", async () => {
  render(() => <Dashboard {...props} />);
  click("Set goals");
  expect(button("Save goals")).toBeDisabled();
  input("Distance (miles)", "1.15");
  input("Time (minutes)", "40");
  const goals = { minutes: 40, hundredths: 115, version: 1 };
  save.mockRejectedValueOnce(new Error("Offline")).mockResolvedValueOnce(goals);
  click("Save goals");
  expect(await screen.findByRole("alert")).toHaveTextContent("Offline");
  click("Save goals");
  await waitFor(() => expect(props.onGoals).toHaveBeenCalledWith(goals));
  expect(save.mock.calls[1]).toEqual(save.mock.calls[0]);
  expect(save).toHaveBeenCalledWith(
    "pet-1",
    { ...goals, version: 0 },
    expect.any(String),
  );
});
it("allows clearing either goal or both without losing the version", async () => {
  const goals = { minutes: 20, hundredths: 200, version: 7 };
  render(() => <Dashboard {...props} goals={goals} />);
  expect(screen.getByLabelText("miles goal 50%")).toBeVisible();
  expect(screen.getByLabelText("min goal 100%")).toBeVisible();
  click("Edit goals");
  click("Clear both fields");
  save.mockResolvedValueOnce({ ...noGoals, version: 8 });
  click("Save goals");
  await waitFor(() =>
    expect(props.onGoals).toHaveBeenCalledWith({ ...noGoals, version: 8 }),
  );
  expect(save).toHaveBeenCalledWith(
    "pet-1",
    { ...noGoals, version: 7 },
    expect.any(String),
  );
});
it("navigates week, calendar and record details with time-only distances", () => {
  render(() => <ActivityPanel {...props} />);
  expect(button("Next period")).toBeDisabled();
  click("Previous period");
  expect(button("Previous period")).toBeDisabled();
  expect(screen.getByText(/1 time only/)).toBeVisible();
  click(/Distance/);
  click(/Dec 11, 2026 · 1 session · No distance/);
  expect(button("Day")).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByText("Play")).toBeVisible();
  click("Next period");
  expect(screen.getByText(/No exercise recorded/)).toBeVisible();
  click("Back to today");
  click("Month");
  expect(screen.getByText("2 sessions · 2 active days")).toBeVisible();
  input("Exercise date", "2026-11-11");
  expect(screen.getByText("November 2026")).toBeVisible();
  click(/Longest session/);
  expect(screen.getByLabelText("Exercise date")).toHaveValue(today);
  click(/Farthest session/);
  click("Open journal");
  expect(props.health).toHaveBeenCalledOnce();
});
it("distinguishes non-recorded distances from a zero-distance session", () => {
  render(() => (
    <Dashboard {...props} data={activity([play], play.day)} today={play.day} />
  ));
  expect(screen.getByText("No distance recorded today")).toBeVisible();
  expect(screen.getByText(/1 min this week/)).toBeVisible();
});

it("shows the newest four left to right by assigned day, then by capture time", async () => {
  const images = [
    {
      ...image("later", "2026-12-03"),
      captured: "2026-12-03T20:00:00",
      caption: "Evening",
    },
    {
      ...image("last", "2026-12-18"),
      captured: "2024-01-01T10:00:00",
      caption: "Newest",
    },
    {
      ...image("early", "2026-12-03"),
      captured: "2026-12-03T08:00:00",
      caption: "Morning",
    },
    { ...image("older", "2026-11-30"), caption: "Oldest" },
    { ...image("middle", "2026-12-17"), caption: "Yesterday" },
  ];
  render(() => <Dashboard {...props} images={images} />);
  const tiles = screen.getAllByRole("button", { name: /View photo/ });
  await waitFor(() =>
    expect(tiles.map((el) => el.textContent)).toEqual([
      "Dec 3",
      "Dec 3",
      "Dec 17",
      "Dec 18",
    ]),
  );
  expect(tiles[0]).toHaveAccessibleName(/Morning/);
  expect(tiles[1]).toHaveAccessibleName(/Evening/);
  expect(tiles[3]).toHaveAccessibleName(/Newest/);
});
