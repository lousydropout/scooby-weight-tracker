import { useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import NetInfo from "@react-native-community/netinfo";
import { type HistoryPage } from "../../web/src/data.ts";
import {
  cachePage,
  discard,
  drain,
  enqueue,
  isExpired,
  offline,
  type Cache,
  type Write,
} from "./model";
import {
  authenticate,
  client,
  forget,
  load,
  resume,
  save,
  schedule,
  setLockFor,
  readLockFor,
} from "./device";
import { ServiceError } from "./client";

export const describe = (e: unknown) =>
  e instanceof Error ? e.message : "Please try again.";

export function useHousehold() {
  const [state, setState] = useState<Cache>();
  const [profile, setProfile] = useState("");
  const [busy, setBusy] = useState(false);
  const [boot, setBoot] = useState(true);
  const [issue, setIssue] = useState("");
  const [locked, setLocked] = useState(false);
  const [guarded, setGuarded] = useState(false);
  const [covered, setCovered] = useState(false);
  const active = useRef(false);
  const account = useRef("");
  const cache = useRef<Cache | undefined>(undefined);
  const current = useRef("");
  const guard = useRef(false);
  const lock = useRef(false);
  const online = useRef(true);
  const privateScreen = (value: boolean) => {
    lock.current = value;
    setLocked(value);
  };
  const protect = (value: boolean) => {
    guard.current = value;
    setGuarded(value);
  };
  const switchTo = (id: string) => {
    current.current = id;
    setProfile(id);
  };
  const update = (data?: Cache) => {
    cache.current = data;
    setState(data);
  };
  async function persist(next: Cache) {
    await save(next);
    update(next);
  }
  function reset() {
    update();
    switchTo("");
    account.current = "";
    protect(false);
    privateScreen(false);
  }
  async function task(fn: () => Promise<void>) {
    if (active.current) return;
    active.current = true;
    setBusy(true);
    setIssue("");
    try {
      await fn();
    } catch (e) {
      if (isExpired(e)) {
        reset();
        await client.clear().catch(() => {});
        setIssue("Please sign in again. Pending changes stay on this phone.");
      } else
        setIssue(
          offline(e)
            ? "Can’t connect. Showing saved history."
            : e instanceof ServiceError
              ? describe(e)
              : "Couldn’t update local storage. Please try again.",
        );
    } finally {
      active.current = false;
      setBusy(false);
    }
  }
  async function sync(id = current.current) {
    const data = cache.current;
    if (!data || lock.current) return;
    if (!online.current) throw new ServiceError("Offline", 0);
    const targets = new Set<string>([id]);
    for (const { target, change } of data.pending) {
      targets.add(target);
      if (change.pair) targets.add(change.pair.person).add(change.pair.pet);
    }
    try {
      await drain(data, (w) => client.save(w.target, w.change), persist);
    } catch (e) {
      // A version conflict needs a fresh server copy for comparison.
      if (e instanceof ServiceError && e.status === 409) {
        const page = await client.history(id);
        await persist(cachePage(cache.current!, page));
      }
      throw e;
    }
    for (const name of targets) {
      const page = await client.history(name);
      await persist(cachePage(cache.current!, page));
    }
  }
  async function open(owner: string, page?: HistoryPage) {
    const data = await load(owner);
    account.current = owner;
    switchTo(owner);
    if (page) await persist(cachePage(data, page));
    else update(data);
    if (data.pending.length || !page) await sync();
  }
  function refresh() {
    if (
      !lock.current &&
      account.current &&
      AppState.currentState === "active"
    ) {
      void task(() => (cache.current ? sync() : open(account.current)));
    }
  }
  useEffect(() => {
    void task(async () => {
      const session = await resume();
      if (!session) return;
      account.current = session.viewer;
      client.restore(session);
      const enabled = await readLockFor(session.viewer);
      protect(enabled);
      if (enabled) privateScreen(true);
      else await open(session.viewer);
    }).finally(() => setBoot(false));
    const off = NetInfo.addEventListener((s) => {
      const before = online.current;
      online.current =
        s.isConnected !== false && s.isInternetReachable !== false;
      if (!before && online.current) refresh();
    });
    const sub = AppState.addEventListener("change", (s) => {
      setCovered(s !== "active");
      if (s === "background" && guard.current) privateScreen(true);
      if (s === "active") refresh();
    });
    const timer = setInterval(() => {
      if (online.current && cache.current?.pending.length) refresh();
    }, 60000);
    return () => {
      sub.remove();
      off();
      clearInterval(timer);
    };
  }, []);
  const change = async (w: Write, close: () => void) =>
    task(async () => {
      const next = enqueue(cache.current!, w);
      await persist(next);
      close();
      if (cache.current?.pages[w.target]) switchTo(w.target);
      await sync(w.target);
      switchTo(w.target);
    });
  const signOut = () =>
    task(async () => {
      const owner = account.current;
      await schedule(null).catch(() => {});
      await forget(owner);
      reset();
      await client.clear(true);
    });
  return {
    state,
    profile,
    busy,
    boot,
    issue,
    covered,
    locked,
    guarded,
    setIssue,
    change,
    signOut,
    refresh,
    page: state?.pages[profile],
    addPet: (name: string, requestId: string, close: () => void) =>
      task(async () => {
        const id = await client.addPet(name, requestId);
        const page = await client.history(id);
        await persist(cachePage(cache.current!, page));
        switchTo(id);
        close();
      }),
    select: (id: string) =>
      task(async () => {
        if (cache.current?.pages[id]) switchTo(id);
        await sync(id);
        switchTo(id);
      }),
    login: (page: HistoryPage) =>
      task(async () => {
        account.current = page.viewer;
        protect(await readLockFor(page.viewer));
        if (guard.current) privateScreen(true);
        else await open(page.viewer, page);
      }),
    unlock: () =>
      task(async () => {
        if (!(await authenticate())) return;
        privateScreen(false);
        if (!cache.current) await open(account.current);
        else await sync();
      }),
    toggle: async () => {
      if (!(await authenticate())) return;
      await setLockFor(account.current, !guard.current);
      protect(!guard.current);
    },
    drop: (id: string) =>
      task(async () => {
        await persist(discard(cache.current!, id));
        await sync();
      }),
  };
}
export type Household = ReturnType<typeof useHousehold>;
