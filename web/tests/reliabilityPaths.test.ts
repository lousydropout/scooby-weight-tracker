import { createSignIn } from "../src/flows/auth";
import {
  createActor,
  fromCallback,
  fromPromise,
  SimulatedClock,
  type EventFrom,
  waitFor,
} from "xstate";
import { getShortestPaths } from "xstate/graph";
import { expect, it, vi } from "vitest";
import { exerciseMachine } from "../src/flows/exercise";
import { playbackMachine } from "../src/flows/playback";
import { offlineMachine } from "../src/flows/offline";
import { ApiError } from "../src/api";
import type { Summary } from "../src/offlineStore";

const start = {
  type: "START",
  start: 1000,
  gps: true,
  activity: "Walk",
} as const;
const stop = { type: "STOP", now: 61000 } as const;
const signals = (
  ["tracking", "finding", "interrupted", "denied", "hidden", "timer"] as const
).map((status) => ({ type: "STATUS" as const, status, message: status }));
const walkEvents: EventFrom<typeof exerciseMachine>[] = [
  start,
  { ...start, gps: false },
  { type: "PAUSE", now: 61000 },
  { type: "RESUME", now: 62000 },
  ...signals,
  stop,
  {
    type: "FINISHED",
    draft: {
      kind: "exercise",
      title: "Walk",
      day: "2026-12-18",
      seconds: 60,
      note: "",
      due: "",
      repeatDays: 0,
    },
  },
];
const walkPaths = getShortestPaths(exerciseMachine, {
  events: walkEvents,
  serializeState: (s) => JSON.stringify(s.value),
  limit: 200,
});
it("reaches every GPS mode and review through the real exercise graph", () => {
  expect(
    walkPaths
      .map((p) =>
        typeof p.state.value === "string"
          ? p.state.value
          : "recording." + p.state.value.recording,
      )
      .sort(),
  ).toEqual(
    [
      "ready",
      "recording.hidden",
      "recording.paused",
      "recording.interrupted",
      "recording.locating",
      "recording.stopping",
      "recording.timerOnly",
      "recording.tracking",
      "review",
    ].sort(),
  );
});
for (const path of walkPaths.filter((p) => p.state.matches("recording"))) {
  it(
    "stops once despite late device events from " +
      JSON.stringify(path.state.value),
    () => {
      const stopDevice = vi.fn(),
        release = vi.fn(),
        review = vi.fn(),
        checkpoint = vi.fn();
      const actor = createActor(
        exerciseMachine.provide({
          actors: {
            device: fromCallback(({ receive }) => {
              receive((event) => {
                if (event.type === "STOP") stopDevice(event);
              });
              return release;
            }),
          },
          actions: { review, checkpoint },
        }),
      ).start();
      for (const s of path.steps.slice(1)) actor.send(s.event);
      expect(actor.getSnapshot().value).toEqual(path.state.value);
      actor.send(stop);
      for (const event of signals) actor.send(event);
      actor.send({
        type: "SAMPLE",
        stats: {
          partial: false,
          now: 63000,
          meters: null,
          seconds: 62,
          distanceSource: "none",
          splits: undefined,
        },
      });
      actor.send(start);
      actor.send(stop);
      expect(actor.getSnapshot().matches({ recording: "stopping" })).toBe(true);
      expect(stopDevice).toHaveBeenCalledTimes(1);
      expect(checkpoint).not.toHaveBeenCalled();
      actor.send(walkEvents.at(-1)!);
      actor.send(walkEvents.at(-1)!);
      expect(actor.getSnapshot().status).toBe("done");
      expect(review).toHaveBeenCalledTimes(1);
      expect(release).toHaveBeenCalledTimes(1);
      actor.stop();
    },
  );
}

