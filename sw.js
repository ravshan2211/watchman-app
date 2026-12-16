// WATCHMAN veb-ilovasi service worker'i:
// 1) ilova qobig'ini keshlaydi - internet sekin bo'lsa ham tez ochiladi;
// 2) serverdan kelgan push-bildirishnomalarni ko'rsatadi (ilova yopiq bo'lsa ham).
// index.html dagi ?v= bilan bir xil raqam - har yangilanishda ikkalasini oshiring.
const CACHE = 'watchman-v55';
importScripts('./i18n.js?v=55');  // trEvent(), LANGS, PREFS_CACHE (tanlangan til)
const SHELL = [
  './',
  './index.html',
  './styles.css?v=55',
  './i18n.js?v=55',
  './wmgeo.js?v=55',
  './wmble.js?v=55',
  './app.js?v=55',
  './manifest.webmanifest',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './img/ic_bot_aux1.svg',
  './img/ic_bot_aux2.svg',
  './img/ic_bot_aux3.svg',
  './img/ic_bot_bagaj.svg',
  './img/ic_bot_lock.svg',
  './img/ic_bot_mator_block_off.svg',
  './img/ic_bot_mator_block_on.svg',
  './img/ic_bot_un_lock.svg',
  './img/ic_car.png',
  './img/ic_car_tutun1.svg',
  './img/ic_car_tutun2.svg',
  './img/ic_lock.svg',
  './img/ic_lock_ochiq.svg',
  './img/ic_menu_local.svg',
  './img/ic_bot_signal.svg',
  './img/ic_bot_fara.svg',
  './img/ic_bot_telefon.svg',
  './img/ic_bot_bakavoy.svg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== PREFS_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Tarmoq birinchi, bo'lmasa kesh - yangi versiya chiqsa darhol olinadi.
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith(
    fetch(req)
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy));
        return res;
      })
      .catch(() => caches.match(req).then((r) => r || caches.match('./index.html'))),
  );
});

// iOS har bir push uchun bildirishnoma ko'rsatilishini talab qiladi - shuning
// uchun har doim ko'rsatamiz.
async function swLang() {
  try {
    const r = await (await caches.open(PREFS_CACHE)).match('./lang');
    const v = r ? (await r.text()).trim() : 'uz';
    return LANGS.includes(v) ? v : 'uz';
  } catch { return 'uz'; }
}

// Telefonda 2+ mashina bo'lsa - sarlavha oldiga mashina nomi (ilova './cars' ga yozadi).
async function swCarName(login) {
  if (!login) return '';
  try {
    const r = await (await caches.open(PREFS_CACHE)).match('./cars');
    const v = r ? await r.json() : null;
    return v && v.count > 1 && v.names ? (v.names[login] || login) : '';
  } catch { return ''; }
}

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { body: event.data && event.data.text() }; }
  const login = typeof data.login === 'string' ? data.login : '';
  event.waitUntil(Promise.all([swLang(), swCarName(login)]).then(([lang, car]) => {
    const title = trEvent(data.title || 'WATCHMAN', lang);
    return self.registration.showNotification(car ? car + ' · ' + title : title, {
      body: trEvent(data.body || 'Yangi xabar', lang),
      icon: 'icons/icon-192.png',
      badge: 'icons/icon-192.png',
      tag: 'watchman-' + (data.ts || Date.now()),
      data: { url: './', login },
    });
  }));
});

// Bosilganda ilova ochiladi va (bir nechta mashina bo'lsa) o'sha mashinaga o'tadi.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const login = (event.notification.data && event.notification.data.login) || '';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if ('focus' in c) {
          if (login) c.postMessage({ type: 'openCar', login });
          return c.focus();
        }
      }
      // Heshdagi qism (#...) serverga yuborilmaydi.
      return self.clients.openWindow(login ? './#car=' + encodeURIComponent(login) : './');
    }),
  );
});
