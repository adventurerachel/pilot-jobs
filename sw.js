// Pilot Jobs service worker: lets the page open with no signal (an airfield with poor coverage).
// It only stores the page itself, the airport list, the icons and the PDF/zip libraries. Nothing from your Apps Script is stored
// here: jobs are kept by the page (see "offline" in the README) and sent when the signal returns.
const CACHE = 'pilotjobs-shell-2026.12.08';
const SHELL = ['./', 'index.html', 'airports.json', 'manifest.webmanifest', 'favicon.svg', 'icon-192.png'];

self.addEventListener('install', e => {
  // each file separately: a missing icon must not stop the page from being stored
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(SHELL.map(u => c.add(u).catch(() => {})))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('pilotjobs-shell-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET') return;                                   // saving to the script is never cached
  if (url.hostname.endsWith('script.google.com') || url.hostname.endsWith('googleusercontent.com')) return;
  const page = req.mode === 'navigate' || url.pathname.endsWith('/index.html');
  if (page) {
    // newest page when there is signal, the stored one when there is not
    e.respondWith(fetch(req).then(r => { const copy = r.clone(); caches.open(CACHE).then(c => c.put('index.html', copy)); return r; })
      .catch(() => caches.match('index.html').then(r => r || caches.match('./'))));
    return;
  }
  e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(r => {
    if (r && (r.ok || r.type === 'opaque')) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
    return r;
  })));
});
