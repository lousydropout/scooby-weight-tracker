import { createActor, SimulatedClock, waitFor, toPromise } from "xstate";
import { it, expect, vi } from "vitest";
import { profileMachine } from "../src/flows/profile";
import { noticeMachine, weightMachine } from "../src/flows/weights";
import { galleryEditMachine } from "../src/flows/galleryEdit";
import { downloadMachine } from "../src/flows/job";
import * as api from "../src/api";
import { page, image, reading, prepared } from "./fixtures";

const profile = "scooby";
const input = { profile, viewer: "vincent", offline: false };
function pending<T>() {
  let resolve!: (value: T) => void, reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { resolve, reject, promise };
}

it("ignores a late auth error from a superseded history refresh", async () => {
  const old = pending<ReturnType<typeof page>>();
  const fresh = page(profile, [reading()]);
  const refreshed = vi.fn(),
    failure = vi.fn();
  vi.spyOn(api, "history")
    .mockReturnValueOnce(old.promise)
    .mockResolvedValueOnce(fresh);
  const actor = createActor(
    profileMachine.provide({ actions: { refreshed, failure } }),
    { input },
  ).start();
  actor.send({ type: "REFRESH" });
  actor.send({ type: "REFRESH" });
  await waitFor(actor, (s) => s.matches({ available: "idle" }));
  old.reject(new api.ApiError("expired", 401));
  await old.promise.catch(() => {});
  expect(refreshed).toHaveBeenCalledOnce();
  expect(refreshed.mock.calls[0][1]).toEqual(fresh);
  expect(failure).not.toHaveBeenCalled();
  actor.stop();
});

it.each(["INVALIDATE", "LOGOUT"] as const)(
  "drops a pending read after %s, including archived-profile fallback",
  async (type) => {
    const old = pending<ReturnType<typeof page>>();
    const history = vi.spyOn(api, "history").mockReturnValueOnce(old.promise);
    const refreshed = vi.fn();
    const actor = createActor(
      profileMachine.provide({ actions: { refreshed } }),
      { input },
    ).start();
    actor.send({ type: "REFRESH" });
    actor.send({ type });
    old.resolve({
      ...page(),
      petDetails: {
        scooby: {
          archived: true,
          name: "Scooby",
          breed: "",
          birthday: "",
          adopted: "",
          version: 2,
        },
      },
    });
    await old.promise;
    expect(history).toHaveBeenCalledOnce();
    expect(refreshed).not.toHaveBeenCalled();
    actor.stop();
  },
);

it("ignores a stale editor targeting a profile that is no longer open", () => {
  const save = vi.spyOn(api, "save");
  const actor = createActor(profileMachine, { input }).start();
  actor.send({
    type: "WEIGHT",
    weight: {
      profile: "old",
      target: "old",
      change: { action: "add", requestId: "request", weight: "30" },
    },
  });
  expect(save).not.toHaveBeenCalled();
  expect(actor.getSnapshot().matches({ available: "idle" })).toBe(true);
  actor.stop();
});

it.each(["scooby", "vincent"])(
  "retains confirmation after a failed follow-up read for %s",
  async (target) => {
    const error = new api.ApiError("Offline", 0);
    const save = vi.spyOn(api, "save").mockResolvedValue(reading());
    const history = vi.spyOn(api, "history").mockRejectedValue(error);
    const gallery = vi.spyOn(api, "gallery").mockRejectedValue(error);
    const actor = createActor(weightMachine, {
      input: {
        profile,
        target,
        change: {
          action: "add",
          requestId: "test",
          galleryPhoto: { ...prepared, day: "2026-12-18", caption: "" },
        },
      },
    }).start();
    expect(await toPromise(actor)).toMatchObject({ saved: reading(), error });
    expect(save).toHaveBeenCalledOnce();
    expect(gallery).toHaveBeenCalledTimes(target === profile ? 1 : 0);
    expect(history).toHaveBeenCalledTimes(target === profile ? 0 : 1);
  },
);
it("expires undo at ten seconds and drops it when replaced by a later message", () => {
  const clock = new SimulatedClock();
  const restore = vi.fn();
  const actor = createActor(noticeMachine.provide({ actions: { restore } }), {
    clock,
    input: {},
  }).start();
  const deleted = {
    type: "SHOW",
    notice: { text: "Deleted", undo: reading() },
  } as const;
  actor.send(deleted);
  clock.increment(10000);
  actor.send({ type: "UNDO" });
  expect(actor.getSnapshot().context.notice).toBeUndefined();
  actor.send(deleted);
  actor.send({ type: "SHOW", notice: { text: "Saved" } });
  actor.send({ type: "UNDO" });
  expect(actor.getSnapshot().context.notice?.text).toBe("Saved");
  expect(restore).not.toHaveBeenCalled();
  actor.stop();
});
it("reuses the original photo edit ID only for an unchanged retry and blocks double submission", async () => {
  const write = vi
    .spyOn(api, "changePhoto")
    .mockRejectedValueOnce(Error("offline"))
    .mockRejectedValueOnce(Error("offline"))
    .mockResolvedValue(image());
  const sync = vi.fn(async () => {});
  const actor = createActor(galleryEditMachine, {
    input: { profile, id: "sun", version: 1, sync },
  }).start();
  for (const [requestId, caption] of [
    ["1", "Morning"],
    ["2", "Morning"],
    ["3", "Evening"],
  ]) {
    const send = () =>
      actor.send({
        type: "SAVE",
        update: { action: "editPhoto", day: "2026-12-18", caption },
        requestId,
      });
    send();
    send();
    await waitFor(actor, (s) => !s.matches("saving"));
  }
  await toPromise(actor);
  expect(
    write.mock.calls.map(
      ([, body]) => (body as { requestId: string }).requestId,
    ),
  ).toEqual(["1", "1", "3"]);
  expect(sync).toHaveBeenCalledOnce();
});
it("cannot publish or advance a replacement export with a cancelled job's result", async () => {
  const one = pending<Blob>(),
    two = pending<Blob>();
  let old!: AbortSignal;
  let progress!: (n: number) => void;
  const actor = createActor(downloadMachine).start();
  actor.send({
    type: "START",
    run: (signal, report) => {
      old = signal;
      progress = report;
      return one.promise;
    },
  });
  actor.send({ type: "CANCEL" });
  actor.send({ type: "START", run: () => two.promise });
  expect(old.aborted).toBe(true);
  progress(99);
  one.resolve(new Blob(["old"]));
  await one.promise;
  expect(actor.getSnapshot().matches("running")).toBe(true);
  expect(actor.getSnapshot().context.progress).toBe(0);
  two.resolve(new Blob(["new"]));
  await waitFor(actor, (s) => s.matches("ready"));
  expect(await actor.getSnapshot().context.result!.text()).toBe("new");
  actor.send({ type: "RESET" });
  expect(actor.getSnapshot().context.result).toBeUndefined();
  actor.stop();
});
