// Service worker : rend l'application utilisable sans connexion.
const VERSION = 'v3.5.3';
const APP_CACHE = 'app-' + VERSION;
const DATA_CACHE = 'data-v2';          // catalogue anime (gros fichier, mis à jour à part)
const COVER_CACHE = 'covers-v1';       // couvertures de la bibliothèque (opaques)
const IMG_CACHE = 'img-runtime-v1';    // couvertures vues pendant les recherches
const APP_FILES = ['./', 'index.html', 'css/app.css', 'js/app.js', 'js/db.js', 'js/sources.js', 'js/sync.js', 'vendor/zxing.min.js',
  'manifest.webmanifest', 'fonts/dela-gothic-one-latin-400-normal.woff2', 'fonts/dela-gothic-one-latin-ext-400-normal.woff2', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];
const CATALOG = 'data/anime-catalog.json';

self.addEventListener('install', ev => {
  ev.waitUntil((async () => {
    const c = await caches.open(APP_CACHE);
    await c.addAll(APP_FILES.map(u => new Request(u, { cache: 'reload' })));
    const d = await caches.open(DATA_CACHE);
    if (!(await d.match(CATALOG))) await d.add(new Request(CATALOG, { cache: 'reload' })).catch(() => {});
    self.skipWaiting();
  })());
});

self.addEventListener('activate', ev => {
  ev.waitUntil((async () => {
    const keep = [APP_CACHE, DATA_CACHE, COVER_CACHE, IMG_CACHE];
    for (const k of await caches.keys()) if (!keep.includes(k)) await caches.delete(k);
    await self.clients.claim();
    // Rafraîchit le catalogue en arrière-plan quand une nouvelle version de l'app arrive
    caches.open(DATA_CACHE).then(d => d.add(new Request(CATALOG, { cache: 'reload' }))).catch(() => {});
  })());
});

async function trim(cacheName, max) {
  const c = await caches.open(cacheName);
  const keys = await c.keys();
  for (let i = 0; i < keys.length - max; i++) await c.delete(keys[i]);
}

self.addEventListener('fetch', ev => {
  const req = ev.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Fichiers de l'application : cache d'abord (fonctionne hors ligne)
  if (url.origin === location.origin) {
    if (url.pathname.endsWith(CATALOG)) {
      ev.respondWith(caches.open(DATA_CACHE).then(async d => (await d.match(CATALOG)) ||
        fetch(req).then(r => { if (r.ok) d.put(CATALOG, r.clone()); return r; })));
      return;
    }
    ev.respondWith((async () => {
      const c = await caches.open(APP_CACHE);
      if (req.mode === 'navigate') return (await c.match('index.html')) || fetch(req);
      return (await c.match(req, { ignoreSearch: true })) || fetch(req);
    })());
    return;
  }

  // Images de couverture : cache d'abord, puis réseau
  if (req.destination === 'image') {
    ev.respondWith((async () => {
      const hit = (await caches.match(req.url));
      if (hit) return hit;
      try {
        const r = await fetch(req);
        const c = await caches.open(IMG_CACHE);
        c.put(req.url, r.clone()).then(() => trim(IMG_CACHE, 400)).catch(() => {});
        return r;
      } catch {
        return new Response('', { status: 504 });
      }
    })());
  }
});

// Clic sur une notification de sortie : ouvre (ou ramène) l'app sur la bonne fiche
self.addEventListener('notificationclick', ev => {
  ev.notification.close();
  const url = new URL((ev.notification.data && ev.notification.data.url) || '#/home', self.registration.scope).href;
  ev.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) { if (c.url.startsWith(self.registration.scope)) { await c.focus(); return c.navigate ? c.navigate(url).catch(() => {}) : null; } }
    return self.clients.openWindow(url);
  })());
});
