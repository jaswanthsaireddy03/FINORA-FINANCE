/* FINORA service worker — dev-safe shell caching + offline fallback.
 *
 * Strategy overview:
 *   - /api/*            -> network-only (never cached; the app has an offline outbox)
 *   - navigations       -> network-first, HTML is NEVER cached (avoids stale dev builds);
 *                          falls back to the precached /offline.html
 *   - code assets       -> NETWORK-FIRST (.js/.css under /_next/*). Dev servers reuse
 *                          stable chunk URLs with CHANGING content, so cache-first would
 *                          freeze the app on an old build. Cache is only an offline
 *                          fallback — never a source of stale code.
 *   - immutable assets  -> cache-first (PWA icons, hashed fonts/images)
 *   - everything else   -> network-first passthrough
 *
 * Plain JS, no build tools. Defensive: every handler is wrapped in try/catch so a
 * failure inside the SW degrades to the browser's default behavior.
 */

const VERSION = "finora-v12";
const CACHE = `${VERSION}-shell`;

const PRECACHE_URLS = [
  "/offline.html",
  "/manifest.json",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
];

const OFFLINE_URL = "/offline.html";

/* ------------------------------------------------------------------ install */

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      try {
        const cache = await caches.open(CACHE);
        await cache.addAll(PRECACHE_URLS);
      } catch (error) {
        // Precaching is best-effort; the app still works online without it.
        console.warn("[finora-sw] precache failed:", error);
      }
      await self.skipWaiting();
    })()
  );
});

/* ----------------------------------------------------------------- activate */

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      try {
        const keys = await caches.keys();
        await Promise.all(
          keys
            .filter((key) => key !== CACHE)
            .map((key) => caches.delete(key).catch(() => false))
        );
      } catch (error) {
        console.warn("[finora-sw] cache cleanup failed:", error);
      }
      await self.clients.claim();
    })()
  );
});

/* -------------------------------------------------------------------- utils */

/** Code assets (JS/CSS): dev servers reuse stable URLs with changing content,
 *  so they must always revalidate with the network first. */
function isCodeAsset(pathname) {
  return pathname.startsWith("/_next/") && (pathname.endsWith(".js") || pathname.endsWith(".css"));
}

/** Immutable assets (PWA icons, hashed fonts/images). Safe to cache-first. */
function isImmutableAsset(pathname) {
  if (pathname.startsWith("/_next/static/media/")) return true;
  if (pathname.startsWith("/_next/")) {
    return (
      pathname.endsWith(".png") ||
      pathname.endsWith(".svg") ||
      pathname.endsWith(".woff") ||
      pathname.endsWith(".woff2")
    );
  }
  return false;
}

/** Cache-first: serve from cache when present, otherwise fetch and fill cache. */
async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;

  const response = await fetch(request);
  // Only cache basic (same-origin) OK responses; never cache errors/partials.
  if (response && response.ok && response.type === "basic") {
    try {
      await cache.put(request, response.clone());
    } catch (error) {
      // Quota or opaque-response issues must not break the response.
      console.warn("[finora-sw] cache put failed:", error);
    }
  }
  return response;
}

/** Fresh-when-online for code: always hit the network first, cache only as a
 *  fallback for offline. Guarantees the page never runs stale JS/CSS. */
async function freshFirst(request) {
  try {
    const response = await fetch(request);
    if (response && response.ok && response.type === "basic") {
      const cache = await caches.open(CACHE);
      try {
        await cache.put(request, response.clone());
      } catch (error) {
        console.warn("[finora-sw] cache put failed:", error);
      }
    }
    return response;
  } catch (error) {
    const cached = await caches.match(request);
    if (cached) return cached;
    throw error;
  }
}

/** Network-first for documents: fresh when online, offline page when not. */
async function handleNavigation(request) {
  try {
    const response = await fetch(request);
    // Deliberately NOT caching HTML — avoids serving stale dev builds.
    return response;
  } catch (error) {
    const cached = await caches.match(OFFLINE_URL);
    if (cached) return cached;
    return new Response("FINORA is offline", {
      status: 503,
      statusText: "Offline",
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
}

/** Network-first passthrough for same-origin GETs that are not static. */
async function networkFirst(request) {
  try {
    return await fetch(request);
  } catch (error) {
    const cached = await caches.match(request);
    if (cached) return cached;
    return new Response("Offline", {
      status: 503,
      statusText: "Offline",
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
}

/* -------------------------------------------------------------------- fetch */

self.addEventListener("fetch", (event) => {
  const { request } = event;

  // Only intercept same-origin, secure, GET requests.
  if (request.method !== "GET") return;

  let url;
  try {
    url = new URL(request.url);
  } catch (error) {
    return;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return;
  if (url.origin !== self.location.origin) return;

  // API traffic is always network-only — the app queues writes in an offline
  // outbox, so never serve or store API responses from the SW cache.
  if (url.pathname.startsWith("/api/")) {
    event.respondWith(fetch(request));
    return;
  }

  // Document navigations: network-first, offline.html fallback.
  if (request.mode === "navigate") {
    event.respondWith(handleNavigation(request));
    return;
  }

  // Code assets (JS/CSS): network-first so fixes always reach the browser.
  if (isCodeAsset(url.pathname)) {
    event.respondWith(freshFirst(request));
    return;
  }

  // Immutable assets: cache-first.
  if (isImmutableAsset(url.pathname) || url.pathname.startsWith("/icons/")) {
    event.respondWith(cacheFirst(request));
    return;
  }

  // Everything else: network-first passthrough.
  event.respondWith(networkFirst(request));
});
