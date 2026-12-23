'use strict';
const VERSION='0.4.6', $=s=>document.getElementById(s);
let worker,ready=false,job=0,active=null,photoImage=null,original=null,cards=[],history=[],selected=null,addCell=null,showOverlay=true,confirmed=false;
let stage='start',lastBoardStage='start',adding=false,draft=null,reviewView='board',moving=false,placingIssue=false,editorAnchor=null;
const colors={'Blue Spruce':'#3c8c9b','Cassia':'#d4b94d','Cherry Blossom':'#cf7f9c','Dogwood':'#9d9c8f','Jacaranda':'#7953a1','Maple':'#d57630','Oak':'#9c7550','Royal Poinciana':'#bb4d4a','Tulip Poplar':'#8eae54','Willow':'#587e45'};
let species=Object.keys(colors);
function status(message,working=false){$('status').textContent=message;$('status').classList.toggle('working',working)}
function setBusy(v){for(const id of ['camera','upload','retake','retakeCamera','retakeUpload'])$(id).disabled=v||!ready;$('gameNav').disabled=v}
function startWorker(){worker=new Worker('worker.js');worker.onmessage=e=>{
 const d=e.data;if(d.type==='ready'){ready=window.ready=true;species=d.species;setBusy(false);status('Ready to scan.')}
 if(d.type==='error'){if(active&&d.id===active.id){active.reject(Error(d.error));active=null}else{status('Recognition could not start: '+d.error);setBusy(false)}}
 if(d.type==='progress'&&active&&active.id===d.id)status(d.message,true);
 if(d.type==='result'&&active&&active.id===d.id){active.resolve(d.result);active=null}
 };worker.onerror=e=>{if(active){active.reject(Error(e.message));active=null}status('Recognition could not start. Reload the app.');setBusy(false)}}
startWorker();
async function offlineReady(){if(!('serviceWorker' in navigator)||!('caches' in window)){$('offline').textContent='Offline unavailable';return}
 try{await navigator.serviceWorker.register('sw.js',{updateViaCache:'none'});await navigator.serviceWorker.ready;const c=await caches.open('arboretum-scan-lab-'+VERSION),urls=['./','index.html','app.js','scoring.js','scoring-ui.js','style.css','worker.js','engine.js','opencv.js','model.json','manifest.webmanifest','icon-192.png','icon-512.png'];if((await Promise.all(urls.map(u=>c.match(new URL(u,location.href))))).every(Boolean)){$('offline').textContent='Offline ready';$('offline').classList.add('ready')}else $('offline').textContent='Offline not ready'}catch{$('offline').textContent='Offline not ready'}}
offlineReady();
// Check a tiny uncached release manifest without transmitting photos or scores.
async function checkRelease(){
 try{
  const r=await fetch('release.json?check='+Date.now(),{cache:'no-store'});if(!r.ok)return;
  const release=await r.json();
  if(typeof release.version==='string'&&release.version!==VERSION){
   $('updateNotice').hidden=false;$('updateNotice').querySelector('span').textContent='Version '+release.version+' is available.';
  }
 }catch{} // Offline play remains fully available.
}
function openUpdater(){
 if((original||active||gameResults.length)&&!window.confirm('Updating will leave this unsaved game. Continue?'))return;
 location.assign('update.html?from='+VERSION+'&check='+Date.now());
}
$('checkUpdate').onclick=openUpdater;$('updateNow').onclick=openUpdater;
checkRelease();
window.addEventListener('online',checkRelease);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkRelease()});