const frame = {
  type: "FRAME",
  position: "",
  delay: 200,
  next: "b",
  waiting: false,
} as const;
const transportEvents: EventFrom<typeof playbackMachine>[] = [
  { type: "PLAY" },
  { type: "SEEK", position: "b" },
  { type: "REPLAY" },
  { type: "PAUSE" },
  { type: "HIDE" },
  frame,
  { ...frame, position: "b", next: "c" },
  { ...frame, waiting: true },
];
const transportPaths = getShortestPaths(playbackMachine, {
  events: transportEvents,
  limit: 200,
  serializeState: (s) => JSON.stringify([s.value, s.context.position]),
});
it("covers both initial and manually selected slides in all playback states", () => {
  expect(transportPaths).toHaveLength(6);
});
for (const path of transportPaths) {
  it(
    "cancels stale frame timers in " +
      path.state.value +
      " at " +
      (path.state.context.position || "start"),
    () => {
      for (const interruption of transportEvents.filter((e) =>
        ["HIDE", "SEEK", "PAUSE", "REPLAY"].includes(e.type),
      )) {
        const clock = new SimulatedClock(),
          actor = createActor(playbackMachine, { clock }).start();
        for (const s of path.steps.slice(1)) actor.send(s.event);
        expect(actor.getSnapshot().value).toBe(path.state.value);
        clock.increment(199);
        actor.send(interruption);
        const position =
          interruption.type === "SEEK"
            ? "b"
            : interruption.type === "REPLAY"
              ? ""
              : path.state.context.position;
        actor.send({ ...frame, position: "obsolete" });
        clock.increment(2000);
        expect(actor.getSnapshot().context.position).toBe(position);
        expect(actor.getSnapshot().value).toBe(
          interruption.type === "REPLAY" ? "buffering" : "paused",
        );
        actor.stop();
      }
    },
  );
}

const sync = { type: "SYNC", viewer: "vincent" } as const;
function deferred() {
  let resolve!: (item?: Summary) => void, reject!: (err: unknown) => void;
  const promise = new Promise<Summary | undefined>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { resolve, reject, promise };
}
const item = { id: "one", profile: "scooby", created: 1, label: "Weight" };
function queue() {
  const clock = new SimulatedClock(),
    processed = vi.fn();
  const calls: {
    input: string;
    signal: AbortSignal;
    result: ReturnType<typeof deferred>;
  }[] = [];
  const actor = createActor(
    offlineMachine.provide({
      actors: {
        write: fromPromise<Summary | undefined, string>(({ input, signal }) => {
          const result = deferred();
          calls.push({ input, signal, result });
          return result.promise;
        }),
      },
      actions: { processed },
    }),
    { clock },
  ).start();
  const flush = async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  };
  return { actor, clock, calls, processed, flush };
}
it("coalesces same-owner arrivals during an empty scan without stranding them", async () => {
  const { actor, calls, flush } = queue();
  actor.send(sync);
  actor.send(sync);
  actor.send(sync);
  expect(calls).toHaveLength(1);
  calls[0].result.resolve();
  await flush();
  expect(calls).toHaveLength(2);
  calls[1].result.resolve();
  await flush();
  expect(actor.getSnapshot().value).toBe("idle");
  actor.stop();
});
it("discards an old owner's late confirmation and pending rescan after STOP", async () => {
  const { actor, calls, processed, flush } = queue();
  actor.send(sync);
  actor.send(sync);
  actor.send({ type: "STOP" });
  actor.send({ ...sync, viewer: "jackie" });
  actor.send(sync);
  expect(calls[0].signal.aborted).toBe(true);
  calls[0].result.resolve(item);
  await flush();
  expect(processed).not.toHaveBeenCalled();
  calls[1].result.resolve();
  await flush();
  expect(calls.map((c) => c.input)).toEqual(["vincent", "jackie"]);
  expect(actor.getSnapshot().value).toBe("idle");
  actor.stop();
});
// The independent retry model exercises every retry boundary, including a
// manual retry and disconnect just before the timer would otherwise fire.
for (const [attempt, delay] of [2000, 8000, 30000, 0].entries()) {
  for (const action of ["timer", "retry", "disconnect"] as const) {
    it("offline failure " + (attempt + 1) + " → " + action, async () => {
      const { actor, clock, calls, processed, flush } = queue();
      actor.send(sync);
      for (let n = 0; n <= attempt; n++) {
        calls[n].result.reject(new ApiError("lost", 503));
        await waitFor(
          actor,
          (s) => s.matches(n === 3 ? "blocked" : "waiting"),
          { timeout: 500 },
        );
        expect(actor.getSnapshot().context.attempt).toBe(n === 3 ? 3 : n + 1);
        if (n < attempt) clock.increment([2000, 8000, 30000][n]);
      }
      actor.send({ ...sync, viewer: "jackie" });
      clock.increment(delay ? delay - 1 : 60000);
      expect(calls).toHaveLength(attempt + 1);
      if (action !== "timer")
        actor.send({ type: action === "retry" ? "RETRY" : "STOP" });
      clock.increment(60000);
      if (action === "disconnect" || (!delay && action === "timer")) {
        expect(calls).toHaveLength(attempt + 1);
        expect(actor.getSnapshot().value).toBe(
          action === "disconnect" ? "idle" : "blocked",
        );
      } else {
        expect(calls).toHaveLength(attempt + 2);
        expect(calls.at(-1)?.input).toBe(sync.viewer);
        calls.at(-1)!.result.resolve(item);
        await flush();
        expect(processed).toHaveBeenCalledTimes(1);
        expect(actor.getSnapshot().context.attempt).toBe(0);
        calls.at(-1)!.result.resolve();
        await flush();
        expect(actor.getSnapshot().value).toBe("idle");
      }
      actor.stop();
    });
  }
}

