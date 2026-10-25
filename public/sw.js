const SHELL_CACHE = "accordi-shell-__BUILD_HASH__";
const PAGE_CACHE = "accordi-pages-v1";
const APP_SHELL = [
  "/",
  "/manifest.webmanifest",
  "/icon.svg",
  "/icon-192.png",
  "/icon-512.png",
  "/apple-touch-icon.png"
  /* __PRECACHE_ASSETS__ */
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(SHELL_CACHE).then((cache) => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  const current = new Set([SHELL_CACHE, PAGE_CACHE]);
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => (
        /^(accordi-shell-|accordi-pages-)/.test(key) && !current.has(key)
      )).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

async function networkFirst(request, cacheName) {
  const cache = await caches.open(cacheName).catch(() => null);
  let response;
  try {
    // The reader displays saved songs immediately; keep this single request alive
    // for background revalidation, even when the origin takes longer than 3.5s.
    response = await fetch(request);
    const contentType = response.headers.get("content-type") || "";
    if (response.ok && contentType.includes("application/json")) {
      const data = await response.clone().json();
      if (typeof data.html === "string") {
        await cache?.put(request, response.clone()).catch(() => undefined);
        return response;
      }
    }
  } catch {}
  const cached = await cache?.match(request).catch(() => null);
  if (cached) {
    const headers = new Headers(cached.headers);
    headers.set("X-Accordi-Cache", "saved");
    return new Response(cached.body, { status: cached.status, headers });
  }
  return response || new Response(JSON.stringify({ error: "Risorsa non disponibile offline" }), {
    status: 503, headers: { "content-type": "application/json; charset=utf-8" },
  });
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request, { ignoreVary: true });
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) await cache.put(request, response.clone()).catch(() => undefined);
  return response;
}

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin) return;

  if (url.pathname === "/api/page") {
    event.respondWith(networkFirst(event.request, PAGE_CACHE));
    return;
  }

  if (event.request.mode === "navigate") {
    event.respondWith(
      fetch(event.request)
        .then(async (response) => {
          if (response.ok) await (await caches.open(SHELL_CACHE)).put("/", response.clone()).catch(() => undefined);
          return response;
        })
        .catch(() => caches.match("/", { ignoreVary: true })),
    );
    return;
  }

  event.respondWith(cacheFirst(event.request, SHELL_CACHE));
});
