const BOOT_CACHE = 'concorsi-quiz-v5';
const RELEASE_PREFIX = 'concorsi-release-';
const META_CACHE = 'concorsi-update-state';
const scope = self.registration.scope;
const releaseUrl = new URL('release.json', scope).href;
const activeKey = new URL('__active_release__', scope).href;
const assets = [
  'index.html', 'styles.css', 'app.js', 'questions.js', 'questions.json',
  'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png',
  'apple-touch-icon.png', 'vendor/pdfjs/pdf.min.mjs', 'vendor/pdfjs/pdf.worker.min.mjs',
];

const hex = buffer => Array.from(new Uint8Array(buffer), byte => byte.toString(16).padStart(2, '0')).join('');
const digest = async buffer => hex(await crypto.subtle.digest('SHA-256', buffer));
const textAsset = /\.(html|css|m?js|json|webmanifest|svg)$/;
async function fileDigest(response, path) {
  const bytes = textAsset.test(path)
    ? new TextEncoder().encode((await response.text()).replace(/\r\n/g, '\n'))
    : await response.arrayBuffer();
  return digest(bytes);
}

async function installRelease() {
  const network = {cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(90000)};
  const response = await fetch(releaseUrl, network);
  if (!response.ok) throw new Error('Versione pubblicata non disponibile.');
  const bytes = await response.arrayBuffer();
  const {files} = JSON.parse(new TextDecoder().decode(bytes));
  if (!files || Object.keys(files).length !== assets.length ||
      assets.some(path => !/^[a-f0-9]{64}$/.test(files[path]))) {
    throw new Error('Elenco dei file della versione non valido.');
  }
  const version = await digest(bytes);
  const name = RELEASE_PREFIX + version;
  const metadata = await caches.open(META_CACHE);
  const active = await metadata.match(activeKey);
  if (active && await active.text() === name) return false;
  if (!active) {
    const boot = await caches.open(BOOT_CACHE);
    const checks = await Promise.all(assets.map(async path => {
      const local = await boot.match(new URL(path, scope));
      return local && await fileDigest(local, path) === files[path];
    }));
    if (checks.every(Boolean)) return false;
  }

  const cache = await caches.open(name);
  try {
    for (const path of assets) {
      const url = new URL(path, scope);
      const file = await fetch(url, network);
      if (!file.ok || await fileDigest(file.clone(), path) !== files[path]) {
        throw new Error('La pubblicazione è incompleta. Riprova tra poco.');
      }
      await cache.put(url, file);
    }
    await metadata.put(activeKey, new Response(name));
  } catch (error) {
    await caches.delete(name);
    throw error;
  }
  const names = await caches.keys();
  await Promise.allSettled(names.filter(key => key.startsWith(RELEASE_PREFIX) && key !== name)
    .map(key => caches.delete(key)));
  return true;
}

self.addEventListener('install', event => {
  event.waitUntil(caches.open(BOOT_CACHE).then(cache => cache.addAll(
    assets.map(path => new Request(new URL(path, scope), {cache: 'reload'})),
  )));
});
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

let pendingUpdate;
self.addEventListener('message', event => {
  const port = event.ports[0];
  if (event.data?.type !== 'CHECK_UPDATE' || !port) return;
  pendingUpdate ??= installRelease().finally(() => { pendingUpdate = undefined; });
  event.waitUntil(pendingUpdate.then(
    changed => port.postMessage({changed}),
    error => port.postMessage({error: error.message}),
  ));
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || !event.request.url.startsWith(scope)) return;
  event.respondWith((async () => {
    const metadata = await caches.open(META_CACHE);
    const active = await metadata.match(activeKey);
    const cache = await caches.open(active ? await active.text() : BOOT_CACHE);
    const url = event.request.mode === 'navigate' ? new URL('index.html', scope) : event.request;
    return await cache.match(url) || new Response('Risorsa non disponibile offline', {status: 503});
  })());
});
