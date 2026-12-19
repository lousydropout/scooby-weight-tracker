// Only static, same-origin shell files can be cached. All API traffic bypasses this worker.
const cacheName = "scooby-shell-v13";
self.addEventListener("install", (event) =>
  event.waitUntil(
    (async () => {
      const cache = await caches.open(cacheName);
      const res = await fetch("/", { cache: "reload" });
      if (res.ok) {
        const html = await res.clone().text();
        await cache.put("/", res);
        await cache.addAll([
          ...new Set(
            [...html.matchAll(/(?:href|src)="(\/assets\/[^"]+)"/g)].map(
              (m) => m[1],
            ),
          ),
        ]);
      }
      await self.skipWaiting();
    })(),
  ),
);
self.addEventListener("activate", (event) =>
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (
          key !== cacheName &&
          (key.startsWith("scooby-shell-") ||
            ["assets", "images", "startPage"].includes(key))
        )
          await caches.delete(key);
      await self.clients.claim();
    })(),
  ),
);
self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin) return;
  if (req.mode === "navigate") {
    event.respondWith(
      (async () => {
        const cache = await caches.open(cacheName);
        try {
          const res = await fetch(req);
          if (res.ok && url.pathname === "/") await cache.put("/", res.clone());
          return res;
        } catch {
          return (await cache.match("/")) || Response.error();
        }
      })(),
    );
  } else if (/^\/(assets|icons)\//.test(url.pathname)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(cacheName);
        const cached = await cache.match(req);
        if (cached) return cached;
        const res = await fetch(req);
        if (res.ok) await cache.put(req, res.clone());
        return res;
      })(),
    );
  }
});

self.addEventListener("push", (event) => {
  const message = event.data?.text() || "";
  const walk = message.match(/^(start|stop)\|(scooby|pet-[a-f0-9-]{36})$/);
  const id = walk?.[2] ?? message;
  const profile = /^(scooby|pet-[a-f0-9-]{36})$/.test(id) ? id : "scooby";
  event.waitUntil(
    self.registration.showNotification("Scooby", {
      body: walk
        ? walk[1] === "start"
          ? "A family walk has started."
          : "A family walk has finished."
        : "You have a reminder. Open Scooby for details.",
      tag: walk ? "scooby-walk" : "scooby-care",
      icon: "/icons/icon-192x192.png",
      data: { profile },
    }),
  );
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const profile = event.notification.data?.profile;
  event.waitUntil(
    self.clients.openWindow(
      "/#care=" + encodeURIComponent(profile || "scooby"),
    ),
  );
});
