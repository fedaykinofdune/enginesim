// Offline cache for the installed app. Bump VERSION when shipping changes.
const VERSION = 'pulselab-v1';
const SHELL = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css', 'css/fonts.css',
  'js/main.js', 'js/engine-data.js', 'js/engine-config.js', 'js/balance.js',
  'js/audio/engine-dsp.js', 'js/audio/audio-host.js', 'js/viz/engine3d.js',
  'js/ui/timeline.js', 'js/ui/panels.js', 'js/ui/pedal.js',
  'vendor/three.module.min.js', 'vendor/OrbitControls.js', 'vendor/RoomEnvironment.js',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
  'fonts/Barlow-400.woff2', 'fonts/Barlow-500.woff2', 'fonts/Barlow-600.woff2',
  'fonts/BarlowCondensed-500.woff2', 'fonts/BarlowCondensed-600.woff2', 'fonts/BarlowCondensed-700.woff2',
  'fonts/JetBrainsMono-400.woff2'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// network-first for HTML/JS so updates land; cache fallback when offline
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    fetch(req).then(res => {
      const copy = res.clone();
      caches.open(VERSION).then(c => c.put(req, copy)).catch(() => {});
      return res;
    }).catch(() => caches.match(req).then(r => r || caches.match('index.html')))
  );
});
