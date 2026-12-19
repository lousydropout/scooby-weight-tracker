import { openDB, type DBSchema } from "idb";
import type { Roster } from "./weigh";
import type { Change } from "./data";
import type { PhotoWrite } from "./gallery";
import type { CareFields } from "./care";

export type DeviceRoster = Roster & { viewer: string };
export type Upload = PhotoWrite & { action: "addPhoto"; requestId: string };
export type Walk = CareFields & { action: "addCare"; requestId: string };
export type EntryBody = Change | Upload | Walk;
export type Pending = { profile: string; body: EntryBody };
export type Checkpoint = {
  id: string;
  profile: string;
  start: number;
  gps: boolean;
  stopped: boolean;
  paused?: boolean;
  value: CareFields;
};
export type Summary = {
  payloadBytes?: number;
  issue?: string;
  id: string;
  label: string;
  profile: string;
  created: number;
};
type Cipher = { iv: Uint8Array<ArrayBuffer>; bytes: ArrayBuffer };
type Device = { id: string; key: CryptoKey; roster: Cipher; locked: boolean };
type Stored = {
  profile: string;
  body: EntryBody;
  file?: { name: string; type: string; lastModified: number };
};
interface LocalDB extends DBSchema {
  device: { key: string; value: Device };
  walks: { key: string; value: Cipher };
  summaries: { key: string; value: Cipher };
  records: { key: string; value: { payload: Cipher; original?: Cipher } };
}
const encoder = new TextEncoder();
function database() {
  return openDB<LocalDB>("scooby-offline", 2, {
    upgrade(db, version) {
      db.createObjectStore("walks");
      if (version >= 1) return;
      db.createObjectStore("device");
      db.createObjectStore("summaries");
      db.createObjectStore("records");
    },
  });
}
async function seal(
  key: CryptoKey,
  id: string,
  value: ArrayBuffer | object,
): Promise<Cipher> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data =
    value instanceof ArrayBuffer
      ? value
      : encoder.encode(JSON.stringify(value));
  const bytes = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode(id) },
    key,
    data,
  );
  return { iv, bytes };
}
function decrypt(key: CryptoKey, id: string, record: Cipher) {
  return crypto.subtle.decrypt(
    { name: "AES-GCM", iv: record.iv, additionalData: encoder.encode(id) },
    key,
    record.bytes,
  );
}
async function read<T>(key: CryptoKey, id: string, record: Cipher): Promise<T> {
  return JSON.parse(new TextDecoder().decode(await decrypt(key, id, record)));
}
const changed = () =>
  new Error("Offline account changed. Reopen Scooby before recording.");
