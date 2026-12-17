const BOOT_CACHE = 'concorsi-quiz-v5';
const RELEASE_PREFIX = 'concorsi-release-';
const META_CACHE = 'concorsi-update-state';
const scope = self.registration.scope;
const releaseUrl = new URL('release.json', scope).href;
const activeKey = new URL('__active_release__', scope).href;
const migrationUrl = new URL('__aggiorna__', scope).href;
const migrationScriptUrl = new URL('__aggiorna__.js', scope).href;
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
  const network = {cache: 'no-store', redirect: 'error'};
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

async function findLocalCache() {
  const metadata = await caches.open(META_CACHE);
  const active = await metadata.match(activeKey);
  const names = [active && await active.text(), BOOT_CACHE, 'concorsi-quiz-v4', 'concorsi-quiz-v3'];
  for (const name of names.filter(Boolean)) {
    const index = await caches.match(new URL('index.html', scope), {cacheName: name});
    const home = index || await caches.match(scope, {cacheName: name});
    if (home) return {name, home};
  }
  return null;
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    // Existing installations keep their assets until the user checks for an update.
    if (await findLocalCache()) await self.skipWaiting();
  })());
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
    const local = await findLocalCache();
    if (event.request.url === migrationScriptUrl) return new Response(migrationScript, {
      headers: {'Content-Type': 'text/javascript; charset=utf-8'},
    });
    if (event.request.url === migrationUrl || (!local && event.request.mode === 'navigate')) {
      return new Response(migrationPage, {headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'",
      }});
    }
    if (!local) return new Response('Risorsa non disponibile offline', {status: 503});
    if (event.request.mode === 'navigate') {
      const html = await local.home.clone().text();
      if (html.includes('id="updateButton"')) return local.home;
      const link = '<p><a href="./__aggiorna__">Controlla aggiornamenti</a></p>';
      return new Response(html.replace('</header>', '</header>' + link), {
        headers: {'Content-Type': 'text/html; charset=utf-8'},
      });
    }
    return await caches.match(event.request, {cacheName: local.name}) ||
      new Response('Risorsa non disponibile offline', {status: 503});
  })());
});

const migrationPage = `<!doctype html>
<html lang="it"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Aggiorna Concorso test</title>
<style>body{font:1rem system-ui;max-width:38rem;margin:3rem auto;padding:0 1rem}button{font:inherit;padding:.8rem}p{line-height:1.5}</style>
<main><h1>Concorso test</h1>
<p>Passa a Online, poi premi Controlla aggiornamenti.</p>
<button id="network" aria-pressed="false">Offline</button>
<button id="check">Controlla aggiornamenti</button>
<p id="status" role="status"></p><a href="./">Torna all’app</a></main>
<script src="./__aggiorna__.js" defer></script></html>`;

const migrationScript = `
const button = document.querySelector('#check');
const status = document.querySelector('#status');
const network = document.querySelector('#network');
let online = false;
network.onclick = () => {
  online = !online;
  network.textContent = online ? 'Online' : 'Offline';
  network.setAttribute('aria-pressed', String(online));
  status.textContent = '';
};
button.onclick = () => {
  if (!online) {
    status.textContent = 'Prima rendi Online l’app dal tasto Offline.';
    return;
  }
  const worker = navigator.serviceWorker.controller;
  if (!worker) {
    status.textContent = 'Riapri la pagina e riprova.';
    return;
  }
  button.disabled = true;
  network.disabled = true;
  status.textContent = 'Controllo in corso…';
  const channel = new MessageChannel();
  const timer = setTimeout(() => finish('Il controllo impiega più del previsto. Riprova tra poco.'), 120000);
  function finish(error) {
    clearTimeout(timer);
    channel.port1.close();
    button.disabled = false;
    network.disabled = false;
    if (error) status.textContent = error;
    else location.replace('./');
  }
  channel.port1.onmessage = event => finish(event.data.error);
  worker.postMessage({type: 'CHECK_UPDATE'}, [channel.port2]);
};`;
