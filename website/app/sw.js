const CACHE = 'sable-app-926b20a19cc2';
const FILES = ["./apple-touch-icon.png","./assets/anatomical_figure-BtE2bhNl.glb","./assets/index-BG1D6ISy.css","./assets/index-Cbny-zxE.js","./assets/web-Ci-WJJDD.js","./icon-192.png","./icon-512.png","./index.html","./manifest.webmanifest","./nyx-icon.svg","./nyx-wordmark.svg"];
const urls = FILES.map((path) => new URL(path, self.registration.scope).href);
const indexUrl = new URL('./index.html', self.registration.scope).href;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(urls)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(
    keys.filter((key) => key.startsWith('sable-app-') && key !== CACHE).map((key) => caches.delete(key))
  )).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  if (request.mode === 'navigate' && request.url.startsWith(self.registration.scope)) {
    event.respondWith(fetch(request).catch(() => caches.open(CACHE).then((cache) => cache.match(indexUrl))));
    return;
  }
  if (urls.includes(request.url)) {
    event.respondWith(caches.open(CACHE).then(async (cache) => (await cache.match(request)) || fetch(request)));
  }
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (clients) => {
    const existing = clients.find((client) => client.url.startsWith(self.registration.scope));
    if (existing) return existing.focus();
    return self.clients.openWindow(self.registration.scope);
  }));
});
