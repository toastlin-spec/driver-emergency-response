/* Service Worker：整個 App（含 SDS 頁面圖、證件圖）預先快取，沒有網路也能用。
   VERSION 與 ASSETS 由 tools/build.ps1 自動產生，請勿手動修改 BUILD 區塊。 */
// @@BUILD_START
const VERSION = 'cb9891cd98';
const ASSETS = [
  './',
  'app.css',
  'app.js',
  'data/app.json',
  'data/contacts.json',
  'data/fleet.json',
  'data/procedures.json',
  'data/sds.json',
  'data/tow.json',
  'files/certs/driver-chen.jpg',
  'files/certs/driver-lai.jpg',
  'files/certs/driver-wu.jpg',
  'files/certs/driver-yeh.jpg',
  'files/certs/tank-185d.jpg',
  'files/certs/tank-205d.jpg',
  'files/certs/tank-275d.jpg',
  'files/certs/tank-hba3260.jpg',
  'files/certs/tank-hba3276.jpg',
  'files/certs/tank-hba3286.jpg',
  'files/certs/tank-hba3287.jpg',
  'files/certs/tank-hc073.jpg',
  'files/certs/tank-hc082.jpg',
  'files/sds/diesel/p1.jpg',
  'files/sds/diesel/p2.jpg',
  'files/sds/diesel/p3.jpg',
  'files/sds/diesel/p4.jpg',
  'files/sds/diesel/p5.jpg',
  'files/sds/diesel/p6.jpg',
  'files/sds/g92/p1.jpg',
  'files/sds/g92/p2.jpg',
  'files/sds/g92/p3.jpg',
  'files/sds/g92/p4.jpg',
  'files/sds/g92/p5.jpg',
  'files/sds/g92/p6.jpg',
  'files/sds/g92/p7.jpg',
  'files/sds/g95/p1.jpg',
  'files/sds/g95/p2.jpg',
  'files/sds/g95/p3.jpg',
  'files/sds/g95/p4.jpg',
  'files/sds/g95/p5.jpg',
  'files/sds/g95/p6.jpg',
  'files/sds/g95/p7.jpg',
  'files/sds/g98/p1.jpg',
  'files/sds/g98/p2.jpg',
  'files/sds/g98/p3.jpg',
  'files/sds/g98/p4.jpg',
  'files/sds/g98/p5.jpg',
  'files/sds/g98/p6.jpg',
  'files/sds/g98/p7.jpg',
  'icons/apple-touch-icon.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'index.html',
  'manifest.webmanifest',
  'data/build.json'
];
// @@BUILD_END

const CACHE = 'eapp-' + VERSION;
const RUNTIME = 'eapp-rt-' + VERSION;   // 原始 SDS PDF：開過一次後才存

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS.map(u => new Request(u, { cache: 'reload' })))));
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith('eapp-') && k !== CACHE && k !== RUNTIME).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', e => { if (e.data === 'skipWaiting') self.skipWaiting(); });

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const isPage = req.mode === 'navigate' && !/\.[a-z0-9]+$/i.test(url.pathname.replace(/index\.html$/, ''));
  e.respondWith((async () => {
    const hit = isPage ? await caches.match('index.html') : await caches.match(req, { ignoreSearch: true });
    if (hit) return hit;
    try {
      const res = await fetch(req);
      if (res.ok && /\.(pdf|jpg|png)$/i.test(url.pathname)) (await caches.open(RUNTIME)).put(req, res.clone());
      return res;
    } catch (err) {
      return new Response('目前離線，這個檔案還沒下載過。', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    }
  })());
});
