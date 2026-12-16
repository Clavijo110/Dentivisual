/* Service worker de Dentivisual (generado en el build: __VERSION__).
 * Solo precachea los archivos de la propia aplicación y responde a peticiones GET del mismo origen.
 * No cachea modelos ni datos del usuario (los modelos se leen localmente y nunca pasan por la red). */
const CACHE = 'dentivisual-__VERSION__';
const ASSETS = __PRECACHE__;
const scope = self.registration.scope;
const abs = (p) => new URL(p, scope).href;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS.map(abs))));
  // Sin skipWaiting: la versión nueva espera a que se cierren las pestañas, para no recargar a mitad de una sesión.
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('dentivisual-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.mode === 'navigate') {
    event.respondWith(
      caches.match(abs('index.html')).then((r) => r || caches.match(abs('./'))).then((r) => r || fetch(req)),
    );
    return;
  }
  event.respondWith(caches.match(req, { ignoreSearch: true, ignoreVary: true }).then((r) => r || fetch(req)));
});
