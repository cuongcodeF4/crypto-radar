importScripts("https://www.gstatic.com/firebasejs/11.0.2/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/11.0.2/firebase-messaging-compat.js");
importScripts("/firebase-config.js");

// Unified Service Worker: PWA shell + FCM background push (single SW avoids scope collision)
const CACHE_NAME = "btc-radar-shell-v15";
const SHELL_ASSETS = [
  "/",
  "/index.html",
  "/styles.css?v=14",
  "/app.js?v=15",
  "/buy-guard.js",
  "/firebase-config.js",
  "/manifest.json",
  "/icon.svg?v=12",
  "/icon-192.png?v=12",
  "/assets/hero-btc-dome.jpg",
  "/assets/hero-forecast-prism.jpg",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((c) => c.addAll(SHELL_ASSETS)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET" || !event.request.url.startsWith(self.location.origin)) return;
  event.respondWith((async () => {
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 3500) : null;
    try {
      const res = await fetch(event.request, ctrl ? { signal: ctrl.signal } : undefined);
      if (timer) clearTimeout(timer);
      if (res && res.ok) {
        const clone = res.clone();
        caches.open(CACHE_NAME).then((c) => c.put(event.request, clone)).catch(() => {});
      }
      return res;
    } catch (_) {
      if (timer) clearTimeout(timer);
      const cached = await caches.match(event.request);
      if (cached) return cached;
      if (event.request.mode === "navigate") {
        const shell = await caches.match("/index.html");
        if (shell) return shell;
      }
      return new Response("", { status: 504, statusText: "Gateway Timeout" });
    }
  })());
});

if (self.BTC_RADAR_FIREBASE && self.BTC_RADAR_FIREBASE.apiKey !== "YOUR_API_KEY") {
  firebase.initializeApp(self.BTC_RADAR_FIREBASE);
  const messaging = firebase.messaging();

  // Only invoked for data-only messages; notification payloads are displayed natively by FCM SDK
  messaging.onBackgroundMessage((payload) => {
    const title = payload.notification?.title || payload.data?.title || "BTC Radar Alert";
    const body = payload.notification?.body || payload.data?.body || "Có tín hiệu mới trên BTC Radar.";
    self.registration.showNotification(title, {
      body,
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      tag: payload.data?.status ? `btc-radar-${payload.data.status}` : "btc-radar",
      renotify: true,
      data: { url: "/" }
    });
  });
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if ("focus" in client) return client.focus();
      }
      return clients.openWindow("/");
    })
  );
});
