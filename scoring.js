/* Pure local scoring; no camera, UI or storage dependencies. */
(function(root){
'use strict';
const steps=[[1,0],[-1,0],[0,1],[0,-1]];
function details(path){
 const base=path.length,mono=base>=4&&path.every(c=>c.species===path[0].species)?base:0;
 const start=path[0].value===1?1:0,end=path[base-1].value===8?2:0;
 return {base,mono,start,end,total:base+mono+start+end};
}
function bestPaths(cards){
 const cells=new Map(cards.map(c=>[c.grid.join(','),c]));
 const types=[...new Set(cards.map(c=>c.species))].sort();
 const best=Object.fromEntries(types.map(s=>[s,null]));
 function visit(path){
  const first=path[0],last=path[path.length-1],species=first.species;
  if(path.length>=2&&last.species===species){
   const points=details(path),old=best[species];
   // Deterministic tie break: prefer the path with more cards, then grid/identity order.
   const key=path.map(c=>c.grid.join(',')+':'+c.species+':'+c.value).join('|');
   if(!old||points.total>old.points.total||points.total===old.points.total&&(path.length>old.path.length||path.length===old.path.length&&key<old.key)){
    best[species]={path:path.slice(),points,key};
   }
  }
  for(const [dx,dy] of steps){
   const next=cells.get([last.grid[0]+dx,last.grid[1]+dy].join(','));
   if(next&&next.value>last.value)visit([...path,next]);
  }
 }
 // Increasing values make this a DAG: at most eight cards per path, no repeats/cycles.
 for(const card of cards)visit([card]);
 return best;
}
function score(cards,eligible){
 const best=bestPaths(cards),rights=new Set(eligible);
 const entries=Object.entries(best).filter(([s])=>rights.has(s)).map(([species,best])=>({species,points:best?.points??{base:0,mono:0,start:0,end:0,total:0},path:best?.path??[]}));
 return {entries,total:entries.reduce((sum,e)=>sum+e.points.total,0),speciesCount:Object.keys(best).length,best};
}
function rank(players){
 return [...players].sort((a,b)=>b.total-a.total||b.speciesCount-a.speciesCount);
}
const api={bestPaths,score,rank};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.TreeScoring=api;
})(typeof globalThis!=='undefined'?globalThis:this);
