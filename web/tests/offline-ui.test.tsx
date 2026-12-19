// @vitest-environment jsdom
import { beforeEach, it, expect, vi } from "vitest";
import { act, render, renderHook, screen, waitFor, fireEvent } from "./render";
import { click, input, button, photoFile } from "./ui";
import { page, prepared } from "./fixtures";
import * as disk from "../src/offlineStore";
import * as api from "../src/api";
import { App } from "../src/App";
import { createOffline } from "../src/offline";
vi.mock("../src/offlineStore", () => ({
  flag: vi.fn(),
  configured: vi.fn(),
  checkpoint: vi.fn(),
  checkpoints: vi.fn(),
  enable: vi.fn(),
  disable: vi.fn(),
  pending: vi.fn(),
  load: vi.fn(),
  setLock: vi.fn(),
  enqueue: vi.fn(),
  remove: vi.fn(),
  updateRoster: vi.fn(),
}));
vi.mock("../src/api", async (original) => ({
  ...(await original<typeof import("../src/api")>()),
  history: vi.fn(),
  syncRecording: vi.fn(),
  logout: vi.fn(),
}));
vi.mock("../src/prepare", () => ({
  prepare: async (file: File) => ({ ...prepared, file }),
}));
const { profiles, pets, viewer } = page(),
  roster = { profiles, pets, viewer };
