const CACHE='concorsi-quiz-v4';
const ASSETS=['./','./index.html','./styles.css','./app.js','./questions.js','./questions.json','./manifest.webmanifest','./icon.svg','./icon-192.png','./icon-512.png','./apple-touch-icon.png','./vendor/pdfjs/pdf.min.mjs','./vendor/pdfjs/pdf.worker.min.mjs'];
let onlineMode=false;
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS))));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE).map(k=>caches.delete(k))))));
self.addEventListener('message',e=>{if(e.data?.type==='SET_MODE')onlineMode=Boolean(e.data.online);});
self.addEventListener('fetch',e=>{if(e.request.method!=='GET')return;e.respondWith((async()=>{const cached=await caches.match(e.request);if(!onlineMode)return cached||new Response('Risorsa non disponibile offline',{status:503});try{const fresh=await fetch(e.request);if(fresh.ok){const cache=await caches.open(CACHE);cache.put(e.request,fresh.clone());}return fresh;}catch{return cached||new Response('Connessione non disponibile',{status:503});}})());});
