'use strict';
const VERSION='0.3.2', $=s=>document.getElementById(s);
let worker,ready=false,job=0,active=null,photoImage=null,original=null,cards=[],history=[],selected=null,addCell=null,showOverlay=true,confirmed=false;
const colors={'Blue Spruce':'#3c8c9b','Cassia':'#d4b94d','Cherry Blossom':'#cf7f9c','Dogwood':'#9d9c8f','Jacaranda':'#7953a1','Maple':'#d57630','Oak':'#9c7550','Royal Poinciana':'#bb4d4a','Tulip Poplar':'#8eae54','Willow':'#587e45'};
let species=Object.keys(colors);
function status(message,working=false){$('status').textContent=message;$('status').classList.toggle('working',working)}
function setBusy(v){$('camera').disabled=v||!ready;$('upload').disabled=v||!ready;$('retake').disabled=v||!ready}
function startWorker(){worker=new Worker('worker.js');worker.onmessage=e=>{
 const d=e.data;if(d.type==='ready'){ready=window.ready=true;species=d.species;setBusy(false);status('Ready to scan.')}
 if(d.type==='error'){if(active&&d.id===active.id){active.reject(Error(d.error));active=null}else{status('Recognition could not start: '+d.error);setBusy(false)}}
 if(d.type==='progress'&&active&&active.id===d.id)status(d.message,true);
 if(d.type==='result'&&active&&active.id===d.id){active.resolve(d.result);active=null}
 };worker.onerror=e=>{if(active){active.reject(Error(e.message));active=null}status('Recognition could not start. Reload the app.');setBusy(false)}}
startWorker();
async function offlineReady(){if(!('serviceWorker' in navigator)||!('caches' in window)){$('offline').textContent='Offline unavailable';return}
 try{await navigator.serviceWorker.register('sw.js');await navigator.serviceWorker.ready;const c=await caches.open('arboretum-scan-lab-'+VERSION),urls=['./','index.html','app.js','scoring.js','scoring-ui.js','style.css','worker.js','engine.js','opencv.js','model.json','manifest.webmanifest','icon-192.png','icon-512.png'];if((await Promise.all(urls.map(u=>c.match(new URL(u,location.href))))).every(Boolean)){$('offline').textContent='Offline ready';$('offline').classList.add('ready')}else $('offline').textContent='Offline not ready'}catch{$('offline').textContent='Offline not ready'}}
offlineReady();
function scanPixels(data){return new Promise((resolve,reject)=>{let id=++job;active={id,resolve,reject};worker.postMessage({type:'scan',id,pixels:data.data.buffer,width:data.width,height:data.height},[data.data.buffer])})}
async function run(source,limit=1500){if(!ready)throw Error('Recognition still loading');if(active)throw Error('Scan in progress');resetScore();setBusy(true);status('Analyzing photo on this device…',true);$('report').hidden=true;let t=performance.now();
 try{let image=new Image();image.src=source;await image.decode();let scale=Math.min(1,limit/Math.max(image.width,image.height)),canvas=$('photo');canvas.width=Math.round(image.width*scale);canvas.height=Math.round(image.height*scale);let ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(image,0,0,canvas.width,canvas.height);photoImage=image;
  let r=await scanPixels(ctx.getImageData(0,0,canvas.width,canvas.height));r.timing.fullMs=performance.now()-t;original=r;$('physicalCount').value='';cards=r.cards.map((c,i)=>({...structuredClone(c),id:String(i),manual:false}));history=[];selected=null;addCell=null;confirmed=false;showOverlay=true;$('overlay').textContent='Hide overlay';$('report').hidden=false;$('reset').hidden=false;render();status('Scan complete.');return r;
 }catch(e){status('Unable to scan: '+e.message);throw e}finally{setBusy(false)}}
