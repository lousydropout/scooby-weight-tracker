import {
  fields,
  localInput,
  newest,
  type Change,
  type Reading,
  type HistoryPage,
} from "../../web/src/data.ts";
import { measurement, type Selection } from "../../web/src/weigh.ts";
import { dayOf, type Prepared } from "../../web/src/gallery.ts";
import { ServiceError } from "./client";

export type Write = { target: string; change: Change };
export type Cache = {
  owner: string;
  pages: Record<string, HistoryPage>;
  pending: Write[];
};
export const blank = (owner: string): Cache => ({
  owner,
  pages: {},
  pending: [],
});
export function cachePage(c: Cache, p: HistoryPage) {
  if (p.viewer !== c.owner) throw new Error("Different member");
  const pages = { ...c.pages };
  for (const [id, page] of Object.entries(pages)) {
    pages[id] = { ...page, pets: p.pets, profiles: p.profiles };
  }
  pages[p.profile] = p;
  return { ...c, pages };
}
export function makeWrite(
  selection: Selection,
  weight: string,
  combined: string,
  human: string,
  at: Date,
  note: string,
  requestId: string,
  photo?: Prepared,
  original?: Reading,
): Write {
  if (!Number.isFinite(+at) || +at > Date.now())
    throw new Error("Choose a valid time in the past.");
  if (note.trim().length > 500)
    throw new Error("Notes can have up to 500 characters.");
  const m = measurement(selection, weight, combined, human);
  const normalized = fields(m.weight, localInput(at), note, original);
  return {
    target: m.target,
    change: {
      ...normalized,
      at:
        original && localInput(at) === localInput(new Date(original.at))
          ? original.at
          : at.toISOString(),
      requestId,
      action: original ? "edit" : "add",
      id: original?.id,
      version: original?.version,
      pair: m.pair,
      galleryPhoto: photo
        ? { ...photo, day: dayOf(at), caption: "" }
        : undefined,
    },
  };
}
export function enqueue(c: Cache, w: Write) {
  const p = Object.values(c.pages)[0];
  if (!p?.profiles.includes(w.target)) throw new Error("Unknown tracker");
  if (c.pending.some((x) => x.change.requestId === w.change.requestId))
    return c;
  if (
    w.change.id &&
    c.pending.some((x) => x.target === w.target && x.change.id === w.change.id)
  )
    throw new Error("This reading already has a pending change.");
  return { ...c, pending: [...c.pending, w] };
}
export function discard(c: Cache, id: string) {
  return { ...c, pending: c.pending.filter((x) => x.change.requestId !== id) };
}
export const isExpired = (e: unknown) =>
  e instanceof ServiceError && [401, 403].includes(e.status);
export const offline = (e: unknown) =>
  e instanceof ServiceError &&
  (e.status === 0 || e.status >= 500 || e.status === 429);

// Persist the outbox before sending. A process exit between POST and local
// confirmation replays the same UUID, including for paired/photo transactions.
export async function drain(
  c: Cache,
  send: (w: Write) => Promise<Reading>,
  persist: (next: Cache) => Promise<void>,
) {
  let current = c;
  for (const w of c.pending) {
    const row = await send(w);
    let next = discard(current, w.change.requestId);
    const page = next.pages[w.target];
    if (page)
      next = cachePage(next, {
        ...page,
        records: [row, ...page.records.filter((r) => r.id !== row.id)].sort(
          newest,
        ),
      });
    await persist(next);
    current = next;
  }
  return current;
}
export function plot(rows: Reading[], width: number, height: number) {
  const data = rows
    .filter((x) => !x.deleted)
    .slice()
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  if (!data.length) return [];
  const times = data.map((v) => Date.parse(v.at)),
    vals = data.map((v) => Number(v.weight));
  const span = times[times.length - 1] - times[0],
    low = Math.min(...vals),
    range = Math.max(...vals) - low;
  return data.map((row, i) => ({
    row,
    x: !span ? width / 2 : 8 + ((width - 16) * (times[i] - times[0])) / span,
    y: !range
      ? height / 2
      : height - 10 - ((height - 20) * (vals[i] - low)) / range,
  }));
}
