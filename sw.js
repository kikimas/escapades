// Escapades : fonctionne hors connexion pour l'app, les données, les photos et les tuiles déjà vues
const V = "escapades-v1";
const SHELL = ["./", "index.html", "css/app.css", "js/main.js", "js/map.js", "js/util.js", "js/profile.js", "data/places.js",
  "data/geo.json", "data/walks.json", "data/traces.json", "data/photos.json", "manifest.webmanifest", "img/icon.svg"];
self.addEventListener("install", e => e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("escapades-") && k !== V && k !== "escapades-tiles").map(k => caches.delete(k)))).then(() => self.clients.claim())));
const MAX_TILES = 4000;
async function trim() { const c = await caches.open("escapades-tiles"); const ks = await c.keys(); for (let i = 0; i < ks.length - MAX_TILES; i++) await c.delete(ks[i]); }
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET") return;
  if (u.hostname === "api.open-meteo.com") return; // la météo doit rester fraîche
  if (u.hostname === "data.geopf.fr" || u.hostname === "unpkg.com" || u.hostname.endsWith("gstatic.com") || u.hostname === "fonts.googleapis.com") {
    e.respondWith(caches.open("escapades-tiles").then(async c => {
      const hit = await c.match(e.request); if (hit) return hit;
      const r = await fetch(e.request); if (r.ok || r.type === "opaque") { c.put(e.request, r.clone()); if (Math.random() < .02) trim(); } return r;
    }));
    return;
  }
  if (u.origin === location.origin) {
    // réseau d'abord pour avoir la dernière version, cache en secours
    e.respondWith(fetch(e.request).then(r => { if (r.ok) { const cl = r.clone(); caches.open(V).then(c => c.put(e.request, cl)); } return r; }).catch(() => caches.match(e.request, { ignoreSearch: true })));
  }
});
