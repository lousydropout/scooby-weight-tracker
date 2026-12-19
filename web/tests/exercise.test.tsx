// @vitest-environment jsdom
import { vi, it, expect, afterEach } from "vitest";
import { render, act, screen, waitFor } from "./render";
import { click } from "./ui";
import { Exercise } from "../src/Exercise";
import Push from "../src/Push";
import { device } from "../src/api";
vi.mock("../src/api", () => ({ device: vi.fn() }));
afterEach(() => {
  for (const prop of ["geolocation", "wakeLock", "serviceWorker"])
    Reflect.deleteProperty(navigator, prop);
  Reflect.deleteProperty(document, "hidden");
  vi.unstubAllGlobals();
});
function mock(name: string, value: unknown) {
  Object.defineProperty(navigator, name, { value, configurable: true });
}
function open() {
  const finish = vi.fn(),
    close = vi.fn();
  const { unmount } = render(() => (
    <Exercise title="Peach" finish={finish} close={close} />
  ));
  return { finish, close, unmount };
}
it("only requests GPS after start and releases it on hide, stop and unmount", async () => {
  vi.useFakeTimers();
  const watches: PositionCallback[] = [];
  const geo = {
    watchPosition: vi.fn((fn: PositionCallback) => watches.push(fn)),
    clearWatch: vi.fn(),
  };
  const release = vi.fn(async () => {});
  mock("geolocation", geo);
  mock("wakeLock", {
    request: vi.fn(async () => ({ release, addEventListener: vi.fn() })),
  });
  const { finish, unmount } = open();
  expect(geo.watchPosition).not.toHaveBeenCalled();
  await act(async () => click("Start exercise"));
  function send(latitude: number) {
    act(() =>
      watches.at(-1)!({
        timestamp: Date.now(),
        coords: { latitude, longitude: 1, accuracy: 5 },
      } as GeolocationPosition),
    );
  }
  send(0);
  act(() => vi.advanceTimersByTime(10000));
  send(0.0001);
  async function hidden(value: boolean) {
    Object.defineProperty(document, "hidden", { configurable: true, value });
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
  }
  await hidden(true);
  expect(release).toHaveBeenCalledOnce();
  expect(geo.clearWatch).toHaveBeenCalledWith(1);
  act(() => vi.advanceTimersByTime(60000));
  await hidden(false);
  send(33);
  expect(screen.getByRole("timer")).toHaveTextContent("00:01:10");
  click("Stop exercise");
  expect(finish).toHaveBeenCalledWith(
    expect.objectContaining({
      meters: 11,
      distanceSource: "partial",
      seconds: 70,
    }),
  );
  unmount();
  expect(geo.clearWatch).toHaveBeenCalledWith(2);
  expect(release).toHaveBeenCalledTimes(2);
});
it("allows time-only exercise without permission", () => {
  const watchPosition = vi.fn();
  mock("geolocation", { watchPosition });
  const { finish } = open();
  click("Play");
  click(/GPS distance/);
  click("Start exercise");
  click("Stop exercise");
  expect(watchPosition).not.toHaveBeenCalled();
  expect(finish).toHaveBeenCalledWith(
    expect.objectContaining({
      title: "Play",
      distanceSource: "none",
      meters: null,
    }),
  );
});
it("keeps the timer available after location denial", () => {
  mock("geolocation", {
    watchPosition: (_: unknown, fail: (e: object) => void) => fail({ code: 1 }),
    clearWatch: vi.fn(),
  });
  open();
  click("Start exercise");
  expect(screen.getByRole("status")).toHaveTextContent("Location denied");
  click("Close");
  expect(screen.getByText("Discard changes?")).toBeVisible();
  click("Keep editing");
});
it("enables notifications only from an explicit tap and unsubscribes on disable", async () => {
  const sub = { unsubscribe: vi.fn(async () => true) };
  let registered = false;
  const subscribe = vi.fn(async () => {
    registered = true;
    return sub;
  });
  mock("serviceWorker", {
    getRegistration: async () => ({
      active: true,
      pushManager: {
        getSubscription: async () => (registered ? sub : null),
        subscribe,
      },
    }),
  });
  vi.stubGlobal("PushManager", {});
  vi.stubGlobal("Notification", {
    permission: "default",
    requestPermission: vi.fn(async () => "granted"),
  });
  vi.mocked(device).mockResolvedValueOnce(true).mockResolvedValueOnce(false);
  render(() => <Push />);
  expect(subscribe).not.toHaveBeenCalled();
  await act(async () => click(/Daily notifications/));
  await waitFor(() => expect(device).toHaveBeenCalledWith("enablePush", sub));
  await act(async () => click(/Daily notifications/));
  await waitFor(() => expect(device).toHaveBeenCalledWith("disablePush", sub));
  await waitFor(() => expect(sub.unsubscribe).toHaveBeenCalled());
});
it("explains denied push without recording an opt-in", async () => {
  mock("serviceWorker", {});
  vi.stubGlobal("PushManager", {});
  vi.stubGlobal("Notification", {
    permission: "default",
    requestPermission: async () => "denied",
  });
  render(() => <Push />);
  await act(async () => click(/Daily notifications/));
  expect(screen.getByRole("alert")).toHaveTextContent("device settings");
  expect(device).not.toHaveBeenCalled();
});

