// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import {
  createActor,
  SimulatedClock,
  type EventFrom,
  fromPromise,
} from "xstate";
import { getShortestPaths, getSimplePaths } from "xstate/graph";
import { profileMachine } from "../src/flows/profile";
import { draftMachine, noticeMachine } from "../src/flows/weights";
import { galleryEditMachine } from "../src/flows/galleryEdit";
import { downloadMachine } from "../src/flows/job";
import { pushMachine } from "../src/flows/push";
import * as api from "../src/api";
import { reading } from "./fixtures";

// Enumerate user actions without starting devices or I/O. Replay the generated
// paths against actors with stalled services and test invariants at each step.
// Completion / failure races are exercised separately with controlled promises.
const blocked = <T>() => new Promise<T>(() => {});
const input = { profile: "scooby", viewer: "vincent", offline: false };
const weight = {
  profile: "scooby",
  target: "scooby",
  change: { action: "add", requestId: "one", weight: "15" },
} as const;
const profileEvents: EventFrom<typeof profileMachine>[] = [
  { type: "REFRESH" },
  { type: "SWITCH", destination: "jackie" },
  { type: "CREATE", create: { name: "Mochi", token: "one" } },
  {
    type: "CHANGE",
    change: {
      action: "archivePet",
      id: "scooby",
      requestId: "two",
      version: 1,
    },
  },
  { type: "WEIGHT", weight },
  { type: "LOGOUT" },
];
const states = (s: { value: unknown }) => JSON.stringify(s.value);
const profiles = getSimplePaths(profileMachine, {
  input,
  events: profileEvents,
  serializeState: states,
  limit: 100,
});
it("covers every foreground operation both directly and during refresh", () => {
  for (const event of profileEvents.slice(1)) {
    const paths = profiles.filter(
      (p) => p.steps.at(-1)?.event.type === event.type,
    );
    expect(paths.map((p) => p.steps.length).sort()).toEqual([2, 3]);
  }
});
for (const path of profiles.filter((p) => !p.state.matches("available"))) {
  it(
    "locks other operations during " +
      path.steps
        .slice(1)
        .map((s) => s.event.type)
        .join(" → "),
    () => {
      const history = vi
        .spyOn(api, "history")
        .mockImplementation(() => blocked());
      const add = vi.spyOn(api, "addPet").mockImplementation(() => blocked());
      const edit = vi
        .spyOn(api, "changePet")
        .mockImplementation(() => blocked());
      const save = vi.spyOn(api, "save").mockImplementation(() => blocked());
      const logout = vi.fn();
      const actor = createActor(
        profileMachine.provide({ actions: { logout } }),
        { input },
      ).start();
      for (const step of path.steps.slice(1)) actor.send(step.event);
      const calls = () =>
        [history, add, edit, save, logout].map((fn) => fn.mock.calls.length);
      const first = calls();
      expect(first.reduce((a, b) => a + b, 0)).toBe(path.steps.length - 1);
      for (const event of profileEvents) actor.send(event);
      expect(calls()).toEqual(first);
      expect(actor.getSnapshot().value).toEqual(path.state.value);
      actor.stop();
    },
  );
}

const notices = getShortestPaths(noticeMachine, {
  input: {},
  events: [
    { type: "SHOW", notice: { text: "Saved" } },
    { type: "SHOW", notice: { text: "Deleted", undo: reading() } },
    { type: "DISMISS" },
    { type: "UNDO" },
  ],
  serializeState: states,
  limit: 20,
});
for (const path of notices) {
  it(
    "allows exactly one undo only in " + path.state.value + " when eligible",
    () => {
      const restore = vi.fn();
      const clock = new SimulatedClock();
      const actor = createActor(
        noticeMachine.provide({ actions: { restore } }),
        { input: {}, clock },
      ).start();
      for (const step of path.steps.slice(1)) actor.send(step.event);
      clock.increment(9999);
      actor.send({ type: "UNDO" });
      actor.send({ type: "UNDO" });
      expect(restore).toHaveBeenCalledTimes(
        path.state.value === "undoable" ? 1 : 0,
      );
      actor.stop();
    },
  );
}

