// @vitest-environment jsdom
import { render, screen, waitFor, act } from "./render";
import { it, expect, vi, beforeEach } from "vitest";
import Push from "../src/Push";
import { device } from "../src/api";
import { button, click } from "./ui";

vi.mock("../src/api", () => ({ device: vi.fn() }));
const update = vi.mocked(device);
const label = /Daily notifications/;
beforeEach(() => vi.resetAllMocks());

// All browser and API calls terminate at these fakes. Never request a real permission.
function browser(
  permission: NotificationPermission = "default",
  existing = false,
) {
  const subscription = { unsubscribe: vi.fn(async () => true) };
  const manager = {
    subscribe: vi.fn(async () => subscription),
    getSubscription: vi.fn(async () => (existing ? subscription : null)),
  };
  const getRegistration = vi.fn(async () => ({
    active: true,
    pushManager: manager,
  }));
  const requestPermission = vi.fn(async () => "granted");
  vi.stubGlobal(
    "navigator",
    Object.assign(Object.create(navigator), {
      serviceWorker: { getRegistration },
    }),
  );
  vi.stubGlobal("PushManager", class {});
  vi.stubGlobal("Notification", { permission, requestPermission });
  return { subscription, manager, getRegistration, requestPermission };
}
it("shows an installation hint without a push-capable browser", () => {
  render(() => <Push />);
  expect(screen.getByText(/Home Screen/)).toBeVisible();
  expect(screen.queryByRole("button")).toBeNull();
  expect(update).not.toHaveBeenCalled();
});
it("creates a subscription only after a tap and removes it after server confirmation", async () => {
  const { subscription, manager, requestPermission } = browser();
  update.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
  manager.getSubscription
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce(subscription);
  render(() => <Push />);
  expect(requestPermission).not.toHaveBeenCalled();
  click(label);
  await waitFor(() =>
    expect(button(label)).toHaveAttribute("aria-pressed", "true"),
  );
  expect(manager.subscribe).toHaveBeenCalledWith(
    expect.objectContaining({ userVisibleOnly: true }),
  );
  expect(update).toHaveBeenCalledWith("enablePush", subscription);
  click(label);
  await waitFor(() =>
    expect(button(label)).toHaveAttribute("aria-pressed", "false"),
  );
  expect(update).toHaveBeenCalledWith("disablePush", subscription);
  expect(subscription.unsubscribe).toHaveBeenCalledOnce();
  expect(requestPermission).toHaveBeenCalledOnce();
});
it("checks existing consent and retains a subscription on a failed opt-out", async () => {
  const { subscription, requestPermission } = browser("granted", true);
  update
    .mockResolvedValueOnce(true)
    .mockRejectedValueOnce(new Error("Offline"));
  render(() => <Push />);
  await waitFor(() =>
    expect(button(label)).toHaveAttribute("aria-pressed", "true"),
  );
  expect(update).toHaveBeenCalledWith("pushStatus", subscription);
  click(label);
  expect(await screen.findByRole("alert")).toHaveTextContent("Offline");
  expect(subscription.unsubscribe).not.toHaveBeenCalled();
  expect(requestPermission).not.toHaveBeenCalled();
  expect(button(label)).toHaveAttribute("aria-pressed", "true");
});
it("reports an unavailable status and retries with the existing subscription", async () => {
  const { manager } = browser("granted", true);
  update
    .mockRejectedValueOnce(new Error("Offline"))
    .mockResolvedValueOnce(false)
    .mockResolvedValueOnce(true);
  render(() => <Push />);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    /check notifications/,
  );
  click(label);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    /save notification settings/,
  );
  click(label);
  await waitFor(() =>
    expect(button(label)).toHaveAttribute("aria-pressed", "true"),
  );
  expect(manager.subscribe).not.toHaveBeenCalled();
  expect(screen.queryByRole("alert")).toBeNull();
});
it("does not register after denial or when the worker is inactive", async () => {
  const { getRegistration, requestPermission, manager } = browser();
  requestPermission.mockResolvedValueOnce("denied");
  render(() => <Push />);
  click(label);
  expect(await screen.findByRole("alert")).toHaveTextContent(/device settings/);
  expect(getRegistration).not.toHaveBeenCalled();
  getRegistration.mockResolvedValueOnce({
    active: false,
    pushManager: manager,
  });
  click(label);
  expect(await screen.findByRole("alert")).toHaveTextContent(/Refresh/);
  expect(update).not.toHaveBeenCalled();
});
it("does not assume permission means a subscription exists", async () => {
  browser("granted");
  render(() => <Push />);
  await waitFor(() => expect(button(label)).toBeEnabled());
  expect(button(label)).toHaveAttribute("aria-pressed", "false");
  expect(update).not.toHaveBeenCalled();
});

it("keeps a local subscription when the server still reports enabled", async () => {
  const { subscription } = browser("granted", true);
  update.mockResolvedValueOnce(true).mockResolvedValueOnce(true);
  render(() => <Push />);
  await waitFor(() =>
    expect(button(label)).toHaveAttribute("aria-pressed", "true"),
  );
  click(label);
  expect(await screen.findByRole("alert")).toHaveTextContent(/turn off/);
  expect(subscription.unsubscribe).not.toHaveBeenCalled();
  expect(button(label)).toHaveAttribute("aria-pressed", "true");
});
it("shows server opt-out even if local cleanup fails", async () => {
  const { subscription } = browser("granted", true);
  subscription.unsubscribe.mockRejectedValueOnce(Error("device offline"));
  update.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
  render(() => <Push />);
  await waitFor(() =>
    expect(button(label)).toHaveAttribute("aria-pressed", "true"),
  );
  click(label);
  expect(await screen.findByRole("alert")).toHaveTextContent(/Alerts are off/);
  expect(button(label)).toHaveAttribute("aria-pressed", "false");
});
it("rechecks consent after returning from settings without prompting", async () => {
  const { requestPermission } = browser("granted", true);
  update.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
  render(() => <Push />);
  await waitFor(() =>
    expect(button(label)).toHaveAttribute("aria-pressed", "true"),
  );
  await act(async () => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await waitFor(() =>
    expect(button(label)).toHaveAttribute("aria-pressed", "false"),
  );
  vi.stubGlobal("Notification", { permission: "denied", requestPermission });
  await act(async () => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect(update).toHaveBeenCalledTimes(2);
  expect(requestPermission).not.toHaveBeenCalled();
});
it("keeps daily reminders when turning off family walk alerts", async () => {
  const { subscription } = browser("granted", true);
  update
    .mockResolvedValueOnce(true)
    .mockResolvedValueOnce(false)
    .mockResolvedValueOnce(true);
  render(() => <Push walk />);
  await waitFor(() =>
    expect(button(/Family walk alerts/)).toHaveAttribute(
      "aria-pressed",
      "true",
    ),
  );
  click(/Family walk alerts/);
  await waitFor(() =>
    expect(button(/Family walk alerts/)).toHaveAttribute(
      "aria-pressed",
      "false",
    ),
  );
  expect(update).toHaveBeenCalledWith("disableWalkPush", subscription);
  expect(subscription.unsubscribe).not.toHaveBeenCalled();
});
