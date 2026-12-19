// @vitest-environment jsdom
import { vi, it, expect, afterEach } from "vitest";
import { render, act, screen, waitFor } from "./render";
import { click, button } from "./ui";
import { meter, type Entry } from "../src/care";
import { splitRows } from "../src/exerciseInsights";
import { Exercise } from "../src/Exercise";
import { SavedTrail, project } from "../src/WalkTrail";
import { WalkFamily, WalkComparison, presence } from "../src/WalkFamily";
import * as api from "../src/api";
vi.mock("../src/api", () => ({
  exerciseRoute: vi.fn(),
  shareWalk: vi.fn(),
  liveWalkers: vi.fn(),
}));
afterEach(() => {
  Reflect.deleteProperty(navigator, "geolocation");
  vi.resetAllMocks();
});
const t = new Date(2026, 2, 11, 9, 4, 30).getTime();
const point = (seconds: number, latitude: number) =>
  ({
    coords: { latitude, longitude: -122, accuracy: 3 },
    timestamp: t + seconds * 1000,
  }) as GeolocationPosition;
const e: Entry = {
  day: "2026-03-11",
  kind: "exercise",
  seconds: 600,
  meters: 500,
  distanceSource: "gps",
  withPerson: "jackie",
  version: 1,
  startTime: "12:00",
  title: "Walk",
  id: "a",
  note: "",
  due: "",
  repeatDays: 0,
  deleted: false,
};
it("records only running seconds while preserving exact wall clock splits across pauses", () => {
  const m = meter(t);
  m.pause(t + 20000);
  m.pause(t + 23000);
  expect(m.summary(t + 240000).seconds).toBe(20);
  m.resume(t + 340000);
  m.resume(t + 360000);
  const elapsed = 380,
    summary = m.summary(t + elapsed * 1000);
  expect(summary.seconds).toBe(60);
  const splits = m.splits(60, elapsed);
  expect(splits.active).toEqual([20, 0, 40]);
  expect(
    splitRows("09:04", 60, splits).map((r) => [r.from, r.to, r.seconds]),
  ).toEqual([
    ["09:04:30", "09:05:00", 20],
    ["09:05:00", "09:10:00", 0],
    ["09:10:00", "09:10:50", 40],
  ]);
});
it("keeps a stopped timer frozen throughout offline recovery until resume", () => {
  const m = meter(t);
  m.pause(t + 10000);
  const prior = m.splits(10, 120);
  const recovered = meter(t, prior, { pausedAt: 120 });
  recovered.resume(t + 350000);
  expect(recovered.summary(t + 380000).seconds).toBe(40);
  expect(recovered.splits(40, 380).active).toEqual([10, 0, 30]);
});
it.each([true, false])(
  "breaks paths across a pause without estimating missing distance, trail %s",
  (route) => {
    const m = meter(t, undefined, { route });
    for (const [s, v] of [
      [0, 47],
      [10, 47.0001],
      [15, 47.0001],
      [20, 47.0001],
      [25, 47.0001],
      [30, 47.0002],
    ])
      m.add(point(s, v), t + s * 1000);
    expect(m.summary(t + 30000).movingSeconds).toBe(15);
    expect(m.summary(t + 30000).speed).toBeGreaterThan(0);
    m.pause(t + 34000);
    expect(m.add(point(40, 14), t + 40000)).toBe(false);
    m.resume(t + 60000);
    for (const [s, v] of [
      [62, 45],
      [72, 45.0001],
    ])
      m.add(point(s, v), t + s * 1000);
    expect(m.summary(t + 89000)).toMatchObject({
      seconds: 63,
      meters: 33,
      speed: 0,
      movingSeconds: 25,
      distanceSource: "gps",
    });
    if (route) {
      expect(m.route()?.map((path) => path.length)).toEqual([3, 2]);
      expect(project(m.route()!).lines).toHaveLength(2);
    } else expect(m.route()).toBeUndefined();
  },
);
it("keeps long trails bounded and keeps the endpoints", () => {
  const m = meter(t, undefined, { route: true });
  for (let i = 0; i < 2600; i++)
    m.add(point(i * 3, 47 + i / 10000), t + i * 3000);
  expect(m.route()![0].length).toBeLessThanOrEqual(1000);
  expect(m.route()![0][0]).toEqual([4700000, -12200000]);
  expect(m.route()![0].at(-1)).toEqual([4725990, -12200000]);
});
it("pauses the actor, resumes and emits a foreground split notification", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(t);
  const finish = vi.fn();
  render(() => <Exercise title="Mango" finish={finish} close={() => {}} />);
  click(/GPS distance/);
  click(/Split alerts/);
  click("Start exercise");
  act(() => vi.advanceTimersByTime(30000));
  expect(screen.getByText(/Split · 09:04/)).toBeVisible();
  click("Pause exercise");
  act(() => vi.advanceTimersByTime(80000));
  expect(screen.getByRole("timer")).toHaveTextContent("00:00:30");
  click("Resume exercise");
  act(() => vi.advanceTimersByTime(10000));
  click("Stop exercise");
  expect(finish).toHaveBeenCalledWith(
    expect.objectContaining({
      seconds: 40,
      splits: {
        active: [30, 10],
        elapsed: 120,
        meters: [null, null],
        second: 30,
      },
    }),
  );
});
it("loads a saved trail by profile and version only on demand and clears it on hide", async () => {
  vi.mocked(api.exerciseRoute)
    .mockRejectedValueOnce(Error())
    .mockResolvedValueOnce([
      [
        [47, 55],
        [49, 50],
      ],
    ]);
  render(() => <SavedTrail profile="scooby" entry={e} />);
  expect(api.exerciseRoute).not.toHaveBeenCalled();
  click("View route");
  await screen.findByText(/Can’t open this route/);
  click("View route");
  await screen.findByLabelText(/GPS route/);
  expect(api.exerciseRoute).toHaveBeenLastCalledWith("scooby", "a", 1);
  click("Hide route");
  expect(screen.queryByLabelText(/GPS route/)).toBeNull();
});
it("compares time against previous walks and distance only against complete measurements", () => {
  render(() => (
    <WalkComparison
      entries={[
        e,
        { ...e, distanceSource: "partial", seconds: 1200 },
        { ...e, title: "Play" },
      ]}
      seconds={960}
      meters={2109}
    />
  ));
  expect(screen.getByText(/last 2 walks/)).toBeVisible();
  expect(screen.getByText(/00:01:00 longer/)).toBeVisible();
  expect(screen.getByText(/1.00 mi farther/)).toBeVisible();
});
it("reports each participant and excludes runs from the goal", async () => {
  vi.mocked(api.liveWalkers).mockResolvedValue([
    { started: 1700000000, remaining: 90, person: "fiona", paused: false },
  ]);
  render(() => (
    <WalkFamily
      entries={[e, { ...e, title: "Run", withPerson: "vincent" }]}
      goal={3}
      profile="scooby"
      refresh={() => {}}
    />
  ));
  await screen.findByText(/Fiona · Walking now/);
  expect(screen.getByText(/Jackie · Walk/)).toBeVisible();
  expect(screen.getByText(/Vincent · Run/)).toBeVisible();
  expect(screen.getByRole("progressbar")).toHaveAttribute("value", "1");
});
it("serializes presence and closes exactly once even after a slow start", async () => {
  let release!: (s: boolean) => void;
  vi.mocked(api.shareWalk)
    .mockImplementationOnce(() => new Promise((r) => (release = r)))
    .mockResolvedValue(true);
  const publish = presence("scooby", "one", vi.fn());
  publish("start");
  publish("paused");
  publish("stop");
  publish("cancel");
  await Promise.resolve();
  expect(api.shareWalk).toHaveBeenCalledOnce();
  release(true);
  await waitFor(() => expect(api.shareWalk).toHaveBeenCalledTimes(3));
  expect(vi.mocked(api.shareWalk).mock.calls.map((args) => args[2])).toEqual([
    "start",
    "paused",
    "stop",
  ]);
});