window.run=run;
function draw(){let canvas=$('photo'),ctx=canvas.getContext('2d');if(!photoImage)return;ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(photoImage,0,0,canvas.width,canvas.height);if(!showOverlay)return;
 for(let c of cards){if(!c.poly)continue;ctx.beginPath();c.poly.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.closePath();ctx.strokeStyle=c.id===selected?'#ffffff':c.uncertain||c.clipped||!c.grid?'#e7a52b':'#2ba66e';ctx.lineWidth=c.id===selected?8:4;ctx.stroke();let x=Math.max(5,c.center[0]-44),y=Math.max(25,c.center[1]);ctx.fillStyle='#1d3027e6';ctx.fillRect(x,y-21,88,29);ctx.fillStyle='white';ctx.font='bold 23px sans-serif';ctx.textAlign='center';ctx.fillText(c.value??'?',x+44,y+1);ctx.textAlign='start'}
 // Trace the selected scoring path over the identified positions.
 let path=focusedPath();if(path.length>1){
  ctx.beginPath();for(let i=1;i<path.length;i++){if(path[i-1].center&&path[i].center){ctx.moveTo(...path[i-1].center);ctx.lineTo(...path[i].center)}}ctx.strokeStyle='#fff';ctx.lineWidth=12;ctx.stroke();ctx.strokeStyle='#a76c0a';ctx.lineWidth=6;ctx.stroke();
  path.forEach((c,i)=>{if(!c.center)return;ctx.beginPath();ctx.arc(...c.center,16,0,Math.PI*2);ctx.fillStyle='#a76c0a';ctx.fill();ctx.strokeStyle='#fff';ctx.lineWidth=3;ctx.stroke();ctx.fillStyle='#fff';ctx.font='bold 19px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(i+1,...c.center);ctx.textBaseline='alphabetic';ctx.textAlign='start'})
 }
}
function choose(c){selected=c?.id??null;addCell=null;openEditor(c);renderGrid();draw()}
function saveUndo(){history.push(structuredClone(cards));confirmed=false;$('undo').disabled=false}
function addAt(x,y){selected=null;addCell=[x,y];openEditor(null,x,y);renderGrid();draw()}
function openEditor(c,x=0,y=0){$('editor').hidden=false;$('editorTitle').textContent=c?'Edit detected card':'Add missing card';$('species').replaceChildren(...species.map(s=>new Option(s,s)));$('species').value=c?.species??'Maple';$('value').replaceChildren(new Option('Select value',''),...Array.from({length:8},(_,i)=>new Option(String(i+1),String(i+1))));$('value').required=true;$('value').value=c?.value??'';$('x').value=c?.grid?.[0]??x;$('y').value=c?.grid?.[1]??y;$('remove').hidden=!c}
function closeEditor(){selected=null;addCell=null;$('editor').hidden=true}
function normBounds(){let ps=cards.filter(c=>c.grid).map(c=>c.grid);return{left:Math.min(0,...ps.map(p=>p[0]))-1,right:Math.max(0,...ps.map(p=>p[0]))+1,top:Math.min(0,...ps.map(p=>p[1]))-1,bottom:Math.max(0,...ps.map(p=>p[1]))+1}}
function renderGrid(){let g=$('grid');g.replaceChildren();let b=normBounds();let path=focusedPath(),stepIds=new Map(path.map((c,i)=>[c.id,i+1]));g.style.gridTemplateColumns='repeat('+(b.right-b.left+1)+',auto)';
 for(let y=b.top;y<=b.bottom;y++)for(let x=b.left;x<=b.right;x++){let list=cards.filter(c=>c.grid?.[0]===x&&c.grid?.[1]===y),c=list[0],el=document.createElement('button');el.className='cell';el.type='button';
  if(c){el.classList.add('filled');el.style.setProperty('--tree',colors[c.species]);if(c.uncertain||c.clipped||!c.value||list.length>1)el.classList.add('review');if(list.some(v=>v.id===selected))el.classList.add('selected');let num=document.createElement('span');num.className='num';num.textContent=c.value??'?';let sp=document.createElement('span');sp.className='sp';sp.textContent=c.species+(list.length>1?' +'+(list.length-1):'');el.append(num,sp);if(stepIds.has(c.id)){el.classList.add('on-path');let step=document.createElement('small');step.className='path-step';step.textContent=stepIds.get(c.id);el.append(step);}el.onclick=()=>choose(c);el.setAttribute('aria-label',c.species+' '+(c.value??'unknown')+' column '+x+' row '+y)}
  else{let p=document.createElement('span');p.className='plus';p.textContent='+';el.append(p);el.onclick=()=>addAt(x,y);el.setAttribute('aria-label','Add card column '+x+' row '+y)}
  g.append(el)
 }
 let u=$('unplaced');u.replaceChildren();let issues=cards.filter(c=>!c.grid||cards.filter(d=>d.grid&&c.grid&&d.grid.join()===c.grid.join()).length>1);for(let c of issues){let b=document.createElement('button');b.className='secondary';b.textContent=c.species+' '+(c.value??'?')+(c.grid?' · collision':' · unplaced');b.onclick=()=>choose(c);u.append(b)}
}
function validate(){let problems=[];if(!cards.length)problems.push('No cards.');if(cards.some(c=>!c.value||!c.grid))problems.push('Every card needs a value and position.');
 let cells=new Set(),ids=new Set();for(let c of cards){let id=c.species+':'+c.value;if(ids.has(id))problems.push('Duplicate '+c.species+' '+c.value+'.');ids.add(id);if(c.grid){let k=c.grid.join();if(cells.has(k))problems.push('Two cards share a grid position.');cells.add(k)}}
 if(cells.size){let first=[...cells][0],q=[first],seen=new Set(q);while(q.length){let [x,y]=q.shift().split(',').map(Number);for(let d of [[1,0],[-1,0],[0,1],[0,-1]]){let k=[x+d[0],y+d[1]].join();if(cells.has(k)&&!seen.has(k)){seen.add(k);q.push(k)}}}if(seen.size!==cells.size)problems.push('The board is disconnected.')}
 return [...new Set(problems)]
}
function render(){if(!original)return;if(!confirmed)$('scoring').hidden=true;let q=original.quality;let notice=$('warning');notice.className='notice '+(confirmed?'':q.status);notice.replaceChildren();let title=document.createElement('strong');title.textContent=confirmed?'Board confirmed':q.status==='retake'?'Retake recommended':q.status==='review'?'Check flagged cards':'Scan looks consistent — confirm against the photo';notice.append(title);if(!confirmed&&q.reasons.length){let ul=document.createElement('ul');for(let msg of q.reasons){let li=document.createElement('li');li.textContent=msg;ul.append(li)}notice.append(ul)}
 $('resultTitle').textContent=confirmed?'Verified board':'Review scan';$('stats').textContent=cards.length+' cards · '+(original.timing.endToEndMs/1000).toFixed(1)+' sec'+(history.length?' · '+history.length+' edits':'');let problems=validate();$('countCheck').hidden=confirmed||!q.incomplete;let countMismatch=q.incomplete&&(!Number.isInteger(Number($('physicalCount').value))||Number($('physicalCount').value)!==cards.length);if(countMismatch)problems.push('Enter the actual number of cards and make the grid match.');$('validation').textContent=problems.join(' ');$('confirm').disabled=confirmed||problems.length>0||q.status==='retake'&&!q.incomplete&&history.length===0;$('undo').disabled=!history.length;renderGrid();draw()
}
$('editForm').onsubmit=e=>{e.preventDefault();let v=+$('value').value,x=+$('x').value,y=+$('y').value;if(!v||!Number.isInteger(x)||!Number.isInteger(y))return;saveUndo();let c=cards.find(c=>c.id===selected);let next={species:$('species').value,value:v,grid:[x,y],manual:true,uncertain:false,clipped:false};if(c)Object.assign(c,next);else cards.push({...next,id:'manual-'+Date.now()+'-'+history.length});closeEditor();render()};
$('remove').onclick=()=>{if(!selected)return;saveUndo();cards=cards.filter(c=>c.id!==selected);closeEditor();render()};$('cancelEdit').onclick=()=>{closeEditor();render()};$('undo').onclick=()=>{if(history.length){cards=history.pop();confirmed=false;closeEditor();render()}};
$('add').onclick=()=>{let b=normBounds();addAt(b.right-1,b.bottom)};$('overlay').onclick=()=>{showOverlay=!showOverlay;$('overlay').textContent=showOverlay?'Hide overlay':'Show overlay';draw()};$('physicalCount').oninput=()=>render();$('confirm').onclick=()=>{if($('confirm').disabled||validate().length)return;confirmed=true;closeEditor();render();openScore();$('scoring').scrollIntoView({behavior:'smooth',block:'start'})};
$('photo').onclick=e=>{if(!photoImage||!showOverlay)return;let r=e.currentTarget.getBoundingClientRect(),x=(e.clientX-r.left)*$('photo').width/r.width,y=(e.clientY-r.top)*$('photo').height/r.height;let found=cards.filter(c=>c.center).sort((a,b)=>Math.hypot(a.center[0]-x,a.center[1]-y)-Math.hypot(b.center[0]-x,b.center[1]-y))[0];if(found&&Math.hypot(found.center[0]-x,found.center[1]-y)<Math.min($('photo').width,$('photo').height)*.2)choose(found)};
function pick(input){input.value='';input.click()}
$('camera').onclick=()=>pick($('cameraInput'));$('retake').onclick=()=>pick($('cameraInput'));$('upload').onclick=()=>pick($('fileInput'));
for(let input of [$('cameraInput'),$('fileInput')])input.onchange=async()=>{if(!input.files[0])return;let url=URL.createObjectURL(input.files[0]);try{await run(url)}catch{}finally{URL.revokeObjectURL(url);input.value=''}};
$('reset').onclick=()=>{resetScore();photoImage=null;original=null;cards=[];history=[];confirmed=false;closeEditor();$('report').hidden=true;$('reset').hidden=true;$('photo').width=0;$('photo').height=0;status('Ready to scan.')};