const device = { roster, locked: false };
const item = {
  id: "first",
  created: 1,
  label: "Saved weight",
  profile: "scooby",
};
const body = { action: "add" as const, requestId: "first", weight: "33.5" };
const find = (name: string | RegExp) => screen.findByRole("button", { name });
function network(online: boolean) {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(online);
  act(() => window.dispatchEvent(new Event(online ? "online" : "offline")));
}
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(disk.checkpoints).mockResolvedValue([]);
  vi.stubGlobal("indexedDB", {});
  vi.mocked(api.history).mockResolvedValue(page());
  vi.mocked(disk.pending).mockResolvedValue([]);
  vi.mocked(disk.enqueue).mockResolvedValue(item);
  vi.mocked(disk.load).mockResolvedValue({ profile: "scooby", body });
});
async function mount() {
  render(() => <App />);
  await find("Settings");
  await act(async () => {});
}
it("explicit setup stores just active names and supports offline saving, cancel, discard and disable", async () => {
  const detail = {
    name: "New name",
    breed: "Private",
    birthday: "2023-03-01",
    adopted: "",
    archived: false,
    version: 1,
  };
  vi.mocked(api.history).mockResolvedValue({
    ...page(),
    petDetails: { scooby: detail, "pet-1": { ...detail, archived: true } },
  });
  await mount();
  click("Settings");
  click("Offline recording");
  await find("Enable offline recording");
  vi.mocked(disk.enable).mockRejectedValueOnce(Error("Storage unavailable"));
  click("Enable offline recording");
  await screen.findByText("Storage unavailable");
  click("Enable offline recording");
  await find("Turn off offline recording");
  expect(disk.enable).toHaveBeenCalledWith({
    viewer,
    pets: { scooby: "New name" },
    profiles: profiles.filter((id) => id !== "pet-1"),
  });
  click("Close");
  network(false);
  click("Log weight");
  input("New name’s weight (lb)", "33.5");
  vi.mocked(disk.enqueue).mockRejectedValueOnce(new Error());
  click("Save weight offline");
  await screen.findByText(/Not saved/);
  click("Save weight offline");
  await find(/1 pending/);
  click(/1 pending/);
  await find("Discard");
  expect(button("Turn off offline recording")).toBeDisabled();
  click("Discard");
  click("Keep");
  click("Discard");
  click("Discard local copy");
  await waitFor(() =>
    expect(button("Turn off offline recording")).toBeEnabled(),
  );
  expect(disk.remove).toHaveBeenCalledWith(viewer, item.id);
  click("Turn off offline recording");
  expect(await find("Enable offline recording")).toBeDisabled();
  expect(disk.disable).toHaveBeenCalledWith(viewer);
});
it("cold offline startup allows a weight, exercise and photo without claiming missing history", async () => {
  vi.mocked(api.history).mockRejectedValue(new api.ApiError("", 0));
  vi.mocked(disk.configured).mockResolvedValue(device);
  vi.mocked(disk.enqueue).mockImplementation(async (_, __, entry) => ({
    ...item,
    id: entry.requestId,
  }));
  network(false);
  render(() => <App />);
  await find("Offline recording");
  expect(screen.getByRole("status")).toHaveTextContent(/History will return/);
  click("Offline recording");
  await find("Log weight");
  input("Record for", "vincent");
  expect(screen.queryByText("Record exercise")).toBeNull();
  input("Record for", "pet-1");
  click("Log weight");
  input("Mochi’s weight (lb)", "6.8");
  click("Save weight offline");
  await screen.findByText(/1 pending ·/);
  expect(disk.enqueue).toHaveBeenCalledWith(
    viewer,
    "pet-1",
    expect.objectContaining({ weight: "6.8" }),
  );
  click("Record exercise");
  click(/GPS distance/);
  click("Start exercise");
  click("Stop exercise");
  input("Minutes", "13");
  vi.mocked(disk.enqueue).mockRejectedValueOnce(Error());
  click("Save exercise offline");
  await screen.findByText(/Not saved/);
  click("Save exercise offline");
  await screen.findByText(/2 pending ·/);
  expect(disk.enqueue).toHaveBeenCalledWith(
    viewer,
    "pet-1",
    expect.objectContaining({ kind: "exercise", withPerson: viewer }),
  );
  fireEvent.change(screen.getByLabelText("Choose photos"), {
    target: { files: [photoFile()] },
  });
  await find("Queue 1 photo");
  expect(screen.getByText("History offline")).toBeInTheDocument();
  click("Queue 1 photo");
  await screen.findByText(/3 pending ·/);
  expect(disk.enqueue).toHaveBeenCalledWith(
    viewer,
    "pet-1",
    expect.objectContaining({
      action: "addPhoto",
      day: "2025-03-01",
      file: expect.any(File),
    }),
  );
  expect(api.syncRecording).not.toHaveBeenCalled();
  vi.mocked(api.history).mockResolvedValue(page());
  network(true);
  click("Reconnect to sync");
  await find("Settings");
});
it("waits for a matching login and unlocks only for the original recorder", async () => {
  vi.mocked(disk.configured).mockResolvedValue({ ...device, locked: true });
  const open = vi.fn();
  type Mode = { user?: string; state: string };
  const h = renderHook(
    (p: Mode) =>
      createOffline(
        () => (p.user ? { ...page(), viewer: p.user } : undefined),
        () => p.state,
        open,
      ),
    { initialProps: { state: "failed" } as Mode },
  );
  const local = h.result.current;
  await act(async () => {});
  expect(local.owner()).toBeUndefined();
  await expect(local.enable()).rejects.toThrow(/Connect/);
  await expect(local.queue("scooby", body)).rejects.toThrow(/Enable/);
  h.rerender({ state: "ready", user: "jackie" });
  await waitFor(() => expect(local.error()).toMatch(/another family/));
  expect(disk.setLock).toHaveBeenCalledWith(true);
  expect(disk.pending).not.toHaveBeenCalled();
  h.rerender({ state: "ready", user: viewer });
  await waitFor(() => expect(local.owner()).toEqual(roster));
  expect(disk.setLock).toHaveBeenCalledWith(false, viewer);
  await expect(local.queue("archived", body)).rejects.toThrow(/Enable/);
  const fresh = { ...roster, pets: { ...pets, scooby: "Renamed" } };
  await act(() => local.remember(fresh));
  expect(disk.updateRoster).toHaveBeenCalledWith(fresh);
  expect(local.owner()).toEqual(fresh);
  h.rerender({ state: "login" });
  await waitFor(() => expect(disk.setLock).toHaveBeenCalledTimes(3));
  expect(local.owner()).toBeUndefined();
});
it("keeps setup unavailable on a storage read failure", async () => {
  vi.mocked(disk.configured).mockRejectedValueOnce(Error());
  await mount();
  click("Settings");
  click("Offline recording");
  expect(await find("Enable offline recording")).toBeDisabled();
  expect(screen.getByRole("alert")).toHaveTextContent(/storage permissions/);
});
it("retains a network failure, exposes permanent errors, then refreshes after manual retry", async () => {
  vi.mocked(disk.configured).mockResolvedValue(device);
  vi.mocked(disk.pending)
    .mockResolvedValueOnce([item])
    .mockResolvedValueOnce([item])
    .mockResolvedValueOnce([item])
    .mockResolvedValueOnce([{ ...item, issue: "Conflict" }])
    .mockResolvedValueOnce([item]);
  vi.mocked(api.syncRecording)
    .mockRejectedValueOnce(new api.ApiError("", 503))
    .mockRejectedValueOnce(new api.ApiError("", 409))
    .mockResolvedValueOnce();
  await mount();
  await find(/Review offline/);
  click(/Review offline/);
  await screen.findByText(/Retrying soon/);
  click("Retry sync");
  await screen.findByText(/recording conflict/);
  expect(disk.remove).not.toHaveBeenCalled();
  await waitFor(() => expect(button("Retry this entry")).toBeEnabled());
  click("Retry this entry");
  await screen.findByText(/0 pending/);
  expect(disk.remove).toHaveBeenCalledWith(viewer, "first");
  await waitFor(() => expect(api.history).toHaveBeenCalledTimes(2));
});
it("stops sync on disconnect, ignores late confirmations and restarts on reconnect", async () => {
  vi.mocked(disk.configured).mockResolvedValue(device);
  const h = renderHook(() =>
    createOffline(
      () => page(),
      () => "ready",
      vi.fn(),
    ),
  );
  const local = h.result.current;
  await waitFor(() => expect(local.owner()).toBeDefined());
  let finish!: () => void;
  const slow = new Promise<void>((resolve) => {
    finish = resolve;
  });
  vi.mocked(disk.pending)
    .mockResolvedValueOnce([item])
    .mockResolvedValueOnce([item]);
  vi.mocked(api.syncRecording).mockReturnValueOnce(slow);
  await act(() => local.queue("scooby", body));
  await waitFor(() => expect(api.syncRecording).toHaveBeenCalledOnce());
  await local.discard(item.id);
  expect(disk.remove).not.toHaveBeenCalled();
  network(false);
  await act(async () => finish());
  expect(disk.remove).not.toHaveBeenCalled();
  expect(local.available()).toBe(true);
  act(() => local.retry());
  network(true);
  await waitFor(() => expect(local.items()).toHaveLength(0));
  expect(disk.remove).toHaveBeenCalledWith(viewer, item.id);
});
it("reopens automatically on reconnect when no draft is in progress", async () => {
  const open = vi.fn();
  network(false);
  vi.mocked(disk.configured).mockResolvedValue(device);
  const { result } = renderHook(() =>
    createOffline(
      () => undefined,
      () => "failed",
      open,
    ),
  );
  await waitFor(() => expect(result.current.owner()).toBeDefined());
  network(true);
  expect(open).toHaveBeenCalledOnce();
});
const draft = {
  id: "walk",
  profile: "scooby",
  start: Date.now() - 600000,
  gps: false,
  stopped: false,
  value: {
    kind: "exercise" as const,
    title: "Walk",
    seconds: 120,
    startTime: "09:00",
    day: "2026-01-01",
    meters: null,
    distanceSource: "none" as const,
    due: "",
    note: "",
    repeatDays: 0,
    splits: { second: 0, meters: [null] },
  },
};
it("reviews an unfinished walk without automatically uploading it", async () => {
  vi.mocked(disk.configured).mockResolvedValue(device);
  vi.mocked(disk.checkpoints).mockResolvedValue([draft]);
  await mount();
  click(/Review unfinished/);
  await find("Review saved progress");
  click("Review saved progress");
  expect(api.syncRecording).not.toHaveBeenCalled();
  click("Save exercise");
  await waitFor(() =>
    expect(disk.enqueue).toHaveBeenCalledWith(
      viewer,
      "scooby",
      expect.objectContaining({ requestId: "walk", seconds: 120 }),
    ),
  );
});
it("allows resuming from the latest checkpoint and stopping without fabricated distance", async () => {
  vi.mocked(disk.configured).mockResolvedValue(device);
  vi.mocked(disk.checkpoints).mockResolvedValue([draft]);
  await mount();
  network(false);
  click(/Review unfinished/);
  await find("Resume exercise");
  click("Resume exercise");
  await find("Stop exercise");
  click("Stop exercise");
  click("Save exercise offline");
  await waitFor(() =>
    expect(disk.enqueue).toHaveBeenCalledWith(
      viewer,
      "scooby",
      expect.objectContaining({
        requestId: "walk",
        meters: null,
        seconds: expect.any(Number),
      }),
    ),
  );
  const saved = vi.mocked(disk.enqueue).mock.calls[0][2];
  expect(saved.action === "addCare" && saved.seconds).toBeGreaterThanOrEqual(
    600,
  );
});
it("asks before deleting progress and warns when checkpoint storage fails", async () => {
  vi.mocked(disk.configured).mockResolvedValue(device);
  vi.mocked(disk.checkpoints).mockResolvedValue([{ ...draft, stopped: true }]);
  await mount();
  click(/Review unfinished/);
  await find("Discard unfinished exercise");
  expect(screen.queryByText("Resume exercise")).toBeNull();
  click("Discard unfinished exercise");
  click("Keep");
  click("Discard unfinished exercise");
  click("Discard progress");
  await waitFor(() =>
    expect(button("Turn off offline recording")).toBeEnabled(),
  );
  expect(disk.checkpoint).toHaveBeenCalledWith(viewer, "walk", undefined);
  vi.mocked(disk.checkpoint).mockRejectedValue(Error("Full"));
  click("Record exercise");
  click(/GPS distance/);
  click("Start exercise");
  await screen.findByText(/Recovery unavailable/);
});
it("explains a paused sync, unknown legacy sizes and the next successful sync", async () => {
  vi.mocked(disk.configured).mockResolvedValue(device);
  vi.mocked(disk.pending).mockResolvedValue([item]);
  vi.mocked(api.syncRecording).mockRejectedValueOnce(
    new api.ApiError("Session expired", 401),
  );
  await mount();
  await find(/Review offline recordings/);
  click(/Review offline recordings/);
  await find("Retry sync");
  screen.getByText("Storage and sync").click();
  await screen.findByText(/Site storage estimate unavailable/);
  expect(screen.getByText(/Pending data · Unknown/)).toBeVisible();
  expect(screen.getByText(/Sync paused/)).toBeVisible();
  vi.mocked(disk.pending).mockResolvedValueOnce([item]).mockResolvedValue([]);
  vi.mocked(api.syncRecording).mockResolvedValue(undefined);
  click("Retry sync");
  await screen.findByText(/Last upload this session/);
  expect(screen.getByText(/Pending data · 0 B/)).toBeVisible();
});

it("keeps GPS diagnostics in recovered review and excludes them from the sync queue", async () => {
  vi.mocked(disk.configured).mockResolvedValue(device);
  vi.mocked(disk.checkpoints).mockResolvedValue([
    {
      ...draft,
      gps: true,
      value: {
        ...draft.value,
        gpsReport: {
          fixes: 1,
          rejected: 4,
          interruptions: 2,
          hidden: 1,
          denied: false,
          retries: 3,
        },
      },
    },
  ]);
  await mount();
  network(false);
  click(/Review unfinished/);
  await find("Review saved progress");
  click("Review saved progress");
  expect(screen.getByText(/No GPS distance recorded/)).toBeVisible();
  fireEvent.click(screen.getByText(/GPS details/));
  expect(screen.getByText(/GPS paused while Scooby was hidden/)).toBeVisible();
  click("Save exercise offline");
  await waitFor(() => expect(disk.enqueue).toHaveBeenCalledOnce());
  const saved = vi.mocked(disk.enqueue).mock.calls[0][2];
  expect(saved).toMatchObject({
    requestId: "walk",
    meters: null,
    seconds: 120,
  });
  expect(saved).not.toHaveProperty("gpsReport");
  expect(api.syncRecording).not.toHaveBeenCalled();
});
