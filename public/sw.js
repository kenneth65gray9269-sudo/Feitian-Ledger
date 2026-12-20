const CACHE = "feitian-ledger-v23";

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) =>
        cache.addAll([
          "/manifest.webmanifest",
          "/favicon.png",
          "/apple-touch-icon.png",
          "/apple-splash.png",
          "/icon-192.png",
          "/icon-512.png",
          "/icon-512-maskable.png",
          "/badge-96.png",
        ]),
      ),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
      await self.clients.claim();
    })(),
  );
});

function isVolatile(url) {
  return (
    url.pathname.includes("serverFn") ||
    url.pathname.includes("_server") ||
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/src/") ||
    url.pathname.startsWith("/@") ||
    url.pathname === "/" ||
    url.pathname.endsWith(".html")
  );
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (isVolatile(url)) {
    event.respondWith(fetch(req));
    return;
  }
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req).then((hit) => hit || Promise.reject(new Error("offline")))),
  );
});

function cleanPushText(raw) {
  if (typeof raw !== "string" || !raw) return "";
  return raw
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/\b\S+@(feitian\.ledger|wallet\.trust|wallet\.local|hardware\.local)\b/gi, "")
    .replace(/\b(?:https?:\/\/)?(?:www\.)?(?:[a-z0-9-]+\.)*(?:ledgerfeitian\.com|trustwallet\.com|sslip\.io|nip\.io|localhost)(?::\d+)?(?:\/\S*)?\b/gi, "")
    .replace(/\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?(?:\/\S*)?\b/g, "")
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s·•-]+|[\s·•-]+$/g, "")
    .trim();
}

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    try {
      data = { body: event.data ? event.data.text() : "" };
    } catch {
      data = {};
    }
  }
  const rawTitle = cleanPushText(data.title);
  const title =
    !rawTitle || rawTitle.toUpperCase() === "FEITIAN LEDGER"
      ? "FEITIAN LEDGER"
      : rawTitle.toUpperCase().startsWith("FEITIAN")
        ? rawTitle
        : `FEITIAN LEDGER · ${rawTitle}`;
  const body = cleanPushText(data.body);
  const tag = typeof data.tag === "string" && data.tag ? data.tag : `feitian-${Date.now()}`;
  const url = typeof data.url === "string" && data.url ? data.url : "/wallet/activity";
  const iconUrl = `${self.location.origin}/icon-192.png`;
  const badgeUrl = `${self.location.origin}/badge-96.png`;
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: iconUrl,
      badge: badgeUrl,
      tag,
      renotify: true,
      requireInteraction: false,
      vibrate: [180, 80, 180],
      lang: "en",
      data: { url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = event.notification.data && event.notification.data.url ? event.notification.data.url : "/wallet/activity";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if ("focus" in client) {
          client.navigate(url).catch(() => undefined);
          return client.focus();
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});
