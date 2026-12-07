import createEngine from './engine.mjs';
const engine = createEngine();
const fields=['x','y','heading','leftSpeed','rightSpeed','leftCommand','rightCommand','tick','done','legacySuccess','qualifiedSuccess','state','action','s0','s1','s2','s3','s4','s5','s6','found','recovering'];
self.onmessage=async({data})=>{
  try{
    const e=await engine, c=data.config;
    if(e._demo_reset(c.seed,c.track,c.gap,c.offset,c.heading,c.bias,c.noise,c.mode)!==0)throw Error('Controls are outside the supported range.');
    const frames=[];
    do{const f={};fields.forEach((k,i)=>f[k]=e._demo_scalar(i));frames.push(f);}while(e._demo_step());
    self.postMessage({id:data.id,config:c,frames,engine:'C99 compiled to WebAssembly',policy:'d50fa77a9647713748ee08dd354bf89bb0da3bf7eb0acc78d6b82145c173b35f'});
  }catch(error){self.postMessage({id:data.id,error:String(error.message||error)});}
};
