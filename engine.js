const W=200,H=312;
const rect=[[0,0],[W-1,0],[W-1,H-1],[0,H-1]];
const distances=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const matPts=pts=>cv.matFromArray(pts.length,1,cv.CV_32FC2,pts.flat());
function transform(points,m){let a=matPts(points),b=new cv.Mat();cv.perspectiveTransform(a,b,m);let p=Array.from({length:points.length},(_,i)=>[b.data32F[i*2],b.data32F[i*2+1]]);a.delete();b.delete();return p;}
function polyArea(p){return Math.abs(p.reduce((s,x,i)=>s+x[0]*p[(i+1)%4][1]-x[1]*p[(i+1)%4][0],0)/2)}
function convex(p){let c=p.map((a,i)=>{let b=p[(i+1)%4],d=p[(i+2)%4];return (b[0]-a[0])*(d[1]-b[1])-(b[1]-a[1])*(d[0]-b[0])});return c.every(x=>x>0)||c.every(x=>x<0)}
const from64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
function bank(model){return cv.matFromArray(model.count,model.descriptorWidth,cv.CV_8UC1,from64(model.descriptors))}
function normalize(img){let g=new cv.Mat(),n=new cv.Mat(),c=new cv.CLAHE(2,new cv.Size(8,8));cv.cvtColor(img,g,cv.COLOR_RGBA2GRAY);c.apply(g,n);g.delete();c.delete();return n}
// Mask probable card areas. A broad dilation preserves art and all corners around blue sky.
function cardMask(img) {
 let raw=new cv.Mat(img.rows,img.cols,cv.CV_8UC1), d=img.data, m=raw.data;
 for(let i=0,j=0;i<m.length;i++,j+=4) m[i]=d[j+2]>d[j]+10 && d[j+2]>d[j+1]+3 && d[j+2]>90 ? 255 : 0;
 let small=new cv.Mat(),out=new cv.Mat(),kernel=cv.getStructuringElement(cv.MORPH_ELLIPSE,new cv.Size(5,5));
 cv.morphologyEx(raw,small,cv.MORPH_OPEN,kernel);kernel.delete();raw.delete();
 // Separable rectangular dilation gives an approximation of the wide neighbourhood in O(pixels).
 let radius=Math.round(Math.max(img.rows,img.cols)*.065);
 kernel=cv.getStructuringElement(cv.MORPH_RECT,new cv.Size(radius*2+1,radius*2+1));
 cv.dilate(small,out,kernel);small.delete();kernel.delete();
 return out;
}
function detect(img,model){
 const t=performance.now(), g=normalize(img),ak=new cv.AKAZE(),keys=new cv.KeyPointVector(),des=new cv.Mat(),empty=cardMask(img);ak.setThreshold(.0005);ak.detectAndCompute(g,empty,keys,des);
 let extractMs=performance.now()-t, groups=model.species.map(()=>[]), stage=performance.now();let data=bank(model), bf=new cv.BFMatcher(cv.NORM_HAMMING,false),pairs=new cv.DMatchVectorVector();
 if(des.rows>0)bf.knnMatch(des,data,pairs,2);
 for(let i=0;i<pairs.size();i++){
 let pr=pairs.get(i);if(pr.size()>=2){let a=pr.get(0),b=pr.get(1);if(a.distance<.85*b.distance){let kp=keys.get(a.queryIdx).pt;groups[model.labels[a.trainIdx]].push([model.points[a.trainIdx],[kp.x,kp.y]])}}pr.delete();
 }
 let matchMs=performance.now()-stage;stage=performance.now();let out=[];
 for(let s=0;s<groups.length;s++){
  let group=groups[s];
  while(group.length>=8){
   let a=matPts(group.map(x=>x[0])),b=matPts(group.map(x=>x[1])),mask=new cv.Mat();
   let m=cv.findHomography(a,b,cv.RANSAC,3.5,mask,1600,.995);a.delete();b.delete();
   let good=Array.from(mask.data),count=good.reduce((x,y)=>x+(y?1:0),0);mask.delete();
   if(m.empty()||count<8){m.delete();break}
   let p=transform(rect,m),center=transform([[W/2,H/2]],m)[0],edges=p.map((x,i)=>distances(x,p[(i+1)%4]));
   if(p.flat().every(Number.isFinite)&&convex(p)&&polyArea(p)>2000&&polyArea(p)<img.rows*img.cols*.5&&Math.min(...edges)>24&&Math.max(...edges)/Math.min(...edges)<4){out.push({species:model.species[s],poly:p,center,inliers:count, M:m});}else m.delete();
   group=group.filter((_,i)=>!good[i]);
  }
 }
 let keep=[];for(let r of out.sort((a,b)=>b.inliers-a.inliers)){if(!keep.some(x=>distances(r.center,x.center)<30))keep.push(r);else r.M.delete()}
 let geomMs=performance.now()-stage,nFeatures=keys.size();
 for(let a of [g,ak,keys,des,empty,data,bf,pairs])a.delete();
 return {cards:keep,timing:{extractMs,matchMs,geomMs,features:nFeatures,totalMs:performance.now()-t}};
}
function reconstruct(cards){if(!cards.length)return {conflicts:[],disconnected:0};let edges=[];for(let i=0;i<cards.length;i++){let a=cards[i],inv=a.M.inv(cv.DECOMP_LU);for(let j=0;j<cards.length;j++){if(i===j)continue;let p=transform([cards[j].center],inv)[0],d=[(p[0]-W/2)/W,(p[1]-H/2)/H],steps=[[1,0],[-1,0],[0,1],[0,-1]].sort((a,b)=>distances(a,d)-distances(b,d));if(distances(steps[0],d)<.35)edges.push([i,j,steps[0]])}inv.delete()}
 // largest connected component; preserve isolated detections for review.
 let seen=new Set(), comps=[];for(let root=0;root<cards.length;root++){if(seen.has(root))continue;let pos=new Map([[root,[0,0]]]),q=[root],conflicts=[];seen.add(root);while(q.length){let i=q.shift();for(let [a,b,d] of edges){if(a!==i)continue;let p=pos.get(i),next=[p[0]+d[0],p[1]+d[1]];if(!pos.has(b)){pos.set(b,next);q.push(b);seen.add(b)}else if(distances(pos.get(b),next)>0)conflicts.push([i,b])}}comps.push({pos,conflicts})}
 let best=comps.sort((a,b)=>b.pos.size-a.pos.size)[0], xs=[...best.pos.values()].map(p=>p[0]),ys=[...best.pos.values()].map(p=>p[1]);for(let [i,p] of best.pos)cards[i].grid=[p[0]-Math.min(...xs),p[1]-Math.min(...ys)];return {conflicts:best.conflicts,disconnected:cards.length-best.pos.size}
}
function glyph(g){let blur=new cv.Mat(), bw=new cv.Mat();cv.GaussianBlur(g,blur,new cv.Size(3,3),0);let vals=Array.from(blur.data).sort((a,b)=>a-b), hi=vals[Math.floor(vals.length*.85)],lo=vals[Math.floor(vals.length*.10)];if(hi-lo<35){blur.delete();bw.delete();return null}let t=cv.threshold(blur,bw,0,255,cv.THRESH_BINARY+cv.THRESH_OTSU);cv.threshold(blur,bw,Math.min(t+8,hi-35),255,cv.THRESH_BINARY_INV);
 let lab=new cv.Mat(),st=new cv.Mat(),cent=new cv.Mat(),n=cv.connectedComponentsWithStats(bw,lab,st,cent),chosen=-1,area=0;
 for(let i=1;i<n;i++){let [x,y,w,h,a]=Array.from(st.data32S.slice(i*5,i*5+5));if(a>Math.max(6,area)&&h>.22*g.rows&&h<.99*g.rows&&w<.9*g.cols&&x>0&&y>0&&x+w<g.cols&&y+h<g.rows){chosen=i;area=a}}
 let out=null;if(chosen>=0){let [x,y,w,h]=Array.from(st.data32S.slice(chosen*5,chosen*5+4));let crop=new cv.Mat(h,w,cv.CV_8UC1),z=new cv.Mat();for(let yy=0;yy<h;yy++)for(let xx=0;xx<w;xx++)crop.data[yy*w+xx]=lab.data32S[(y+yy)*g.cols+x+xx]===chosen?255:0;
 let wid=Math.max(2,Math.min(28,Math.round(34*w/h)));cv.resize(crop,z,new cv.Size(wid,34),0,0,cv.INTER_LINEAR);out=new Uint8Array(1200);for(let yy=0;yy<34;yy++)out.set(z.data.slice(yy*wid,(yy+1)*wid),(yy+3)*30+Math.floor((30-wid)/2));crop.delete();z.delete();}
 for(let a of [blur,bw,lab,st,cent])a.delete();return out
}
function classify(img,r,model){
 let a=matPts(r.poly),b=matPts(rect),m=cv.getPerspectiveTransform(a,b),card=new cv.Mat(),g=new cv.Mat();cv.warpPerspective(img,card,m,new cv.Size(W,H));cv.cvtColor(card,g,cv.COLOR_RGBA2GRAY);let votes=[],margins=[];
 for(let [x,y,flip] of [[0,0,false],[W-49,0,false],[W-49,H-47,true],[0,H-47,true]]){let roi=g.roi(new cv.Rect(x,y,49,47)),c=roi.clone();roi.delete();if(flip)cv.rotate(c,c,cv.ROTATE_180);let v=glyph(c);c.delete();if(!v)continue;let scores=Object.entries(model.digits).map(([k,ts])=>[+k,Math.min(...ts.map(s=>{let z=from64(s),sum=0;for(let i=0;i<v.length;i++)sum+=Math.abs(v[i]-z[i]);return sum/(v.length*255)}))]).sort((a,b)=>a[1]-b[1]);votes.push(scores[0][0]);margins.push(scores[1][1]-scores[0][1])}
 let count={};for(let v of votes)count[v]=(count[v]||0)+1;let value=Object.keys(count).sort((a,b)=>count[b]-count[a])[0];for(let x of [a,b,m,card,g])x.delete();return {value:value?+value:null,votes,margins,uncertain:votes.length<2||new Set(votes).size>1||r.inliers<15}
}
function scan(canvas,model){let img=cv.imread(canvas),result=detect(img,model),grid=reconstruct(result.cards);for(let r of result.cards){Object.assign(r,classify(img,r,model));r.M.delete();delete r.M}img.delete();return {...result,...grid}}