function fakeGps() {
  vi.useFakeTimers();
  const watches: { ok: PositionCallback; fail: PositionErrorCallback }[] = [];
  const clearWatch = vi.fn();
  mock("geolocation", {
    watchPosition(ok: PositionCallback, fail: PositionErrorCallback) {
      return watches.push({ ok, fail }) - 1;
    },
    clearWatch,
  });
  const tick = (ms: number) => act(() => vi.advanceTimersByTime(ms));
  const fix = (i: number, lat: number, accuracy = 5) =>
    act(() =>
      watches[i].ok({
        timestamp: Date.now(),
        coords: { latitude: lat, longitude: 0, accuracy },
      } as GeolocationPosition),
    );
  const fail = (i: number, code: number) =>
    act(() => watches[i].fail({ code } as GeolocationPositionError));
  const test = open();
  click("Start exercise");
  return { watches, clearWatch, tick, fix, fail, ...test };
}
it("survives transient errors without discarding valid walking segments or restarting the watch", () => {
  const { fix, fail, tick, finish, watches } = fakeGps();
  for (let i = 0; i <= 12; i++) {
    tick(1000);
    fail(0, 2);
    fix(0, 47 + i * 0.000012);
  }
  expect(watches).toHaveLength(1);
  expect(screen.getByText("0.01 mi")).toBeVisible();
  click("Stop exercise");
  expect(finish.mock.calls[0][0]).toMatchObject({
    meters: 16,
    distanceSource: "gps",
    gpsReport: { fixes: 13, interruptions: 13, retries: 0 },
  });
});
it("restarts a stalled provider and ignores old callbacks without crossing a gap", () => {
  const { fix, fail, tick, finish, clearWatch, watches } = fakeGps();
  fix(0, 0);
  tick(10000);
  fix(0, 0.0001);
  fail(0, 3);
  tick(5000);
  expect(clearWatch).toHaveBeenCalledWith(0);
  expect(watches).toHaveLength(2);
  fix(0, 47);
  fail(0, 1);
  expect(screen.getByRole("status")).toHaveTextContent("Reconnecting");
  fix(1, 5);
  tick(10000);
  fix(1, 5.0001);
  click("Stop exercise");
  tick(60000);
  expect(watches).toHaveLength(2);
  expect(finish.mock.calls[0][0]).toMatchObject({
    meters: 22,
    seconds: 25,
    distanceSource: "partial",
    gpsReport: { fixes: 4, interruptions: 1, retries: 1, denied: false },
  });
});
it("warns after one active minute without distance and removes the warning after movement", () => {
  const { tick, fix, watches, finish } = fakeGps();
  tick(29000);
  fix(0, 47, 100);
  tick(1000);
  expect(watches).toHaveLength(2);
  tick(29000);
  expect(screen.queryByRole("alert")).toBeNull();
  tick(1000);
  expect(screen.getByRole("alert")).toHaveTextContent("No distance measured");
  click("Retry GPS");
  expect(watches).toHaveLength(4);
  fix(3, 0);
  tick(5000);
  fix(3, 0.00005);
  expect(screen.getByText("6 m")).toBeVisible();
  expect(screen.queryByRole("alert")).toBeNull();
  click("Stop exercise");
  expect(finish.mock.calls[0][0].gpsReport).toMatchObject({
    rejected: 1,
    retries: 3,
  });
});
it("does not retry denied access until a tap and suspends recovery while paused", () => {
  const { tick, fix, fail, watches, finish } = fakeGps();
  fail(0, 1);
  tick(61000);
  expect(watches).toHaveLength(1);
  click("Retry GPS");
  fix(1, 10);
  fail(1, 2);
  click("Pause exercise");
  tick(61000);
  expect(watches).toHaveLength(2);
  click("Resume exercise");
  fix(2, 20);
  tick(10000);
  fix(2, 20.0001);
  click("Stop exercise");
  expect(finish.mock.calls[0][0]).toMatchObject({
    seconds: 71,
    meters: 11,
    gpsReport: { denied: true, retries: 1 },
  });
});

it("prevents cached GPS points from spanning a pause, even on a new watch", () => {
  const { tick, fix, watches, finish } = fakeGps();
  fix(0, 47);
  tick(1000);
  click("Pause exercise");
  tick(10000);
  click("Resume exercise");
  act(() =>
    watches[1].ok({
      timestamp: Date.now() - 5000,
      coords: { latitude: 47, longitude: 0, accuracy: 5 },
    } as GeolocationPosition),
  );
  expect(screen.getByRole("status")).toHaveTextContent("Waiting for a fresh");
  fix(1, 47.0001);
  click("Stop exercise");
  expect(finish.mock.calls[0][0]).toMatchObject({
    seconds: 1,
    meters: null,
    gpsReport: { fixes: 2, rejected: 1 },
  });
});
it("does not prompt for denied permission again on return from the background", () => {
  const { tick, fail, watches, finish } = fakeGps();
  fail(0, 1);
  for (const hidden of [true, false]) {
    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: hidden,
    });
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    tick(40000);
  }
  expect(watches).toHaveLength(1);
  expect(screen.getByRole("status")).toHaveTextContent("Location denied");
  click("Stop exercise");
  expect(finish.mock.calls[0][0].gpsReport).toEqual({
    fixes: 0,
    rejected: 0,
    denied: true,
    hidden: 1,
    interruptions: 0,
    retries: 0,
  });
});
