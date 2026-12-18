// @vitest-environment jsdom
import { expect, it, vi, afterEach } from "vitest";
import { createActor, fromPromise, SimulatedClock, waitFor } from "xstate";
import { latestBuild, updatesMachine } from "../src/flows/updates";
import { useUpdates, AppUpdates } from "../src/AppUpdates";
import { bytes, storageEstimate } from "../src/SyncDetails";
import { render, screen, fireEvent } from "./render";
import { button, click } from "./ui";

const version = "a123456789";
const tag = (id: string) => '<meta name="scooby-version" content="' + id + '">';
afterEach(() => {
  document.querySelector('meta[name="scooby-version"]')?.remove();
});
it.each([
  ["", 200],
  [tag("invalid"), 200],
  [tag(version), 503],
])("rejects a missing, invalid or failed shell %s %i", async (html, status) => {
  vi.mocked(fetch).mockResolvedValue(new Response(html, { status }));
  await expect(latestBuild(new AbortController().signal)).rejects.toThrow();
});
it.each(["timeout", "offline", "unmount"] as const)(
  "ignores a late update after %s",
  async (reason) => {
    const clock = new SimulatedClock();
    let signal!: AbortSignal;
    let resolve!: (id: string) => void;
    const check = vi.fn(({ signal: s }: { signal: AbortSignal }) => {
      signal = s;
      return new Promise<string>((yes) => (resolve = yes));
    });
    const actor = createActor(
      updatesMachine.provide({ actors: { check: fromPromise<string>(check) } }),
      { clock, input: { version } },
    ).start();
    actor.send({ type: "CHECK" });
    actor.send({ type: "CHECK" });
    expect(check).toHaveBeenCalledOnce();
    clock.increment(9999);
    expect(signal.aborted).toBe(false);
    if (reason === "timeout") clock.increment(1);
    else if (reason === "offline") actor.send({ type: "OFFLINE" });
    else actor.stop();
    expect(signal.aborted).toBe(true);
    resolve("b123456789");
    await Promise.resolve();
    expect(actor.getSnapshot().matches("available")).toBe(false);
    if (reason !== "unmount") {
      expect(actor.getSnapshot().value).toBe(
        reason === "timeout" ? "failed" : "offline",
      );
      actor.send({ type: "CHECK" });
      resolve(version);
      await waitFor(actor, (s) => s.matches("current"), { timeout: 500 });
    }
    actor.stop();
  },
);
it("shows a new release without reloading, protects saves and permits deferral", async () => {
  document.head.insertAdjacentHTML("beforeend", tag(version));
  vi.mocked(fetch)
    .mockResolvedValueOnce(new Response(tag("a999999999")))
    .mockResolvedValueOnce(new Response(tag(version)));
  render(() => <AppUpdates updates={useUpdates()} busy={true} />);
  click("Check for updates");
  await screen.findByText(/Update available/);
  expect(fetch).toHaveBeenCalledWith(
    "/index.html",
    expect.objectContaining({ credentials: "omit", cache: "no-store" }),
  );
  expect(button("Reload to update")).toBeDisabled();
  click("Later");
  fireEvent(window, new Event("offline"));
  expect(button("Check for updates")).toBeDisabled();
  fireEvent(window, new Event("online"));
  await screen.findByText(/You’re up to date/);
});
it("checks on return to the foreground, throttles duplicate checks and allows retry", async () => {
  document.head.insertAdjacentHTML("beforeend", tag(version));
  vi.mocked(fetch)
    .mockRejectedValueOnce(new Error())
    .mockResolvedValueOnce(new Response(tag("aaaaaaaaaa")));
  render(() => <AppUpdates updates={useUpdates()} busy={false} />);
  fireEvent(document, new Event("visibilitychange"));
  await screen.findByText(/Couldn’t check/);
  fireEvent(document, new Event("visibilitychange"));
  expect(fetch).toHaveBeenCalledTimes(1);
  click("Check for updates");
  await screen.findByText(/Update available/);
  expect(button("Reload to update")).toBeEnabled();
});
it.each([
  [0, "0 B"],
  [1024, "1.0 KB"],
  [1572864, "1.5 MB"],
  [1073741824, "1.0 GB"],
] as const)("formats %i bytes", (n, label) => expect(bytes(n)).toBe(label));
it("reports estimated site usage separately from pending data", async () => {
  const estimate = vi
    .fn()
    .mockResolvedValueOnce({ quota: 2048, usage: 0 })
    .mockResolvedValueOnce({})
    .mockRejectedValueOnce(Error());
  vi.stubGlobal("navigator", { storage: { estimate } });
  expect(await storageEstimate()).toBe(
    "Site storage · 0 B used of about 2.0 KB",
  );
  expect(await storageEstimate()).toContain("unavailable");
  expect(await storageEstimate()).toContain("unavailable");
});
