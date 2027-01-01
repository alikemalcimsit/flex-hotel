import { appUrlOf, noticeOf, sourceOf } from './notice.js';

/* global __PRECACHE__, __ALERT_LABELS__, __VERSION__ */

/**
 * Uygulama kapalıyken de çalışan betik (modül 73): kabuğu önbelleğe alır, anlık bildirimi gösterir, dokununca doğru sayfayı açar.
 * Otel verisi burada saklanmaz: önbellekte yalnız uygulamanın kendi dosyaları durur (son görülen bilgiler: `lib/seenCache.js`).
 */

const FILES = __PRECACHE__;
const SHELL = '/mobil/index.html';
const PREFIX = 'hotelos-mobil-';
const CACHE = PREFIX + __VERSION__;

self.addEventListener('install', (event) => {
  // Tarayıcının kendi önbelleğindeki eski dosya yeni sürüme karışmasın.
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES.map((url) => new Request(url, { cache: 'reload' })))));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((name) => name.startsWith(PREFIX) && name !== CACHE).map((name) => caches.delete(name))))
      .then(() => self.clients.claim()),
  );
});

// Yeni sürüm kendiliğinden devreye girmez: kişi iş yaparken sayfası değişmesin. Uygulama uygun anda haber verir.
self.addEventListener('message', (event) => {
  if (event.data?.type === 'ACTIVATE') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const source = sourceOf(event.request, self.location.origin, FILES);
  if (!source) return;
  event.respondWith(caches.match(source === 'SHELL' ? SHELL : event.request, { cacheName: CACHE, ignoreVary: true }).then((hit) => hit ?? fetch(event.request)));
});

self.addEventListener('push', (event) => {
  let payload = null;
  try {
    payload = event.data?.json() ?? null;
  } catch {
    // İçerik okunamadıysa da bildirim gösterilir: göstermeyen uygulamanın iznini tarayıcı kaldırır.
  }
  const { title, options } = noticeOf(payload, __ALERT_LABELS__);
  event.waitUntil(Promise.all([self.registration.showNotification(title, options), self.navigator.setAppBadge?.().catch(() => {})]));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = appUrlOf(event.notification.data?.url);
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (windows) => {
      const open = windows.find((client) => new URL(client.url).pathname.startsWith('/mobil/'));
      if (!open) return self.clients.openWindow(url);
      open.postMessage({ type: 'OPEN', url });
      return open.focus();
    }),
  );
});
