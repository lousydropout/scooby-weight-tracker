// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { createActor, fromPromise, SimulatedClock, waitFor } from "xstate";
import { exerciseMachine, careSaveMachine } from "../src/flows/exercise";
import { photoMachine } from "../src/flows/photos";
import { saveOriginal } from "../src/flows/original";
import { playbackMachine } from "../src/flows/playback";
import { videoMachine } from "../src/flows/video";
import { createSignIn, sessionMachine } from "../src/flows/auth";
import * as api from "../src/api";
import { page, reading } from "./fixtures";
import { samples } from "../src/playback";
import { renderHook, act } from "@testing-library/react";
import { useTransport } from "../src/flows/playback";

function pending<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

it("accepts one start and stop and hands off one time-only review", () => {
  const review = vi.fn();
  const actor = createActor(
    exerciseMachine.provide({ actions: { review } }),
  ).start();
  const start = Date.now();
  actor.send({ type: "STOP", now: start });
  expect(actor.getSnapshot().value).toBe("ready");
  actor.send({ type: "START", start, gps: false, activity: "Walk" });
  actor.send({ type: "START", start, gps: false, activity: "Run" });
  expect(actor.getSnapshot().matches({ recording: "timerOnly" })).toBe(true);
  for (const now of [start + 310000, start + 310001])
    actor.send({ type: "STOP", now });
  expect(actor.getSnapshot().value).toBe("review");
  expect(review).toHaveBeenCalledOnce();
  expect(review.mock.calls[0][1]).toMatchObject({
    title: "Walk",
    seconds: 310,
    meters: null,
  });
});

it("ignores a late location fix from the watch before the phone was hidden", () => {
  const watches: PositionCallback[] = [];
  const clearWatch = vi.fn();
  vi.stubGlobal("navigator", {
    geolocation: {
      watchPosition: (fn: PositionCallback) => watches.push(fn),
      clearWatch,
    },
  });
  const actor = createActor(exerciseMachine).start();
  try {
    actor.send({
      type: "START",
      start: Date.now(),
      gps: true,
      activity: "Walk",
    });
    for (const hidden of [true, false]) {
      Object.defineProperty(document, "hidden", {
        value: hidden,
        configurable: true,
      });
      document.dispatchEvent(new Event("visibilitychange"));
    }
    expect(watches).toHaveLength(2);
    const current = actor.getSnapshot();
    watches[0]({
      timestamp: Date.now(),
      coords: { latitude: 49, longitude: -123, accuracy: 4 },
    } as GeolocationPosition);
    expect(actor.getSnapshot()).toBe(current);
    expect(current.value).toEqual({ recording: "locating" });
  } finally {
    actor.stop();
    Reflect.deleteProperty(document, "hidden");
  }
  expect(clearWatch.mock.calls).toEqual([[1], [2]]);
});

it("blocks a double save and lets a reviewed walk retry after a failed response", async () => {
  const body = {
    action: "addCare",
    kind: "exercise",
    title: "Walk",
    day: "2026-12-01",
    seconds: 350,
    note: "",
    due: "",
    repeatDays: 0,
    requestId: "walk-1",
  } as const;
  const save = vi
    .spyOn(api, "changeCare")
    .mockRejectedValueOnce(Error("Offline"))
    .mockResolvedValue({ ...body, id: "walk-1", version: 1, deleted: false });
  const actor = createActor(careSaveMachine).start();
  const event = { type: "SAVE", request: { profile: "scooby", body } } as const;
  actor.send(event);
  actor.send(event);
  await waitFor(actor, (s) => s.matches("review"));
  expect(actor.getSnapshot().context.error).toBe("Offline");
  expect(save).toHaveBeenCalledOnce();
  actor.send(event);
  await waitFor(actor, (s) => s.matches("saved"));
  expect(save.mock.calls[1]).toEqual(save.mock.calls[0]);
});

it("will not issue a second challenge until cooldown or during verification", async () => {
  const clock = new SimulatedClock();
  const request = vi.fn(async () => {});
  const verify = vi.fn(async () => {});
  const complete = vi.fn();
  const actor = createActor(createSignIn({ request, verify, complete }), {
    clock,
  }).start();
  const resend = () => actor.send({ type: "REQUEST" });
  resend();
  resend();
  await waitFor(actor, (s) => s.matches("code"));
  for (let i = 0; i < 45; i++) {
    resend();
    clock.increment(1000);
  }
  expect(request).toHaveBeenCalledOnce();
  expect(actor.getSnapshot().context.wait).toBe(0);
  request.mockRejectedValueOnce(Error("Try later"));
  resend();
  await waitFor(actor, (s) => s.matches("code"));
  expect(actor.getSnapshot().context.error).toBe("Try later");
  resend();
  await waitFor(actor, (s) => s.matches("code"));
  expect(actor.getSnapshot().context.wait).toBe(45);
  actor.send({ type: "VERIFY" });
  actor.send({ type: "VERIFY" });
  actor.send({ type: "CHANGE" });
  await waitFor(actor, (s) => s.matches("signedIn"));
  expect(verify).toHaveBeenCalledOnce();
  expect(complete).toHaveBeenCalledOnce();
});