// Quality analysis is deliberately separate from recognition and manual corrections.
// Polygon clipping, used to detect genuine overlap rather than adjacent cards.
function signedArea(p){return p.reduce((t,a,i)=>t+a[0]*p[(i+1)%p.length][1]-a[1]*p[(i+1)%p.length][0],0)/2}
function intersection(subject,clip){
 let output=subject.map(p=>[...p]), orientation=Math.sign(signedArea(clip));
 const cross=(a,b,p)=>(b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0]);
 for(let i=0;i<clip.length&&output.length;i++){
  let a=clip[i],b=clip[(i+1)%clip.length],input=output;output=[];
  for(let j=0;j<input.length;j++){
   let p=input[j],q=input[(j+1)%input.length],cp=cross(a,b,p),cq=cross(a,b,q),inside=cp*orientation>=-1e-6,qi=cq*orientation>=-1e-6;
   if(inside!==qi){let t=cp/(cp-cq);output.push([p[0]+t*(q[0]-p[0]),p[1]+t*(q[1]-p[1])]);}
   if(qi)output.push(q);
  }
 }
 return output.length>2?Math.abs(signedArea(output)):0;
}
function quality(res,width,height){
 const cards=res.cards, n=cards.length, ids=new Map(),cells=new Map(), clipped=[],uncertain=[],overlaps=[],collisions=[],duplicates=[];
 for(let i=0;i<n;i++){
  let c=cards[i], area=polyArea(c.poly), visible=intersection(c.poly,[[0,0],[width,0],[width,height],[0,height]]);
  c.clipped=visible/area<.965; if(c.clipped)clipped.push(i);
  if(c.uncertain||!c.value)uncertain.push(i);
  if(c.value){let key=c.species+':'+c.value;if(ids.has(key))duplicates.push([ids.get(key),i]);else ids.set(key,i)}
  if(c.grid){let key=c.grid.join(',');if(cells.has(key))collisions.push([cells.get(key),i]);else cells.set(key,i)}
  for(let j=0;j<i;j++){let d=cards[j];if(intersection(c.poly,d.poly)/Math.min(area,polyArea(d.poly))>.15)overlaps.push([j,i])}
 }
 const dis=res.disconnected,placements=cards.flatMap((c,i)=>c.placementUncertain?[i]:[]);
 // A single displaced edge card may overlap in the photograph while still
 // having a uniquely plausible logical cell. Review, rather than force a
 // retake, only when every overlap involves that one tentative placement.
 const localizedOverlap=res.layoutRecovered&&placements.length===1&&dis===0&&!collisions.length&&!res.conflicts.length&&overlaps.every(pair=>pair.includes(placements[0]));
 const severe=(!n||collisions.length>0||(overlaps.length>0&&!localizedOverlap)||res.conflicts.length>0||dis>Math.max(1,n*.2));
 const reasons=[];
 if(!n)reasons.push('No recognizable cards. Fill the frame with one board and use good lighting.');
 if(overlaps.length)reasons.push(localizedOverlap?'A card overlaps another in the photo. Verify its suggested grid position.':'Some cards appear to overlap. Spread them out in their original grid.');
 if(collisions.length||res.conflicts.length)reasons.push('The detected grid has conflicting positions.');
 if(dis)reasons.push(dis+' card'+(dis===1?' is':'s are')+' outside the connected board.');
 if(clipped.length)reasons.push(clipped.length+' card'+(clipped.length===1?' extends':'s extend')+' beyond the photo edge. Retake with the whole board in frame, or verify carefully.');
 if(duplicates.length)reasons.push('Duplicate species and value detected.');
 if(uncertain.length)reasons.push(uncertain.length+' card'+(uncertain.length===1?' needs':'s need')+' extra identity review.');
 if(placements.length)reasons.push(placements.length+' card'+(placements.length===1?' has a suggested position':'s have suggested positions')+' to verify.');
 return {status:severe?'retake':reasons.length?'review':'ready',reasons,clipped,uncertain,placements,overlaps,collisions,duplicates};
}
function scanMat(img,model){
 let begin=performance.now(),result=detect(img,model),grid=reconstruct(result.cards);
 for(let r of result.cards){Object.assign(r,classify(img,r,model));r.M.delete();delete r.M}
 let final={...result,...grid};final.quality=quality(final,img.cols,img.rows);final.timing.endToEndMs=performance.now()-begin;return final;
}

