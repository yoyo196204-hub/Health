// Offline copy of the web app. The Android app bundles every file and does not use this worker.
// Every request for the app's own files asks GitHub for the current version first (a quick "has it changed?"
// check), so a stale file can never be mixed with a new one; the saved copy is used only when offline.
// STAMP is written by test/stamp.js and matches the ?v= on every file in index.html.
const STAMP = '889b90e019';
const CACHE = 'health-' + STAMP;
// FILES is written by test/stamp.js from index.html and the app's loadScript() calls: never edit it by hand.
const FILES = ['./', 'index.html', 'manifest.webmanifest', 'styles.css', 'flow.css', 'depth.css', 'zones.css', 'play.css', 'lib.js', 'errlog.js', 'words.js', 'release.js', 'hrv.js', 'analysis.js', 'data.js', 'exercises.js', 'opengym-ids.js', 'body-data.js', 'sane.js', 'store.js', 'rec.js', 'model.js', 'foods.js', 'energy.js', 'insights.js', 'facts.js', 'timeline.js', 'experiments.js', 'train.js', 'markers.js', 'native.js', 'feel.js', 'motion.js', 'ui.js', 'h9.js', 'lab.js', 'beats.js', 'view-strap.js', 'strap-trends.js', 'strap-read.js', 'zip.js', 'sqlite.js', 'hcbackup.js', 'gadgetbridge.js', 'watch.js', 'opengym.js', 'sync.js', 'safe.js', 'view-today.js', 'view-food.js', 'view-training.js', 'view-recovery.js', 'view-review.js', 'week.js', 'view-tests.js', 'view-me.js', 'view-records.js', 'view-checks.js', 'view-watch.js', 'view-timeline.js', 'scan.js', 'updater.js', 'trace.js', 'meter.js', 'size.js', 'flow.js', 'wide.js', 'depth.js', 'zones.js', 'play.js', 'toys.js', 'app.js', 'products.js', 'whole.js', 'indb.js'];
const SHELL = FILES.map(f => /\.(js|css|webmanifest)$/.test(f) ? `${f}?v=${STAMP}` : f).concat(['icon-192.png', 'icon-512.png', 'inter.woff2']);

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())
));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== location.origin || url.pathname.endsWith('.apk')) return;
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' })
      .then(r => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); } return r; })
      .catch(() => caches.match(e.request).then(hit => hit || caches.match(e.request, { ignoreSearch: true })))
  );
});
