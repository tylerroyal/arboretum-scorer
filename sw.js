const VERSION='0.4.5',CACHE='arboretum-scan-lab-'+VERSION;
const FILES=['./','./index.html','./app.js','./scoring.js','./scoring-ui.js','./style.css','./worker.js','./engine.js','./opencv.js','./model.json','./manifest.webmanifest','./icon-192.png','./icon-512.png'];
const url=f=>new URL(f,self.registration.scope);
self.addEventListener('install',e=>e.waitUntil((async()=>{
 // Download every asset fresh. Do not promote a partially deployed or stale
 // release, and do not delete the previous offline snapshot if download fails.
 try{
  const cache=await caches.open(CACHE);
  await cache.addAll(FILES.map(f=>new Request(url(f),{cache:'reload'})));
  for(const f of ['./','./index.html']){
   const r=await cache.match(url(f));if(!r||(await r.text()).indexOf('data-app-version="'+VERSION+'"')===-1)throw Error('Release HTML does not match');
  }
  const app=await cache.match(url('./app.js'));if(!app||(await app.text()).indexOf("VERSION='"+VERSION+"'")===-1)throw Error('Release script does not match');
  await self.skipWaiting();
 }catch(err){await caches.delete(CACHE);throw err}
})()));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('arboretum-scan-lab-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('message',e=>{if(e.data?.type==='version')e.ports?.[0]?.postMessage({version:VERSION})});
self.addEventListener('fetch',e=>{
 if(e.request.method!=='GET'||new URL(e.request.url).origin!==location.origin)return;
 const u=new URL(e.request.url),base=new URL(self.registration.scope);
 // update.html and release.json are intentionally never served from offline cache.
 if(u.pathname===base.pathname||FILES.some(f=>url(f).pathname===u.pathname)){
  e.respondWith(caches.open(CACHE).then(c=>c.match(e.request,{ignoreSearch:true})).then(r=>r||fetch(e.request)));
 }
});