it("clears the selected profile on expiry and ignores a stale profile switch during sign-out", async () => {
  vi.spyOn(api, "history").mockResolvedValue(page());
  vi.spyOn(api, "logout").mockRejectedValueOnce(Error("offline"));
  const forget = vi.spyOn(api, "clearAccess");
  const actor = createActor(sessionMachine).start();
  await waitFor(actor, (s) => s.matches("ready"));
  actor.send({ type: "LOGOUT" });
  actor.send({ type: "SWITCH", page: page("other") });
  await waitFor(actor, (s) => s.matches("ready"));
  expect(actor.getSnapshot().context).toEqual({
    page: page(),
    logoutFailed: true,
  });
  actor.send({ type: "EXPIRED" });
  expect(actor.getSnapshot().context.page).toBeUndefined();
  expect(forget).toHaveBeenCalledOnce();
  actor.stop();
});

it.each(["PAUSE", "HIDE", "SEEK"] as const)(
  "cancels a scheduled frame on %s and ignores stale readiness",
  (type) => {
    const clock = new SimulatedClock();
    const actor = createActor(playbackMachine, { clock }).start();
    const frame = {
      type: "FRAME",
      position: "",
      next: "two",
      delay: 800,
      waiting: false,
    } as const;
    actor.send({ type: "PLAY" });
    actor.send({ ...frame, waiting: true });
    clock.increment(900);
    expect(actor.getSnapshot().matches("buffering")).toBe(true);
    actor.send(frame);
    clock.increment(799);
    actor.send(type === "SEEK" ? { type, position: "five" } : { type });
    actor.send(frame);
    clock.increment(2000);
    expect(actor.getSnapshot().matches("paused")).toBe(true);
    expect(actor.getSnapshot().context.position).toBe(
      type === "SEEK" ? "five" : "",
    );
    actor.stop();
  },
);

it("advances once on time, stops at the last frame and replays from the start", () => {
  const clock = new SimulatedClock();
  const actor = createActor(playbackMachine, { clock }).start();
  actor.send({ type: "PLAY" });
  const frame = {
    type: "FRAME",
    position: "",
    next: "last",
    waiting: false,
    delay: 500,
  } as const;
  actor.send(frame);
  clock.increment(500);
  actor.send(frame);
  expect(actor.getSnapshot().matches("buffering")).toBe(true);
  expect(actor.getSnapshot().context.position).toBe("last");
  actor.send({ ...frame, position: "last", next: undefined });
  expect(actor.getSnapshot().matches("paused")).toBe(true);
  actor.send({ type: "REPLAY" });
  expect(actor.getSnapshot().context.position).toBe("");
  actor.stop();
});

it("never exposes a cancelled video even when its final verification returns late", async () => {
  const check = pending<void>();
  const file = new File(["test"], "scooby.mp4");
  const actor = createActor(
    videoMachine.provide({
      actors: {
        encode: fromPromise(async () => file),
        verify: fromPromise(() => check.promise),
      },
    }),
  ).start();
  const create = {
    type: "CREATE" as const,
    profile: "scooby",
    reduced: true,
    story: { title: "Test", period: "2026", cards: [], points: [] },
  };
  actor.send(create);
  await waitFor(actor, (s) => s.matches({ exporting: "verifying" }));
  actor.send({ type: "CANCEL" });
  actor.send({ type: "PROGRESS", count: 100 });
  check.resolve();
  await check.promise;
  expect(actor.getSnapshot().matches("preview")).toBe(true);
  expect(actor.getSnapshot().context).toMatchObject({
    done: 0,
    file: undefined,
    project: undefined,
  });
  actor.stop();
});