function showStage(next,scroll=true){
 if(next!=='review'&&draft)dismissEditor(false);
 stage=next;
 for(const [id,name] of [['start','start'],['report','review'],['scoring','score'],['gameResults','results']])$(id).hidden=name!==next;
 if(next!=='results')lastBoardStage=next;
 if(next==='start')$('scanTitle').textContent=gameResults.length?'Scan player '+(gameResults.length+1):'Scan a board';
 if(scroll)window.scrollTo(0,0);
}
function setReviewView(view){
 reviewView=view;$('workspace').dataset.view=view;
 $('boardTab').setAttribute('aria-pressed',String(view==='board'));$('photoTab').setAttribute('aria-pressed',String(view==='photo'));
}
$('boardTab').onclick=()=>setReviewView('board');
$('photoTab').onclick=()=>{setReviewView('photo');draw()};
function scanPixels(data){return new Promise((resolve,reject)=>{let id=++job;active={id,resolve,reject};worker.postMessage({type:'scan',id,pixels:data.data.buffer,width:data.width,height:data.height},[data.data.buffer])})}
// Crop a few flagged cards from the source image at native detail. The browser
// never copies the full-resolution photograph into the worker.
async function recheckNumbers(result,image,board){
 const duplicates=new Set((result.quality.duplicates||[]).flat());
 if(result.quality.status==='retake'&&!duplicates.size&&!result.layoutRecovered)return;
 const sx=image.width/board.width,sy=image.height/board.height,crops=[];
 for(const [index,c] of result.cards.entries()){
  if((!c.uncertain&&!duplicates.has(index))||c.clipped||!c.poly)continue;
  if(!duplicates.has(index)&&c.recoveryStrength>=1.60&&c.recoveryMargin>=.18&&c.votes?.length>=3&&c.votes.every(v=>v===c.value))continue;
  const xs=c.poly.map(p=>p[0]*sx),ys=c.poly.map(p=>p[1]*sy);
  const pad=Math.max(Math.max(...xs)-Math.min(...xs),Math.max(...ys)-Math.min(...ys))*.24;
  const x=Math.max(0,Math.floor(Math.min(...xs)-pad)),y=Math.max(0,Math.floor(Math.min(...ys)-pad)),w=Math.min(image.width,Math.ceil(Math.max(...xs)+pad))-x,h=Math.min(image.height,Math.ceil(Math.max(...ys)+pad))-y;
  if(w<1||h<1)continue;
  const scale=Math.min(1,720/Math.max(w,h)),crop=document.createElement('canvas');crop.width=Math.max(1,Math.round(w*scale));crop.height=Math.max(1,Math.round(h*scale));
  const ctx=crop.getContext('2d',{willReadFrequently:true});ctx.drawImage(image,x,y,w,h,0,0,crop.width,crop.height);
  const pixels=ctx.getImageData(0,0,crop.width,crop.height).data.buffer;
  crops.push({index,species:c.species,value:c.value,poly:c.poly.map(([a,b])=>[(a*sx-x)*crop.width/w,(b*sy-y)*crop.height/h]),pixels,width:crop.width,height:crop.height});
 }
 if(!crops.length)return;
 status('Double-checking uncertain numbers in the original photo…',true);
 let corrections=await new Promise((resolve,reject)=>{let id=++job;active={id,resolve,reject};worker.postMessage({type:'refine',id,cards:crops},crops.map(c=>c.pixels))});
 for(const correction of corrections){
  const c=result.cards[correction.index];if(!c||result.cards.some((other,i)=>i!==correction.index&&other.species===c.species&&other.value===correction.value))continue;
  // A strong independently re-read number on well-identified artwork is
  // sufficient. Keep the warning for weak artwork geometry or clipped cards.
  c.initialValue=c.value;c.value=correction.value;c.votes=correction.votes;c.margins=correction.margins;c.sourceNumberRefined=true;
  c.recoveryStrength=correction.recoveryStrength;c.recoveryMargin=correction.recoveryMargin;
  c.uncertain=!(c.inliers>=20&&!c.clipped&&correction.recoveryStrength>=1.60&&correction.recoveryMargin>=.18&&correction.votes.filter(v=>v===correction.value).length>=3);
 }
 // Duplicate warnings describe the current guesses, not the discarded ones.
 if(duplicates.size){
  const ids=new Map(),remaining=[];
  for(const [i,c] of result.cards.entries()){if(!c.value)continue;const key=c.species+':'+c.value;if(ids.has(key))remaining.push([ids.get(key),i]);else ids.set(key,i)}
  result.quality.duplicates=remaining;
  if(!remaining.length)result.quality.reasons=result.quality.reasons.filter(r=>r!=='Duplicate species and value detected.');
 }
 result.quality.uncertain=result.cards.flatMap((c,i)=>c.uncertain||!c.value?[i]:[]);
 result.quality.reasons=result.quality.reasons.filter(r=>!/^\d+ cards? needs? extra identity review\./.test(r));
 const remainingUncertain=result.quality.uncertain.length;
 if(remainingUncertain)result.quality.reasons.push(remainingUncertain+' card'+(remainingUncertain===1?' needs':'s need')+' extra identity review.');
}