// Simulate the parallel form and countdown with the real XState clock.
// The cooldown can expire while verification still owns the form.
for (const seconds of [0, 44, 45]) {
  for (const outcome of ["success", "failure", "abandon"] as const) {
    it(
      "sign-in at " + seconds + "s · " + outcome + " while resend unlocks",
      async () => {
        const clock = new SimulatedClock(),
          request = vi.fn(async () => {}),
          complete = vi.fn();
        const done = deferred(),
          verify = vi.fn(async () => {
            await done.promise;
          });
        const actor = createActor(createSignIn({ request, verify, complete }), {
          clock,
        }).start();
        const send = (type: "REQUEST" | "VERIFY" | "CHANGE") =>
          actor.send({ type });
        send("REQUEST");
        send("REQUEST");
        await waitFor(actor, (s) => s.matches("code"), { timeout: 500 });
        const tick = () => clock.increment(1000);
        for (let n = 0; n < seconds; n++) tick();
        expect(actor.getSnapshot().context.wait).toBe(45 - seconds);
        send("VERIFY");
        send("CHANGE");
        send("VERIFY");
        for (let n = seconds; n < 46; n++) tick();
        send("REQUEST");
        expect(verify).toHaveBeenCalledOnce();
        expect(request).toHaveBeenCalledOnce();
        if (outcome === "abandon") actor.stop();
        if (outcome === "failure") {
          done.reject(new Error("Expired code"));
          await waitFor(actor, (s) => s.context.error === "Expired code", {
            timeout: 500,
          });
          send("REQUEST");
          send("REQUEST");
          await waitFor(
            actor,
            (s) => s.matches("code") && s.context.wait === 45,
            { timeout: 500 },
          );
          expect(request).toHaveBeenCalledTimes(2);
          send("CHANGE");
          clock.increment(60000);
          expect(actor.getSnapshot().value).toBe("email");
          expect(actor.getSnapshot().context).toEqual({ wait: 0, error: "" });
        } else {
          done.resolve();
          await done.promise;
          await Promise.resolve();
          await Promise.resolve();
        }
        expect(complete).toHaveBeenCalledTimes(outcome === "success" ? 1 : 0);
        actor.stop();
      },
    );
  }
}
