/* Local-only UI layer. Board verification remains separate from scoring rights. */
let eligibility=new Set(),focusedSpecies=null,gameResults=[],boardPaths=null;
function resetScore(){eligibility.clear();focusedSpecies=null;boardPaths=null;$('scoring').hidden=true;$('scoreTotal').textContent='0';$('rights').replaceChildren();$('paths').replaceChildren();$('pathPreview').replaceChildren();}
function openScore(){
 boardPaths=TreeScoring.bestPaths(cards);
 eligibility=new Set([...eligibility].filter(s=>Object.hasOwn(boardPaths,s)));
 $('scoring').hidden=false;renderScoring();
}
function renderScoring(){
 if(!confirmed||!boardPaths){$('scoring').hidden=true;return;}
 let choices=$('rights');choices.replaceChildren();
 const types=Object.keys(boardPaths);
 for(const species of types){
  const lab=document.createElement('label');lab.className='right-option';lab.style.setProperty('--tree',colors[species]);
  const cb=document.createElement('input');cb.type='checkbox';cb.checked=eligibility.has(species);cb.value=species;cb.onchange=()=>{
   if(cb.checked){eligibility.add(species);focusedSpecies=species;}else{eligibility.delete(species);if(focusedSpecies===species)focusedSpecies=null;}
   renderScoring()
  };
  const name=document.createElement('span');name.textContent=species;
  lab.append(cb,name);choices.append(lab);
 }
 const result=TreeScoring.score(cards,eligibility);
 $('scoreTotal').textContent=result.total;$('scoreSpecies').textContent=result.speciesCount+' species on board (tie-breaker)';
 $('recordScore').textContent='Record '+result.total+' points & next player';
 if(!focusedSpecies||!eligibility.has(focusedSpecies)||!boardPaths[focusedSpecies]){
  focusedSpecies=result.entries.find(e=>e.path.length)?.species??null;
 }
 let list=$('paths');list.replaceChildren();
 if(!result.entries.length){let p=document.createElement('p');p.className='muted';p.textContent='Choose the species this player won the right to score.';list.append(p)}
 for(const e of result.entries){
  const row=document.createElement('button');row.type='button';row.className='path-row';row.classList.toggle('active',e.species===focusedSpecies);row.style.setProperty('--tree',colors[e.species]);
  const label=document.createElement('span');label.className='path-description';let strong=document.createElement('strong');strong.textContent=e.species;label.append(strong);
  const explanation=document.createElement('small');
  if(!e.path.length)explanation.textContent='No valid path';
  else{
   const p=e.points;explanation.textContent=p.base+' cards'+(p.mono?' + '+p.mono+' same-species bonus':'')+(p.start?' + 1 starting at 1':'')+(p.end?' + 2 ending at 8':'');
  }
  label.append(explanation);const value=document.createElement('b');value.className='path-points';value.textContent=e.points.total+' pts';row.append(label,value);row.disabled=!e.path.length;row.setAttribute('aria-pressed',String(e.species===focusedSpecies));row.onclick=()=>{focusedSpecies=e.species;renderScoring()};list.append(row)
 }
 renderPathPreview();renderGrid();draw();
}
function focusedPath(){return confirmed&&focusedSpecies&&boardPaths?boardPaths[focusedSpecies]?.path??[]:[]}
function renderPathPreview(){
 const container=$('pathPreview');container.replaceChildren();const path=focusedPath();if(!path.length)return;
 const title=document.createElement('p');title.className='path-title';title.textContent=focusedSpecies+' · '+boardPaths[focusedSpecies].points.total+' points';container.append(title);
 let grid=document.createElement('div');grid.className='mini-grid';
 const xs=cards.map(c=>c.grid[0]),ys=cards.map(c=>c.grid[1]),left=Math.min(...xs),right=Math.max(...xs),top=Math.min(...ys),bottom=Math.max(...ys);
 grid.style.gridTemplateColumns='repeat('+(right-left+1)+',minmax(38px,1fr))';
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
 const panel=$('gameResults');panel.hidden=!gameResults.length;if(!gameResults.length)return;
 const ranked=TreeScoring.rank(gameResults),top=ranked[0],tied=ranked.filter(p=>p.total===top.total&&p.speciesCount===top.speciesCount);
 $('gameLeader').textContent=ranked.length===1?'1 player recorded':tied.length>1?'Tied lead: '+tied.map(p=>p.name).join(', '):'Current leader: '+top.name;
 const list=$('playerResults');list.replaceChildren();
 for(const player of ranked){
  const row=document.createElement('div');row.className='player-result';
  const left=document.createElement('div'),name=document.createElement('strong'),sub=document.createElement('small');name.textContent=player.name;sub.textContent=player.speciesCount+' species · '+(player.entries.filter(e=>e.points.total).map(e=>e.species+' '+e.points.total).join(', ')||'No scoring paths');left.append(name,sub);
  let points=document.createElement('b');points.textContent=player.total+' pts';row.append(left,points);list.append(row);
 }
}
$('allRights').onclick=()=>{eligibility=new Set(Object.keys(boardPaths??{}));renderScoring()};
$('clearRights').onclick=()=>{eligibility.clear();focusedSpecies=null;renderScoring()};
$('recordScore').onclick=()=>{
 if(!confirmed||validate().length)return;
 const result=TreeScoring.score(cards,eligibility);
 if(!eligibility.size&&!window.confirm('No species are selected. Record a score of zero?'))return;
 const name=$('playerName').value.trim()||'Player '+(gameResults.length+1);
 gameResults.push({name,total:result.total,speciesCount:result.speciesCount,entries:result.entries.map(({species,points})=>({species,points}))});
 $('playerName').value='';$('playerName').placeholder='Player '+(gameResults.length+1);
 $('reset').click();renderGame();$('gameResults').scrollIntoView({behavior:'smooth',block:'start'});
};
$('removeLastScore').onclick=()=>{gameResults.pop();$('playerName').placeholder='Player '+(gameResults.length+1);renderGame()};
$('newGame').onclick=()=>{if(gameResults.length&&window.confirm('Clear all recorded player scores?')){gameResults=[];$('playerName').value='';$('playerName').placeholder='Player 1';renderGame()}};
$('nextScan').onclick=()=>{$('camera').scrollIntoView({behavior:'smooth',block:'center'});$('camera').click()};
