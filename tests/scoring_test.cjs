const assert=require('node:assert/strict');
const S=require('../scoring.js');
let id=0;const card=(species,value,x,y)=>({species,value,grid:[x,y],id:String(id++)});
let board=[card('Maple',1,0,1),card('Maple',2,1,1),card('Tulip Poplar',1,2,1),card('Maple',4,3,1),card('Maple',5,4,1),card('Maple',8,5,1),card('Tulip Poplar',5,1,0),card('Jacaranda',3,2,0),card('Cherry Blossom',2,2,2),card('Royal Poinciana',7,5,2)];
let r=S.score(board,['Maple','Tulip Poplar','Jacaranda','Cherry Blossom','Royal Poinciana']);assert.equal(r.total,9);assert.equal(r.speciesCount,5);assert.equal(r.best.Maple.points.total,5);assert.equal(r.best['Tulip Poplar'].points.total,4);assert.equal(S.score(board,['Tulip Poplar']).total,4);assert.equal(S.score(board,[]).total,0);console.log('Sample photo: all rights 9; maple-only 5; tulip-only 4; no rights 0');
const row=(arr,y=0)=>arr.map(([s,v],i)=>card(s,v,i,y));
let t=S.score(row([['A',1],['A',3],['A',4],['A',8]]),['A']);assert.equal(t.total,11);assert.deepEqual(t.entries[0].points,{base:4,mono:4,start:1,end:2,total:11});
assert.equal(S.score(row([['A',1],['B',3],['A',8]]),['A']).total,6);
assert.equal(S.score(row([['A',1],['A',8]]),['A']).total,5);
assert.equal(S.score([card('A',1,0,0),card('A',8,1,1)],['A']).total,0);
assert.equal(S.score(row([['A',2],['B',2],['A',3]]),['A']).total,0);
assert.equal(S.score(row([['A',8],['A',3],['A',1]]),['A']).total,6);
assert.equal(S.score(row([['A',8]]),['A']).total,0);
// A 4-card pure path must beat a 5-card mixed path sharing its start.
let branch=[...row([['A',1],['A',4],['A',6],['A',8]]),card('B',2,0,1),card('C',3,1,1),card('D',5,2,1),card('A',7,3,1)];
let b=S.score(branch,['A']);assert.equal(b.total,11);assert.equal(b.entries[0].path.length,4);
// Same cards may count for multiple species.
let share=row([['A',1],['B',2],['A',3],['B',8]]);
let shared=S.score(share,['A','B']);assert.equal(shared.total,9);assert.equal(shared.entries[0].path[1].id,shared.entries[1].path[0].id);
// Determinism and tiebreak.
assert.deepEqual(S.score([...board].reverse(),['Maple']).entries[0].path.map(x=>x.id),S.score(board,['Maple']).entries[0].path.map(x=>x.id));
assert.equal(S.rank([{name:'a',total:4,speciesCount:2},{name:'b',total:4,speciesCount:3}])[0].name,'b');
// Independent oracle: recursively walk all increasing subsets, which differ from grid-index implementation.
function oracle(cards,rights){let best={};for(const s of rights)best[s]=0;function go(path){let a=path[0],z=path.at(-1);if(path.length>=2&&a.species===z.species&&rights.includes(a.species)){let n=path.length+(path.length>=4&&path.every(c=>c.species===a.species)?path.length:0)+(a.value===1?1:0)+(z.value===8?2:0);best[a.species]=Math.max(best[a.species],n)}for(const c of cards){if(c.value>z.value&&Math.abs(c.grid[0]-z.grid[0])+Math.abs(c.grid[1]-z.grid[1])===1)go([...path,c])}}for(const c of cards)go([c]);return Object.values(best).reduce((a,b)=>a+b,0)}
let seed=358;const rng=()=>((seed=(seed*1664525+1013904223)>>>0)/2**32);
for(let n=0;n<300;n++){let cs=[],pool=Array.from({length:32},(_,i)=>['ABCD'[Math.floor(i/8)],i%8+1]);for(let y=0;y<4;y++)for(let x=0;x<5;x++)if(rng()<.8){let k=Math.floor(rng()*pool.length),[s,v]=pool.splice(k,1)[0];cs.push(card(s,v,x,y))}let rights=[...'ABCD'].filter(()=>rng()>.35);assert.equal(S.score(cs,rights).total,oracle(cs,rights),'random board '+n)}
console.log('PASS: 300 randomized board comparisons and scoring-rule cases');
