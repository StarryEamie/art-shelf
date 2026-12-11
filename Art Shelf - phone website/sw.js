// Art Shelf service worker: works offline, and receives pictures from the phone's Share menu.
const SHELL = 'artshelf-shell-v1';
const FILES = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png', './icon-180.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('artshelf-shell-') && k !== SHELL).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Pictures shared from another app arrive here. Keep them in an inbox, then open Art Shelf to pick a board.
async function receiveShare(request) {
  const form = await request.formData();
  const inbox = await caches.open('artshelf-inbox');
  const old = await inbox.match('inbox/meta');
  const meta = old ? await old.json() : { files: [] };
  const stamp = Date.now();
  await Promise.all(form.getAll('media').map((file, i) => {
    if (!file || typeof file === 'string') return null;
    const key = 'inbox/file-' + stamp + '-' + i;
    meta.files.push({ key, name: file.name || 'shared', type: file.type || '' });
    return inbox.put(key, new Response(file, { headers: { 'Content-Type': file.type || 'application/octet-stream' } }));
  }));
  ['title', 'text', 'url'].forEach(k => { const v = form.get(k); if (v) meta[k] = String(v); });
  await inbox.put('inbox/meta', new Response(JSON.stringify(meta), { headers: { 'Content-Type': 'application/json' } }));
  return Response.redirect('./?shared=1', 303);
}

self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (req.method === 'POST' && url.pathname.endsWith('/share')) { e.respondWith(receiveShare(req)); return; }
  if (req.method !== 'GET') return;
  // the app page: try the internet first so updates arrive, use the saved copy when offline
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then(r => { const copy = r.clone(); caches.open(SHELL).then(c => c.put('./index.html', copy)); return r; })
      .catch(() => caches.match('./index.html').then(r => r || caches.match('./'))));
    return;
  }
  e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(SHELL).then(c => c.put(req, copy)); }
    return r;
  })));
});