it("handles shorter walks, equal metrics and unavailable distance comparisons", () => {
  const { rerender } = render(WalkComparison, {
    entries: [e],
    seconds: 600,
    meters: 500,
  });
  expect(screen.getByText(/the last walk/)).toBeVisible();
  expect(screen.getByText("Same time")).toBeVisible();
  expect(screen.getByText(/Same distance/)).toBeVisible();
  rerender({ entries: [e], seconds: 300, meters: 100 });
  expect(screen.getByText(/shorter/)).toBeVisible();
  expect(screen.getByText(/mi less/)).toBeVisible();
  rerender({ entries: [{ ...e, meters: null }], seconds: 300, meters: 100 });
  expect(screen.queryByText(/measured/)).toBeNull();
  rerender({ entries: [{ ...e, deleted: true }], seconds: 140, meters: null });
  expect(screen.queryByText(/Compared/)).toBeNull();
});
it("expires paused status and refreshes saved walks after a finish", async () => {
  vi.useFakeTimers();
  const status = {
    started: t / 1000,
    remaining: 80,
    person: "fiona",
    paused: true,
  };
  vi.mocked(api.liveWalkers)
    .mockResolvedValueOnce([status])
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([{ ...status, remaining: 1 }])
    .mockRejectedValue(Error());
  const refresh = vi.fn();
  render(() => (
    <WalkFamily
      profile="scooby"
      entries={[
        {
          ...e,
          withPerson: undefined,
          loggedBy: "jackie",
          startTime: undefined,
        },
        { ...e, withPerson: undefined },
      ]}
      refresh={refresh}
    />
  ));
  const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
  await tick(1);
  expect(screen.getByText(/Fiona · Walk paused/)).toBeVisible();
  expect(screen.getByText(/Logged by Jackie/)).toBeVisible();
  expect(screen.getByText(/Unknown/)).toBeVisible();
  await tick(30000);
  expect(screen.queryByText(/Walk paused/)).toBeNull();
  expect(refresh).not.toHaveBeenCalled();
  await tick(12000);
  expect(refresh).toHaveBeenCalledOnce();
  await tick(18000);
  expect(screen.getByText(/Walk paused/)).toBeVisible();
  await tick(1000);
  expect(screen.queryByText(/Walk paused/)).toBeNull();
  await tick(30000);
  expect(refresh).toHaveBeenCalledOnce();
});
it("retries a lost start before publishing paused and never sends coordinates", async () => {
  const display = vi.fn();
  vi.mocked(api.shareWalk)
    .mockRejectedValueOnce(Error())
    .mockResolvedValue(true);
  const publish = presence("scooby", "one", display);
  publish("start");
  await waitFor(() => expect(display).toHaveBeenCalledWith(false));
  publish("paused");
  await waitFor(() => expect(display).toHaveBeenCalledWith(true));
  expect(vi.mocked(api.shareWalk).mock.calls).toEqual([
    ["scooby", "one", "start"],
    ["scooby", "one", "start"],
    ["scooby", "one", "paused"],
  ]);
});
it("clears route consent after toggling GPS and chimes only on a full clock boundary", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(t);
  const start = vi.fn();
  vi.stubGlobal(
    "AudioContext",
    class {
      state = "running";
      currentTime = 3;
      resume = async () => {};
      close = async () => {};
      createOscillator = () => ({
        start,
        stop: vi.fn(),
        frequency: { value: 0 },
        connect: (v: unknown) => v,
      });
      createGain = () => ({ gain: { value: 0 }, connect: vi.fn() });
    },
  );
  const finish = vi.fn();
  vi.mocked(api.shareWalk).mockResolvedValue(true);
  render(() => (
    <Exercise
      title="Scooby"
      profile="scooby"
      finish={finish}
      close={() => {}}
    />
  ));
  click(/Save GPS route/);
  expect(screen.getByText(/All three/)).toBeVisible();
  click(/GPS distance/);
  click(/GPS distance/);
  expect(button(/Save GPS route/)).toHaveAttribute("aria-pressed", "false");
  click(/GPS distance/);
  click(/Split alerts/);
  click("Start exercise");
  await act(() => vi.advanceTimersByTimeAsync(29000));
  expect(start).not.toHaveBeenCalled();
  await act(() => vi.advanceTimersByTimeAsync(1000));
  expect(start).toHaveBeenCalledOnce();
  click("Pause exercise");
  await act(() => vi.advanceTimersByTimeAsync(300000));
  expect(start).toHaveBeenCalledOnce();
  click("Stop exercise");
  expect(finish.mock.calls[0][0].route).toBeUndefined();
  vi.unstubAllGlobals();
});
