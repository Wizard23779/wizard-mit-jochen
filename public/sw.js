// SHADOWTRICK Service Worker
// Strategie: HTML/JS/CSS/JSON network-first (immer frisch, Cache nur offline),
// Kartenbilder/Icons cache-first (Dateinamen sind versioniert), API nie cachen.
const CACHE = 'shadowtrick-v32';
const CORE = ['/', '/index.html', '/app.js?v=32', '/style.css?v=32', '/cards.json',
  '/anleitung.html', '/manifest.webmanifest', '/icon-192-shadowtrick.png',
  '/icon-512-shadowtrick.png', '/cards/rueckseite-shadowtrick.webp', '/menu-bg.webp'];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE)
      // cache:'reload' umgeht den HTTP-Cache, damit wirklich die neue Version landet
      .then(c => c.addAll(CORE.map(u => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function isNetworkFirst(url, request) {
  if (request.mode === 'navigate') return true;
  return /\.(html|js|css|json|webmanifest)$/.test(url.pathname) || url.pathname === '/';
}

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return; // Spielstand immer frisch vom Server

  if (isNetworkFirst(url, e.request)) {
    e.respondWith(
      fetch(e.request, { cache: 'no-cache' })
        .then(r => {
          if (r && r.ok) {
            const copy = r.clone();
            caches.open(CACHE).then(c => c.put(e.request, copy));
          }
          return r;
        })
        .catch(() => caches.match(e.request).then(hit =>
          hit || (e.request.mode === 'navigate' ? caches.match('/index.html') : Response.error())))
    );
    return;
  }

  // Bilder/Icons: cache-first, Dateinamen sind versioniert
  e.respondWith(
    caches.match(e.request).then(hit => hit || fetch(e.request).then(r => {
      if (r && r.ok) {
        const copy = r.clone();
        caches.open(CACHE).then(c => c.put(e.request, copy));
      }
      return r;
    }))
  );
});
