/* Offline: alles „Netzwerk zuerst“, bei fehlender Verbindung der zuletzt geladene Stand aus dem Cache. */
const HUELLE = "faktenlage-huelle-v1";
const DATEN = "faktenlage-daten-v1";
const DATEIEN = ["./", "index.html", "style.css", "app.js", "i18n.json", "manifest.webmanifest", "icon.svg"];
self.addEventListener("install", (e) => e.waitUntil(caches.open(HUELLE).then((c) => c.addAll(DATEIEN)).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((ks) =>
  Promise.all(ks.filter((k) => ![HUELLE, DATEN].includes(k)).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  const ziel = url.pathname.includes("/daten/") ? DATEN : HUELLE;
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok) { const k = r.clone(); caches.open(ziel).then((c) => c.put(e.request, k)); }
    return r;
  }).catch(() => caches.match(e.request)));
});
