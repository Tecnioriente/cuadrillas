/* Guarda la pantalla en el celular para que abra sin señal. Cada vez que hay red se actualiza y el cambio se ve en la siguiente apertura. */
const CAJA = 'cuadrillas';
const ARCHIVOS = ['./', 'index.html', 'config.js', 'manifest.webmanifest', 'icono-192.png', 'icono-512.png', 'icono-180.png', 'icono-borde.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CAJA).then(c => c.addAll(ARCHIVOS.map(a => new Request(a, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  const red = fetch(e.request, { cache: 'no-cache' }).then(r => { if (r.ok) { const k = r.clone(); caches.open(CAJA).then(c => c.put(e.request, k)); } return r; });
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || red));
  e.waitUntil(red.catch(() => {}));
});
