const CACHE = 'pdfforge-cache-v1.0.2';
const CORE = ['./', './manifest.webmanifest', './icon-192.png', './icon-512.png'];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE).then(async cache => {
      await cache.add('./');
      await Promise.allSettled(
        ['./manifest.webmanifest', './icon-192.png', './icon-512.png']
          .map(url => cache.add(url))
      );
    })
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(k => k !== CACHE).map(k => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

async function saveToCache(request, response) {
  try {
    const cache = await caches.open(CACHE);
    await cache.put(request, response);
  } catch (e) {}
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // Cek update dari index.html harus selalu ambil dari server.
  if (url.searchParams.has('pfcheck')) return;

  // Halaman utama: pakai shell './', jangan './index.html'.
  // Cloudflare mengalihkan /index.html ke /, dan response hasil
  // redirect tidak boleh dikembalikan service worker untuk navigation.
  if (
    req.mode === 'navigate' ||
    url.pathname.endsWith('/') ||
    url.pathname.endsWith('/index.html')
  ) {
    event.respondWith((async () => {
      const cached = await caches.match('./');
      if (cached && !cached.redirected) return cached;

      try {
        const res = await fetch(req);
        const clean = res.redirected ? await fetch(res.url) : res;

        if (clean.ok) {
          await saveToCache('./', clean.clone());
        }

        return clean;
      } catch (e) {
        return cached && !cached.redirected ? cached : Response.error();
      }
    })());
    return;
  }

  // File satu domain: pakai cache, sekalian perbarui di belakang.
  if (url.origin === self.location.origin) {
    event.respondWith((async () => {
      const cached = await caches.match(req);

      const network = fetch(req)
        .then(async res => {
          if (res.ok && !res.redirected) {
            await saveToCache(req, res.clone());
          }
          return res;
        })
        .catch(() => cached);

      if (cached && !cached.redirected) return cached;

      const res = await network;
      return res || Response.error();
    })());
    return;
  }

  // Library CDN dan font: cache setelah pertama kali dipakai.
  event.respondWith((async () => {
    const cached = await caches.match(req);
    if (cached) return cached;

    try {
      const res = await fetch(req);

      if (res.ok || res.type === 'opaque') {
        await saveToCache(req, res.clone());
      }

      return res;
    } catch (e) {
      return Response.error();
    }
  })());
});