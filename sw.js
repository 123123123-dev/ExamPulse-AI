// Minimal Service Worker required for Chrome/Edge/Android direct one-click PWA install
self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  // Pass all requests straight to the network so live search and API calls stay fresh
  event.respondWith(fetch(event.request));
});
