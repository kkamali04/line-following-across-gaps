/* Produce the original dashboard JSONL schema; never change model dynamics. */
const tracks=['straight','left_curve','right_curve','s_curve'];
const yaw=[-.85,-.42,0,.42,.85];
const json=async path=>{const url=new URL(path,import.meta.url);if(url.protocol==='file:'&&typeof process!=='undefined')return JSON.parse(await (await import('node:fs/promises')).readFile(url,'utf8'));return(await fetch(url)).json();};
const encode=rows=>rows.map(r=>JSON.stringify(r)).join('\n')+'\n';
function validate(o){
  if(!o||![2,3,4].includes(o.simulation_version)||!tracks.includes(o.track_kind))throw Error('Unknown model or track.');
  for(const [key,lo,hi] of [['seed',0,4294967295],['gap_mm',1,5000],['offset_mm',-40,40],['heading_deg',-30,30],['motor_bias',-.3,.3],['noise',0,200]])
    if(typeof o[key]!=='number'||!Number.isFinite(o[key])||o[key]<lo||o[key]>hi)throw Error('Invalid '+key);
  if(!Number.isInteger(o.seed)||!Number.isInteger(o.noise))throw Error('Seed/noise must be integers.');
  if(o.simulation_version===4&&o.controller!=='frozen_d50')throw Error('Refined dynamics requires frozen d50.');
  if([3,4].includes(o.simulation_version)&&![12,60].includes(o.horizon_s))throw Error('Horizon must be 12 or 60 seconds.');
}
const args=o=>['--seed',String(o.seed),'--track',o.track_kind,'--gap-mm',String(o.gap_mm),'--offset-mm',String(o.offset_mm),'--heading-deg',String(o.heading_deg),'--motor-bias',String(o.motor_bias),'--noise',String(o.noise)];
async function cli(name,argv){
  const factory=(await import('./'+name+'-runner.mjs')).default, lines=[],errors=[];
  const module=await factory({noInitialRun:true,print:s=>lines.push(s),printErr:s=>errors.push(s)});
  const exit=module.callMain(argv);
  if(exit)throw Error('C runner rejected request: '+errors.join('\n'));
  return lines.filter(Boolean).map(JSON.parse);
}
async function candidate(o){
  const factory=(await import('./engine.mjs')).default;
  const m=await factory(),p=await json('recorded/frozen-policy.json');
  // The JSON policy is deployed with the page, not fetched from a private server.
  if(m._demo_reset(o.seed,tracks.indexOf(o.track_kind),o.gap_mm,o.offset_mm,o.heading_deg,o.motor_bias,o.noise,0))throw Error('Invalid frozen-policy request.');
  const rows=[],id='trend-'+o.seed,emit=(type,data)=>rows.push({schema_version:1,type,run_id:id,...data});
  emit('metadata',{simulation_version:2,source:'simulation',execution_arch:'WebAssembly',seed:o.seed,step_ms:20,controller:'rl_candidate',scorer_backend:'cpu_q_table',initial_offset_mm:o.offset_mm,initial_heading_deg:o.heading_deg,sensor_noise:o.noise,vehicle:{calibration:'assumed',wheel_track_mm:140,wheel_diameter_mm:66,sensor_forward_mm:55,sensor_pitch_mm:8,sensor_height_mm:5,max_speed_mm_s:300,motor_lag_s:.12,right_motor_bias:o.motor_bias},track:{kind:o.track_kind,gap_start_mm:240,gap_mm:o.gap_mm,tape_mm:18,line_y_mm:0,curve_radius_mm:900,s_amplitude_mm:70,s_wavelength_mm:900}});
  emit('policy',{...Object.fromEntries(['policy_id','algorithm','q_semantics','q_scale','observation_schema','states','training_episodes','reward_mode','variant','snapshot_average'].map(k=>[k,p[k]??null])),timeout_s:12,trained:true});
  let tick=0,previous=true;
  while(!m._demo_scalar(8)){
    const b=Array.from({length:22},(_,i)=>m._demo_scalar(i)),state=b[11],action=m._demo_policy_action(state),sensors=b.slice(13,20),visible=sensors.reduce((a,b)=>a+b,0)>300,was=b[21];
    if(previous&&!visible)emit('event',{tick,time_ms:tick*20,event:'line_lost'});
    if(!previous&&visible)emit('event',{tick,time_ms:tick*20,event:'line_found'});previous=visible;
    m._demo_step();
    if(was&&!m._demo_scalar(21)&&m._demo_scalar(20)>=8)emit('event',{tick,time_ms:tick*20,event:'reacquired'});
    const v=state;let x=v,entry=x%7;x=Math.trunc(x/7);const prev=x%5;x=Math.trunc(x/5);const age=x%6,position=Math.trunc(x/6);
    emit('rl_decision',{tick,time_ms:tick*20,state,action,omega_rad_s:yaw[action],q_milli:p.q[state],q_semantics:'learned_action_q_values',trend:{bin:position,age,previous_action:prev,entry_turn7:entry}});
    emit('tick',{tick,time_ms:tick*20,true_pose:{x_mm:b[0],y_mm:b[1],heading_rad:b[2]},estimated_pose:null,sensors,line_visible:visible,mode:m._demo_scalar(21)?'recovering':'tracking',reacquired_ticks:m._demo_scalar(20),motor_commands:{left:m._demo_scalar(5),right:m._demo_scalar(6)},wheel_speeds:{left:b[3],right:b[4]}});tick++;
  }
  const success=!!m._demo_scalar(10);
  emit('outcome',{success,legacy_success:!!m._demo_scalar(9),task_qualified_success:success,reason:success?'gap_crossed_and_sustained_reacquisition':'timeout_or_early_legacy_success',gap_mm:o.gap_mm,reacquired_ticks:m._demo_scalar(20),controller:'rl_candidate'});
  return rows;
}
export async function run(o){
  validate(o);let rows;
  if(o.simulation_version===4){
    rows=await cli('refined',[...args(o),'--horizon',String(o.horizon_s)]);
    const manifest=await json('dashboard-build.json'),meta=rows[0];
    meta.build_manifest_id=manifest.manifest_id;meta.binary_sha256=manifest.modules.refined.sha256;
    meta.execution_arch='WebAssembly';meta.binary_format='emscripten_single_file_module';
  }else if(o.simulation_version===3){
    const mode={v3_q:'q',v3_search:'search',v3_programmed:'programmed'}[o.controller];if(!mode)throw Error('Unknown V3 controller.');
    rows=await cli('search',[...args(o),'--horizon',String(o.horizon_s),'--controller',mode]);
  }else if(o.controller==='candidate')rows=await candidate(o);
  else{
    if(!['recovery','straight_only','learned','rl'].includes(o.controller))throw Error('Unknown legacy controller.');
    const flags={straight_only:['--straight-only'],learned:['--learned'],rl:['--rl'],recovery:[]}[o.controller];
    rows=await cli('legacy',['--profile','profiles/default.cfg',...args(o),'--duration-s','12',...flags]);
  }
  rows[0].execution_arch='WebAssembly';rows[0].hosting='github_pages_browser';return encode(rows);
}
if(typeof self!=='undefined'&&typeof self.postMessage==='function')self.onmessage=async e=>{try{self.postMessage({text:await run(e.data)});}catch(error){self.postMessage({error:String(error.message||error)});}};