// Recovery path for oblique photos; original detector remains unchanged for ordinary scans.
function bluePixels(img){let b=new cv.Mat(img.rows,img.cols,cv.CV_8UC1),p=img.data,d=b.data;for(let i=0,j=0;i<d.length;i++,j+=4)d[i]=(p[j+2]>p[j]+10&&p[j+2]>p[j+1]+3&&p[j+2]>90)?255:0;return b;}
function skyRegion(img,cards=[]){
 let sky=bluePixels(img),opened=new cv.Mat(),dilated=new cv.Mat(),k=cv.getStructuringElement(cv.MORPH_RECT,new cv.Size(3,3));cv.morphologyEx(sky,opened,cv.MORPH_OPEN,k);k.delete();
 let side=2*Math.round(Math.max(img.cols,img.rows)*.028)+1;k=cv.getStructuringElement(cv.MORPH_RECT,new cv.Size(side,side));cv.dilate(opened,dilated,k);k.delete();
 let lab=new cv.Mat(),st=new cv.Mat(),ce=new cv.Mat(),n=cv.connectedComponentsWithStats(dilated,lab,st,ce),j=0;
 for(let i=1;i<n;i++)if(!j||st.data32S[i*5+4]>st.data32S[j*5+4])j=i;
 // Prefer the blue component actually associated with recognized cards. A blue
 // floor, clothing, or table object can otherwise dwarf the true board region.
 const L=lab.data32S,stats=st.data32S,seedScores=new Map();
 for(const c of cards){
  if(!c.poly||!c.center)continue;
  const points=[c.center,...c.poly.map(p=>[(p[0]+c.center[0])/2,(p[1]+c.center[1])/2])],counts=new Map();
  for(const [x,y] of points){const xx=Math.round(x),yy=Math.round(y);if(xx<0||yy<0||xx>=img.cols||yy>=img.rows)continue;
   const id=L[yy*img.cols+xx];if(id&&stats[id*5+4]>1500&&stats[id*5+2]>80&&stats[id*5+3]>80)counts.set(id,(counts.get(id)||0)+1)
  }
  for(const [id,count] of counts)if(count>=2)seedScores.set(id,(seedScores.get(id)||0)+count/points.length);
 }
 if(seedScores.size)j=[...seedScores].sort((a,b)=>b[1]-a[1]||stats[b[0]*5+4]-stats[a[0]*5+4])[0][0];

 let ret=null;if(j){let [x,y,w,h,area]=Array.from(st.data32S.slice(j*5,j*5+5));if(area>1500&&w>80&&h>80){
  // Measure the lightly filtered sky pixels inside the largest connected candidate board.
  // A generous polygon envelope tolerates the ordinary detector's slightly noisy corners.
  const polys=cards.filter(c=>c.poly&&c.poly.flat().every(Number.isFinite)).map(c=>{let p=c.poly.map(([a,b])=>[c.center[0]+(a-c.center[0])*1.14,c.center[1]+(b-c.center[1])*1.14]);return {p,lo:Math.min(...p.map(z=>z[0])),hi:Math.max(...p.map(z=>z[0])),top:Math.min(...p.map(z=>z[1])),bottom:Math.max(...p.map(z=>z[1])),sign:Math.sign(signedArea(p))}});
  let blue=opened.data,L=lab.data32S,total=0,covered=0;
  for(let yy=y;yy<y+h;yy+=3)for(let xx=x;xx<x+w;xx+=3){let i=yy*img.cols+xx;if(!blue[i]||L[i]!==j)continue;total++;
   if(polys.some(q=>xx>=q.lo&&xx<=q.hi&&yy>=q.top&&yy<=q.bottom&&q.p.every((a,k)=>{let b=q.p[(k+1)%4];return ((b[0]-a[0])*(yy-a[1])-(b[1]-a[1])*(xx-a[0]))*q.sign>=0})))covered++;
  }
  ret={x,y,w,h,area,bluePixels:total*9,coveredFraction:total?covered/total:0};
 }}
 for(let a of [sky,opened,dilated,lab,st,ce])a.delete();return ret;
}
const median=a=>{let b=[...a].sort((x,y)=>x-y),n=b.length;return n%2?b[n>>1]:(b[n/2-1]+b[n/2])/2};
function warpCard(img,poly){
 let a=matPts(poly),b=matPts(rect),m=cv.getPerspectiveTransform(a,b),o=new cv.Mat();
 cv.warpPerspective(img,o,m,new cv.Size(W,H),cv.INTER_CUBIC);a.delete();b.delete();m.delete();return o;
}
// A black/grey glyph can be faint and fragmented in a compressed perspective shot.
// Compare multiple thresholds to numeric-only templates, penalizing tiny fragments;
// use two strongest corners, rather than treating a weak fragment as a full vote.
function recoveryRank(card,templates){
 let byCorner=[];
 for(let [x,y,flip,right] of [[0,0,false,false],[W-49,0,false,true],[W-49,H-60,true,false],[0,H-60,true,true]]){
  let roi=card.roi(new cv.Rect(x,y,49,60)),c=new cv.Mat();roi.copyTo(c);roi.delete();if(flip){let rotated=new cv.Mat();cv.rotate(c,rotated,cv.ROTATE_180);c.delete();c=rotated;}
  let scores=Array(9).fill(0),expected=right?29:20,raw=new Uint8Array(c.data);
  let pixels=49*60;
  for(let threshold of [115,145,175,190,205,220,230]){
   let bw=new cv.Mat(60,49,cv.CV_8UC1),data=bw.data;
   for(let i=0,j=0;i<pixels;i++,j+=4){let a=raw[j],b=raw[j+1],d=raw[j+2],mx=Math.max(a,b,d),mn=Math.min(a,b,d),gray=.299*a+.587*b+.114*d;data[i]=(gray<threshold&&mx<threshold+30&&mx-mn<65)?255:0;}
   for(let size of [1,2,3]){
    let w=new cv.Mat();if(size===1)bw.copyTo(w);else{let k=cv.getStructuringElement(cv.MORPH_RECT,new cv.Size(size,size));cv.morphologyEx(bw,w,cv.MORPH_CLOSE,k);k.delete()}
    let lab=new cv.Mat(),st=new cv.Mat(),cent=new cv.Mat(),n=cv.connectedComponentsWithStats(w,lab,st,cent);
    for(let i=1;i<n;i++){
     let [xx,yy,ww,hh,area]=Array.from(st.data32S.slice(i*5,i*5+5)),cx=cent.data64F[i*2];
     if(hh<23||hh>48||ww<3||ww>35||area<15||ww/hh<=.09||ww/hh>=1.05||yy>31||yy+hh<23||Math.abs(cx-expected)>17)continue;
     let crop=new cv.Mat(hh,ww,cv.CV_8UC1),z=new cv.Mat();
     let cdata=crop.data,ld=lab.data32S;for(let a=0;a<hh;a++)for(let b=0;b<ww;b++)cdata[a*ww+b]=ld[(yy+a)*49+xx+b]===i?255:0;
     let wid=Math.max(2,Math.min(28,Math.round(34*ww/hh)));cv.resize(crop,z,new cv.Size(wid,34),0,0,cv.INTER_LINEAR);
     let mask=new Uint8Array(1200);for(let a=0;a<34;a++)mask.set(z.data.slice(a*wid,(a+1)*wid),(a+3)*30+Math.floor((30-wid)/2));
     let mass=mask.reduce((a,b)=>a+b,0);let penalty=(yy===0?.10:0)+((xx===0||xx+ww===49)?.08:0)+.003*Math.abs(hh-34)+.0015*Math.abs(cx-expected);
     for(let v=1;v<=8;v++)for(let tmpl of templates[v]){let overlap=0;for(let a=0;a<1200;a++)overlap+=Math.min(mask[a],tmpl.data[a]);let sc=2*overlap/(mass+tmpl.mass+1)-penalty;if(sc>scores[v])scores[v]=sc;}
     crop.delete();z.delete();
    }
    for(let a of [w,lab,st,cent])a.delete();
   }
   bw.delete();
  }
  c.delete();byCorner.push(scores);
 }
 let ranked=Array.from({length:8},(_,i)=>i+1).map(v=>[v,byCorner.map(s=>s[v]).sort((a,b)=>b-a).slice(0,2).reduce((a,b)=>a+b,0)]).sort((a,b)=>b[1]-a[1]);
 let margin=ranked[0][1]-ranked[1][1],strength=ranked[0][1];let votes=byCorner.map(s=>s.indexOf(Math.max(...s))).filter(v=>v>0);
 // A very weak read is left blank; all recovered cards warrant a visual check.
 return {value:strength>=1.18?ranked[0][0]:null,votes,margins:[margin],uncertain:strength<1.48||margin<.12||new Set(votes).size>1,recoveryStrength:strength,recoveryMargin:margin};
}
function verifyRecoveredCell(card,model,ak,bf,db){
 let b=bluePixels(card),frac=cv.countNonZero(b)/(W*H);b.delete();if(frac<.06)return null;
 let g=normalize(card),k=new cv.KeyPointVector(),d=new cv.Mat(),empty=new cv.Mat(),pairs=new cv.DMatchVectorVector(),groups=model.species.map(()=>[]);
 ak.detectAndCompute(g,empty,k,d);if(d.rows>0)bf.knnMatch(d,db,pairs,2);
 for(let i=0;i<pairs.size();i++){let p=pairs.get(i);if(p.size()>=2){let a=p.get(0),b=p.get(1);if(a.distance<.85*b.distance){let pt=k.get(a.queryIdx).pt;groups[model.labels[a.trainIdx]].push([model.points[a.trainIdx],[pt.x,pt.y]])}}p.delete()}
 let best=null;
 for(let i of groups.map((_,i)=>i).sort((a,b)=>groups[b].length-groups[a].length).slice(0,2)){
  let rows=groups[i];if(rows.length<12)continue;
  let a=matPts(rows.map(x=>x[0])),b=matPts(rows.map(x=>x[1])),mask=new cv.Mat(),m=cv.findHomography(a,b,cv.RANSAC,4,mask,800,.99);
  let n=Array.from(mask.data).reduce((s,x)=>s+(x?1:0),0);a.delete();b.delete();mask.delete();
  if(!m.empty()&&n>=12){let p=transform(rect,m),cen=transform([[W/2,H/2]],m)[0];let area=polyArea(p)/(W*H);
   if(p.flat().every(Number.isFinite)&&convex(p)&&area>.55&&area<1.5&&distances(cen,[W/2,H/2])<45&&(!best||n>best.inliers))best={species:model.species[i],inliers:n,localPoly:p}
  }m.delete();
 }
 for(let a of [g,k,d,empty,pairs])a.delete();
 return best;
}
function recoverPerspective(img,model,region,partial=false){
 region=region||skyRegion(img);if(!region)return null;
 let roi=img.roi(new cv.Rect(region.x,region.y,region.w,region.h)),base=roi.clone();roi.delete();let best=null;
 for(let stretch of (partial?[[1,1.5],[1,2.4],[2.4,1]]:[[1,2.4],[2.4,1],[1,1.5]])){
  let fit=Math.min(1,1500/Math.max(base.cols*stretch[0],base.rows*stretch[1])),warped=new cv.Mat(),ww=Math.round(base.cols*stretch[0]*fit),hh=Math.round(base.rows*stretch[1]*fit);
  cv.resize(base,warped,new cv.Size(ww,hh),0,0,cv.INTER_CUBIC);
  let raw=detect(warped,model),layout=reconstruct(raw.cards);
  let seeds=raw.cards.filter(c=>c.grid&&c.inliers>=9),sx=ww/base.cols,sy=hh/base.rows;
  for(let c of raw.cards){c.M.delete();delete c.M;c.center=[c.center[0]/sx+region.x,c.center[1]/sy+region.y];c.poly=c.poly.map(p=>[p[0]/sx+region.x,p[1]/sy+region.y])}
  warped.delete();
  if(seeds.length<4||new Set(seeds.map(c=>c.grid[0])).size<2||new Set(seeds.map(c=>c.grid[1])).size<2||layout.conflicts.length>1)continue;
  let ga=matPts(seeds.map(c=>c.grid)),gb=matPts(seeds.map(c=>c.center)),gm=new cv.Mat(),plane=cv.findHomography(ga,gb,cv.RANSAC,5,gm,1200,.995);ga.delete();gb.delete();
  let inliers=Array.from(gm.data),s=seeds.filter((_,i)=>inliers[i]);gm.delete();
  if(plane.empty()||s.length<4||s.length<seeds.length*.65){plane.delete();continue}
  let inv=plane.inv(cv.DECOMP_LU),offs=s.map(c=>transform(c.poly,inv).map((p,i)=>[p[0]-c.grid[0],p[1]-c.grid[1]]));inv.delete();
  let offsets=Array.from({length:4},(_,i)=>[median(offs.map(p=>p[i][0])),median(offs.map(p=>p[i][1]))]);
  if(!offsets.flat().every(Number.isFinite)||!convex(offsets)||polyArea(offsets)<.65||polyArea(offsets)>1.35){plane.delete();continue}
  let xmin=Math.min(...s.map(c=>c.grid[0]))-1,xmax=Math.max(...s.map(c=>c.grid[0]))+1,ymin=Math.min(...s.map(c=>c.grid[1]))-1,ymax=Math.max(...s.map(c=>c.grid[1]))+1;
  if((xmax-xmin+1)*(ymax-ymin+1)>100){plane.delete();continue}
  let templates=Object.fromEntries(Object.entries(model.digits).map(([k,a])=>[k,a.map(x=>{let data=from64(x);return {data,mass:data.reduce((s,x)=>s+x,0)}})]));
  let ak=new cv.AKAZE(),bf=new cv.BFMatcher(cv.NORM_HAMMING,false),db=bank(model),cards=[];ak.setThreshold(.0005);
  for(let y=ymin;y<=ymax;y++)for(let x=xmin;x<=xmax;x++){
   let poly=transform(offsets.map(p=>[p[0]+x,p[1]+y]),plane),center=transform([[x,y]],plane)[0];
   if(!poly.flat().every(Number.isFinite)||!convex(poly)||polyArea(poly)<1000||polyArea(poly)>img.cols*img.rows*.25||intersection(poly,[[0,0],[img.cols,0],[img.cols,img.rows],[0,img.rows]])/polyArea(poly)<.90)continue;
   let c=warpCard(img,poly),match=verifyRecoveredCell(c,model,ak,bf,db);
   if(match){
    let id=recoveryRank(c,templates),actualPoly=poly,actualCenter=center;
    // A physical card can be slightly rotated within a lattice cell. If its
    // numbers are uncertain, use the local artwork homography to straighten it.
    if(id.uncertain&&match.inliers>=20&&match.localPoly){
     const a=matPts(rect),b=matPts(poly),m=cv.getPerspectiveTransform(a,b);
     const p=transform(match.localPoly,m);a.delete();b.delete();m.delete();
     if(p.flat().every(Number.isFinite)&&convex(p)&&intersection(p,poly)/Math.min(polyArea(p),polyArea(poly))>.75&&intersection(p,[[0,0],[img.cols,0],[img.cols,img.rows],[0,img.rows]])/polyArea(p)>.96){
      const straight=warpCard(img,p);let rank;try{rank=recoveryRank(straight,templates)}finally{straight.delete()}
      if(rank.value&&rank.recoveryStrength>=1.6&&rank.recoveryMargin>=.18&&rank.votes.filter(v=>v===rank.value).length>=3){
       const changed=id.value!==rank.value;
       id={...rank,numberRefined:true,uncertain:changed||rank.uncertain};
       actualPoly=p;actualCenter=p.reduce((a,b)=>[a[0]+b[0]/4,a[1]+b[1]/4],[0,0]);
      }
     }
    }
    const {localPoly,...identity}=match;
    cards.push({...identity,...id,poly:actualPoly,center:actualCenter,grid:[x,y],recovered:true})
   }c.delete();
  }
  for(let a of [ak,bf,db,plane])a.delete();
  if(cards.length<s.length)continue;
  let xs=cards.map(c=>c.grid[0]),ys=cards.map(c=>c.grid[1]),left=Math.min(...xs),top=Math.min(...ys);for(let c of cards)c.grid=[c.grid[0]-left,c.grid[1]-top];
  // Verify connectivity rather than assume every projected cell belongs to the board.
  let keys=new Set(cards.map(c=>c.grid.join(','))),queue=[cards[0].grid],seen=new Set([queue[0].join(',')]);
  while(queue.length){let [x,y]=queue.shift();for(let [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){let q=[x+dx,y+dy],k=q.join(',');if(keys.has(k)&&!seen.has(k)){seen.add(k);queue.push(q)}}}
  let ret={cards,conflicts:[],disconnected:cards.length-seen.size,recovered:true,seedCount:s.length,timing:{...raw.timing}};
  ret.quality=quality(ret,img.cols,img.rows);
  let evidence=skyRegion(img,ret.cards);ret.coverage=evidence?.coveredFraction??null;
  if(ret.disconnected===0&&ret.quality.status!=='retake'&&(!best||ret.cards.length>best.cards.length||(ret.cards.length===best.cards.length&&ret.coverage>best.coverage)))best=ret;
  if(ret.cards.length>=s.length&&ret.disconnected===0&&ret.coverage>=.90)break;
 }
 base.delete();return best;
}
const normalScan=scanMat;
// Recheck weak corner reads using the existing multi-threshold glyph matcher.
function refineWeakNumbers(img,result,model){
 const candidates=result.cards.filter(c=>c.uncertain&&(c.votes.length<2||new Set(c.votes).size>1));
 if(!candidates.length)return result;
 let templates=Object.fromEntries(Object.entries(model.digits).map(([k,a])=>[k,a.map(x=>{let data=from64(x);return {data,mass:data.reduce((s,x)=>s+x,0)}})]));
 for(const c of candidates){
  if(c.clipped)continue;
  let card=warpCard(img,c.poly),rank;
  try{rank=recoveryRank(card,templates)}finally{card.delete()}
  if(rank.value&&rank.recoveryStrength>=1.60&&rank.recoveryMargin>=.18&&rank.votes.filter(v=>v===rank.value).length>=3){
   const changed=c.value!==rank.value;
   c.value=rank.value;c.votes=rank.votes;c.margins=rank.margins;c.numberRefined=true;
   // Preserve uncertainty about weak artwork geometry, or when independent reads disagree.
   c.uncertain=changed||c.inliers<15||rank.votes.some(v=>v!==rank.value);
  }
 }
 result.quality=quality(result,img.cols,img.rows);return result;
}
// Reframe and enlarge the candidate board, instead of spending feature extraction
// on the surrounding table. This helps smaller/distant boards and repeated species.
function recoverZoom(img,model,region,original){
 if(!region||region.bluePixels<1800)return null;
 const pad=Math.round(Math.max(region.w,region.h)*.18);
 let x=Math.max(0,region.x-pad),y=Math.max(0,region.y-pad),right=Math.min(img.cols,region.x+region.w+pad),bottom=Math.min(img.rows,region.y+region.h+pad);
 // Only retry when reframing materially increases card size and limits cost.
 const w=right-x,h=bottom-y,scale=1500/Math.max(w,h);
 if(scale<1.16||w*h>img.cols*img.rows*.82)return null;
 const roi=img.roi(new cv.Rect(x,y,w,h)),zoom=new cv.Mat();
 try{
  const zw=Math.round(w*scale),zh=Math.round(h*scale);
  cv.resize(roi,zoom,new cv.Size(zw,zh),0,0,cv.INTER_CUBIC);
  let result=normalScan(zoom,model);
  refineWeakNumbers(zoom,result,model);
  if(result.cards.length<3||result.cards.length<=original.cards.length||result.disconnected||result.quality.status==='retake'||result.quality.duplicates.length||result.cards.some(c=>!c.grid||!c.value))return null;
  const sx=zw/w,sy=zh/h,map=([a,b])=>[a/sx+x,b/sy+y];
  for(const c of result.cards){c.poly=c.poly.map(map);c.center=map(c.center)}
  // Do not replace trusted original detections with incompatible identities.
  if(original.cards.some(c=>!c.uncertain&&!result.cards.some(d=>d.species===c.species&&d.value===c.value&&distances(d.center,c.center)<Math.sqrt(polyArea(c.poly))*.35)))return null;
  result.quality=quality(result,img.cols,img.rows);if(result.quality.status==='retake'||result.quality.clipped.length)return null;
  result.coverage=skyRegion(img,result.cards)?.coveredFraction??null;
  if(result.coverage===null||result.coverage<.94)return null;
  result.recovered=true;result.recoveryMethod='zoom';result.quality.status='review';
  result.quality.reasons.unshift('Board enlarged to recover missed cards. Verify every position and number.');
  return result;
 }finally{roi.delete();zoom.delete()}
}

// Mixed upright/upside-down cards have opposite local coordinate axes. Use
// a shared, rotation-independent lattice only when their original grid conflicts.
// Loose or genuinely ambiguous cards stay unplaced, and overlap checks still run.
function recoverMixedLayout(result){
 const cards=result.cards,n=cards.length,q=result.quality;
 if(n<4||!(result.conflicts.length||q.collisions.length||result.disconnected))return false;
 const vector=(p,a,b,c,d)=>[(p[b][0]-p[a][0]+p[d][0]-p[c][0])/2,(p[b][1]-p[a][1]+p[d][1]-p[c][1])/2];
 const dims=cards.map(c=>{const u=vector(c.poly,0,1,3,2),v=vector(c.poly,0,3,1,2);return {w:Math.hypot(...u),h:Math.hypot(...v),angle:Math.atan2(u[1],u[0])}});
 const ref=dims[cards.reduce((best,c,i)=>c.inliers>cards[best].inliers?i:best,0)].angle;
 const axial=a=>((a+Math.PI/2)%Math.PI+Math.PI)%Math.PI-Math.PI/2;
 const angle=ref+median(dims.map(d=>axial(d.angle-ref)));
 // Require genuinely opposing card headings and a coherent dominant board axis.
 if(!dims.some(d=>Math.cos(d.angle-angle)>.8)||!dims.some(d=>Math.cos(d.angle-angle)<-.8))return false;
 if(dims.filter(d=>Math.abs(axial(d.angle-angle))<Math.PI/6).length<Math.ceil(n*.75))return false;
 let ux=Math.cos(angle),uy=Math.sin(angle);
 if((Math.abs(ux)>=Math.abs(uy)?ux:uy)<0){ux=-ux;uy=-uy}
 const vx=-uy,vy=ux,w=median(dims.map(d=>d.w)),h=median(dims.map(d=>d.h));
 if(w<20||h<20||dims.filter(d=>Math.abs(d.w/w-1)<.28&&Math.abs(d.h/h-1)<.28).length<Math.ceil(n*.75))return false;
 const pts=cards.map(c=>[c.center[0]*ux+c.center[1]*uy,c.center[0]*vx+c.center[1]*vy]);
 const xs=[],ys=[];
 for(let i=0;i<n;i++)for(let j=0;j<i;j++){
  const dx=Math.abs(pts[i][0]-pts[j][0]),dy=Math.abs(pts[i][1]-pts[j][1]);
  if(dx>w*.72&&dx<w*1.35&&dy<h*.25)xs.push(dx);
  if(dy>h*.75&&dy<h*1.35&&dx<w*.25)ys.push(dy);
 }
 const step=[xs.length?median(xs):w,ys.length?median(ys):h];
 // Fit a consensus phase, never force a displaced card into a cell.
 function fit(origin){
  const slots=new Map();
  for(let i=0;i<n;i++){
   const t=pts[i].map((p,j)=>(p-origin[j])/step[j]),grid=t.map(Math.round),error=distances(t,grid);
   if(error>.32)continue;
   const key=grid.join(','),item={i,grid,error};
   if(!slots.has(key))slots.set(key,[]);
   slots.get(key).push(item);
  }
  // Colliding candidates are ambiguous; neither is silently dropped.
  const matched=[...slots.values()].filter(a=>a.length===1).map(a=>a[0]);
  return {matched,error:matched.reduce((a,b)=>a+b.error,0)};
 }
 let best=null;
 for(const p of pts){
  let proposal=fit(p);if(!proposal.matched.length)continue;
  const refined=[0,1].map(j=>median(proposal.matched.map(m=>pts[m.i][j]-m.grid[j]*step[j])));
  proposal=fit(refined);
  if(!best||proposal.matched.length>best.matched.length||(proposal.matched.length===best.matched.length&&proposal.error<best.error))best=proposal;
 }
 if(!best||best.matched.length<Math.max(4,Math.ceil(n*.75)))return false;
 // Require one orthogonally connected set; isolated cards remain unplaced.
 const byCell=new Map(best.matched.map(m=>[m.grid.join(','),m])),seen=new Set();let component=[];
 for(const m of best.matched){
  if(seen.has(m.i))continue;
  let group=[],queue=[m];seen.add(m.i);
  while(queue.length){const a=queue.shift();group.push(a);for(const [dx,dy] of [[-1,0],[1,0],[0,-1],[0,1]]){const b=byCell.get([a.grid[0]+dx,a.grid[1]+dy].join(','));if(b&&!seen.has(b.i)){seen.add(b.i);queue.push(b)}}}
  if(group.length>component.length)component=group;
 }
 const oldUnique=new Set(cards.filter(c=>c.grid).map(c=>c.grid.join(','))).size;
 if(component.length<Math.max(4,Math.ceil(n*.75),oldUnique)||(!result.conflicts.length&&!q.collisions.length&&component.length<=oldUnique))return false;
 // Infer a tentative position only with a strong existing lattice, a free
 // orthogonally adjacent cell, and a meaningful distance gap to any alternative.
 // Do not chain tentative placements, or choose a less plausible vacant cell
 // when the most plausible cell is occupied.
 const origin=[0,1].map(j=>median(component.map(m=>pts[m.i][j]-m.grid[j]*step[j])));
 const occupied=new Set(component.map(m=>m.grid.join(','))),placed=new Set(component.map(m=>m.i)),proposals=[];
 for(let i=0;i<n;i++){
  if(placed.has(i)||cards[i].inliers<15)continue;
  const t=pts[i].map((p,j)=>(p-origin[j])/step[j]),x=Math.round(t[0]),y=Math.round(t[1]),options=[];
  for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const grid=[x+dx,y+dy];options.push({grid,error:distances(t,grid)})}
  options.sort((a,b)=>a.error-b.error);
  const best=options[0],key=best.grid.join(',');
  if(best.error>.55||options[1].error-best.error<.15||occupied.has(key))continue;
  if(![[1,0],[-1,0],[0,1],[0,-1]].some(([dx,dy])=>occupied.has([best.grid[0]+dx,best.grid[1]+dy].join(','))))continue;
  proposals.push({i,grid:best.grid,error:best.error});
 }
 // Keep both unplaced if they compete for the same suggested cell.
 const suggested=proposals.filter(p=>proposals.filter(q=>q.grid.join(',')===p.grid.join(',')).length===1);
 const all=[...component,...suggested],min=[Math.min(...all.map(m=>m.grid[0])),Math.min(...all.map(m=>m.grid[1]))];
 for(const c of cards){delete c.grid;delete c.placementUncertain}
 for(const m of all)cards[m.i].grid=m.grid.map((v,j)=>v-min[j]);
 for(const m of suggested){cards[m.i].placementUncertain=true;cards[m.i].placementResidual=m.error}
 result.conflicts=[];result.disconnected=n-all.length;result.layoutRecovered=true;
 return true;
}

