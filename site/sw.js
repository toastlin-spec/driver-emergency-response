/* Service Worker：整個 App（含 SDS 頁面圖、證件圖）預先快取，沒有網路也能用。
   VERSION 與 ASSETS 由 tools/build.ps1 自動產生，請勿手動修改 BUILD 區塊。 */
// @@BUILD_START
const VERSION = 'afd0fa29fc';
const ASSETS = [
  './',
  'app.css',
  'app.js',
  'data/app.json',
  'data/contacts.json',
  'data/fleet.json',
  'data/fwy.json',
  'data/manual.json',
  'data/procedures.json',
  'data/sds.json',
  'data/tow.json',
  'files/certs/tank-185d.jpg',
  'files/certs/tank-205d.jpg',
  'files/certs/tank-275d.jpg',
  'files/certs/tank-hba3260.jpg',
  'files/certs/tank-hba3276.jpg',
  'files/certs/tank-hba3286.jpg',
  'files/certs/tank-hba3287.jpg',
  'files/certs/tank-hc073.jpg',
  'files/certs/tank-hc082.jpg',
  'files/manual/m23-1.jpg',
  'files/manual/m23-10.jpg',
  'files/manual/m23-11.jpg',
  'files/manual/m23-12.jpg',
  'files/manual/m23-2.jpg',
  'files/manual/m23-3.jpg',
  'files/manual/m23-4.jpg',
  'files/manual/m23-5.jpg',
  'files/manual/m23-6.jpg',
  'files/manual/m23-7.jpg',
  'files/manual/m23-8.jpg',
  'files/manual/m23-9.jpg',
  'files/manual/m24-1.jpg',
  'files/manual/m24-2.jpg',
  'files/manual/m24-3.jpg',
  'files/manual/m24-4.jpg',
  'files/manual/m24-5.jpg',
  'files/manual/m71d-1.jpg',
  'files/manual/m71d-2.jpg',
  'files/manual/m71d-3.jpg',
  'files/manual/m71d-4.jpg',
  'files/manual/m71d-5.jpg',
  'files/manual/m71u-1.jpg',
  'files/manual/m71u-2.jpg',
  'files/manual/m71u-3.jpg',
  'files/manual/m71u-4.jpg',
  'files/manual/m71u-5.jpg',
  'files/manual/m71u-6.jpg',
  'files/manual/m72d-1.jpg',
  'files/manual/m72d-2.jpg',
  'files/manual/m72d-3.jpg',
  'files/manual/m72d-4.jpg',
  'files/manual/m72d-5.jpg',
  'files/manual/m72u-1.jpg',
  'files/manual/m72u-2.jpg',
  'files/manual/m72u-3.jpg',
  'files/manual/m72u-4.jpg',
  'files/manual/m73d-1.jpg',
  'files/manual/m73d-2.jpg',
  'files/manual/m73d-3.jpg',
  'files/manual/m73d-4.jpg',
  'files/manual/m73d-5.jpg',
  'files/manual/m73d-6.jpg',
  'files/manual/m73u-1.jpg',
  'files/manual/m73u-2.jpg',
  'files/manual/m73u-3.jpg',
  'files/manual/m73u-4.jpg',
  'files/manual/m73u-5.jpg',
  'files/manual/m73u-6.jpg',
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
