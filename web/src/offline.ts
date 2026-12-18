import { createEffect, createSignal, onSettled, createContext } from "solid-js";
import { createMachineActor, watch } from "./reactive";
import { offlineMachine } from "./flows/offline";
import * as disk from "./offlineStore";
import type { HistoryPage } from "./data";
export type Queue = (profile: string, entry: disk.EntryBody) => Promise<void>;
export const QueueContext = createContext<() => Queue | undefined>(
  () => undefined,
);

function publicRoster(page: HistoryPage): disk.DeviceRoster {
  const profiles = page.profiles.filter(
    (id) => !page.petDetails?.[id]?.archived,
  );
  const pets = Object.fromEntries(
    Object.entries(page.pets)
      .filter(([id]) => profiles.includes(id))
      .map(([id, name]) => [id, page.petDetails?.[id]?.name ?? name]),
  );
  return { profiles, pets, viewer: page.viewer };
}
export function createOffline(
  page: () => HistoryPage | undefined,
  state: () => string,
  open: () => void,
) {
  const [online, connected] = createSignal(navigator.onLine);
  const [owner, setOwner] = createSignal<disk.DeviceRoster>();
  const [walks, setWalks] = createSignal<disk.Checkpoint[]>([]);
  const [items, setItems] = createSignal<disk.Summary[]>([]);
  const [problem, report] = createSignal("");
  const [opened, show] = createSignal(false);

  const [confirmed, setConfirmed] = createSignal<number>();
  const [refresh, changed] = createSignal(0);
  let epoch = 0;
  let updates = Promise.resolve();
  function remember(next: disk.DeviceRoster) {
    const current = epoch;
    updates = updates
      .then(async () => {
        if (
          current !== epoch ||
          owner()?.viewer !== next.viewer ||
          JSON.stringify(owner()) === JSON.stringify(next)
        )
          return;
        await disk.updateRoster(next);
        if (current === epoch) setOwner(next);
      })
      .catch(() => {
        if (current === epoch)
          report(
            "Couldn’t update offline profiles. Reconnect and refresh to try again.",
          );
      });
    return updates;
  }
  const [sync, send] = createMachineActor(
    offlineMachine.provide({
      actions: {
        processed: (_, item) => {
          if (item.issue) {
            setItems((list) =>
              list.map((entry) => (entry.id === item.id ? item : entry)),
            );
            return;
          }
          setItems((list) => list.filter((i) => i.id !== item.id));
          setConfirmed(Date.now());
          changed((n) => n + 1);
        },
      },
    }),
  );
  const busy = () => sync().matches("sending");
  function start() {
    const user = page()?.viewer;
    if (
      user &&
      owner()?.viewer === user &&
      state() === "ready" &&
      online() &&
      items().length
    )
      send({ type: "SYNC", viewer: user });
  }
  async function readSettings(user?: string, session?: string) {
    const current = epoch;
    if (typeof indexedDB === "undefined") return;
    try {
      const found = await disk.configured();
      if (current !== epoch || !found) return;
      const same = user === found.roster.viewer;
      if (session === "login" || (user && !same)) {
        await disk.setLock(true);
        if (user && !same)
          report(
            "Offline storage is set up for another family member. Sign in as that person to manage it.",
          );
        return;
      }
      if (!same && (session !== "failed" || found.locked)) return;
      if (same && found.locked) await disk.setLock(false, user);
      const [entries, drafts] = await Promise.all([
        disk.pending(found.roster.viewer),
        disk.checkpoints(found.roster.viewer),
      ]);
      if (current !== epoch) return;
      setOwner(found.roster);
      setWalks(drafts);
      setItems(entries);
      if (same && navigator.onLine)
        void warm().catch(() => {
          if (current === epoch)
            report("Reopen Scooby online to finish downloading offline tools.");
        });
      if (same && entries.length && navigator.onLine)
        send({ type: "SYNC", viewer: found.roster.viewer });
    } catch {
      if (current === epoch)
        report(
          "Couldn’t open offline storage. Check browser storage permissions and space.",
        );
    }
  }
  function connect() {
    connected(true);
    if (state() === "failed" && owner() && !opened()) open();
    else if (state() === "ready" && owner() && items().length)
      send({ type: "SYNC", viewer: owner()!.viewer });
  }
  function disconnect() {
    connected(false);
    send({ type: "STOP" });
  }
  onSettled(() => {
    window.addEventListener("online", connect);
    window.addEventListener("offline", disconnect);
    return () => {
      epoch++;
      window.removeEventListener("online", connect);
      window.removeEventListener("offline", disconnect);
    };
  });
  createEffect(
    watch(() => [page()?.viewer, state()]),
    ([user, session]) => {
      epoch++;
      send({ type: "STOP" });
      setConfirmed(undefined);
      setOwner(undefined);
      setItems([]);
      setWalks([]);
      show(false);
      report("");
      if (session === "ready" || session === "failed" || session === "login")
        void readSettings(user, session);
    },
  );
  async function warm() {
    // Cache the optional editors and EXIF parser while connectivity is available.
    if (import.meta.env.PROD && !navigator.serviceWorker?.controller)
      throw Error(
        "The app is still downloading. Reopen Scooby online and try again.",
      );
    await Promise.all([import("./OfflinePanel"), import("exifr")]);
  }
  async function enable() {
    const active = page();
    if (!active || !online())
      throw Error("Connect and sign in to set up offline recording.");
    await warm();
    const roster = publicRoster(active);
    if (active.viewer !== page()?.viewer) throw Error("Sign in again.");
    const current = epoch;
    await disk.enable(roster);
    if (current !== epoch) {
      await disk.setLock(true);
      return;
    }
    setOwner(roster);
    report("");
  }
  let writing = Promise.resolve();
  function checkpoint(id: string, walk?: disk.Checkpoint) {
    const current = epoch;
    const viewer = owner()?.viewer;
    const next = writing.then(async () => {
      if (!viewer || epoch !== current) return;
      await disk.checkpoint(viewer, id, walk);
      if (current === epoch)
        setWalks((list) => [
          ...list.filter((w) => w.id !== id),
          ...(walk ? [walk] : []),
        ]);
    });
    writing = next.catch(() => {});
    return next;
  }
  const queue: Queue = async (profile, body) => {
    const local = owner();
    if (!local || !local.profiles.includes(profile))
      throw Error("Enable offline recording for this profile first.");
    const current = epoch;
    let item: disk.Summary;
    try {
      if (body.action === "addCare") await writing;
      item = await disk.enqueue(local.viewer, profile, body);
    } catch {
      throw Error("Not saved. Check device storage and try again.");
    }
    if (current !== epoch) return;
    if (body.action === "addCare")
      setWalks((list) => list.filter((w) => w.id !== item.id));
    setItems((entries) => [...entries, item]);
    if (online() && state() === "ready")
      send({ type: "SYNC", viewer: local.viewer });
  };
  return {
    online,
    walks,
    checkpoint,
    remember,
    owner,
    items,
    opened,
    show,
    queue,
    enable,
    busy,
    refresh,
    available: () => !!owner() && !online(),
    error: () => problem() || sync().context.error,
    confirmed,
    attempt: () => sync().context.attempt,
    blocked: () => sync().matches("blocked"),
    waiting: () => sync().matches("waiting"),
    retry: () => {
      if (sync().matches("blocked") || sync().matches("waiting"))
        send({ type: "RETRY" });
      else start();
    },
    async retryOne(item: disk.Summary) {
      if (busy()) return;
      const current = epoch;
      const ready = { ...item, issue: undefined };
      await disk.flag(owner()!.viewer, ready);
      if (current !== epoch) return;
      setItems((list) =>
        list.map((entry) => (entry.id === item.id ? ready : entry)),
      );
      if (state() === "ready" && online())
        send({ type: "SYNC", viewer: owner()!.viewer });
    },
    async discard(id: string) {
      if (busy()) return;
      send({ type: "STOP" });
      const current = epoch;
      const viewer = owner()!.viewer;
      await disk.remove(viewer, id);
      const rest = await disk.pending(viewer);
      if (current !== epoch) return;
      setItems(rest);
      if (rest.length && online() && state() === "ready")
        send({ type: "SYNC", viewer });
    },
    async disable() {
      const current = epoch;
      await disk.disable(owner()!.viewer);
      if (current !== epoch) return;
      report("");
      send({ type: "STOP" });
      setConfirmed(undefined);
      setOwner(undefined);
      setItems([]);
      setWalks([]);
    },
    close() {
      show(false);
      if (online() && state() === "failed") open();
    },
  };
}
export type Offline = ReturnType<typeof createOffline>;

export const RecoveryContext = createContext<Offline | null>(null);
