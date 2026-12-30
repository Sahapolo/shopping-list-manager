// ทำให้เปิดเว็บได้ตอนไม่มีเน็ต — เปลี่ยนเลข SHELL เมื่อเปลี่ยนรูปใน img/
importScripts('data.js');
const SHELL = 'shell-v7', PICS = 'pics-v1';
const FILES = ['./', 'style.css', 'names.js', 'data.js', 'images.js', 'sync-core.js', 'sync.js', 'app.js', 'manifest.webmanifest', 'icon.svg', 'credits.html',
  ...SEED.map(s => `img/${s[0]}.jpg`)];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k !== SHELL && k !== PICS).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

async function picture(req) {
  const hit = await caches.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok || res.type === 'opaque') {
    const copy = res.clone();
    caches.open(PICS).then(c => c.put(req, copy)).catch(() => {});
  }
  return res;
}
// ไฟล์เว็บ: เอาจากเน็ตก่อน ถ้าเกิน 3 วินาทีหรือไม่มีเน็ตใช้ที่เก็บไว้
async function page(req) {
  const cached = await caches.match(req, { ignoreSearch: true });
  const net = fetch(req).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(SHELL).then(c => c.put(req, copy)); }
    return res;
  });
  if (!cached) return net;
  net.catch(() => {});
  return Promise.race([net.catch(() => cached), new Promise(r => setTimeout(() => r(cached), 3000))]);
}
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).pathname.startsWith('/api/')) return;
  if (e.request.destination === 'image') e.respondWith(picture(e.request));
  else if (new URL(e.request.url).origin === location.origin) e.respondWith(page(e.request));
});
