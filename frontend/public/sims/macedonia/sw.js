/* Neutralized service worker for vendored OMNIX bundle: clears legacy cache and self-unregisters with no fetch handler. */
self.addEventListener('install', function () {
  self.skipWaiting();
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.delete('simulaciones-v6')
      .then(function () { return self.registration.unregister(); })
      .catch(function () { return self.registration.unregister(); })
  );
});
