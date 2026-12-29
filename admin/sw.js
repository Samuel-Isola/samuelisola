const CACHE = 'kit-admin-v1';
const SCOPE = new URL(self.registration.scope);
const SHELL_URL = new URL('./', SCOPE).href;
const SHARED = new URL('../shared/', SCOPE).pathname;
const SHELL = ['./', './admin.css', './theme-boot.js', './app.js', './manifest.webmanifest', './icons/icon-192.png'].map((p) => new URL(p, SCOPE).href);

const OFFLINE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Offline</title></head>
<body style="font:16px/1.5 system-ui,sans-serif;background:#F3F3F0;color:#10100F;display:grid;place-items:center;min-height:100vh;margin:0;padding:24px;text-align:center">
<div><h1 style="font-size:20px">You're offline</h1><p>The admin needs the internet to load your site's content. Connect, then try again.</p>
<button onclick="location.reload()" style="font:inherit;padding:10px 18px;border-radius:10px;border:0;background:#2350C8;color:#fff">Try again</button></div></body></html>`;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).catch(() => {}));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('kit-admin-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== SCOPE.origin) return;
  const nav = req.mode === 'navigate';
  if (!nav && !url.pathname.startsWith(SCOPE.pathname) && !url.pathname.startsWith(SHARED)) return;
  if (url.pathname.endsWith('/sw.js')) return;
  event.respondWith(networkFirst(req, nav));
});

async function networkFirst(req, nav) {
  const key = nav ? SHELL_URL : req.url.split('#')[0];
  try {
    const res = await fetch(req);
    if (res.ok && res.type === 'basic') {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(key, copy)).catch(() => {});
    }
    return res;
  } catch (err) {
    const hit = await caches.match(key, { ignoreSearch: nav });
    if (hit) return hit;
    if (nav) return new Response(OFFLINE, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    throw err;
  }
}
