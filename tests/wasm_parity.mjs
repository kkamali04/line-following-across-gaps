import fs from 'node:fs';
import assert from 'node:assert/strict';
import createEngine from '../web/engine.mjs';
const e=await createEngine(), cases=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
let values=0,frames=0,maxDifference=0;
for(const c of cases){
  assert.equal(e._demo_reset(...c.args),0);
  for(let frame=0;frame<c.frames.length;frame++){
    const expected=c.frames[frame];
    for(let k=0;k<22;k++){
      const a=e._demo_scalar(k),b=expected[k],delta=Math.abs(a-b);
      assert(Number.isFinite(a));
      assert(delta<=(k<5?1e-7*Math.max(1,Math.abs(b)):0),`case${c.args} frame${frame} field${k}: ${a} vs${b}`);
      maxDifference=Math.max(maxDifference,delta);values++;
    }
    frames++;
    assert.equal(e._demo_step(),frame<c.frames.length-1?1:0);
  }
}
const q=JSON.parse(fs.readFileSync('engine/rl/revision_rtl/selected-policy.json','utf8')).q;
for(let state=0;state<q.length;state++){
  const order=[2,0,1,3,4];let best=2;
  for(const a of order)if(q[state][a]>q[state][best])best=a;
  assert.equal(e._demo_policy_action(state),best);
}
assert.equal(e._demo_policy_action(3780),2);
const prior=Array.from({length:22},(_,i)=>e._demo_scalar(i));
for(const bad of [[454,4,180,0,0,0,0,0],[454,0,NaN,0,0,0,0,0],[454,0,0,0,0,0,0,0],[454,0,180,41,0,0,0,0],[454,0,180,0,31,0,0,0],[454,0,180,0,0,.4,0,0],[454,0,180,0,0,0,201,0],[454,0,180,0,0,0,0,3]]){
  assert.equal(e._demo_reset(...bad),-1);
  assert.deepEqual(Array.from({length:22},(_,i)=>e._demo_scalar(i)),prior);
}
const result={status:'PASS',cases:cases.length,frames,scalarComparisons:values,maxAbsoluteDifference:maxDifference,policyActionsChecked:3780,invalidResetCases:8,scope:'Native C vs compiled WebAssembly; digital portability checks, not training/evaluation/physical trials or timing benchmarks'};
fs.writeFileSync('build/native_wasm_validation.json',JSON.stringify(result,null,2)+'\n');console.log(result);