function queue() {
  const jobs = ["a", "b", "c"].map((id) => ({
    id,
    write: vi.fn(async () => {}),
    failed: vi.fn(),
    saved: vi.fn(),
  }));
  const batch = {
    jobs,
    complete: vi.fn(),
    authFailed: vi.fn(() => false),
    sync: vi.fn(async () => {}),
  };
  const actor = createActor(photoMachine).start();
  const submit = () => actor.send({ type: "SUBMIT", batch });
  return { actor, jobs, batch, submit };
}
it("rejects duplicate restore targets, empty selections and double submissions", async () => {
  const { actor, batch, jobs, submit } = queue();
  for (const invalid of [[], [jobs[0], jobs[0]]]) {
    actor.send({ type: "SUBMIT", batch: { ...batch, jobs: invalid } });
    expect(actor.getSnapshot().matches("review")).toBe(true);
  }
  jobs[1].write.mockRejectedValueOnce(new api.ApiError("Conflict", 409));
  submit();
  submit();
  await waitFor(actor, (s) => s.matches("review"));
  expect(batch.complete).toHaveBeenCalledWith(new Set(["a", "c"]));
  expect(jobs[1].failed).toHaveBeenCalledOnce();
  for (const job of jobs) expect(job.write).toHaveBeenCalledOnce();
  actor.stop();
});
it.each([0, 401])("stops the photo queue on status %i", async (status) => {
  const { actor, batch, jobs, submit } = queue();
  jobs[1].write.mockRejectedValueOnce(new api.ApiError("Unavailable", status));
  batch.authFailed.mockReturnValue(status === 401);
  submit();
  await waitFor(actor, (s) => s.matches(status ? "expired" : "review"));
  expect(jobs[2].write).not.toHaveBeenCalled();
  expect(jobs[0].saved).toHaveBeenCalledOnce();
  expect(batch.sync).toHaveBeenCalledTimes(status ? 0 : 1);
  if (!status) expect(batch.complete).toHaveBeenCalledWith(new Set(["a"]));
  actor.stop();
});
it("disposes preparation before it can replace a closed sheet", () => {
  const { actor, jobs, submit } = queue();
  const abort = vi.fn();
  actor.send({
    type: "PREPARE",
    run: (signal) =>
      new Promise<void>((resolve) => {
        signal.addEventListener("abort", () => {
          abort();
          resolve();
        });
      }),
  });
  submit();
  actor.stop();
  expect(abort).toHaveBeenCalledOnce();
  expect(jobs[0].write).not.toHaveBeenCalled();
});
it("does not start another photo or update the UI after unmount", async () => {
  const { actor, batch, jobs, submit } = queue();
  const pendingWrite = pending<void>();
  jobs[0].write.mockReturnValue(pendingWrite.promise);
  submit();
  actor.stop();
  pendingWrite.resolve();
  await pendingWrite.promise;
  expect(jobs[0].saved).not.toHaveBeenCalled();
  expect(jobs[1].write).not.toHaveBeenCalled();
  expect(batch.complete).not.toHaveBeenCalled();
});
it("allows retry after photo preparation fails", async () => {
  const { actor, submit, batch } = queue();
  actor.send({
    type: "PREPARE",
    run: async () => {
      throw Error("unreadable");
    },
  });
  await waitFor(actor, (s) => s.matches("review"));
  expect(actor.getSnapshot().context.error).toContain("retry");
  batch.sync.mockRejectedValueOnce(Error("offline"));
  submit();
  await waitFor(actor, (s) => s.matches("review"));
  expect(batch.complete).toHaveBeenCalledWith(new Set(["a", "b", "c"]));
  expect(actor.getSnapshot().context.error).toContain("Refresh");
  actor.stop();
});
it.each(["authorize", "upload", "commit"] as const)(
  "propagates %s failure without running later original-file steps",
  async (stage) => {
    const calls: string[] = [];
    const run = async (name: string) => {
      calls.push(name);
      if (name === stage) throw Error(stage);
    };
    await expect(
      saveOriginal({
        authorize: () => run("authorize"),
        upload: () => run("upload"),
        commit: () => run("commit"),
      }),
    ).rejects.toThrow(stage);
    const order = ["authorize", "upload", "commit"];
    expect(calls).toEqual(order.slice(0, order.indexOf(stage) + 1));
  },
);

it("retries the same edit with its original ID but gives a revised edit a new ID", async () => {
  const save = vi.spyOn(api, "changeCare").mockRejectedValue(Error("offline"));
  const actor = createActor(careSaveMachine).start();
  for (const [requestId, title] of [
    ["first", "Run"],
    ["retry", "Run"],
    ["changed", "Walk"],
  ]) {
    actor.send({
      type: "SAVE",
      request: {
        profile: "scooby",
        body: {
          id: "session",
          kind: "exercise",
          action: "editCare",
          title,
          version: 1,
          seconds: 420,
          day: "2026-12-01",
          note: "",
          due: "",
          repeatDays: 0,
          requestId,
        },
      },
    });
    await waitFor(actor, (s) => s.matches("review"));
  }
  expect(save.mock.calls.map(([, body]) => body.requestId)).toEqual([
    "first",
    "first",
    "changed",
  ]);
  actor.stop();
});

