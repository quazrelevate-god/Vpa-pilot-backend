/* Department Desk PWA service worker (Next.js hosted).
   Strategy mirrors the events PWA:
     - /department/api/* and /api/* : ALWAYS network, never cached. These carry
       citizen PII (names, mobiles, petition photos, resolution proofs) — we
       deliberately never persist them in Cache Storage. Repeat file views are
       served by the browser HTTP cache via the backend's ETag/immutable
       headers instead.
     - /_next/static/* : cache-first. Hashed, immutable build assets.
     - /department navigations : network-first, fall back to the last cached
       shell (so a deploy never leaves the app pointing at chunk hashes it
       can't load, and a flaky-signal desk still opens the app frame offline).
     - /department/* static files (manifest, icons) : cache-first.

   No web-push handler — the department desk has no reminder feature (unlike
   events). Add one here if that changes.
*/
const CACHE = "dept-pwa-v1";
const SHELL = [
  "/department",
  "/department/icon-192.png",
  "/department/icon-512.png",
  "/department/manifest.json",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(SHELL).catch(() => {})).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);

  // Same-origin GETs only; let writes + cross-origin pass through untouched.
  if (req.method !== "GET" || url.origin !== self.location.origin) return;

  // Never cache API traffic (ticket data + citizen PII + attachments).
  if (url.pathname.startsWith("/department/api/") || url.pathname.startsWith("/api/")) return;

  // Immutable build assets: cache-first.
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy));
        return res;
      }))
    );
    return;
  }

  // App navigations: network-first, fall back to the cached shell when offline.
  if (req.mode === "navigate" && url.pathname.startsWith("/department")) {
    event.respondWith(
      fetch(req).then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put("/department", copy));
        return res;
      }).catch(() => caches.match(req).then((hit) => hit || caches.match("/department")))
    );
    return;
  }

  // Other /department static files (manifest, icons): cache-first.
  if (url.pathname.startsWith("/department/")) {
    event.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy));
        return res;
      }))
    );
  }
});
