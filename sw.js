/* Medicare 100× — Dawai Saathi Service Worker */
const CACHE_VERSION = 'medicare-100x-v2.1.0';
const APP_SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon.svg'
];

const FIREBASE_SDK_URLS = [
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js',
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth-compat.js',
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-database-compat.js'
];

const NEVER_CACHE_HOSTS = [
  'firebasedatabase.app',
  'firebaseio.com',
  'identitytoolkit.googleapis.com',
  'securetoken.googleapis.com',
  'generativelanguage.googleapis.com',
  'googleapis.com'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_VERSION);
    await cache.addAll(APP_SHELL);
    /* Best-effort caching of Firebase SDK scripts; cross-origin failures must not block SW install */
    await Promise.allSettled(
      FIREBASE_SDK_URLS.map(async (url) => {
        try {
          const res = await fetch(url, { mode: 'cors' });
          if (res && res.ok) await cache.put(url, res);
        } catch (_) { /* ignore offline/CORS failure during install */ }
      })
    );
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k))
    );
    await self.clients.claim();
  })());
});

function isBypassHost(hostname) {
  if (hostname === 'www.gstatic.com') return false;
  return NEVER_CACHE_HOSTS.some((h) => hostname === h || hostname.endsWith('.' + h));
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try {
    url = new URL(req.url);
  } catch (_) {
    return;
  }

  /* Never cache authenticated Firebase RTDB/Auth or Gemini API responses */
  if (isBypassHost(url.hostname)) return;

  /* Navigation requests: network-first, fallback to cached app shell */
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const net = await fetch(req);
        if (net && net.ok && url.origin === self.location.origin) {
          const cache = await caches.open(CACHE_VERSION);
          cache.put('./index.html', net.clone()).catch(() => {});
        }
        return net;
      } catch (_) {
        const cache = await caches.open(CACHE_VERSION);
        return (await cache.match('./index.html')) || (await cache.match('./')) || Response.error();
      }
    })());
    return;
  }

  /* Same-origin static assets & cached Firebase SDK scripts: cache-first with background refresh */
  if (url.origin === self.location.origin || FIREBASE_SDK_URLS.includes(req.url)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_VERSION);
      const cached = await cache.match(req);
      const fetchPromise = fetch(req).then((res) => {
        if (res && res.ok) cache.put(req, res.clone()).catch(() => {});
        return res;
      }).catch(() => null);

      return cached || (await fetchPromise) || Response.error();
    })());
  }
});

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const medicineId = data.medicineId || '';
  const slot = data.slot || '';
  const action = event.action || '';
  const mappedStatus = action === 'taken' ? 'taken' : (action === 'snooze' ? 'snoozed' : '');

  event.waitUntil((async () => {
    const windowClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (windowClients.length > 0) {
      const client = windowClients[0];
      if ('focus' in client) await client.focus();
      if (mappedStatus && medicineId && slot) {
        client.postMessage({
          type: 'dose-action',
          medicineId,
          slot,
          status: mappedStatus
        });
      }
      return;
    }
    let targetUrl = './index.html';
    if (mappedStatus && medicineId && slot) {
      const params = new URLSearchParams({ action: mappedStatus, med: medicineId, slot });
      targetUrl += '?' + params.toString();
    }
    if (self.clients.openWindow) {
      await self.clients.openWindow(targetUrl);
    }
  })());
});