scanMat=function(img,model,onProgress){
 let t=performance.now(),original=normalScan(img,model),evidence=skyRegion(img,original.cards);
 refineWeakNumbers(img,original,model);
 if(recoverMixedLayout(original)){
  original.quality=quality(original,img.cols,img.rows);
  if(original.quality.status==='ready')original.quality.status='review';
  original.quality.reasons.unshift('Mixed card directions: grid estimated from the common board alignment. Verify all positions.');
 }
 original.coverage=evidence?.coveredFraction??null;
 const missing=e=>e&&e.bluePixels>=1800&&e.coveredFraction<.90;
 const incomplete=original.cards.length<3||missing(evidence);
 const scattered=original.cards.length>=4&&(original.quality.overlaps.length>0||original.quality.collisions.length>0||original.disconnected>Math.max(1,original.cards.length*.2));
 if(incomplete&&scattered&&original.quality.status!=='retake'){
  original.quality.status='retake';original.quality.incomplete=true;
  original.quality.reasons.unshift('More cards may be visible than recognized. Retake or enter the actual card count and verify the grid.');
 }
 if(incomplete&&!scattered){
  // A tightly framed retry is much cheaper than a full perspective search.
  let zoom;try{if(onProgress)onProgress("Checking the board more closely…");zoom=recoverZoom(img,model,evidence,original)}catch(e){console.warn('Board zoom recovery failed:',e)}
  if(zoom){zoom.timing.endToEndMs=performance.now()-t;return zoom}
  if(onProgress)onProgress("Checking for missed cards and correcting perspective…");
  let result;try{result=recoverPerspective(img,model,evidence,original.cards.length>0)}catch(e){console.warn('Perspective recovery failed:',e);}
  if(result&&result.cards.length>=4&&result.cards.length>original.cards.length&&result.disconnected===0&&result.quality.status!=='retake'){
   let q=result.quality;
   if(result.coverage!==null&&result.coverage<.90){q.status='retake';q.incomplete=true;q.reasons.unshift('More cards may be visible than recognized. Retake from overhead or add missing cards and verify every position.');}
   else {q.status='review';q.reasons.unshift('Perspective recovered. Verify every card and number, or retake from directly overhead.');}
   result.timing.endToEndMs=performance.now()-t;return result;
  }
  original.quality.status='retake';original.quality.incomplete=true;
  original.quality.reasons.unshift(original.cards.length?'Scan may be incomplete: retake from directly overhead, or enter the actual number of cards and correct the grid.':'No clear board found. Hold the phone directly above the cards, fill the frame with the whole board, and retake.');
 }
 original.timing.endToEndMs=performance.now()-t;return original;
}

