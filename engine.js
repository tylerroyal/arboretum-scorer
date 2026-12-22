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
 const dis=res.disconnected, severe=(!n||collisions.length>0||overlaps.length>0||res.conflicts.length>0||dis>Math.max(1,n*.2));
 const reasons=[];
 if(!n)reasons.push('No recognizable cards. Fill the frame with one board and use good lighting.');
 if(overlaps.length)reasons.push('Some cards appear to overlap. Spread them out in their original grid.');
 if(collisions.length||res.conflicts.length)reasons.push('The detected grid has conflicting positions.');
 if(dis)reasons.push(dis+' card'+(dis===1?' is':'s are')+' outside the connected board.');
 if(clipped.length)reasons.push(clipped.length+' card'+(clipped.length===1?' extends':'s extend')+' beyond the photo edge. Retake with the whole board in frame, or verify carefully.');
 if(duplicates.length)reasons.push('Duplicate species and value detected.');
 if(uncertain.length)reasons.push(uncertain.length+' card'+(uncertain.length===1?' needs':'s need')+' extra identity review.');
 return {status:severe?'retake':reasons.length?'review':'ready',reasons,clipped,uncertain,overlaps,collisions,duplicates};
}
function scanMat(img,model){
 let begin=performance.now(),result=detect(img,model),grid=reconstruct(result.cards);
 for(let r of result.cards){Object.assign(r,classify(img,r,model));r.M.delete();delete r.M}
 let final={...result,...grid};final.quality=quality(final,img.cols,img.rows);final.timing.endToEndMs=performance.now()-begin;return final;
}
