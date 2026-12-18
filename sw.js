// IDH IM Case Tracker service worker.
// Network only: clinical and academic records are never stored on the device.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
