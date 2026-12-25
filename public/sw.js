// Keeps Weezy working without internet. Map squares are stored as they are opened.
// Pages: newest first, stored copy when offline.
// Files with a hash in their name never change, so the stored copy is used at once.
const CACHE = "weezy-v3";
const CORE = ["/", "/manifest.webmanifest", "/icon-192.png", "/logo.svg", "/data/index.json", "/data/land.json", "/data/places.json", "/data/restrooms.json"];

self.addEventListener("install", (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(CORE);
    // Also keep the scripts, styles and fonts that the page needs
    const html = await (await cache.match("/")).text();
    const files = [...new Set([...html.matchAll(/\/_next\/static\/[^"'\\ )]+/g)].map((m) => m[0]))];
    await Promise.allSettled(files.map((f) => cache.add(f)));
    await self.skipWaiting();
  })());
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  // Map pictures and everything else from other sites are left alone
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  const fresh = async () => {
    const res = await fetch(e.request);
    if (res.ok) { const copy = res.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, copy))); }
    return res;
  };
  if (url.pathname.startsWith("/_next/static/")) e.respondWith(caches.match(e.request).then((hit) => hit ?? fresh()));
  else if (url.pathname.startsWith("/data/")) e.respondWith(caches.match(e.request).then((hit) => { const next = fresh(); if (hit) { e.waitUntil(next.catch(() => undefined)); return hit; } return next; }));
  else e.respondWith(fresh().catch(async () => (await caches.match(e.request)) ?? (await caches.match("/")) ?? Response.error()));
});
