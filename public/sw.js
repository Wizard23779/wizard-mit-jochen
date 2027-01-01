// SHADOWTRICK Service Worker
// Strategie: HTML/JS/CSS/JSON network-first (immer frisch, Cache nur offline),
// Kartenbilder/Icons cache-first (Dateinamen sind versioniert), API nie cachen.
const CACHE = 'shadowtrick-v130';
const CORE = ['/', '/index.html', '/app.js?v=130', '/style.css?v=130', '/cards.json',
  '/anleitung.html', '/manifest.webmanifest', '/icon-192-shadowtrick.png',
  '/icon-512-shadowtrick.png', '/cards/rueckseite-shadowtrick.webp', '/cards/rueck-urwyrm-v2.webp', '/cards/rueck-irrlicht-v2.webp', '/cards/rueck-mondbestie-v2.webp', '/cards/rueck-bannkreis-v2.webp', '/cards/rueck-feuerberge-v2.webp', '/cards/rueck-tiefsee-v2.webp', '/cards/rueck-waldgeist-v2.webp', '/cards/rueck-sphinx-v2.webp', '/cards/rueck-mondphasen.webp', '/cards/rueck-sternenrunen.webp', '/cards/rueck-drachenauge.webp', '/menu-bg.webp', '/portal-start.webp', '/avatar-bg-feuerberge.webp',
  '/musik-dunkel.ogg', '/musik-intro-v2.ogg', '/jsqr.js'];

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
  if (url.pathname === '/SHADOWTRICK.apk') return; // APK-Download: nie cachen, immer frisch vom Server
  if (url.pathname === '/besucher.html') return; // Verborgene Statistik: nie cachen, Schlüsselprüfung läuft serverseitig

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

  // Musik: cache-first, Range-Anfragen aus dem Cache beantworten
  if (/\.(ogg|mp3)$/.test(url.pathname)) {
    e.respondWith(
      caches.match(url.pathname).then(hit => {
        const range = e.request.headers.get('range');
        if (hit && range) {
          return hit.blob().then(blob => {
            const m = /bytes=(\d*)-(\d*)/.exec(range);
            const start = m && m[1] ? parseInt(m[1], 10) : 0;
            const end = m && m[2] ? Math.min(parseInt(m[2], 10), blob.size - 1) : blob.size - 1;
            return new Response(blob.slice(start, end + 1), {
              status: 206,
              headers: {
                'Content-Type': blob.type || 'audio/ogg',
                'Content-Range': `bytes ${start}-${end}/${blob.size}`,
                'Accept-Ranges': 'bytes',
                'Content-Length': String(end - start + 1),
              },
            });
          });
        }
        return hit || fetch(e.request).then(r => {
          if (r && r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(url.pathname, copy)); }
          return r;
        });
      })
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
