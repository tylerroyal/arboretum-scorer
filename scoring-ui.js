/* Local-only flow. Scoring rights and the verified board are kept separate. */
let eligibility=new Set(),focusedSpecies=null,gameResults=[],boardPaths=null;
function resetScore(){eligibility.clear();focusedSpecies=null;boardPaths=null;$('scoreTotal').textContent='0';$('pathPreview').replaceChildren();$('pathPreview').hidden=true;$('scoring').append($('pathPreview'));$('rights').replaceChildren()}
function openScore(){
 boardPaths=TreeScoring.bestPaths(cards);
 eligibility=new Set([...eligibility].filter(s=>Object.hasOwn(boardPaths,s)));
 if(!boardPaths[focusedSpecies]?.path.length)focusedSpecies=null;
 renderScoring();
}
function explanation(e){
 if(!e.path.length)return 'No valid path';
 let p=e.points;return p.base+' cards'+(p.mono?' + '+p.mono+' same-species bonus':'')+(p.start?' + 1 starting at 1':'')+(p.end?' + 2 ending at 8':'');
}
function renderScoring(){
 if(!confirmed||!boardPaths)return;
 const choices=$('rights'),preview=$('pathPreview');
 // The preview moves with the expanded species, rather than appearing below the whole list.
 $('scoring').append(preview);preview.hidden=true;choices.replaceChildren();
 const types=Object.keys(boardPaths);
 const result=TreeScoring.score(cards,eligibility);
 $('scoreTotal').textContent=result.total;$('scoreSpecies').textContent=result.speciesCount+' species on board · Player '+(gameResults.length+1);
 $('recordScore').textContent='Record score';$('allRights').disabled=eligibility.size===types.length;$('clearRights').disabled=!eligibility.size;
 for(const name of types){
  const e=boardPaths[name]??{path:[],points:{base:0,mono:0,start:0,end:0,total:0}},checked=eligibility.has(name),container=document.createElement('div');container.className='score-row';container.classList.toggle('checked',checked);container.style.setProperty('--tree',colors[name]);
  const row=document.createElement('div');row.className='score-row-line';const label=document.createElement('label');label.className='right-option';
  const cb=document.createElement('input');cb.type='checkbox';cb.checked=checked;cb.value=name;cb.setAttribute('aria-label',name);
  cb.onchange=()=>{if(cb.checked)eligibility.add(name);else eligibility.delete(name);if(focusedSpecies===name&&!cb.checked)focusedSpecies=null;renderScoring()};
  const desc=document.createElement('span');desc.className='score-name';let title=document.createElement('strong');title.textContent=name;let detail=document.createElement('small');detail.textContent=explanation(e);desc.append(title,detail);label.append(cb,desc);row.append(label);
  let points=document.createElement('strong');points.className='path-points';points.textContent=e.points.total+' pts';points.setAttribute('aria-label',(checked?'Included: ':'Available: ')+e.points.total+' points');row.append(points);
  if(e.path.length){
   let button=document.createElement('button');button.type='button';button.className='path-toggle';button.textContent=focusedSpecies===name?'Hide':'Path';button.setAttribute('aria-label',(focusedSpecies===name?'Hide':'View')+' '+name+' path');button.setAttribute('aria-expanded',String(focusedSpecies===name));button.onclick=()=>{focusedSpecies=focusedSpecies===name?null:name;renderScoring()};row.append(button);
  }
  container.append(row);choices.append(container);
  if(focusedSpecies===name&&e.path.length){container.append(preview);preview.hidden=false;renderPathPreview()}
 }
}
function focusedPath(){return confirmed&&focusedSpecies&&boardPaths?boardPaths[focusedSpecies]?.path??[]:[]}
function renderPathPreview(){
 const container=$('pathPreview');container.replaceChildren();const path=focusedPath();if(!path.length)return;
 const title=document.createElement('p');title.className='path-title';title.textContent=focusedSpecies+' · '+boardPaths[focusedSpecies].points.total+' points'+(eligibility.has(focusedSpecies)?'':' (not selected)');container.append(title);
 let grid=document.createElement('div');grid.className='mini-grid';
 const xs=cards.map(c=>c.grid[0]),ys=cards.map(c=>c.grid[1]),left=Math.min(...xs),right=Math.max(...xs),top=Math.min(...ys),bottom=Math.max(...ys);
 grid.style.gridTemplateColumns='repeat('+(right-left+1)+',minmax(35px,1fr))';
 const cells=new Map(cards.map(c=>[c.grid.join(','),c])),order=new Map(path.map((c,i)=>[c.id,i]));
 for(let y=top;y<=bottom;y++)for(let x=left;x<=right;x++){
  let c=cells.get([x,y].join(',')),el=document.createElement('div');el.className='mini-cell';
  if(c){el.style.setProperty('--tree',colors[c.species]);el.classList.add('mini-filled');el.title=c.species+' '+c.value;
   let value=document.createElement('span');value.textContent=c.value;el.append(value);
   if(order.has(c.id)){let i=order.get(c.id);el.classList.add('mini-active');let step=document.createElement('small');step.textContent=i+1;step.className='path-step';el.append(step);
    if(i<path.length-1){let next=path[i+1],dx=next.grid[0]-x,dy=next.grid[1]-y;let arrow=document.createElement('span');arrow.className='mini-arrow '+(dx===1?'right':dx===-1?'left':dy===1?'down':'up');arrow.textContent=dx===1?'→':dx===-1?'←':dy===1?'↓':'↑';el.append(arrow)}
   }
  }else el.classList.add('mini-empty');grid.append(el);
 }
 let scroll=document.createElement('div');scroll.className='mini-scroll';scroll.append(grid);container.append(scroll);
 let sequence=document.createElement('p');sequence.className='path-sequence';sequence.textContent=path.map(c=>c.species+' '+c.value).join(' → ');container.append(sequence);
}
function renderGame(){
 $('gameCount').textContent=gameResults.length;$('gameNav').hidden=!gameResults.length||stage==='results';
 const ranked=TreeScoring.rank(gameResults),top=ranked[0],tied=top?ranked.filter(p=>p.total===top.total&&p.speciesCount===top.speciesCount):[];
 $('gameLeader').textContent=!ranked.length?'No recorded players':ranked.length===1?'1 player recorded':tied.length>1?'Tied lead: '+tied.map(p=>p.name).join(', '):'Current leader: '+top.name;
 $('emptyResults').hidden=!!ranked.length;$('removeLastScore').hidden=!ranked.length;
 const list=$('playerResults');list.replaceChildren();
 for(const player of ranked){
  const row=document.createElement('div');row.className='player-result';
  const left=document.createElement('div'),name=document.createElement('strong'),sub=document.createElement('small');name.textContent=player.name;sub.textContent=player.speciesCount+' species · '+(player.entries.filter(e=>e.points.total).map(e=>e.species+' '+e.points.total).join(', ')||'No scoring paths');left.append(name,sub);
  let points=document.createElement('b');points.textContent=player.total+' pts';row.append(left,points);list.append(row);
 }
 $('resumeBoard').hidden=!original;$('nextScan').textContent=original?'Start another board':'Scan next board';
}
const go=showStage;
showStage=function(next,scroll=true){go(next,scroll);$('gameNav').hidden=!gameResults.length||next==='results';if(next==='results')renderGame()};
$('allRights').onclick=()=>{eligibility=new Set(Object.keys(boardPaths??{}));renderScoring()};
$('clearRights').onclick=()=>{eligibility.clear();focusedSpecies=null;renderScoring()};
$('recordScore').onclick=()=>{
 if(!confirmed||validate().length)return;
 const result=TreeScoring.score(cards,eligibility);
 if(!eligibility.size&&!window.confirm('No species are selected. Record a score of zero?'))return;
 const name=$('playerName').value.trim()||'Player '+(gameResults.length+1);
 gameResults.push({name,total:result.total,speciesCount:result.speciesCount,entries:result.entries.map(({species,points})=>({species,points}))});
 $('playerName').value='';$('playerName').placeholder='Player '+(gameResults.length+1);
 clearBoard();showStage('results');
};
$('gameNav').onclick=()=>showStage('results');
$('resumeBoard').onclick=()=>{if(original){showStage(confirmed?'score':'review');if(confirmed)renderScoring();else render()}else showStage('start')};
$('removeLastScore').onclick=()=>{gameResults.pop();$('playerName').placeholder='Player '+(gameResults.length+1);renderGame()};
$('newGame').onclick=()=>{if(gameResults.length&&!window.confirm('Clear all recorded player scores?'))return;gameResults=[];$('playerName').value='';$('playerName').placeholder='Player 1';renderGame();if(!original)showStage('start')};
$('nextScan').onclick=()=>{if(original&&!window.confirm('Discard the current board and start another one?'))return;clearBoard();showStage('start')};
