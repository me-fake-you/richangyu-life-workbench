const CACHE_NAME = "richangyu-safe-shell-v5";
const SAFE_ASSETS = ["/offline.html", "/favicon.svg"];
const APP_SHELL_KEY = "/";
const DEVICE_KEY = "/__richangyu_device_id__";

async function saveDeviceId(deviceId) {
  if (!deviceId) return;
  const cache = await caches.open(CACHE_NAME);
  await cache.put(
    DEVICE_KEY,
    new Response(String(deviceId), {
      headers: { "content-type": "text/plain; charset=utf-8" },
    }),
  );
}

async function getDeviceId() {
  const cache = await caches.open(CACHE_NAME);
  const response = await cache.match(DEVICE_KEY);
  return response ? response.text() : "";
}

async function acknowledgeNotification(deviceId, payload) {
  await fetch("/api/notifications", {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ deviceId, ...payload }),
  });
}

async function pollReminders() {
  const deviceId = await getDeviceId();
  if (!deviceId || Notification.permission !== "granted") return;
  const response = await fetch(
    `/api/notifications?deviceId=${encodeURIComponent(deviceId)}`,
    { credentials: "include", cache: "no-store" },
  );
  if (!response.ok) return;
  const payload = await response.json();
  const deliveredIds = [];
  for (const message of payload.messages || []) {
    await self.registration.showNotification(message.title || "日常屿提醒", {
      body: message.body || "你有一条新的生活工作台提醒。",
      icon: "/app-icon-192.png",
      badge: "/app-icon-192.png",
      tag: `richangyu-${message.id}`,
      renotify: false,
      data: {
        id: message.id,
        deviceId,
        actionTarget: message.actionTarget || "",
      },
    });
    deliveredIds.push(message.id);
  }
  if (deliveredIds.length) {
    await acknowledgeNotification(deviceId, { deliveredIds });
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(SAFE_ASSETS))
      .then(() => self.skipWaiting()),
  );
});

async function activateShell() {
  const current = await caches.open(CACHE_NAME);
  const oldCaches = (await caches.keys())
    .filter((key) => /^richangyu-safe-shell-v[1-4]$/.test(key))
    .sort().reverse();
  for (const key of oldCaches) {
    const previous = await caches.open(key);
    const device = await previous.match(DEVICE_KEY);
    if (device && !(await current.match(DEVICE_KEY))) {
      await current.put(DEVICE_KEY, device);
    }
    await caches.delete(key);
  }
  await self.clients.claim();
}

self.addEventListener("activate", (event) => event.waitUntil(activateShell()));

function cacheable(response) {
  return response.ok && response.status === 200 && !response.redirected &&
    !/no-store|private/i.test(response.headers.get("cache-control") || "") &&
    !response.headers.has("set-cookie");
}

async function loadAsset(request, shell) {
  const cache = await caches.open(CACHE_NAME);
  const key = shell ? APP_SHELL_KEY : request;
  let response;
  try {
    response = await fetch(request);
  } catch {
    return (await cache.match(key)) ||
      (shell && await cache.match("/offline.html")) || Response.error();
  }
  const type = response.headers.get("content-type") || "";
  const html = type.toLowerCase().includes("text/html");
  if (cacheable(response) && (shell ? html : !html)) {
    await cache.put(key, response.clone()).catch(() => undefined);
  } else if (shell && (response.redirected || response.status === 401 || response.status === 403)) {
    await cache.delete(key);
  }
  return response;
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || request.headers.has("range")) return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // Only the exact public shell and built static assets may use a fallback.
  // Never intercept authentication, WebView connections, API results or media.
  if (request.mode === "navigate") {
    if (url.pathname === "/" && !url.search) event.respondWith(loadAsset(request, true));
    return;
  }
  if (!["style", "script", "font", "image"].includes(request.destination)) return;
  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/assets/") ||
      ["/app-icon-192.png", "/app-icon-512.png", "/favicon.svg"].includes(url.pathname)) {
    event.respondWith(loadAsset(request, false));
  }
});

self.addEventListener("message", (event) => {
  const message = event.data || {};
  if (message.type === "SET_DEVICE_ID") {
    event.waitUntil(
      saveDeviceId(message.deviceId).then(() =>
        message.poll ? pollReminders() : undefined,
      ),
    );
  }
  if (message.type === "POLL_REMINDERS") {
    event.waitUntil(pollReminders());
  }
});

self.addEventListener("sync", (event) => {
  if (event.tag === "richangyu-background-reminders") {
    event.waitUntil(pollReminders());
  }
});

self.addEventListener("periodicsync", (event) => {
  if (event.tag === "richangyu-background-reminders") {
    event.waitUntil(pollReminders());
  }
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const target = data.actionTarget
    ? `/?view=${encodeURIComponent(data.actionTarget)}`
    : "/";
  event.waitUntil(
    Promise.all([
      data.id && data.deviceId
        ? acknowledgeNotification(data.deviceId, { openedId: data.id })
        : Promise.resolve(),
      self.clients
        .matchAll({ type: "window", includeUncontrolled: true })
        .then((clients) => {
        const existing = clients.find((client) =>
          new URL(client.url).origin === self.location.origin,
        );
          if (existing) {
            existing.navigate(target);
            return existing.focus();
          }
          return self.clients.openWindow(target);
        }),
    ]),
  );
});
