/* Directed portability checks: same unchanged native C and browser C runners. */
import {run} from '../web/dashboard-worker.mjs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import fs from 'node:fs';
const root=fileURLToPath(new URL('..',import.meta.url));
const parse=text=>text.trim().split('\n').map(JSON.parse);
const tracks=['straight','left_curve','right_curve','s_curve'];
let cases=0,numericValues=0,records=0,maxAbsoluteDifference=0;
function compare(a,b,path=''){
  if(typeof a==='number'&&typeof b==='number'){
    numericValues++;const d=Math.abs(a-b);maxAbsoluteDifference=Math.max(d,maxAbsoluteDifference);
    if(Number.isInteger(a)&&Number.isInteger(b)){if(a!==b)throw Error(path+': integer differs');}
    else if(d>1e-5*Math.max(1,Math.abs(a),Math.abs(b)))throw Error(path+': float differs '+a+' '+b);
    return;
  }
  if(a&&b&&typeof a==='object'&&typeof b==='object'){
    if(JSON.stringify(Object.keys(a).sort())!==JSON.stringify(Object.keys(b).sort()))throw Error(path+': keys differ');
    for(const k of Object.keys(a))compare(a[k],b[k],path+'/'+k);return;
  }
  if(a!==b)throw Error(path+': value differs '+a+' '+b);
}
for(const track_kind of tracks)for(const controller of ['recovery','straight_only','learned','rl','v3_q','v3_search','v3_programmed','frozen_d50']){
  const version=controller==='frozen_d50'?4:controller.startsWith('v3_')?3:2;
  const o={simulation_version:version,controller,track_kind,gap_mm:180,offset_mm:4,heading_deg:0,motor_bias:.012,noise:10,seed:454,...(version>2?{horizon_s:12}:{})};
  const argv=['--seed','454','--track',track_kind,'--gap-mm','180','--offset-mm','4','--heading-deg','0','--motor-bias','.012','--noise','10'];
  const name=version===4?'refined':version===3?'search':'legacy';
  if(version>2)argv.push('--horizon','12');
  if(version===3)argv.push('--controller',{v3_q:'q',v3_search:'search',v3_programmed:'programmed'}[controller]);
  if(version===2){argv.unshift('--profile','profiles/default.cfg');argv.push('--duration-s','12');const flags={straight_only:'--straight-only',learned:'--learned',rl:'--rl'};if(flags[controller])argv.push(flags[controller]);}
  const expected=parse(execFileSync(root+'/build/'+name+'-runner',argv,{cwd:root+'/engine',maxBuffer:32*1024*1024,encoding:'utf8'}));
  const actual=parse(await run(o));
  // These fields identify the separately compiled browser artifact, not physics.
  for(const rows of [actual,expected])for(const key of ['execution_arch','hosting','build_manifest_id','binary_sha256','binary_format'])delete rows[0][key];
  compare(actual,expected,track_kind+'/'+controller);records+=actual.length;cases++;
}
// Existing native adapter independently confirms all candidate frames/action output.
for(const track_kind of tracks){
  const o={simulation_version:2,controller:'candidate',track_kind,gap_mm:180,offset_mm:4,heading_deg:0,motor_bias:.012,noise:10,seed:454};
  const rows=parse(await run(o)),ticks=rows.filter(r=>r.type==='tick');
  const native=parse(execFileSync(root+'/build/demo_cli',['454',String(tracks.indexOf(track_kind)),'180','4','0','.012','10','0'],{encoding:'utf8',maxBuffer:4*1024*1024}));
  if(native.length!==ticks.length+1)throw Error('candidate frame count');
  ticks.forEach((t,i)=>{const b=native[i],after=native[i+1];compare([t.true_pose.x_mm,t.true_pose.y_mm,t.true_pose.heading_rad,...t.sensors,t.motor_commands.left,t.motor_commands.right],[b[0],b[1],b[2],...b.slice(13,20),after[5],after[6]],track_kind+'/candidate/'+i);});
  cases++;records+=rows.length;
}
// Invalid control requests fail before any engine work or schema fallback.
let rejected=0;
for(const patch of [{gap_mm:0},{noise:.5},{seed:-1},{simulation_version:99},{track_kind:'unknown'},{controller:'other'},{heading_deg:Infinity},{simulation_version:4,controller:'candidate',horizon_s:12}]){
  try{await run({simulation_version:2,controller:'candidate',track_kind:'straight',gap_mm:180,offset_mm:4,heading_deg:0,motor_bias:.012,noise:10,seed:454,...patch});throw Error('invalid request accepted');}catch(e){if(e.message==='invalid request accepted')throw e;rejected++;}
}
const result={status:'PASS',directedCases:cases,records,numericValues,maxAbsoluteDifference,invalidRequestsRejected:rejected,scope:'Digital portability checks only; no training, hardware timing or physical trials'};
fs.writeFileSync(root+'/build/dashboard_validation.json',JSON.stringify(result,null,2));console.log(result);
