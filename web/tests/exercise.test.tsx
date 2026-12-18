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
