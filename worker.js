/* All recognition stays in this local browser worker. */
importScripts('opencv.js','engine.js');
let model;
(async()=>{
 try{
  while(typeof cv==='undefined'||typeof cv.Mat!=='function')await new Promise(r=>setTimeout(r,40));
  model=await (await fetch('model.json')).json();
  self.postMessage({type:'ready',species:model.species});
 }catch(e){self.postMessage({type:'error',error:String(e)})}
})();
self.onmessage=e=>{
 let {type,pixels,width,height,id}=e.data;
 if(type!=='scan')return;
 let mat;
 try{
  if(!model)throw Error('Recognition is still loading');
  mat=cv.matFromArray(height,width,cv.CV_8UC4,new Uint8Array(pixels));
  let result=scanMat(mat,model,message=>self.postMessage({type:"progress",id,message}));
  self.postMessage({type:'result',id,result});
 }catch(err){self.postMessage({type:'error',id,error:String(err)})}
 finally{if(mat)mat.delete()}
};
