// Service worker : permet l'usage hors-ligne.
// Pense à changer CACHE_VERSION quand tu publies une nouvelle version.
const CACHE_VERSION = 'antomani-v4';
const ASSETS = [
  './', 'index.html', 'css/style.css',
  'js/foods.js', 'js/app.js', 'js/scan.js', 'js/sync.js',
  'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png'
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE_VERSION).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE_VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Réseau d'abord (toujours la dernière version en ligne), cache en secours hors-ligne.
// Les appels vers d'autres domaines (API Anthropic) ne sont jamais interceptés.
self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith(
    fetch(req)
      .then(res => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE_VERSION).then(c => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then(hit => hit || caches.match('index.html')))
  );
});
