// Service worker PWA: hanya cache aset statis aplikasi.
// Data penjualan, API, dan sesi TIDAK pernah di-cache.
const CACHE = 'perdana-statis-v1';
const ASSETS = [
  '/', '/index.html', '/style.css', '/app.js',
  '/manifest.webmanifest', '/icon-192.png', '/icon-512.png',
  '/fonts/poppins-400.woff2', '/fonts/poppins-500.woff2',
  '/fonts/poppins-600.woff2', '/fonts/poppins-700.woff2',
  '/fonts/poppins-800.woff2',
];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  // API dan metode selain GET selalu ke jaringan, tidak di-cache.
  if (e.request.method !== 'GET' || url.pathname.startsWith('/api/')) return;
  // Aset statis: jaringan dulu agar update cepat sampai, cache sebagai cadangan offline.
  e.respondWith(fetch(e.request).then((res) => {
    if (res.ok && ASSETS.includes(url.pathname)) {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copy));
    }
    return res;
  }).catch(() => caches.match(e.request)));
});