async function run(source,limit=1500){
 if(!ready)throw Error('Recognition still loading');if(active)throw Error('Scan in progress');
 resetScore();dismissEditor(false);setBusy(true);showStage('start');status('Analyzing photo on this device…',true);
 let t=performance.now();
 try{
  let image=new Image();image.src=source;await image.decode();let scale=Math.min(1,limit/Math.max(image.width,image.height)),canvas=$('photo');
  canvas.width=Math.round(image.width*scale);canvas.height=Math.round(image.height*scale);let ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(image,0,0,canvas.width,canvas.height);photoImage=image;
  let r=await scanPixels(ctx.getImageData(0,0,canvas.width,canvas.height));try{await recheckNumbers(r,image,canvas)}catch(e){console.warn('Source number check failed:',e)}r.timing.fullMs=performance.now()-t;
  original=r;$('physicalCount').value='';cards=r.cards.map((c,i)=>({...structuredClone(c),id:String(i),manual:false}));
  history=[];selected=null;addCell=null;confirmed=false;adding=false;showOverlay=true;
  $('overlay').textContent='Hide overlay';$('overlay').setAttribute('aria-pressed','true');setReviewView('board');
  showStage('review');render();status('Scan complete.');return r;
 }catch(e){
  original=null;cards=[];history=[];confirmed=false;photoImage=null;status('Unable to scan: '+e.message);throw e;
 }finally{setBusy(false)}
}
window.run=run;
function draw(){
 let canvas=$('photo'),ctx=canvas.getContext('2d');if(!photoImage)return;
 ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(photoImage,0,0,canvas.width,canvas.height);if(!showOverlay)return;
 for(let c of cards){if(!c.poly)continue;ctx.beginPath();c.poly.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.closePath();ctx.strokeStyle=c.id===selected?'#ffffff':c.uncertain||c.placementUncertain||c.clipped||!c.grid?'#e7a52b':'#2ba66e';ctx.lineWidth=c.id===selected?8:4;ctx.stroke();let x=Math.max(5,c.center[0]-44),y=Math.max(25,c.center[1]);ctx.fillStyle='#1d3027e6';ctx.fillRect(x,y-21,88,29);ctx.fillStyle='white';ctx.font='bold 23px sans-serif';ctx.textAlign='center';ctx.fillText(c.value??'?',x+44,y+1);ctx.textAlign='start'}
}
const sameGrid=(a,b)=>!!a&&!!b&&a[0]===b[0]&&a[1]===b[1];
function boardBounds(expand=0,extra=null){
 let ps=cards.filter(c=>c.grid).map(c=>c.grid);if(extra)ps.push(extra);
 const xs=ps.length?ps.map(p=>p[0]):[0],ys=ps.length?ps.map(p=>p[1]):[0];
 return {left:Math.max(-30,Math.min(...xs)-expand),right:Math.min(30,Math.max(...xs)+expand),top:Math.max(-30,Math.min(...ys)-expand),bottom:Math.min(30,Math.max(...ys)+expand)};
}
function gridColumns(g,count,min=49,max=100){g.style.gridTemplateColumns='repeat('+count+', minmax('+min+'px, 1fr))';g.style.minWidth=(count*min+(count-1)*5)+'px';g.style.maxWidth=(count*max+(count-1)*5)+'px'}
function adjacent(x,y,ignore=null){const placed=cards.filter(c=>c.id!==ignore&&c.grid);return !placed.length||placed.some(c=>Math.abs(c.grid[0]-x)+Math.abs(c.grid[1]-y)===1)}
function saveUndo(){history.push(structuredClone(cards));confirmed=false;$('undo').disabled=false}
// Anchor to the actual clicked cell (or photo pixel), not a fixed screen edge.
function choose(c,anchor){if(!c||stage!=='review')return;selected=c.id;openEditor(c,null,anchor)}
function addAt(x,y,anchor){if(stage!=='review')return;selected=null;openEditor(null,[x,y],anchor)}
function boundsOf(anchor){
 if(anchor instanceof Element)return anchor.getBoundingClientRect();
 return anchor||{left:innerWidth/2,right:innerWidth/2,top:innerHeight/2,bottom:innerHeight/2};
}
function positionEditor(){
 const dialog=$('editor');if(!dialog.open)return;
 const r=boundsOf(editorAnchor),v=window.visualViewport,vl=v?.offsetLeft??0,vt=v?.offsetTop??0,vw=v?.width??innerWidth,vh=v?.height??innerHeight;
 const pad=10,gap=7,edge=vl+vw-pad,bottom=vt+vh-pad;
 dialog.style.maxWidth=Math.max(0,vw-2*pad)+'px';dialog.style.maxHeight=Math.max(0,vh-2*pad)+'px';
 const w=dialog.offsetWidth,h=dialog.offsetHeight,cx=(r.left+r.right)/2,cy=(r.top+r.bottom)/2;
 let left=cx-w/2,top,side;
 // Prefer the space above or below the selected cell; on short screens use its side.
 if(r.bottom+gap+h<=bottom){top=r.bottom+gap;side='below'}
 else if(r.top-gap-h>=vt+pad){top=r.top-gap-h;side='above'}
 else if(r.right+gap+w<=edge){left=r.right+gap;top=cy-h/2;side='right'}
 else if(r.left-gap-w>=vl+pad){left=r.left-gap-w;top=cy-h/2;side='left'}
 else{top=cy-h/2;side='overlap'}
 left=Math.max(vl+pad,Math.min(left,edge-w));top=Math.max(vt+pad,Math.min(top,bottom-h));
 dialog.style.left=left+'px';dialog.style.top=top+'px';dialog.dataset.side=side;
}
function setSpeciesPicker(open){$('speciesChoices').hidden=!open;$('chooseSpecies').setAttribute('aria-expanded',String(open));if($('editor').open)positionEditor()}
$('chooseSpecies').onclick=()=>setSpeciesPicker($('speciesChoices').hidden);
function refreshSelection(){for(const cell of $('grid').children){cell.classList.toggle('selected',!!selected&&cell.dataset.id===selected);cell.classList.toggle('move-destination',!!draft?.grid&&cell.dataset.grid===draft.grid.join(',')&&cell.dataset.id!==selected)}draw()}
function openEditor(c,position=null,anchor=null){
 draft={id:c?.id??null,species:c?.species??null,value:c?.value??null,grid:c?.grid?[...c.grid]:position?[...position]:null};
 $('editReview').textContent=c?[c.uncertain?'Check species and number.':'',c.placementUncertain?'Check suggested placement. Move if needed, or Save to confirm.':''].filter(Boolean).join(' '):'';
 $('editorTitle').textContent=c?'Edit card':'Add card';$('remove').hidden=!c;
 $('speciesChoices').replaceChildren();for(const name of species){
  const b=document.createElement('button');b.type='button';b.className='species-choice';b.dataset.species=name;b.style.setProperty('--tree',colors[name]);let dot=document.createElement('span');dot.className='dot';dot.setAttribute('aria-hidden','true');let label=document.createElement('span');label.textContent=name;b.append(dot,label);b.onclick=()=>{draft.species=name;updateDraft();setSpeciesPicker(false)};$('speciesChoices').append(b);
 }
 $('valueChoices').replaceChildren();for(let v=1;v<=8;v++){
  const b=document.createElement('button');b.type='button';b.className='value-choice';b.dataset.value=v;b.textContent=v;b.setAttribute('aria-label','Value '+v);b.onclick=()=>{draft.value=v;updateDraft()};$('valueChoices').append(b);
 }
 showEditor(anchor,!draft.species);
}
function showEditor(anchor,expandSpecies=false){
 editorAnchor=anchor;setSpeciesPicker(expandSpecies);updateDraft();refreshSelection();
 if(!$('editor').open)$('editor').showModal();
 $('editor').querySelector('.popover-body').scrollTop=0;positionEditor();
}
window.addEventListener('resize',positionEditor);
window.visualViewport?.addEventListener('resize',positionEditor);
window.visualViewport?.addEventListener('scroll',positionEditor);
function draftProblems(){
 let problems=[];if(!draft.species||!draft.value)problems.push('Choose a species and number.');
 if(!draft.grid)problems.push('Choose a position on the board.');
 if(draft.species&&draft.value&&cards.some(c=>c.id!==draft.id&&c.species===draft.species&&c.value===draft.value))problems.push('That card is already on the board.');
 if(draft.grid&&cards.some(c=>c.id!==draft.id&&sameGrid(c.grid,draft.grid)))problems.push('That position is occupied. Choose an empty space.');
 return problems;
}
function updateDraft(){
 if(!draft)return;
 for(const b of $('speciesChoices').children)b.setAttribute('aria-pressed',String(b.dataset.species===draft.species));
 for(const b of $('valueChoices').children)b.setAttribute('aria-pressed',String(Number(b.dataset.value)===draft.value));
 $('editBadge').style.setProperty('--tree',colors[draft.species]??'#a7bca0');
 $('editorSubtitle').textContent=draft.species??'Choose tree';
 $('moveCard').textContent=draft.grid?'Move':'Place';
 const problems=draftProblems();$('editError').textContent=problems.join(' ');$('saveCard').disabled=!!problems.length;
 positionEditor();
}
$('moveCard').onclick=()=>{
 if(!draft)return;
 // Keep the unsaved draft, but select its destination on the real board.
 const card=cards.find(c=>c.id===draft.id);placingIssue=!!card?.placementUncertain&&card.species===draft.species&&card.value===draft.value&&!card.uncertain;
 $('editor').close();editorAnchor=null;moving=true;adding=false;setReviewView('board');render();
 $('gridScroll').scrollIntoView({block:'nearest',inline:'nearest'});
};
// A recognized card without a reliable cell only needs a position tap.
function beginIssuePlacement(c){
 selected=c.id;draft={id:c.id,species:c.species,value:c.value,grid:c.grid?[...c.grid]:null};
 moving=true;placingIssue=true;adding=false;editorAnchor=null;setReviewView('board');render();
 $('gridScroll').scrollIntoView({block:'nearest',inline:'nearest'});
}
function placeDraft(x,y,anchor){
 if(!moving||!draft)return;
 draft.grid=[x,y];moving=false;
 if(placingIssue&&!draftProblems().length){
  // Preserve any unresolved identity warning; this verifies position only.
  const c=cards.find(c=>c.id===draft.id);
  if(c){saveUndo();c.grid=[x,y];c.manual=true;c.placementUncertain=false;dismissEditor(false);render();return}
 }
 placingIssue=false;
 // Keep the expanded grid while the popup is anchored to its clicked destination.
 adding=true;showEditor(anchor,!draft.species);
}
function dismissEditor(redraw=true){selected=null;addCell=null;draft=null;moving=false;placingIssue=false;adding=false;editorAnchor=null;if($('editor').open)$('editor').close();if(redraw&&original)render()}
$('editor').addEventListener('cancel',e=>{e.preventDefault();dismissEditor()});
$('editor').addEventListener('click',e=>{if(e.target===$('editor')){const r=$('editor').getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dismissEditor()}});
$('cancelEdit').onclick=()=>dismissEditor();
$('editForm').onsubmit=e=>{
 e.preventDefault();if(!draft||draftProblems().length)return;saveUndo();
 let c=cards.find(c=>c.id===draft.id),next={species:draft.species,value:draft.value,grid:[...draft.grid],manual:true,uncertain:false,placementUncertain:false,clipped:false};
 if(c)Object.assign(c,next);else cards.push({...next,id:'manual-'+Date.now()+'-'+history.length});
 adding=false;dismissEditor(false);render();
};
$('remove').onclick=()=>{if(!draft?.id)return;saveUndo();cards=cards.filter(c=>c.id!==draft.id);adding=false;dismissEditor(false);render()};
function renderGrid(){
 let g=$('grid'),scroll=$('gridScroll'),left=scroll.scrollLeft;g.replaceChildren();let b=boardBounds(adding||moving?1:0);gridColumns(g,b.right-b.left+1);
 for(let y=b.top;y<=b.bottom;y++)for(let x=b.left;x<=b.right;x++){
  let list=cards.filter(c=>sameGrid(c.grid,[x,y])),c=list[0],el=document.createElement('button');el.className='cell';el.type='button';el.dataset.grid=x+','+y;let location='column '+(x-b.left+1)+' row '+(y-b.top+1);
  if(c){
   el.classList.add('filled');el.dataset.id=c.id;el.style.setProperty('--tree',colors[c.species]);if(c.uncertain||c.placementUncertain||c.clipped||!c.value||list.length>1)el.classList.add('review');if(c.placementUncertain||c.uncertain)el.title=[c.placementUncertain?'Check placement':'',c.uncertain?'Check identity':''].filter(Boolean).join(' · ');if(list.some(v=>v.id===selected))el.classList.add('selected');
   let num=document.createElement('span');num.className='num';num.textContent=c.value??'?';let sp=document.createElement('span');sp.className='sp';sp.textContent=(b.right-b.left+1>=6?({'Jacaranda':'Jacar.','Royal Poinciana':'Royal P.'}[c.species]||c.species):c.species)+(list.length>1?' +'+(list.length-1):'');el.append(num,sp);el.disabled=moving&&c.id!==draft?.id;el.onclick=()=>moving?placeDraft(x,y,el):choose(c,el);el.setAttribute('aria-label',c.species+' '+(c.value??'unknown')+' '+location);
  }else{
   let available=moving||adjacent(x,y);el.disabled=!available;let p=document.createElement('span');p.className='plus';p.textContent=available?'+':'';el.append(p);el.classList.toggle('add-target',(adding||moving)&&available);el.onclick=()=>moving?placeDraft(x,y,el):addAt(x,y,el);el.setAttribute('aria-label',(moving?'Place card ':'Add card ')+location);
  }g.append(el);
 }
 scroll.scrollLeft=left;
 let u=$('unplaced');u.replaceChildren();let issues=cards.filter(c=>!c.grid||cards.filter(d=>sameGrid(d.grid,c.grid)).length>1);
 if(issues.length){const title=document.createElement('strong');title.className='issue-title';title.textContent=issues.length===1?'1 card needs placement':issues.length+' cards need placement';u.append(title)}
 for(let c of issues){
  const row=document.createElement('div');row.className='issue-row';row.style.setProperty('--tree',colors[c.species]??'#8a9e89');
  const name=c.species+' '+(c.value??'?'),place=document.createElement('button'),edit=document.createElement('button');
  place.type=edit.type='button';place.className='issue-place';edit.className='secondary';
  place.textContent=(placingIssue&&selected===c.id?'Placing ':'Place ')+name;
  place.disabled=moving;place.onclick=()=>beginIssuePlacement(c);
  edit.textContent='Edit / remove';edit.setAttribute('aria-label','Edit or remove '+name);edit.disabled=moving;edit.onclick=()=>choose(c,edit);
  row.append(place,edit);u.append(row);
 }
 $('add').setAttribute('aria-pressed',String(adding||moving));$('add').textContent=moving?(placingIssue?'Cancel placement':'Cancel move'):adding?'Cancel add':'+ Add card';$('boardHint').textContent=moving?(placingIssue?'Tap where '+draft.species+' '+(draft.value??'?')+' belongs.':'Tap an empty space to move this card.'):adding?'Tap a highlighted empty space to add a card.':'Tap a card to edit it. Tap an empty space to add one.';
}
function validate(){
 let problems=[];if(!cards.length)problems.push('No cards.');if(cards.some(c=>!c.value||!c.grid))problems.push('Every card needs a value and position.');
 let cells=new Set(),ids=new Set();for(let c of cards){let id=c.species+':'+c.value;if(ids.has(id))problems.push('Duplicate '+c.species+' '+c.value+'.');ids.add(id);if(c.grid){let k=c.grid.join();if(cells.has(k))problems.push('Two cards share a grid position.');cells.add(k)}}
 if(cells.size){let first=[...cells][0],q=[first],seen=new Set(q);while(q.length){let [x,y]=q.shift().split(',').map(Number);for(let d of [[1,0],[-1,0],[0,1],[0,-1]]){let k=[x+d[0],y+d[1]].join();if(cells.has(k)&&!seen.has(k)){seen.add(k);q.push(k)}}}if(seen.size!==cells.size)problems.push('The board is disconnected.')}
 return [...new Set(problems)];
}
function render(){
 if(!original)return;let q=original.quality,notice=$('warning'),flagged=cards.filter(c=>c.uncertain||c.placementUncertain||c.clipped||!c.value||!c.grid).length;
 notice.className='notice '+q.status;notice.replaceChildren();let title=document.createElement('strong');
 title.textContent=q.status==='retake'?'Retake recommended':flagged?flagged+' card'+(flagged===1?' needs':'s need')+' review':q.status==='review'?'Double-check the board':'Check that every card is present';
 notice.append(title);
 const reasons=q.reasons.filter(r=>!/^\d+ cards? (needs? extra identity review|has a suggested position|have suggested positions)/.test(r));
 const identityCount=cards.filter(c=>c.uncertain||!c.value).length,placementCount=cards.filter(c=>c.placementUncertain).length;
 if(identityCount)reasons.push(identityCount+' card'+(identityCount===1?' needs':'s need')+' identity review.');
 if(placementCount)reasons.push(placementCount+' card'+(placementCount===1?' has a suggested position':'s have suggested positions')+' to verify.');
 if(reasons.length){let details=document.createElement('details'),summary=document.createElement('summary');summary.textContent='Scan details';details.append(summary);let ul=document.createElement('ul');for(let msg of reasons){let li=document.createElement('li');li.textContent=msg;ul.append(li)}details.append(ul);notice.append(details);if(q.status==='retake')details.open=true;}
 $('stats').textContent=cards.length+' cards'+(history.length?' · '+history.length+' edits':'');
 let problems=validate();$('countCheck').hidden=!q.incomplete;
 if(q.incomplete&&(!Number.isInteger(Number($('physicalCount').value))||Number($('physicalCount').value)!==cards.length))problems.push('Enter the actual card count and make the grid match.');
 $('validation').textContent=problems.join(' ');$('confirm').disabled=moving||!!problems.length||q.status==='retake'&&!q.incomplete&&history.length===0;
 $('undo').disabled=!history.length;renderGrid();draw();
}
$('undo').onclick=()=>{if(history.length){cards=history.pop();confirmed=false;adding=false;dismissEditor(false);render()}};
$('add').onclick=()=>{if(moving){dismissEditor();return}setReviewView('board');adding=!adding;renderGrid();if(adding&&!cards.length)addAt(0,0,$('grid').querySelector('[data-grid="0,0"]'))};
$('overlay').onclick=()=>{showOverlay=!showOverlay;$('overlay').textContent=showOverlay?'Hide overlay':'Show overlay';$('overlay').setAttribute('aria-pressed',String(showOverlay));draw()};
$('physicalCount').oninput=()=>render();
$('confirm').onclick=()=>{if($('confirm').disabled||validate().length)return;confirmed=true;adding=false;dismissEditor(false);openScore();showStage('score')};
$('editBoard').onclick=()=>{confirmed=false;adding=false;showStage('review');render()};
function insidePolygon(x,y,poly){
 let inside=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){
  const [xi,yi]=poly[i],[xj,yj]=poly[j];if((yi>y)!==(yj>y)&&x<(xj-xi)*(y-yi)/(yj-yi)+xi)inside=!inside;
 }return inside;
}
$('photo').onclick=e=>{
 if(!photoImage||!showOverlay||stage!=='review')return;
 let r=e.currentTarget.getBoundingClientRect(),x=(e.clientX-r.left)*$('photo').width/r.width,y=(e.clientY-r.top)*$('photo').height/r.height;
 let found=cards.filter(c=>c.center&&c.poly&&insidePolygon(x,y,c.poly)).sort((a,b)=>Math.hypot(a.center[0]-x,a.center[1]-y)-Math.hypot(b.center[0]-x,b.center[1]-y))[0];
 if(found)choose(found,{left:e.clientX-8,right:e.clientX+8,top:e.clientY-8,bottom:e.clientY+8});
};
function pick(input){input.value='';input.click()}
$('camera').onclick=()=>pick($('cameraInput'));$('upload').onclick=()=>pick($('fileInput'));
$('retake').onclick=()=>$('retakeMenu').showModal();$('closeRetake').onclick=()=>$('retakeMenu').close();
$('retakeCamera').onclick=()=>{$('retakeMenu').close();pick($('cameraInput'))};$('retakeUpload').onclick=()=>{$('retakeMenu').close();pick($('fileInput'))};
for(let input of [$('cameraInput'),$('fileInput')])input.onchange=async()=>{if(!input.files[0])return;let url=URL.createObjectURL(input.files[0]);try{await run(url)}catch{}finally{URL.revokeObjectURL(url);input.value=''}};
function clearBoard(){resetScore();photoImage=null;original=null;cards=[];history=[];confirmed=false;adding=false;dismissEditor(false);$('photo').width=0;$('photo').height=0;status('Ready to scan.')}
$('reset').onclick=()=>{if(history.length&&!window.confirm('Discard this board and its corrections?'))return;clearBoard();showStage('start')};
