const CACHE_VERSION = 'dawai-saathi-v10';
const APP_SHELL = ['./', './index.html', './app.html', './manifest.webmanifest', './icons/icon.svg'];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE_VERSION)
      .then(c => c.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE_VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.hostname.includes('firebase') || url.hostname.includes('googleapis.com') || url.hostname.includes('emailjs.com') || url.hostname.includes('streamelements.com') || url.hostname.includes('razorpay.com')) return;

  e.respondWith(
    fetch(e.request).then(res => {
      if (res && res.ok && url.origin === self.location.origin) {
        const copy = res.clone();
        caches.open(CACHE_VERSION).then(c => c.put(e.request, copy));
      }
      return res;
    }).catch(() => {
      if (e.request.mode === 'navigate') {
        return caches.match('./app.html');
      }
      return caches.match(e.request).then(r => r || caches.match('./app.html'));
    })
  );
});