it("all reachable editor states block submission until photo preparation finishes", () => {
  const submit = { type: "VALID", submission: weight } as const;
  const paths = getShortestPaths(draftMachine, {
    events: [{ type: "PREPARE" }, { type: "PREPARED" }, submit],
    serializeState: states,
  });
  expect(paths).toHaveLength(2);
  for (const path of paths) {
    const commit = vi.fn();
    const actor = createActor(
      draftMachine.provide({ actions: { commit } }),
    ).start();
    for (const step of path.steps.slice(1)) actor.send(step.event);
    actor.send(submit);
    expect(commit).toHaveBeenCalledTimes(path.state.matches("editing") ? 1 : 0);
    actor.stop();
  }
});

const galleryInput = {
  profile: "scooby",
  id: "first",
  version: 3,
  sync: async () => {},
};
const deleting = {
  type: "SAVE",
  update: { action: "deletePhoto" },
  requestId: "delete",
} as const;
const gallery = getSimplePaths(galleryEditMachine, {
  input: galleryInput,
  events: [
    { type: "ASK_DELETE" },
    { type: "KEEP" },
    { type: "PICK", file: new File(["test"], "x.jpg") },
    deleting,
    {
      type: "SAVE",
      update: { action: "favoritePhoto", favorite: true },
      requestId: "favorite",
    },
  ],
  serializeState: states,
  limit: 50,
});
it("no generated photo path can delete without first confirming", () => {
  let deleted = 0;
  for (const path of gallery) {
    const write = vi
      .spyOn(api, "changePhoto")
      .mockImplementation(() => blocked());
    const actor = createActor(
      galleryEditMachine.provide({
        actors: {
          prepare: fromPromise(async () =>
            blocked<import("../src/gallery").Prepared>(),
          ),
        },
      }),
      { input: galleryInput },
    ).start();
    for (const step of path.steps.slice(1)) actor.send(step.event);
    if (path.state.matches("saving")) {
      actor.send(deleting);
      expect(write).toHaveBeenCalledOnce();
      if (
        (write.mock.calls[0][1] as { action: string }).action === "deletePhoto"
      ) {
        deleted++;
        expect(path.steps.at(-2)?.event.type).toBe("ASK_DELETE");
      }
    } else expect(write).not.toHaveBeenCalled();
    actor.stop();
    write.mockRestore();
  }
  expect(deleted).toBeGreaterThan(0);
});

it("a search or archive can be cancelled at every generated progress step", () => {
  const run = vi.fn(() => blocked<Blob>());
  const paths = getShortestPaths(downloadMachine, {
    events: [
      { type: "START", run },
      { type: "PROGRESS", value: 1 },
      { type: "PROGRESS", value: 2 },
      { type: "CANCEL" },
    ],
    serializeState: (s) => s.value + "-" + s.context.progress,
    limit: 25,
  });
  const active = paths.filter((p) => p.state.matches("running"));
  expect(active).toHaveLength(3);
  for (const path of active) {
    run.mockClear();
    const actor = createActor(downloadMachine).start();
    for (const step of path.steps.slice(1)) actor.send(step.event);
    actor.send({ type: "START", run });
    expect(run).toHaveBeenCalledOnce();
    actor.send({ type: "CANCEL" });
    expect(actor.getSnapshot().value).toBe("idle");
    expect(actor.getSnapshot().context).toMatchObject({
      progress: 0,
      work: undefined,
    });
    actor.stop();
  }
});

it("permission prompts and subscriptions are unreachable without a user action", () => {
  for (const supported of [false, true]) {
    for (const granted of [false, true]) {
      const paths = getShortestPaths(pushMachine, {
        input: { supported, granted },
        events: [
          { type: "CHECK", granted: true },
          { type: "CHECK", granted: false },
          { type: "TOGGLE" },
        ],
        serializeState: states,
      });
      for (const path of paths) {
        if (!supported) expect(path.state.matches("unsupported")).toBe(true);
        if (["requesting", "enabling", "disabling"].includes(path.state.value))
          expect(path.steps.at(-1)?.event.type).toBe("TOGGLE");
      }
    }
  }
});