// Re-read one flagged card from its original-resolution image crop, not the
// reduced board image. A padded local artwork fit can restore clipped corners.
function recheckSourceNumber(img,card,model){
 const templates=Object.fromEntries(Object.entries(model.digits).map(([k,a])=>[k,a.map(x=>{let data=from64(x);return {data,mass:data.reduce((s,x)=>s+x,0)}})]));
 const poly=card.poly,center=poly.reduce((a,b)=>[a[0]+b[0]/4,a[1]+b[1]/4],[0,0]),area=polyArea(poly),candidates=[];
 if(!poly.flat().every(Number.isFinite)||!convex(poly)||area<600)return null;
 const strong=r=>r.value&&r.recoveryStrength>=1.60&&r.recoveryMargin>=.18&&r.votes.filter(v=>v===r.value).length>=3;
 const add=(r,method)=>{if(strong(r))candidates.push({...r,method})};
 const evaluate=(p,method)=>{let w=warpCard(img,p);try{const rank=recoveryRank(w,templates);add(rank,method);return rank}finally{w.delete()}};
 const initial=evaluate(poly,'native');
 // Do not keep searching once the original pixels strongly support the scan.
 if(strong(initial)&&initial.value===card.value)return {...initial,method:'native'};
 let ak=new cv.AKAZE(),bf=new cv.BFMatcher(cv.NORM_HAMMING,false),db=bank(model);ak.setThreshold(.0005);
 try{
  for(const scale of [1.12,1.24]){
   const padded=poly.map(([x,y])=>[center[0]+(x-center[0])*scale,center[1]+(y-center[1])*scale]);
   let w=warpCard(img,padded),match;
   try{
    add(recoveryRank(w,templates),'padding-'+scale);
    match=verifyRecoveredCell(w,model,ak,bf,db);
   }finally{w.delete()}
   if(!match||match.species!==card.species||match.inliers<15)continue;
   const a=matPts(rect),b=matPts(padded),m=cv.getPerspectiveTransform(a,b);
   const p=transform(match.localPoly,m);a.delete();b.delete();m.delete();
   const newArea=polyArea(p);
   if(!p.flat().every(Number.isFinite)||!convex(p)||newArea<area*.60||newArea>area*1.55||intersection(p,poly)/Math.min(newArea,area)<.75||intersection(p,[[0,0],[img.cols,0],[img.cols,img.rows],[0,img.rows]])/newArea<.97)continue;
   evaluate(p,'artwork-'+scale);
   // Two independent rectifications with strong consensus are enough.
   if(candidates.length>=2&&new Set(candidates.map(c=>c.value)).size===1)break;
  }
 }finally{ak.delete();bf.delete();db.delete()}
 if(!candidates.length)return null;
 const votes=new Map();for(const c of candidates)votes.set(c.value,(votes.get(c.value)||0)+1);
 const ranked=[...votes].sort((a,b)=>b[1]-a[1]);
 if(ranked.length>1&&ranked[0][1]<=ranked[1][1])return null;
 const choice=candidates.filter(c=>c.value===ranked[0][0]).sort((a,b)=>b.recoveryStrength+b.recoveryMargin-a.recoveryStrength-a.recoveryMargin)[0];
 // Override conflicting guesses only with corroboration or a very strong
 // four-corner read on a locally verified artwork homography.
 if(choice.value!==card.value&&ranked[0][1]<2&&!(choice.method.startsWith('artwork-')&&choice.votes.length===4&&choice.votes.every(v=>v===choice.value)&&choice.recoveryStrength>=1.72&&choice.recoveryMargin>=.22))return null;
 return choice;
}
