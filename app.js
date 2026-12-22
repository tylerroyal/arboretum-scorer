'use strict';
const VERSION='0.4.0', $=s=>document.getElementById(s);
let worker,ready=false,job=0,active=null,photoImage=null,original=null,cards=[],history=[],selected=null,addCell=null,showOverlay=true,confirmed=false;
let stage='start',lastBoardStage='start',adding=false,draft=null,reviewView='board';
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
 try{await navigator.serviceWorker.register('sw.js');await navigator.serviceWorker.ready;const c=await caches.open('arboretum-scan-lab-'+VERSION),urls=['./','index.html','app.js','scoring.js','scoring-ui.js','style.css','worker.js','engine.js','opencv.js','model.json','manifest.webmanifest','icon-192.png','icon-512.png'];if((await Promise.all(urls.map(u=>c.match(new URL(u,location.href))))).every(Boolean)){$('offline').textContent='Offline ready';$('offline').classList.add('ready')}else $('offline').textContent='Offline not ready'}catch{$('offline').textContent='Offline not ready'}}
offlineReady();
function showStage(next,scroll=true){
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
async function run(source,limit=1500){
 if(!ready)throw Error('Recognition still loading');if(active)throw Error('Scan in progress');
 resetScore();dismissEditor(false);setBusy(true);showStage('start');status('Analyzing photo on this device…',true);
 let t=performance.now();
 try{
  let image=new Image();image.src=source;await image.decode();let scale=Math.min(1,limit/Math.max(image.width,image.height)),canvas=$('photo');
  canvas.width=Math.round(image.width*scale);canvas.height=Math.round(image.height*scale);let ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(image,0,0,canvas.width,canvas.height);photoImage=image;
  let r=await scanPixels(ctx.getImageData(0,0,canvas.width,canvas.height));r.timing.fullMs=performance.now()-t;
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
 for(let c of cards){if(!c.poly)continue;ctx.beginPath();c.poly.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.closePath();ctx.strokeStyle=c.id===selected?'#ffffff':c.uncertain||c.clipped||!c.grid?'#e7a52b':'#2ba66e';ctx.lineWidth=c.id===selected?8:4;ctx.stroke();let x=Math.max(5,c.center[0]-44),y=Math.max(25,c.center[1]);ctx.fillStyle='#1d3027e6';ctx.fillRect(x,y-21,88,29);ctx.fillStyle='white';ctx.font='bold 23px sans-serif';ctx.textAlign='center';ctx.fillText(c.value??'?',x+44,y+1);ctx.textAlign='start'}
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
function choose(c){if(!c||stage!=='review')return;adding=false;selected=c.id;openEditor(c)}
function addAt(x,y){if(stage!=='review')return;adding=false;selected=null;openEditor(null,[x,y])}
function openEditor(c,position=null){
 draft={id:c?.id??null,species:c?.species??null,value:c?.value??null,grid:c?.grid?[...c.grid]:position?[...position]:null};
 $('editorTitle').textContent=c?'Edit card':'Add card';$('remove').hidden=!c;
 $('speciesChoices').replaceChildren();for(const name of species){
  const b=document.createElement('button');b.type='button';b.className='species-choice';b.dataset.species=name;b.style.setProperty('--tree',colors[name]);let dot=document.createElement('span');dot.className='dot';dot.setAttribute('aria-hidden','true');let label=document.createElement('span');label.textContent=name;b.append(dot,label);b.onclick=()=>{draft.species=name;updateDraft()};$('speciesChoices').append(b);
 }
 $('valueChoices').replaceChildren();for(let v=1;v<=8;v++){
  const b=document.createElement('button');b.type='button';b.className='value-choice';b.dataset.value=v;b.textContent=v;b.setAttribute('aria-label','Value '+v);b.onclick=()=>{draft.value=v;updateDraft()};$('valueChoices').append(b);
 }
 setPositionPicker(!draft.grid);updateDraft();renderGrid();draw();
 if(!$('editor').open)$('editor').showModal();
 $('editor').querySelector('.sheet-body').scrollTop=0;
}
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
 $('editBadge').textContent=draft.value??'?';$('editBadge').style.setProperty('--tree',colors[draft.species]??'#a7bca0');
 $('editorSubtitle').textContent=(draft.species??'Choose a species')+(draft.value?' · '+draft.value:'');
 const old=cards.find(c=>c.id===draft.id)?.grid;
 $('positionLabel').textContent=draft.grid?(old&&!sameGrid(old,draft.grid)?'New position selected':'Position selected'):'Choose space';
 const problems=draftProblems();$('editError').textContent=problems.join(' ');$('saveCard').disabled=!!problems.length;
 if(!$('positionPicker').hidden)renderPositionGrid();
}
function setPositionPicker(open){$('positionPicker').hidden=!open;$('moveCard').setAttribute('aria-expanded',String(open));if(open&&draft)renderPositionGrid()}
$('moveCard').onclick=()=>setPositionPicker($('positionPicker').hidden);
function renderPositionGrid(){
 let g=$('positionGrid'),b=boardBounds(1,draft.grid);g.replaceChildren();gridColumns(g,b.right-b.left+1,40,64);
 for(let y=b.top;y<=b.bottom;y++)for(let x=b.left;x<=b.right;x++){
  let p=[x,y],current=sameGrid(p,draft.grid),other=cards.find(c=>c.id!==draft.id&&sameGrid(c.grid,p)),el=document.createElement('button');el.type='button';el.className='cell';
  if(other){el.classList.add('filled');el.style.setProperty('--tree',colors[other.species]);el.textContent=other.value??'?';el.disabled=true;el.setAttribute('aria-label',other.species+' '+other.value+' occupied')}
  else{el.textContent=current?'✓':'+';el.classList.toggle('current',current);el.setAttribute('aria-label','Place card column '+x+' row '+y);el.setAttribute('aria-pressed',String(current));el.onclick=()=>{draft.grid=p;updateDraft();setPositionPicker(false)}}
  g.append(el);
 }
}
function dismissEditor(redraw=true){selected=null;addCell=null;draft=null;if($('editor').open)$('editor').close();if(redraw&&original){renderGrid();draw()}}
$('editor').addEventListener('cancel',e=>{e.preventDefault();dismissEditor()});
$('cancelEdit').onclick=()=>dismissEditor();
$('editForm').onsubmit=e=>{
 e.preventDefault();if(!draft||draftProblems().length)return;saveUndo();
 let c=cards.find(c=>c.id===draft.id),next={species:draft.species,value:draft.value,grid:[...draft.grid],manual:true,uncertain:false,clipped:false};
 if(c)Object.assign(c,next);else cards.push({...next,id:'manual-'+Date.now()+'-'+history.length});
 adding=false;dismissEditor(false);render();
};
$('remove').onclick=()=>{if(!draft?.id)return;saveUndo();cards=cards.filter(c=>c.id!==draft.id);adding=false;dismissEditor(false);render()};
function renderGrid(){
 let g=$('grid'),scroll=$('gridScroll'),left=scroll.scrollLeft;g.replaceChildren();let b=boardBounds(adding?1:0);gridColumns(g,b.right-b.left+1);
 for(let y=b.top;y<=b.bottom;y++)for(let x=b.left;x<=b.right;x++){
  let list=cards.filter(c=>sameGrid(c.grid,[x,y])),c=list[0],el=document.createElement('button');el.className='cell';el.type='button';
  if(c){
   el.classList.add('filled');el.style.setProperty('--tree',colors[c.species]);if(c.uncertain||c.clipped||!c.value||list.length>1)el.classList.add('review');if(list.some(v=>v.id===selected))el.classList.add('selected');
   let num=document.createElement('span');num.className='num';num.textContent=c.value??'?';let sp=document.createElement('span');sp.className='sp';sp.textContent=(b.right-b.left+1>=6?({'Jacaranda':'Jacar.','Royal Poinciana':'Royal P.'}[c.species]||c.species):c.species)+(list.length>1?' +'+(list.length-1):'');el.append(num,sp);el.onclick=()=>choose(c);el.setAttribute('aria-label',c.species+' '+(c.value??'unknown')+' column '+x+' row '+y);
  }else{
   let available=adjacent(x,y);el.disabled=!available;let p=document.createElement('span');p.className='plus';p.textContent=available?'+':'';el.append(p);el.classList.toggle('add-target',adding&&available);el.onclick=()=>addAt(x,y);el.setAttribute('aria-label','Add card column '+x+' row '+y);
  }g.append(el);
 }
 scroll.scrollLeft=left;
 let u=$('unplaced');u.replaceChildren();let issues=cards.filter(c=>!c.grid||cards.filter(d=>sameGrid(d.grid,c.grid)).length>1);
 for(let c of issues){let b=document.createElement('button');b.className='secondary';b.textContent=c.species+' '+(c.value??'?')+(c.grid?' · collision':' · unplaced');b.onclick=()=>choose(c);u.append(b)}
 $('add').setAttribute('aria-pressed',String(adding));$('add').textContent=adding?'Cancel add':'+ Add card';$('boardHint').textContent=adding?'Tap a highlighted empty space to add a card.':'Tap a card to edit it. Tap an empty space to add one.';
}
function validate(){
 let problems=[];if(!cards.length)problems.push('No cards.');if(cards.some(c=>!c.value||!c.grid))problems.push('Every card needs a value and position.');
 let cells=new Set(),ids=new Set();for(let c of cards){let id=c.species+':'+c.value;if(ids.has(id))problems.push('Duplicate '+c.species+' '+c.value+'.');ids.add(id);if(c.grid){let k=c.grid.join();if(cells.has(k))problems.push('Two cards share a grid position.');cells.add(k)}}
 if(cells.size){let first=[...cells][0],q=[first],seen=new Set(q);while(q.length){let [x,y]=q.shift().split(',').map(Number);for(let d of [[1,0],[-1,0],[0,1],[0,-1]]){let k=[x+d[0],y+d[1]].join();if(cells.has(k)&&!seen.has(k)){seen.add(k);q.push(k)}}}if(seen.size!==cells.size)problems.push('The board is disconnected.')}
 return [...new Set(problems)];
}
function render(){
 if(!original)return;let q=original.quality,notice=$('warning'),flagged=cards.filter(c=>c.uncertain||c.clipped||!c.value||!c.grid).length;
 notice.className='notice '+q.status;notice.replaceChildren();let title=document.createElement('strong');
 title.textContent=q.status==='retake'?'Retake recommended':flagged?flagged+' card'+(flagged===1?' needs':'s need')+' review':q.status==='review'?'Double-check the board':'Check that every card is present';
 notice.append(title);
 if(q.reasons.length){let details=document.createElement('details'),summary=document.createElement('summary');summary.textContent='Scan details';details.append(summary);let ul=document.createElement('ul');for(let msg of q.reasons){let li=document.createElement('li');li.textContent=msg;ul.append(li)}details.append(ul);notice.append(details);if(q.status==='retake')details.open=true;}
 $('stats').textContent=cards.length+' cards'+(history.length?' · '+history.length+' edits':'');
 let problems=validate();$('countCheck').hidden=!q.incomplete;
 if(q.incomplete&&(!Number.isInteger(Number($('physicalCount').value))||Number($('physicalCount').value)!==cards.length))problems.push('Enter the actual card count and make the grid match.');
 $('validation').textContent=problems.join(' ');$('confirm').disabled=!!problems.length||q.status==='retake'&&!q.incomplete&&history.length===0;
 $('undo').disabled=!history.length;renderGrid();draw();
}
$('undo').onclick=()=>{if(history.length){cards=history.pop();confirmed=false;adding=false;dismissEditor(false);render()}};
$('add').onclick=()=>{setReviewView('board');adding=!adding;renderGrid();if(adding&&!cards.length)addAt(0,0)};
$('overlay').onclick=()=>{showOverlay=!showOverlay;$('overlay').textContent=showOverlay?'Hide overlay':'Show overlay';$('overlay').setAttribute('aria-pressed',String(showOverlay));draw()};
$('physicalCount').oninput=()=>render();
$('confirm').onclick=()=>{if($('confirm').disabled||validate().length)return;confirmed=true;adding=false;dismissEditor(false);openScore();showStage('score')};
$('editBoard').onclick=()=>{confirmed=false;adding=false;showStage('review');render()};
$('photo').onclick=e=>{if(!photoImage||!showOverlay||stage!=='review')return;let r=e.currentTarget.getBoundingClientRect(),x=(e.clientX-r.left)*$('photo').width/r.width,y=(e.clientY-r.top)*$('photo').height/r.height;let found=cards.filter(c=>c.center).sort((a,b)=>Math.hypot(a.center[0]-x,a.center[1]-y)-Math.hypot(b.center[0]-x,b.center[1]-y))[0];if(found&&Math.hypot(found.center[0]-x,found.center[1]-y)<Math.min($('photo').width,$('photo').height)*.2)choose(found)};
function pick(input){input.value='';input.click()}
$('camera').onclick=()=>pick($('cameraInput'));$('upload').onclick=()=>pick($('fileInput'));
$('retake').onclick=()=>$('retakeMenu').showModal();$('closeRetake').onclick=()=>$('retakeMenu').close();
$('retakeCamera').onclick=()=>{$('retakeMenu').close();pick($('cameraInput'))};$('retakeUpload').onclick=()=>{$('retakeMenu').close();pick($('fileInput'))};
for(let input of [$('cameraInput'),$('fileInput')])input.onchange=async()=>{if(!input.files[0])return;let url=URL.createObjectURL(input.files[0]);try{await run(url)}catch{}finally{URL.revokeObjectURL(url);input.value=''}};
function clearBoard(){resetScore();photoImage=null;original=null;cards=[];history=[];confirmed=false;adding=false;dismissEditor(false);$('photo').width=0;$('photo').height=0;status('Ready to scan.')}
$('reset').onclick=()=>{if(history.length&&!window.confirm('Discard this board and its corrections?'))return;clearBoard();showStage('start')};