it("keeps the timer during weak GPS and timeouts, and releases a late wake lock", async () => {
  const lock = pending<WakeLockSentinel>();
  const release = vi.fn(async () => {});
  let fix!: PositionCallback, fail!: PositionErrorCallback;
  vi.stubGlobal("navigator", {
    wakeLock: { request: () => lock.promise },
    geolocation: {
      watchPosition: (read: PositionCallback, error: PositionErrorCallback) => {
        fix = read;
        fail = error;
        return 0;
      },
      clearWatch: vi.fn(),
    },
  });
  const actor = createActor(exerciseMachine).start();
  actor.send({ type: "START", start: Date.now(), gps: true, activity: "Walk" });
  fix({
    timestamp: Date.now(),
    coords: { accuracy: 900, latitude: 1, longitude: 2 },
  } as GeolocationPosition);
  expect(actor.getSnapshot().context.signal).toContain("Weak GPS");
  fail({ code: 3 } as GeolocationPositionError);
  expect(actor.getSnapshot().value).toEqual({ recording: "interrupted" });
  const warning = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(warning);
  expect(warning.defaultPrevented).toBe(true);
  actor.stop();
  fail({ code: 1 } as GeolocationPositionError);
  lock.resolve({ release } as unknown as WakeLockSentinel);
  await lock.promise;
  expect(release).toHaveBeenCalledOnce();
  expect(navigator.geolocation.clearWatch).toHaveBeenCalledWith(0);
});
it("falls back to the timer when the location API is missing", () => {
  vi.stubGlobal("navigator", {});
  const actor = createActor(exerciseMachine).start();
  actor.send({ type: "START", start: Date.now(), gps: true, activity: "Walk" });
  expect(actor.getSnapshot().matches({ recording: "timerOnly" })).toBe(true);
  expect(actor.getSnapshot().context.signal).toContain("unavailable");
  actor.stop();
});
it.each([403, 404])(
  "keeps the reminder link for sign-in but falls back for missing pets (%i)",
  async (status) => {
    history.replaceState(null, "", "#care=scooby");
    const load = vi
      .spyOn(api, "history")
      .mockRejectedValueOnce(new api.ApiError("missing", status))
      .mockResolvedValue(page("vincent"));
    const actor = createActor(sessionMachine).start();
    try {
      await waitFor(actor, (s) =>
        s.matches(status === 403 ? "login" : "ready"),
      );
      expect(load).toHaveBeenCalledTimes(status === 403 ? 1 : 2);
      expect(location.hash).toBe(status === 403 ? "#care=scooby" : "");
    } finally {
      actor.stop();
      history.replaceState(null, "", location.pathname);
    }
  },
);
it("pauses on hide and does not auto-resume when the page returns", () => {
  const { result } = renderHook(() => useTransport());
  try {
    act(() => result.current.send({ type: "PLAY" }));
    expect(result.current.playing).toBe(true);
    for (const hidden of [true, false]) {
      Object.defineProperty(document, "hidden", {
        value: hidden,
        configurable: true,
      });
      act(() => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
      expect(result.current.playing).toBe(false);
    }
  } finally {
    Reflect.deleteProperty(document, "hidden");
  }
});
it("blocks a stale weigh-in even after encoding and clears the file", async () => {
  const file = new File(["data"], "sample.mp4");
  const actor = createActor(
    videoMachine.provide({ actors: { encode: fromPromise(async () => file) } }),
  ).start();
  vi.spyOn(api, "history").mockResolvedValue(
    page("scooby", [{ ...reading(), version: 2 }]),
  );
  actor.send({
    type: "CREATE",
    profile: "scooby",
    reduced: false,
    story: { title: "", period: "", cards: [], points: samples([reading()]) },
  });
  await waitFor(actor, (s) => s.matches("preview"));
  expect(actor.getSnapshot().context.error).toContain("Weigh-ins changed");
  expect(actor.getSnapshot().context.file).toBeUndefined();
  actor.stop();
});
it("handles sharing cancellation and failure while keeping the verified file available", async () => {
  const file = new File(["data"], "sample.mp4");
  const share = vi
    .fn()
    .mockRejectedValueOnce(new DOMException("Cancelled", "AbortError"))
    .mockRejectedValueOnce(Error("Unavailable"));
  vi.stubGlobal("navigator", { share });
  const actor = createActor(
    videoMachine.provide({
      actors: {
        encode: fromPromise(async () => file),
        verify: fromPromise(async () => {}),
      },
    }),
  ).start();
  actor.send({
    type: "CREATE",
    profile: "scooby",
    reduced: false,
    story: { title: "", period: "", cards: [], points: [] },
  });
  await waitFor(actor, (s) => s.matches("available"));
  for (const message of [
    "",
    "Sharing is unavailable. Download the file instead.",
  ]) {
    actor.send({ type: "SHARE" });
    actor.send({ type: "SHARE" });
    await waitFor(actor, (s) => s.matches("available"));
    expect(actor.getSnapshot().context).toMatchObject({ error: message, file });
  }
  expect(share).toHaveBeenCalledTimes(2);
  actor.stop();
});
