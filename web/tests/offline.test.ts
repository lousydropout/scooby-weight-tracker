import "fake-indexeddb/auto";
import { deleteDB, openDB } from "idb";
import { afterEach, expect, it, vi } from "vitest";
import { createActor, fromPromise, SimulatedClock, waitFor } from "xstate";
import * as disk from "../src/offlineStore";
import { ApiError, clearAccess, syncRecording } from "../src/api";
import { problem, offlineMachine, syncFirst } from "../src/flows/offline";
const dbName = "scooby-offline";
const viewer = "vincent",
  profile = "scooby";
const roster = {
  viewer,
  profiles: [profile, viewer],
  pets: { scooby: "Scooby" },
};
const weight = {
  action: "add",
  requestId: "weight",
  weight: "34.2",
  at: "2026-01-01T00:00:00Z",
  note: "Private note",
} as const;
const file = new File(["Original bytes"], "family.jpg", {
  type: "image/jpeg",
  lastModified: 777,
});
const picture = {
  file,
  day: "2026-01-01",
  caption: "Private caption",
  jpeg: "jpeg",
  thumb: "thumb",
  captured: "",
};
const upload: disk.Upload = {
  ...picture,
  action: "addPhoto",
  requestId: "photo",
};
const walk: disk.Walk = {
  action: "addCare",
  requestId: "walk",
  kind: "exercise",
  day: picture.day,
  title: "Walk",
  seconds: 320,
  startTime: "09:11",
  due: "",
  note: "",
  repeatDays: 0,
  splits: { second: 10, meters: [220, 90] },
};
const signal = () => new AbortController().signal;
afterEach(async () => {
  clearAccess();
  await deleteDB(dbName);
});
it("keeps private fields and original bytes out of the clear, and restores each type", async () => {
  expect(await disk.configured()).toBeUndefined();
  await disk.setLock(true);
  await disk.enable(roster);
  expect(await disk.configured()).toEqual({ roster, locked: false });
  const renamed = { ...roster, pets: { scooby: "New name" } };
  await disk.updateRoster(renamed);
  expect((await disk.configured())?.roster).toEqual(renamed);
  const entry = { ...weight, galleryPhoto: picture };
  await disk.enqueue(viewer, profile, entry);
  await disk.enqueue(viewer, profile, upload);
  await disk.enqueue(viewer, profile, walk);
  expect((await disk.pending(viewer)).map((x) => x.label)).toEqual(
    expect.arrayContaining([
      expect.stringContaining("Photo ·"),
      expect.stringContaining("34.2 lb"),
      expect.stringContaining("Walk ·"),
    ]),
  );
  expect((await disk.load(viewer, "walk"))?.body).toEqual(walk);
  const db = await openDB(dbName);
  const device = await db.get("device", "current"),
    record = await db.get("records", "photo");
  expect(device.key.extractable).toBe(false);
  expect(
    JSON.stringify([device, record, await db.getAll("summaries")]),
  ).not.toMatch(/vincent|family.jpg|Private|Walk|scooby/i);
  expect(new TextDecoder().decode(record.original.bytes)).not.toContain(
    "Original bytes",
  );
  expect(record.original.iv).not.toEqual(record.payload.iv);
  db.close();
  for (const id of ["weight", "photo"]) {
    const body = (await disk.load(viewer, id))!.body;
    const photo =
      body.action === "addPhoto"
        ? body
        : body.action === "add"
          ? body.galleryPhoto
          : undefined;
    expect(photo?.file).toMatchObject({
      name: file.name,
      type: file.type,
      lastModified: 777,
    });
    expect(await photo?.file?.text()).toBe("Original bytes");
    expect(photo?.caption).toEqual(picture.caption);
  }
  expect(picture.file).toBe(file);
});
it("rejects duplicates, edits, wrong owners and accidental erasure", async () => {
  await disk.enable(roster);
  await expect(disk.enable({ ...roster, viewer: "jackie" })).rejects.toThrow();
  await expect(
    disk.enqueue(viewer, profile, { ...weight, action: "edit" }),
  ).rejects.toThrow(/Only new/);
  await disk.enqueue(viewer, profile, weight);
  await expect(disk.enqueue(viewer, profile, weight)).rejects.toThrow();
  await expect(disk.disable(viewer)).rejects.toThrow(/Sync or discard/);
  await expect(disk.remove("jackie", "weight")).rejects.toThrow(/changed/);
  await disk.setLock(true);
  await disk.setLock(true);
  await expect(disk.pending(viewer)).rejects.toThrow(/changed/);
  await expect(disk.setLock(false, "jackie")).rejects.toThrow(/changed/);
  await disk.setLock(false, viewer);
  expect(await disk.pending(viewer)).toHaveLength(1);
  await disk.remove(viewer, "weight");
  expect(await disk.load(viewer, "weight")).toBeUndefined();
  await disk.disable(viewer);
  expect(await disk.configured()).toBeUndefined();
});
it("detects lost or substituted attachments and does not drop a damaged recording", async () => {
  await disk.enable(roster);
  await disk.enqueue(viewer, profile, upload);
  const db = await openDB(dbName);
  const value = await db.get("records", "photo");
  await db.put("records", { ...value, original: value.payload }, "photo");
  await expect(disk.load(viewer, "photo")).rejects.toThrow();
  await db.put("records", { payload: value.payload }, "photo");
  db.close();
  await expect(syncFirst(viewer, signal())).rejects.toThrow(/attachment/);
  expect(await disk.pending(viewer)).toHaveLength(1);
});
function replies(...results: unknown[]) {
  const fetch = vi.fn(async (_url: string, _init: RequestInit) => {
    const next = results.shift();
    if (next instanceof Error) throw next;
    if (typeof next === "function") return next();
    return next instanceof Response ? next : Response.json(next);
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}
const token = { token: "pinned", expiresIn: 3600 };
it("keeps entries until confirmation and replays the same ID after a missing response", async () => {
  await disk.enable(roster);
  await disk.enqueue(viewer, profile, weight);
  const http = replies(
    token,
    roster,
    new TypeError(),
    token,
    roster,
    {},
    token,
    roster,
    { record: { id: "confirmed" } },
  );
  await expect(syncFirst(viewer, signal())).rejects.toMatchObject({
    status: 0,
  });
  await expect(syncFirst(viewer, signal())).rejects.toMatchObject({
    status: 502,
  });
  expect(await disk.pending(viewer)).toHaveLength(1);
  expect((await syncFirst(viewer, signal()))?.id).toBe("weight");
  expect(await syncFirst(viewer, signal())).toBeUndefined();
  expect(
    [2, 5, 8].map((i) => JSON.parse(String(http.mock.calls[i][1].body))),
  ).toEqual([weight, weight, weight]);
});
it.each([upload, { ...weight, galleryPhoto: picture }])(
  "replays an original with checksum verification for $action",
  async (body) => {
    const http = replies(
      token,
      roster,
      { url: "https://mock.invalid/put", checksum: "sum" },
      new Response(null, { status: 412 }),
      { image: { id: "p" }, record: { id: "r" } },
    );
    await syncRecording(viewer, { profile, body }, signal());
    expect(http.mock.calls[3][1]).toMatchObject({
      method: "PUT",
      credentials: "omit",
      body: file,
    });
    const payload = JSON.parse(String(http.mock.calls[4][1].body));
    expect((payload.galleryPhoto ?? payload).original).toMatchObject({
      filename: file.name,
      size: file.size,
      sha256: expect.stringMatching(/^[a-f0-9]{64}$/),
    });
    expect(http.mock.calls[4][1].headers).toMatchObject({
      Authorization: "Bearer pinned",
    });
  },
);
it("checks account, archived profiles, pairing and logout before writing", async () => {
  const pair = {
    pet: profile,
    person: "jackie",
    human: "110",
    combined: "150",
  };
  const http = replies(
    token,
    { ...roster, viewer: "jackie" },
    token,
    { ...roster, petDetails: { scooby: { archived: true } } },
    token,
    roster,
    token,
    () => {
      clearAccess();
      return Response.json(roster);
    },
  );
  for (const [i, status] of [403, 409, 409, 409].entries()) {
    await expect(
      syncRecording(
        viewer,
        { profile, body: i === 2 ? { ...weight, pair } : weight },
        signal(),
      ),
    ).rejects.toMatchObject({ status });
  }
  expect(http).toHaveBeenCalledTimes(8);
});
it("requires explicit exercise and photo confirmation and refuses other offline actions", async () => {
  replies(
    token,
    roster,
    {},
    token,
    roster,
    { care: { id: "yes" } },
    token,
    roster,
    {},
    token,
    roster,
  );
  const send = (body: disk.EntryBody) =>
    syncRecording(viewer, { profile, body }, signal());
  await expect(send(walk)).rejects.toMatchObject({ status: 502 });
  await send(walk);
  await expect(send({ ...upload, file: undefined })).rejects.toMatchObject({
    status: 502,
  });
  await expect(send({ ...weight, action: "delete" })).rejects.toMatchObject({
    status: 400,
  });
});
it("explains permanent conflicts separately from transient failures", () => {
  for (const code of [401, 403])
    expect(problem(new ApiError("", code))).toMatch(/Sign in/);
  for (const code of [404, 409])
    expect(problem(new ApiError("", code))).toMatch(/conflict/);
  for (const code of [0, 429, 500])
    expect(problem(new ApiError("", code))).toMatch(/interrupted/);
  expect(problem(new ApiError("Invalid", 400))).toBe("Invalid");
  expect(problem(Error())).toMatch(/offline queue/);
});
it("bounds exponential retries, waits for manual retry, then drains and stops", async () => {
  const clock = new SimulatedClock(),
    confirmed = vi.fn();
  const run = vi
    .fn<() => Promise<disk.Summary | undefined>>()
    .mockRejectedValue(new ApiError("", 503));
  const actor = createActor(
    offlineMachine.provide({
      actors: { write: fromPromise(run) },
      actions: { processed: confirmed },
    }),
    { clock },
  ).start();
  actor.send({ type: "SYNC", viewer });
  for (const delay of [2000, 8000, 30000]) {
    await waitFor(actor, (s) => s.matches("waiting"));
    clock.increment(delay - 1);
    expect(actor.getSnapshot().matches("waiting")).toBe(true);
    clock.increment(1);
  }
  await waitFor(actor, (s) => s.matches("blocked"));
  clock.increment(60000);
  expect(run).toHaveBeenCalledTimes(4);
  run
    .mockResolvedValueOnce({ id: "one", label: "Item", profile, created: 1 })
    .mockResolvedValueOnce(undefined);
  actor.send({ type: "RETRY" });
  await waitFor(actor, (s) => s.matches("idle"));
  expect(confirmed).toHaveBeenCalledOnce();
  actor.send({ type: "SYNC", viewer });
  await waitFor(actor, (s) => s.matches("waiting"));
  actor.send({ type: "RETRY" });
  actor.send({ type: "STOP" });
  clock.increment(60000);
  expect(actor.getSnapshot().context).toEqual({
    rescan: false,
    viewer: "",
    attempt: 0,
    error: "",
  });
  actor.stop();
});

const progress: disk.Checkpoint = {
  id: "walk",
  profile,
  start: 1767316200000,
  gps: true,
  stopped: false,
  value: walk,
};
it("keeps interrupted sessions separate from the outbox and moves a reviewed session atomically", async () => {
  await disk.enable(roster);
  await disk.checkpoint(viewer, "walk", progress);
  expect(await disk.pending(viewer)).toEqual([]);
  expect(await disk.checkpoints(viewer)).toEqual([progress]);
  await expect(disk.disable(viewer)).rejects.toThrow(/Sync or discard/);
  await expect(disk.checkpoints("jackie")).rejects.toThrow(/changed/);
  await disk.checkpoint(viewer, "walk", { ...progress, stopped: true });
  expect((await disk.checkpoints(viewer))[0].stopped).toBe(true);
  await disk.enqueue(viewer, profile, walk);
  await disk.checkpoint(viewer, "walk", progress);
  expect(await disk.checkpoints(viewer)).toEqual([]);
  expect(await disk.pending(viewer)).toHaveLength(1);
  expect((await disk.load(viewer, "walk"))?.body).toEqual(walk);
});
it("upgrades the original database and allows explicit draft discard", async () => {
  const db = await openDB(dbName, 1, {
    upgrade(db) {
      for (const table of ["records", "summaries", "device"])
        db.createObjectStore(table);
    },
  });
  db.close();
  await disk.enable(roster);
  await disk.checkpoint(viewer, "walk", progress);
  await disk.checkpoint(viewer, "walk");
  await disk.disable(viewer);
  expect(await disk.configured()).toBeUndefined();
});
it("holds a conflicting weigh-in while other entries sync, retaining the original until confirmation", async () => {
  await disk.enable(roster);
  const clock = vi.spyOn(Date, "now").mockReturnValue(1000);
  const first = await disk.enqueue(viewer, profile, weight);
  clock.mockRestore();
  await disk.enqueue(viewer, profile, walk);
  const http = replies(
    token,
    roster,
    Response.json({}, { status: 409 }),
    token,
    roster,
    { care: { id: "walk" } },
    token,
    roster,
    { record: { id: "saved" } },
  );
  const conflict = await syncFirst(viewer, signal());
  expect(conflict?.id).toBe(first.id);
  expect(conflict?.issue).toMatch(/conflict/);
  expect((await syncFirst(viewer, signal()))?.id).toBe("walk");
  expect(await syncFirst(viewer, signal())).toBeUndefined();
  expect(await disk.pending(viewer)).toEqual([conflict]);
  await disk.flag(viewer, first);
  await syncFirst(viewer, signal());
  expect(http.mock.calls[2][1].body).toEqual(http.mock.calls[8][1].body);
  expect(await disk.pending(viewer)).toEqual([]);
  await expect(disk.flag(viewer, first)).rejects.toThrow(/changed/);
});
it("does not report a save if storage fills while reading the original", async () => {
  await disk.enable(roster);
  const failing = new File(["bytes"], "sample.jpg");
  vi.spyOn(failing, "arrayBuffer").mockRejectedValue(
    new DOMException("Full", "QuotaExceededError"),
  );
  await expect(
    disk.enqueue(viewer, profile, { ...upload, file: failing }),
  ).rejects.toMatchObject({ name: "QuotaExceededError" });
  expect(await disk.pending(viewer)).toHaveLength(0);
  expect(await disk.load(viewer, upload.requestId)).toBeUndefined();
});

it("rolls back both halves and keeps the walk checkpoint on a failed storage transaction", async () => {
  await disk.enable(roster);
  await disk.checkpoint(viewer, "walk", progress);
  const add = IDBObjectStore.prototype.add;
  const writes = vi
    .spyOn(IDBObjectStore.prototype, "add")
    .mockImplementation(function (this: IDBObjectStore, value, key) {
      const result = add.call(this, value, key);
      if (this.name === "summaries") this.transaction.abort();
      return result;
    });
  await expect(disk.enqueue(viewer, profile, walk)).rejects.toThrow();
  writes.mockRestore();
  expect(await disk.pending(viewer)).toEqual([]);
  expect(await disk.load(viewer, walk.requestId)).toBeUndefined();
  expect(await disk.checkpoints(viewer)).toEqual([progress]);
});
