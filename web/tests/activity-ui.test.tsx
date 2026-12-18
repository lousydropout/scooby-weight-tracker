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

const morning: Entry = {
  ...walk,
  startTime: "09:03",
  seconds: 840,
  meters: 700,
  distanceSource: "partial",
  splits: { second: 27, meters: [100, 400, null, 200] },
};
const evening: Entry = {
  ...walk,
  id: "evening",
  startTime: "20:00",
  seconds: 600,
  meters: 200,
  splits: { second: 0, meters: [0, 200] },
};
const withSessions = (...list: Entry[]) =>
  render(() => <ActivityPanel {...props} data={activity(list, today)} />);
it("charts each walk in time order with partial intervals and one shared distance scale", () => {
  const { container } = withSessions(evening, morning);
  expect(screen.queryByLabelText(/Duration per/)).toBeNull();
  click("Day");
  const heights = () =>
    Array.from(
      container.querySelectorAll<HTMLElement>(".split-track i"),
      (bar) => bar.style.height,
    );
  expect(screen.getAllByLabelText(/Duration per/)).toHaveLength(2);
  expect(heights()).toEqual(["31%", "100%", "100%", "49%", "100%", "100%"]);
  expect(
    screen.getByLabelText("09:03:27–09:05:00 · 01:33 elapsed"),
  ).toBeVisible();
  expect(screen.getByLabelText("Session totals")).toHaveTextContent(
    /09:03.*20:00/,
  );
  click(/^Distance/);
  expect(heights()).toEqual(["25%", "100%", "0%", "50%", "0%", "50%"]);
  expect(screen.getByLabelText(/09:10:00.*No measured distance/)).toBeVisible();
  expect(screen.getByLabelText(/20:00:00.*0.00 mi/)).toBeVisible();
  expect(container.querySelectorAll(".split-gap")).toHaveLength(1);
  expect(screen.getByText(/Striped intervals/)).toBeVisible();
  click(/^Duration/);
  expect(heights()[0]).toBe("31%");
  click(/^Walk · 20:00/);
  expect(document.activeElement).toBe(
    container.querySelectorAll(".session")[1],
  );
  click("Month");
  expect(container.querySelector(".split-plot")).toBeNull();
});
it("does not invent distance for timer-only walks or intervals for manual totals", () => {
  const { container } = withSessions(
    {
      ...morning,
      meters: null,
      distanceSource: "none",
      splits: { second: 27, meters: [null, null, null, null] },
    },
    { ...evening, splits: undefined, distanceSource: "manual" },
  );
  click("Day");
  expect(screen.getByText(/Session total only/)).toBeVisible();
  expect(container.querySelectorAll(".split-column")).toHaveLength(4);
  click(/^Distance/);
  expect(
    screen.getByText("No distance recorded for this session."),
  ).toBeVisible();
  expect(container.querySelector(".split-plot")).toBeNull();
  expect(screen.getByLabelText("Session totals")).toHaveTextContent(
    /—.*0.12 mi/,
  );
});
it("lets the weekly session table switch metrics without changing the weekly chart", async () => {
  const { container } = withSessions(morning);
  click(/^Distance/);
  screen.getByText("5-minute splits · 4").click();
  await screen.findByLabelText(/Duration per/);
  click("Distance (mi)");
  expect(
    container.querySelector<HTMLElement>(".split-track i")?.style.height,
  ).toBe("25%");
  expect(screen.getByText(/GPS was interrupted/)).toBeVisible();
  expect(screen.getByText("09:03:27–09:05:00")).toBeVisible();
  click("Duration (min:sec)");
  expect(button(/^Distance.*0.43 mi/)).toHaveAttribute("aria-pressed", "true");
});
it("shows one session total for a legacy session", () => {
  withSessions(walk);
  click("Day");
  expect(screen.getByLabelText("Session totals")).toHaveTextContent("00:20:00");
  expect(screen.getByText(/No 5-minute splits/)).toBeVisible();
});
it("changes session views and highlights the fastest complete split", () => {
  const { container } = withSessions(evening, morning, { ...play, day: today });
  click("Day");
  expect(screen.getByText("Time unknown")).toBeVisible();
  click("Totals");
  expect(screen.queryByText("Time unknown")).toBeNull();
  click("Timeline");
  const sessions = container.querySelectorAll<HTMLElement>(".session");
  click("Speed", sessions[0]);
  expect(screen.getByLabelText("09:03:27–09:05:00 · 2.4 mph")).toBeVisible();
  expect(screen.getByText(/GPS gaps/)).toBeVisible();
  click("Pace", sessions[1]);
  expect(screen.getByLabelText(/No pace at zero distance/)).toBeVisible();
  expect(screen.getByLabelText(/20:05:00.*40:14 min\/mi/)).toBeVisible();
  click("Miles", sessions[0]);
  expect(screen.getByLabelText(/Distance per/)).toBeVisible();
  click("Week");
  click(/Fastest 5-minute split/);
  expect(button("Day")).toHaveAttribute("aria-pressed", "true");
  click(/Most time in a day/);
  click(/Most sessions in a day/);
  expect(screen.getByLabelText("Exercise date")).toHaveValue(today);
});
it("updates comparison and averages as the user navigates historical dates", () => {
  withSessions(morning, play);
  expect(screen.getByLabelText("Weekly comparison")).toHaveTextContent(
    "Dec 14–18",
  );
  expect(screen.getByText(/Same number of active days/)).toBeVisible();
  click("30 days");
  expect(screen.getByLabelText("Daily averages")).toHaveTextContent("2/30");
  expect(screen.getByLabelText(/Active dates/).children).toHaveLength(30);
  click("Previous period");
  expect(screen.getByLabelText("Weekly comparison")).toHaveTextContent(
    "Dec 7–13",
  );
  input("Exercise date", "2026-10-15");
  expect(screen.getByText(/No sessions in these 30 days/)).toBeVisible();
});
