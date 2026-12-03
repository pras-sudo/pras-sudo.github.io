/* ============================================================
   KASKU — Service Worker (sw.js)
   Menyimpan tampilan aplikasi di HP agar cepat dibuka & tetap
   terbuka saat offline. Data keuangan TIDAK disimpan di sini.
   Setiap kali kamu memperbarui file aplikasi, naikkan angka VERSI.
   ============================================================ */
const VERSI = 'kasku-v1';
const ASSETS = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './pdf.js',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSI).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== VERSI && k !== VERSI + '-font').map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Font Google: simpan setelah pertama kali diunduh
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    e.respondWith(caches.open(VERSI + '-font').then(async c => {
      const hit = await c.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok || res.type === 'opaque') c.put(req, res.clone());
      return res;
    }));
    return;
  }

  // Hanya file aplikasi sendiri; panggilan ke Google Apps Script tidak disentuh
  if (url.origin !== self.location.origin) return;

  // Tampilkan versi tersimpan dulu (cepat), lalu perbarui di belakang layar
  e.respondWith(caches.open(VERSI).then(async c => {
    const hit = await c.match(req, { ignoreSearch: true });
    const net = fetch(req).then(res => { if (res.ok) c.put(req, res.clone()); return res; }).catch(() => null);
    if (hit) { e.waitUntil(net); return hit; }
    const res = await net;
    if (res) return res;
    if (req.mode === 'navigate') return c.match('./index.html');
    return new Response('', { status: 504 });
  }));
});
