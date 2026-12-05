const OFFLINE_CACHE = "parlaypal-offline-v2";
// Cloudflare serves public/offline.html at the clean URL and 307-redirects
// the .html path. Browsers refuse a redirected response for a navigation, so
// precache the final URL, not the file name.
const OFFLINE_URL = "/offline";

// Precache only the offline page. Nothing else is cached: tickets and scores
// are live data, and a stale copy would be worse than an honest offline page.
self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(OFFLINE_CACHE);
      await cache.add(new Request(OFFLINE_URL, { cache: "reload" }));
      await self.skipWaiting();
    })()
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter(
            (name) => name.startsWith("parlaypal-") && name !== OFFLINE_CACHE
          )
          .map((name) => caches.delete(name))
      );
      await self.clients.claim();
    })()
  );
});

// Page navigations go to the network as usual; only when the network fails
// does the offline page stand in. API calls, assets, and websockets pass
// through untouched.
self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate") {
    return;
  }
  event.respondWith(
    (async () => {
      try {
        return await fetch(event.request);
      } catch {
        const cache = await caches.open(OFFLINE_CACHE);
        const offline = await cache.match(OFFLINE_URL);
        return offline ?? Response.error();
      }
    })()
  );
});

self.addEventListener("push", (event) => {
  let payload = {
    body: "You have a new ticket update.",
    title: "ParlayPal update",
  };
  try {
    if (event.data) {
      payload = { ...payload, ...event.data.json() };
    }
  } catch {
    // A provider may deliver a notification without an optional payload.
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      badge: "/favicon.png",
      body: payload.body,
      data: { url: payload.url || "/dashboard/notifications" },
      icon: "/logo.png",
      tag: payload.tag || "parlaypal-notification",
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = new URL(
    event.notification.data?.url || "/dashboard/notifications",
    self.location.origin
  ).toString();

  const focusOrOpen = async () => {
    const clients = await self.clients.matchAll({
      includeUncontrolled: true,
      type: "window",
    });
    const openClient = clients.find(
      (client) => new URL(client.url).origin === self.location.origin
    );
    if (openClient) {
      const navigatedClient = await openClient.navigate(targetUrl);
      await navigatedClient?.focus();
      return;
    }
    await self.clients.openWindow(targetUrl);
  };
  event.waitUntil(focusOrOpen());
});
