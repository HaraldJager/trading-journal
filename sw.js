// Service worker : l'appli fonctionne hors ligne. Les news sont toujours rechargées en priorité depuis le réseau.
const VERSION = 'tj-v1.7.0';
const SHELL = [
  './', 'index.html', 'go.html', 'styles.css', 'manifest.webmanifest',
  'js/app.js', 'js/store.js', 'js/metrics.js', 'js/ctrader.js', 'js/theme.js', 'js/charts.js', 'js/sentiment.js', 'js/xlsx.js',
  'icons/icon-192.png', 'icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.endsWith('news.json')) {
    e.respondWith(fetch(e.request).then((r) => {
      const copy = r.clone();
      caches.open(VERSION).then((c) => c.put('news.json', copy));
      return r;
    }).catch(() => caches.match('news.json')));
    return;
  }
  // Réseau d'abord (pour recevoir les mises à jour), cache si hors ligne
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok) { const copy = r.clone(); caches.open(VERSION).then((c) => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('index.html'))));
});
