// Offline shell. App files are network-first so an update lands on the next
// open; the OCR engine and voice clips are cache-first because they never
// change under the same name, so later scans work with no network at all.

const SHELL = 'expiry-shell-v2';
const RUNTIME = 'expiry-runtime-v2';
const APP_FILES = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './lib/prep.js',
  './lib/parse.js',
  './lib/speech.js',
  './lib/db.js',
  './manifest.webmanifest',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(APP_FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== SHELL && k !== RUNTIME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  const isBigAsset = /\/(vendor|audio|icons)\//.test(url.pathname);

  if (!isBigAsset) {
    // app shell and code: network first, cache as the offline fallback
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(SHELL).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req).then((hit) => hit || caches.match('./index.html')))
    );
    return;
  }

  // OCR engine, language data, voice clips: cache first, then network
  e.respondWith(
    caches.match(req).then((hit) => {
      if (hit) return hit;
      return fetch(req).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(RUNTIME).then((c) => c.put(req, copy));
        }
        return res;
      });
    })
  );
});
