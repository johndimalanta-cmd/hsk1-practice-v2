// Offline cache for HSK 1-6 Practice (GitHub Pages subpath friendly: all paths relative).
// First visit precaches the app shell, the JS/CSS bundle, and every level's
// word data, so all levels open offline after one visit. Stroke-order files
// (2,781 files, ~8.4 MB) are too big to precache; they runtime-cache per
// character in a separate cache that survives app updates, so writing
// practice works offline for characters already opened once.
const CACHE = 'hsk1-practice-v2-phase7';
const STROKE_CACHE = 'hsk1-practice-strokes-v1';
const PRECACHE = [
  './', './index.html', './manifest.webmanifest', './faq.html',
  './icons/apple-touch-icon.png', './icons/icon-192.png', './icons/icon-512.png',
  './install.html', './images/add-to-home-screen.jpg', './images/add-to-home-screen-android.svg',
  './audio/greeting-john.mp3', './audio/nihao-john.mp3',
  './data/manifest.json',
  './data/hsk-1.json', './data/hsk-2.json', './data/hsk-3.json',
  './data/hsk-4.json', './data/hsk-5.json', './data/hsk-6.json',
  './data/hsk-1-guides.json', './data/hsk-2-guides.json', './data/hsk3-speaking.json',
];

// The bundle filenames are hashed at build time, so discover them from
// index.html (and lazy chunks, e.g. hanzi-writer, from the main bundle).
async function bundleAssets() {
  const found = new Set();
  try {
    const html = await (await fetch('./index.html')).text();
    for (const m of html.matchAll(/assets\/[\w.-]+\.(?:js|css)/g)) found.add('./' + m[0]);
    for (const asset of [...found].filter((a) => a.endsWith('.js'))) {
      try {
        const js = await (await fetch(asset)).text();
        for (const m of js.matchAll(/(?:assets\/|\.\/)([\w.-]+\.js)(?![\w])/g)) if (m[1] !== 'sw.js') found.add('./assets/' + m[1]);
      } catch { /* main bundle still precaches below */ }
    }
  } catch { /* shell + data still precache below */ }
  return [...found];
}

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const assets = await bundleAssets();
    // addAll is all-or-nothing; cache individually so one missing file
    // cannot block offline support for everything else.
    await Promise.all([...PRECACHE, ...assets].map((url) => cache.add(url).catch(() => {})));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== STROKE_CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // YouTube thumbnails etc. go to the network
  if (url.pathname.includes('/strokes/')) {
    // Stroke data never changes for a character: cache-first.
    e.respondWith(caches.open(STROKE_CACHE).then(async (cache) => {
      const hit = await cache.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) cache.put(req, res.clone());
      return res;
    }));
    return;
  }
  // Network-first for everything else: online users always get the newest
  // deploy; the precache is the offline fallback.
  e.respondWith(
    fetch(req)
      .then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); return res; })
      .catch(() => caches.match(req).then((m) => m || caches.match('./index.html')))
  );
});
