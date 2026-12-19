import { it, expect, vi, beforeEach } from "vitest";

const origin = "https://example.org";
const listeners = {};
const cache = { put: vi.fn(), addAll: vi.fn(), match: vi.fn() };
const worker = {
  addEventListener: (type, fn) => {
    listeners[type] = fn;
  },
  skipWaiting: vi.fn(),
  clients: { claim: vi.fn() },
};
const store = {
  open: vi.fn(async () => cache),
  keys: vi.fn(),
  delete: vi.fn(),
};
beforeEach(async () => {
  vi.stubGlobal("self", worker);
  vi.stubGlobal("caches", store);
  vi.stubGlobal("location", { origin });
  vi.resetModules();
  await import("../public/service-worker.js");
});
function lifecycle(name) {
  let done;
  listeners[name]({
    waitUntil: (promise) => {
      done = promise;
    },
  });
  expect(done).toBeDefined();
  return done;
}
function handle(path, mode = "cors", method = "GET") {
  let result;
  const request = { method, mode, url: new URL(path, origin).href };
  listeners.fetch({
    request,
    respondWith: (promise) => {
      result = promise;
    },
  });
  return result;
}
it("precaches just the shell and distinct local assets, then retires only older Scooby caches", async () => {
  fetch.mockResolvedValueOnce(
    new Response(
      '<script src="/assets/a.js"></script><link rel="modulepreload" crossorigin href="/assets/vendor-hash.js"><link href="/assets/b.css"><link href="/assets/b.css"><img src="/api/private">',
    ),
  );
  await lifecycle("install");
  expect(cache.addAll).toHaveBeenCalledWith([
    "/assets/a.js",
    "/assets/vendor-hash.js",
    "/assets/b.css",
  ]);
  expect(worker.skipWaiting).toHaveBeenCalledOnce();
  const current = store.open.mock.calls[0][0];
  store.keys.mockResolvedValueOnce([
    "unrelated",
    current,
    "scooby-shell-obsolete",
    "scooby-shell-v8",
    "scooby-shell-v9",
    "scooby-shell-v10",
    "scooby-shell-v11",
    "scooby-shell-v12",
    "scooby-shell-v13",
    "startPage",
  ]);
  await lifecycle("activate");
  expect(store.delete.mock.calls.flat()).toEqual([
    "scooby-shell-obsolete",
    "scooby-shell-v8",
    "scooby-shell-v9",
    "scooby-shell-v10",
    "scooby-shell-v11",
    "scooby-shell-v12",
    "scooby-shell-v13",
    "startPage",
  ]);
  expect(worker.clients.claim).toHaveBeenCalledOnce();
});
it.each([
  ["/auth/session", "POST"],
  ["/assets/upload", "POST"],
  ["/me?format=history", "GET"],
  ["/scooby?format=gallery-photo&id=private", "GET"],
  ["https://api.example.org/assets/secrets", "GET"],
])("bypasses %s", (url, method) => {
  expect(handle(url, "cors", method)).toBeUndefined();
  expect(store.open).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});
it("updates the cached root and falls back only to the shell offline", async () => {
  const original = new Response("fresh");
  fetch.mockResolvedValueOnce(original);
  expect(await handle("/", "navigate")).toBe(original);
  expect(cache.put).toHaveBeenCalledWith("/", expect.any(Response));
  fetch.mockRejectedValueOnce(new Error("offline"));
  cache.match.mockResolvedValueOnce(new Response("stored"));
  expect(await (await handle("/nested", "navigate")).text()).toBe("stored");
  fetch.mockRejectedValueOnce(new Error("offline"));
  expect((await handle("/", "navigate")).type).toBe("error");
});
it("uses cached static assets and caches successful misses only", async () => {
  cache.match.mockResolvedValueOnce(new Response("cached"));
  expect(await (await handle("/icons/icon.png")).text()).toBe("cached");
  expect(fetch).not.toHaveBeenCalled();
  fetch
    .mockResolvedValueOnce(new Response("new"))
    .mockResolvedValueOnce(new Response("missing", { status: 404 }));
  expect(await (await handle("/assets/new.js")).text()).toBe("new");
  expect((await handle("/assets/missing.js")).status).toBe(404);
  expect(cache.put).toHaveBeenCalledTimes(1);
});
it("leaves the last good shell untouched when the install response is an error", async () => {
  fetch.mockResolvedValueOnce(new Response("outage", { status: 503 }));
  await lifecycle("install");
  expect(cache.put).not.toHaveBeenCalled();
  expect(cache.addAll).not.toHaveBeenCalled();
});
it("does not overwrite the root shell with an error or a nested navigation", async () => {
  fetch
    .mockResolvedValueOnce(new Response("outage", { status: 503 }))
    .mockResolvedValueOnce(new Response("another page"));
  expect((await handle("/", "navigate")).status).toBe(503);
  expect(await (await handle("/other", "navigate")).text()).toBe(
    "another page",
  );
  expect(cache.put).not.toHaveBeenCalled();
});

it("displays only a generic reminder and opens the intended pet", async () => {
  worker.registration = { showNotification: vi.fn(async () => {}) };
  worker.clients.openWindow = vi.fn(async () => {});
  let done;
  const waitUntil = (p) => {
    done = p;
  };
  listeners.push({ data: { text: () => "scooby" }, waitUntil });
  await done;
  const [title, options] = worker.registration.showNotification.mock.calls[0];
  expect(title).toBe("Scooby");
  expect(options.body).toBe("You have a reminder. Open Scooby for details.");
  listeners.notificationclick({
    notification: { data: options.data, close: vi.fn() },
    waitUntil,
  });
  await done;
  expect(worker.clients.openWindow).toHaveBeenCalledWith("/#care=scooby");
});
it.each(["start", "stop"])(
  "keeps %s alerts generic and distinct from health reminders",
  async (phase) => {
    worker.registration = { showNotification: vi.fn(async () => {}) };
    let done;
    listeners.push({
      data: { text: () => phase + "|scooby" },
      waitUntil: (p) => {
        done = p;
      },
    });
    await done;
    const [, options] = worker.registration.showNotification.mock.calls[0];
    expect(options.body).toBe(
      phase === "start"
        ? "A family walk has started."
        : "A family walk has finished.",
    );
    expect(options.tag).toBe("scooby-walk");
    expect(options.data).toEqual({ profile: "scooby" });
  },
);
