const CACHE='arboretum-scan-lab-0.4.1';
const FILES=['./','./index.html','./app.js','./scoring.js','./scoring-ui.js','./style.css','./worker.js','./engine.js','./opencv.js','./model.json','./manifest.webmanifest','./icon-192.png','./icon-512.png'];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('arboretum-scan-lab-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{if(e.request.method!=='GET'||new URL(e.request.url).origin!==location.origin)return;
 const u=new URL(e.request.url),base=new URL(self.registration.scope);
 if(u.pathname===base.pathname||FILES.some(f=>new URL(f,base).pathname===u.pathname)){
  e.respondWith(caches.open(CACHE).then(c=>c.match(e.request,{ignoreSearch:true})).then(r=>r||fetch(e.request)));
 }
});
