// Service worker: gemmer appens egne filer, så den starter uden internet.
// Data fra Airtable ligger i IndexedDB (se app.js), ikke her.
const CACHE = 'fluer-v10';
const FILES = ['./', './index.html', './app.js', './manifest.json', './logo.png',
  './fonts/roboto-latin-400-normal.woff2', './fonts/roboto-latin-700-normal.woff2'];

self.addEventListener('install', e =>
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES))));

self.addEventListener('activate', e =>
  e.waitUntil(caches.keys().then(ks =>
    Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))));

// Cache først, net som fallback. Airtable-kald går uden om cachen.
self.addEventListener('fetch', e => {
  if (new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.match(e.request).then(r => r || fetch(e.request)));
});
