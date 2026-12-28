const VERSION = 'level-shell-v43';
const scope = self.registration.scope;
const CACHE = VERSION + ':' + scope;
const SHELL = [
 './', './index.html', './level-mobile.css', './level-advanced.js',
 './level-autopilot.js', './manifest.webmanifest', './icon.svg',
 './journey.js', './journey.css', './daily.js', './coach.js',
 './assets/apple-touch-icon.png',
 './assets/icon-192.png',
 './assets/icon-512.png',
 './assets/items.webp',
 './assets/manrope-LICENSE.txt',
 './assets/manrope-cyrillic.woff2',
 './assets/manrope-latin.woff2',
 './assets/unbounded-LICENSE.txt',
 './assets/unbounded-cyrillic.woff2',
 './assets/unbounded-latin.woff2',
 './assets/valley.webp'
];
const shellURLs = new Set(SHELL.map(path => new URL(path, scope).href));
const indexURL = new URL('./index.html', scope).href;

// Install only the canonical start page. Some hosts redirect /index.html to /.
// Never store a portal or sign-in redirect as an offline application.
self.addEventListener('install', event => {
 const requests = [...shellURLs].filter(url => url !== indexURL)
  .map(url => new Request(url, {cache:'reload', mode:'same-origin', redirect:'error'}));
 event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(requests)));
});

self.addEventListener('activate', event => {
 event.waitUntil(caches.keys().then(keys => Promise.all(keys
  .filter(key => key.startsWith('level-shell-') && key.endsWith(':' + scope) && key !== CACHE)
  .map(key => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
 const request = event.request;
 if (request.method !== 'GET') return;
 const url = new URL(request.url);
 const path = url.origin + url.pathname;
 const home = request.mode === 'navigate' && (path === scope || path === indexURL);
 if (!home && !shellURLs.has(url.href)) return;
 event.respondWith(caches.open(CACHE).then(async cache =>
  (await cache.match(home ? scope : request)) || fetch(request)));
});