export async function configured() {
  const db = await database();
  try {
    const device = await db.get("device", "current");
    if (!device) return;
    const roster = await read<DeviceRoster>(
      device.key,
      device.id,
      device.roster,
    );
    return { roster, locked: device.locked };
  } finally {
    db.close();
  }
}
export async function enable(roster: DeviceRoster) {
  const key = await crypto.subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
  const id = crypto.randomUUID();
  const device = {
    id,
    key,
    roster: await seal(key, id, roster),
    locked: false,
  };
  const db = await database();
  try {
    await db.add("device", device, "current");
  } finally {
    db.close();
  }
}
// Keep the identity and queue across sign-out, but require a new login before reopening.
export async function setLock(locked: boolean, viewer?: string) {
  const db = await database();
  try {
    const device = await db.get("device", "current");
    if (!device || device.locked === locked) return;
    if (
      !locked &&
      (await read<DeviceRoster>(device.key, device.id, device.roster))
        .viewer !== viewer
    )
      throw changed();
    const tx = db.transaction("device", "readwrite");
    const active = await tx.store.get("current");
    if (active?.id !== device.id) throw changed();
    await tx.store.put({ ...active, locked }, "current");
    await tx.done;
  } finally {
    db.close();
  }
}
async function forOwner<T>(
  viewer: string,
  fn: (db: Awaited<ReturnType<typeof database>>, device: Device) => Promise<T>,
) {
  const db = await database();
  try {
    const device = await db.get("device", "current");
    if (
      !device ||
      device.locked ||
      (await read<DeviceRoster>(device.key, device.id, device.roster))
        .viewer !== viewer
    )
      throw changed();
    return await fn(db, device);
  } finally {
    db.close();
  }
}
export function pending(viewer: string) {
  return forOwner(viewer, async (db, device) => {
    const tx = db.transaction("summaries");
    const [ids, rows] = await Promise.all([
      tx.store.getAllKeys(),
      tx.store.getAll(),
    ]);
    const entries = await Promise.all(
      rows.map((row, i) => read<Summary>(device.key, "summary:" + ids[i], row)),
    );
    return entries.sort((a, b) => a.created - b.created);
  });
}
function details(body: EntryBody) {
  if (body.action === "addPhoto") return "Photo · " + body.day;
  if (body.action === "addCare" && body.kind === "exercise")
    return body.title + " · " + body.day + " " + (body.startTime ?? "");
  if (body.action === "add")
    return (
      body.weight +
      " lb · " +
      new Date(body.at!).toLocaleString() +
      (body.galleryPhoto ? " · Photo" : "")
    );
  throw Error("Only new weigh-ins, exercise and photos can be saved offline.");
}
export function enqueue(viewer: string, profile: string, entry: EntryBody) {
  return forOwner(viewer, async (db, device) => {
    const id = entry.requestId;
    const summary: Summary = {
      id,
      profile,
      created: Date.now(),
      label: details(entry),
    };
    const body = { ...entry };
    const photo =
      body.action === "addPhoto"
        ? body
        : body.action === "add" && body.galleryPhoto
          ? (body.galleryPhoto = { ...body.galleryPhoto })
          : undefined;
    const file = photo?.file;
    if (photo) delete photo.file;
    const value: Stored = {
      profile,
      body,
      file: file && {
        name: file.name,
        type: file.type,
        lastModified: file.lastModified,
      },
    };
    const payload = await seal(device.key, id, value);
    const original = file
      ? await seal(device.key, "file:" + id, await file.arrayBuffer())
      : undefined;
    summary.payloadBytes =
      payload.bytes.byteLength + (original?.bytes.byteLength ?? 0);
    const header = await seal(device.key, "summary:" + id, summary);
    // Never acknowledge a write until both halves have committed together.
    const tx = db.transaction(
      ["device", "records", "summaries", "walks"],
      "readwrite",
    );
    const active = await tx.objectStore("device").get("current");
    if (active?.id !== device.id || active.locked) throw changed();
    await Promise.all([
      tx.objectStore("records").add({ payload, original }, id),
      body.action === "addCare"
        ? tx.objectStore("walks").delete(id)
        : undefined,
      tx.objectStore("summaries").add(header, id),
      tx.done,
    ]);
    return summary;
  });
}
export function load(viewer: string, id: string) {
  return forOwner(viewer, async (db, device) => {
    const record = await db.get("records", id);
    if (!record) return;
    const { profile, body, file } = await read<Stored>(
      device.key,
      id,
      record.payload,
    );
    if (file) {
      const photo =
        body.action === "addPhoto"
          ? body
          : body.action === "add"
            ? body.galleryPhoto
            : undefined;
      if (!photo || !record.original)
        throw Error("Missing offline attachment.");
      const data = await decrypt(device.key, "file:" + id, record.original);
      photo.file = new File([data], file.name, {
        type: file.type,
        lastModified: file.lastModified,
      });
    }
    return { profile, body };
  });
}
export function remove(viewer: string, id: string) {
  return forOwner(viewer, async (db, device) => {
    const tx = db.transaction(["device", "summaries", "records"], "readwrite");
    if ((await tx.objectStore("device").get("current"))?.id !== device.id)
      throw changed();
    await Promise.all([
      tx.objectStore("summaries").delete(id),
      tx.objectStore("records").delete(id),
      tx.done,
    ]);
  });
}
export function disable(viewer: string) {
  return forOwner(viewer, async (db, device) => {
    const tx = db.transaction(["device", "records", "walks"], "readwrite");
    if ((await tx.objectStore("device").get("current"))?.id !== device.id)
      throw changed();
    if (
      (await tx.objectStore("records").count()) ||
      (await tx.objectStore("walks").count())
    )
      throw Error(
        "Sync or discard pending recordings before turning off offline recording.",
      );
    await tx.objectStore("device").delete("current");
    await tx.done;
  });
}

// Store only names and identifiers needed to fill the recording forms.
export function updateRoster(next: DeviceRoster) {
  return forOwner(next.viewer, async (db, device) => {
    const roster = await seal(device.key, device.id, next);
    const tx = db.transaction("device", "readwrite");
    const active = await tx.store.get("current");
    if (active?.id !== device.id || active.locked) throw changed();
    await tx.store.put({ ...active, roster }, "current");
    await tx.done;
  });
}

// Checkpoints contain elapsed time and per-interval totals only. They never
// enter the sync queue until the user reviews and saves a session.
export function checkpoints(viewer: string) {
  return forOwner(viewer, async (db, device) => {
    const tx = db.transaction("walks");
    const [keys, values] = await Promise.all([
      tx.store.getAllKeys(),
      tx.store.getAll(),
    ]);
    return Promise.all(
      values.map((value, i) =>
        read<Checkpoint>(device.key, "walk:" + keys[i], value),
      ),
    );
  });
}
export function checkpoint(viewer: string, id: string, walk?: Checkpoint) {
  return forOwner(viewer, async (db, device) => {
    const sealed = walk && (await seal(device.key, "walk:" + id, walk));
    const tx = db.transaction(["device", "walks", "records"], "readwrite");
    const active = await tx.objectStore("device").get("current");
    if (active?.id !== device.id || active.locked) throw changed();
    if (!sealed) await tx.objectStore("walks").delete(id);
    else if (!(await tx.objectStore("records").count(id)))
      await tx.objectStore("walks").put(sealed, id);
    await tx.done;
  });
}

// A conflict on one entry must not prevent a different walk from syncing.
export function flag(viewer: string, item: Summary) {
  return forOwner(viewer, async (db, device) => {
    const cipher = await seal(device.key, "summary:" + item.id, item);
    const tx = db.transaction(["device", "summaries"], "readwrite");
    const active = await tx.objectStore("device").get("current");
    const store = tx.objectStore("summaries");
    if (
      active?.id !== device.id ||
      active.locked ||
      !(await store.count(item.id))
    )
      throw changed();
    await store.put(cipher, item.id);
    await tx.done;
  });
}
