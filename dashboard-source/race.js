'use strict';
const $ = id => document.getElementById(id);
const names = ['straight', 'left', 'right'];
const colors = ['#36ddd4', '#74cdd4', '#9b94ff'];
let run = null, index = 0, playing = null, raw = '';
let analysisReplayRevision = 0;
window.ReplayAnalysisInput = () => run ? Object.freeze({text:raw,revision:analysisReplayRevision,identity:Object.freeze(Object.fromEntries(['run_id','simulation_version','plant_model_id','replay_schema','source_manifest_sha256','build_manifest_id','binary_sha256','taskmetric_version'].map(key=>[key,run.meta[key]]).concat([['policy_id',run.policy?.policy_id]])))}) : null;
let model = null, experimentSummary = null;
let rlReport = null, trainingPoll = null;
const carImage = new Image(); carImage.src='/assets/realistic-car.png'; carImage.onload=()=>draw();
const put = (id, value) => { $(id).textContent = value; };
function pause() { clearInterval(playing); playing = null; put('play', '▶ Replay'); }
function message(value) { put('message', value); }
function finitePose(p) { return p && ['x_mm', 'y_mm', 'heading_rad'].every(k => Number.isFinite(p[k])); }
// Saved candidate evidence has its own schema; the exact-d50 v4 decoder stays intact.
function validateRecovery500(records) {
  const need=(ok,text)=>{if(!ok)throw Error(`Recovery500 saved replay: ${text}`);};
  const ints=(v,lo,hi)=>Number.isInteger(v)&&v>=lo&&v<=hi,sha=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
  const by=type=>records.filter(r=>r.type===type),m=by('metadata')[0],p=by('policy')[0],out=by('outcome')[0],ticks=by('tick');
  need(['metadata','policy','outcome'].every(k=>by(k).length===1)&&records.every(r=>['metadata','policy','tick','outcome'].includes(r.type)),'record types/counts');
  need(records[0]===m&&records[1]===p&&records.at(-1)===out,'record order');
  need(typeof m.run_id==='string'&&m.run_id.length>0&&m.run_id.length<=100,'run identity');
  need(m.replay_schema==='recovery500_saved_v1'&&m.controller==='recovery500_saved_candidate'&&m.source==='saved_simulation'&&m.plant_model_id===RefinedReplay.MODEL&&m.taskmetric_version==='post_gap_aligned_v3','model/schema');
  need(['selection','final500','short'].includes(m.evidence_scope)&&[12,60].includes(m.horizon_s)&&m.step_ms===20,'scope/timing');
  need(['source_manifest_sha256','release_sha256','binary_sha256','results_sha256','input_trace_sha256','checkpoint_metadata_sha256'].every(k=>sha(m[k])),'provenance identities');
  need(p.states===28080&&p.actions===10&&p.frozen===true&&sha(p.policy_id)&&sha(p.actions_sha256),'checkpoint identity');
  need(ints(p.candidate,0,5)&&ints(p.checkpoint_episodes,1,20000),'checkpoint schedule');
  need(['straight','left_curve','right_curve','s_curve'].includes(m.track.kind)&&m.track.gap_start_mm===240&&Number.isFinite(m.track.gap_mm)&&m.track.gap_mm>=1&&m.track.gap_mm<=5000,'track');
  need(m.evidence_scope==='short'?(m.horizon_s===12&&[40,100,180,300].includes(m.track.gap_mm)):(m.horizon_s===60&&m.track.gap_mm===500),'scope gap/horizon');
  need(m.vehicle.calibration==='assumed'&&m.vehicle.wheel_track_mm===140&&m.vehicle.sensor_forward_mm===55&&m.vehicle.sensor_pitch_mm===8&&m.vehicle.wheel_diameter_mm===66,'geometry');
  need(ticks.length>=2&&ticks.length<=3001&&records.length===ticks.length+3,'tick count');
  let sawLoss=false,streak=0;
  ticks.forEach((t,i)=>{
    const terminal=i===ticks.length-1,v=t.r500,total=t.sensors.reduce((a,b)=>a+b,0),weighted=t.sensors.reduce((a,b,j)=>a+(3-j)*8*b,0);
    need(t.sensors.every(v=>ints(v,0,1000))&&Math.abs(t.true_pose.x_mm)<=30000&&Math.abs(t.true_pose.y_mm)<=30000&&Math.abs(t.true_pose.heading_rad)<=1000,'bounded recorded pose/sensors');
    need(t.tick===i&&t.time_ms===i*20&&t.estimated_pose===null&&t.command_applied===!terminal,'clock/command semantics');
    need(t.line_visible===(total>300)&&t.metric&&ints(t.metric.ideal_sum,0,7000)&&v,'sensor/metric evidence');
    sawLoss ||= total<=300;
    streak=sawLoss&&total>300&&Math.abs(weighted)<=12*total&&t.metric.ideal_sum>300&&t.true_pose.x_mm>=240+m.track.gap_mm?streak+1:0;
    need(t.metric.saw_loss===sawLoss&&t.metric.aligned_postgap_samples===streak&&(terminal||streak<108),'strict qualification');
    if(terminal){need(['owner','state','action','q','age','phase','trend','active'].every(k=>v[k]===null)&&t.motor_commands.left===null&&t.motor_commands.right===null&&t.wheel_speeds===null,'terminal unavailable fields');return;}
    need(ints(v.owner,0,1)&&ints(v.state,0,65535)&&((v.state===65535)===(v.owner===1))&&(v.state===65535||v.state<28080)&&ints(v.action,0,9),'owner/state/action');
    need(ints(v.age,0,3000)&&ints(v.phase,0,6283184)&&ints(v.trend,0,5)&&ints(v.active,0,1),'history fields');
    need(t.wheel_speeds&&['left','right'].every(k=>Number.isFinite(t.wheel_speeds[k])),'wheel speeds');
    if(v.owner===0){
      need(Array.isArray(v.q)&&v.q.length===10&&v.q.every(Number.isFinite),'ten Q values');
      let best=7;for(const a of [2,6,8,1,3,5,9,0,4])if(v.q[a]>v.q[best])best=a;
      need(best===v.action,'frozen greedy action');
    }else need(v.q===null&&v.action>=5,'d50 cruise ownership');
    const speed=v.action<5?65:155,yaw=[-.85,-.42,0,.42,.85][v.action%5];
    need(t.motor_commands.left===Math.round((speed-yaw*70)/.3)&&t.motor_commands.right===Math.round((speed+yaw*70)/.3),'action/PWM');
  });
  need(typeof out.success==='boolean'&&out.success===(streak>=108)&&out.reason===(out.success?'success':'horizon')&&Math.abs(out.terminal_time_s-ticks.at(-1).time_ms/1000)<=1e-9&&out.terminal_time_s<=m.horizon_s&&(out.success||out.terminal_time_s===m.horizon_s),'complete outcome');
}
function parseTrace(text) {
  if (new TextEncoder().encode(text).byteLength > 25 * 1024 * 1024) throw Error('Replay exceeds 25 MB.');
  const records = text.trim().split(/\r?\n/).filter(Boolean).map((line, i) => {
    let r; try { r = JSON.parse(line); } catch { throw Error(`Invalid JSON on line ${i + 1}.`); }
    if (r.schema_version !== 1) throw Error(`Unsupported trace schema on line ${i + 1}.`);
    return r;
  });
  const meta = records.find(r => r.type === 'metadata');
  const ticks = records.filter(r => r.type === 'tick');
  if (!meta || !ticks.length || !meta.track || !meta.vehicle) throw Error('Expected one complete trace with metadata, vehicle, track and ticks.');
  if (meta.simulation_version !== undefined && ![1,2,3,4,5].includes(meta.simulation_version)) throw Error('Unsupported simulation version.');
  if (![4,5].includes(meta.simulation_version) && (meta.plant_model_id === RefinedReplay.MODEL || meta.replay_schema === 'linefollowing_refined_replay_v1' || meta.controller === 'frozen_d50')) throw Error('Refined identity requires a supported refined replay version.');
  if (records.some(r => r.run_id !== meta.run_id)) throw Error('Import one run at a time.');
  ticks.forEach((t, i) => {
    if (!Number.isFinite(t.time_ms) || t.time_ms < 0 || (i && t.time_ms <= ticks[i - 1].time_ms) ||
        !Number.isInteger(t.tick) || !Array.isArray(t.sensors) || t.sensors.length !== 7 ||
        !t.sensors.every(s => Number.isFinite(s) && s >= 0 && s <= 1000) ||
        (t.estimated_pose !== null && !finitePose(t.estimated_pose)) || (t.true_pose !== null && !finitePose(t.true_pose)) ||
        (!finitePose(t.estimated_pose) && !finitePose(t.true_pose)) ||
        !t.motor_commands || !['left', 'right'].every(k => Number.isFinite(t.motor_commands[k]) || (meta.simulation_version===5&&t.command_applied===false&&t.motor_commands[k]===null))) {
      throw Error(`Invalid tick at record ${i}. Current replay was preserved.`);
    }
  });
  const decisions = new Map();
  records.filter(r => r.type === 'decision').forEach(d => {
    if (!Array.isArray(d.candidates) || d.candidates.length !== 3 ||
        !d.candidates.every(c => names.includes(c.name) && typeof c.score === 'string' && /^\d+$/.test(c.score) &&
          Array.isArray(c.points) && c.points.every(p => Number.isFinite(p.x_mm) && Number.isFinite(p.y_mm)))) {
      throw Error('Invalid scoring decision.');
    }
    decisions.set(d.tick, d);
  });
  const rlDecisions=new Map(records.filter(r=>r.type==='rl_decision').map(r=>[r.tick,r]));
  const searchDecisions=new Map(records.filter(r=>r.type==='search_decision').map(r=>[r.tick,r]));
  const v3Diagnostics=new Map(records.filter(r=>r.type==='v3_diagnostics').map(r=>[r.tick,r]));
  if(meta.simulation_version===4)RefinedReplay.validate(records);
  if(meta.simulation_version===5)validateRecovery500(records);
  if(meta.simulation_version===3){
    if(!['q','search','programmed'].includes(meta.controller)||![12,60].includes(meta.horizon_s)||meta.taskmetric_version!=='post_gap_aligned_v3')throw Error('Unsupported experimental V3 replay.');
    const policy=records.find(r=>r.type==='policy');if(policy?.states!==3780||policy.policy_id!=='d50fa77a9647713748ee08dd354bf89bb0da3bf7eb0acc78d6b82145c173b35f')throw Error('V3 replay requires the reviewed frozen d50 policy.');
    const tickIds=new Set(ticks.map(t=>t.tick));
    for(const type of ['rl_decision','search_decision']){
      const rows=records.filter(r=>r.type===type);
      if(new Set(rows.map(r=>r.tick)).size!==rows.length||rows.some(r=>!tickIds.has(r.tick)))throw Error('Invalid V3 decision identities.');
    }
    ticks.forEach(t=>{
      const rd=rlDecisions.get(t.tick),sd=searchDecisions.get(t.tick),v=t.v3;
      if(!v||typeof v.search_enabled!=='boolean'||typeof v.search_owns_command!=='boolean'||
         !Number.isInteger(v.search_phase)||v.search_phase<0||v.search_phase>3||
         !Number.isInteger(v.stop_reason)||v.stop_reason<0||v.stop_reason>5||
         !Number.isInteger(v.estimated_circle_count)||v.estimated_circle_count<0||
         !Number.isFinite(v.estimated_net_turn_rad)||!Number.isFinite(v.modeled_travel_mm)||
         v.search_enabled!==(meta.controller==='search')||
         (meta.controller==='programmed'&&(rd||sd))||
         (meta.controller==='q'&&(!rd||sd))||
         (meta.controller==='search'&&((v.search_owns_command?(!sd||rd):(!rd||sd)))))throw Error('Invalid V3 command ownership.');
      const owner=sd||rd;
      if(owner&&(!owner.motor_commands||!['left','right'].every(k=>owner.motor_commands[k]===t.motor_commands[k])))throw Error('V3 applied commands disagree with decision evidence.');
      if(rd&&(rd.owner!=='frozen_q'||!Number.isInteger(rd.state)||rd.state<0||rd.state>=3780||rd.state!==v.q_state||!Number.isInteger(rd.action)||rd.action<0||rd.action>4||rd.action!==v.q_proposed_action||!Array.isArray(rd.q_milli)||rd.q_milli.length!==5||!rd.q_milli.every(q=>Number.isInteger(q)&&q>=-2147483648&&q<=2147483647)))throw Error('Invalid V3 Q decision.');
      if(sd&&(sd.owner!=='programmed_search'||sd.owns_command!==true||sd.search_phase!==v.search_phase))throw Error('Invalid programmed search decision.');
      const diagnostic=v3Diagnostics.get(t.tick);if(!diagnostic||!['truth_circle_count_total','truth_direction_changes_total'].every(k=>Number.isInteger(diagnostic[k])&&diagnostic[k]>=0))throw Error('Invalid V3 evaluator diagnostics.');
    });
  }
  return { meta, ticks, decisions, records, rlDecisions, searchDecisions,v3Diagnostics,policy:records.find(r=>r.type==='policy'),events: records.filter(r => r.type === 'event'),
    outcome: records.find(r => r.type === 'outcome'), performance: records.filter(r => r.type === 'performance') };
}
function load(text) {
  const next = parseTrace(text); // Validate first, keep the current replay on failure.
  pause(); run = next; raw = text; index = 0;
  analysisReplayRevision++;
  window.dispatchEvent(new Event('dashboard:replay-changed'));
  let dl=0,dr=0;run.distance=run.meta.simulation_version===5?run.ticks.map(()=>({left:0,right:0})):run.meta.simulation_version===4?run.ticks.map(t=>({...t.wheel_travel_mm})):run.ticks.map((t,i)=>{const dt=i?(t.time_ms-run.ticks[i-1].time_ms)/1000:0;dl+=(t.wheel_speeds?.left||0)*dt;dr+=(t.wheel_speeds?.right||0)*dt;return {left:dl,right:dr};});
  const footprint=run.meta.vehicle.wheel_track_mm/2+run.meta.vehicle.wheel_diameter_mm/2+25;
  const poses=run.ticks.map(t=>t.true_pose||t.estimated_pose);
  let xmin=Math.min(...poses.map(p=>p.x_mm))-100,xmax=Math.max(...poses.map(p=>p.x_mm))+run.meta.vehicle.sensor_forward_mm+100;
  if(run.meta.track.gap_mm<1000)xmax=Math.max(xmax,run.meta.track.gap_start_mm+run.meta.track.gap_mm+100);
  const ys=poses.map(p=>p.y_mm);for(let x=xmin;x<=xmax;x+=20)if(x<run.meta.track.gap_start_mm||x>run.meta.track.gap_start_mm+run.meta.track.gap_mm)ys.push(tapeY(run.meta,x));
  run.bounds={xmin,xmax,ymin:Math.min(...ys)-footprint,ymax:Math.max(...ys)+footprint};
  $('timeline').max = run.ticks.length - 1; $('timeline').value = 0;
  const m = run.meta;
  if(m.simulation_version!==5){ // Saved candidate import preserves the existing Run setup.
  $('seed').value=m.seed; $('gap').value=m.track.gap_mm; $('controller').value=m.simulation_version===3?`v3_${m.controller}`:m.controller==='rl_candidate'?(run.policy?.states===3780?'candidate':'rl'):m.controller;
  $('v3-horizon').value=m.horizon_s||12;updateV3Controls();
  $('dynamics-model').value=m.simulation_version===4?'refined':'legacy';$('refined-horizon').value=m.horizon_s||12;updateModelControls();
  $('track-kind').value=m.track.kind || 'straight';$('offset').value=m.initial_offset_mm ?? 4;$('heading').value=m.initial_heading_deg ?? 0;$('bias').value=m.vehicle.right_motor_bias ?? .012;$('noise').value=m.sensor_noise ?? 10;
  }
  put('source', `${m.source} / ${m.execution_arch || 'architecture unreported'}`);
  put('identity', `${(m.track.kind||'straight').replaceAll('_',' ')} · ${m.track.gap_mm} mm gap · ${m.controller} · seed ${m.seed}`);
  if(m.simulation_version===4)put('identity',`Refined dynamics v1 · uncalibrated · ${(m.track.kind||'straight').replaceAll('_',' ')} · ${m.track.gap_mm} mm gap · frozen d50 · seed ${m.seed}`);
  put('outcome',''); // Show the current state during replay, not the future outcome.
  put('duration', (run.ticks.at(-1).time_ms / 1000).toFixed(2) + ' s');
  put('events', run.events.slice(0,3).map(e => `${e.event.replaceAll('_', ' ')} ${(e.time_ms / 1000).toFixed(2)} s`).join(' · ') + (run.events.length>3?` · +${run.events.length-3} events`:''));
  $('event-marks').replaceChildren();
  run.events.forEach(e => { const dot = document.createElement('i'); dot.style.left = `${100 * e.time_ms / run.ticks.at(-1).time_ms}%`; dot.title = e.event; if(e.event === 'line_lost') dot.style.background = '#ff9292'; $('event-marks').append(dot); });
  put('model', `Calibration: ${m.vehicle.calibration || 'unreported'}. Wheel spacing ${m.vehicle.wheel_track_mm} mm; sensor pitch ${m.vehicle.sensor_pitch_mm} mm; sensor bar ${m.vehicle.sensor_forward_mm} mm ahead of axle. The renderer uses these same positions. Reacquired means the front sensors see tape for eight aligned ticks; the axle can still be before the tape edge. V2 additionally requires two seconds of continued tracking for a successful run. The detector sees sensors/history, never this map. ${run.policy?'Current steering uses the frozen Q-learning policy identified in Decision evidence; training used simulated examples.':'Learned detector mode uses a model trained only on synthetic examples; steering remains model-based.'}`);
  if(m.simulation_version===3)put('model',`Experimental V3 · ${m.horizon_s} second horizon · assumed vehicle calibration. Success uses post_gap_aligned_v3: post-gap, ideal-qualified aligned tape for eight confirmation samples and two seconds of tracking. This differs from V2. Sensor/action history supplies control; truth gap position and ideal tape belong only to evaluation and display. Search overrides are programmed, with command-based estimates that can drift. Compare all three V3 controllers with the same horizon, seed and settings; no superiority or physical performance is established.`);
  if(m.simulation_version===4)put('model',`Refined dynamics v1 (uncalibrated): exact first-order wheel travel, eight 2.5 ms SI plant substeps per 20 ms sensor/control tick. Geometry and right-motor bias remain assumptions; no slip/contact/battery model or real-car calibration. Frozen d50 is unchanged and no learning occurs. Post-gap metric post_gap_aligned_v3 uses 108 qualified samples; outcomes belong to this model only. Existing benchmark/validation results are legacy model evidence and do not measure this new model. Build ${m.build_manifest_id}; source ${m.source_manifest_sha256}.`);
  if(m.simulation_version===5){put('identity',`Saved experimental recovery500 · ${m.evidence_scope} · ${m.track.kind.replaceAll('_',' ')} · ${m.track.gap_mm} mm · seed ${m.seed}`);put('model',`Frozen saved candidate ${run.policy.policy_id}. Uncalibrated refined simulation; ${m.evidence_scope} example, not a performance verdict. Saved replay only. Run starts the controller chosen in Run setup; editing controls does not change this recording or train it. Estimated pose, per-sensor ideal values and integrated wheel travel were not recorded; wheel texture is static. Source ${m.source_manifest_sha256}.`);}
  scenarioDescription();message(''); draw();
}
function tapeY(m,x){const u=Math.max(0,x-80);switch(m.track.kind){case 'left_curve':return u*u/(2*(m.track.curve_radius_mm||900));case 'right_curve':return -u*u/(2*(m.track.curve_radius_mm||900));case 's_curve':return (m.track.s_amplitude_mm||70)*Math.sin(x*2*Math.PI/(m.track.s_wavelength_mm||900));default:return m.track.line_y_mm||0;}}
function scenarioDescription(){if(!run)return;const m=run.meta;const descriptions={straight:'Straight tape before and after the gap. A repeatable baseline.',left_curve:'Tape bends left before and beyond the gap. The controller must infer its continuation from past sensors.',right_curve:'Tape bends right before and beyond the gap.',s_curve:'Tape changes turning direction. A fixed turn cannot follow the whole route.'};let text=m.track.gap_mm>=1000?`Long-gap stress test: tape resumes at x=${m.track.gap_start_mm+m.track.gap_mm} mm. A larger input does not establish that the car can reach it.`:descriptions[m.track.kind||'straight'];if(m.simulation_version===4)text+=' Refined dynamics v1 is uncalibrated replay only; no recovery benchmark or gap envelope is established for this model.';else if(m.track.gap_mm<40||m.track.gap_mm>600)text+=' Outside the tested 40–600 mm benchmark range.';text+=` Seed ${m.seed} changes sensor noise; it does not change this track shape. Camera: ${$('camera-mode').value==='fixed'?'fixed world':'following car'}.`;put('scenario-description',text);document.querySelectorAll('[data-preset]').forEach(b=>b.classList.toggle('active',m.track.gap_mm>=1000?b.dataset.preset==='failure':m.sensor_noise>50?b.dataset.preset==='noisy':b.dataset.preset===(m.track.kind||'straight')));}
let legacyController='candidate';
function updateModelControls(){const refined=$('dynamics-model').value==='refined';const special=[...$('controller').options].find(o=>o.value==='frozen_d50');special.hidden=!refined;if(refined){if($('controller').value!=='frozen_d50')legacyController=$('controller').value;$('controller').value='frozen_d50';}else if($('controller').value==='frozen_d50')$('controller').value=legacyController;$('controller').disabled=refined;$('refined-horizon-control').hidden=!refined;updateV3Controls();}
function updateV3Controls(){$('v3-horizon-control').hidden=!$('controller').value.startsWith('v3_');}
async function fixture(name) {
  pause(); message('Loading C replay…');
  try { const response = await fetch(`/api/fixture/${name}`); if(!response.ok) throw Error('Cannot load replay.'); load(await response.text()); }
  catch(e) { message(e.message); }
}
function stroke(ctx, points, color, width=2, dash=[]) {
  if (!points.length) return;
  ctx.beginPath(); ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash);
  points.forEach(([x,y],i) => i ? ctx.lineTo(x,y) : ctx.moveTo(x,y)); ctx.stroke(); ctx.setLineDash([]);
}
function track(t, d) {
  const ctx = $('track').getContext('2d'), w = ctx.canvas.width, h = ctx.canvas.height;
  ctx.clearRect(0,0,w,h);
  const m = run.meta, visible = run.ticks.slice(0,index+1), now = t.true_pose || t.estimated_pose;
  const b=run.bounds,scale=Math.min((w-40)/(b.xmax-b.xmin),(h-45)/(b.ymax-b.ymin));
  const following=$('camera-mode').value==='follow',cx=following?now.x_mm+50:(b.xmin+b.xmax)/2,cy=following?now.y_mm:(b.ymin+b.ymax)/2;
  const sx=x=>w/2+(x-cx)*scale,sy=y=>h/2-(y-cy)*scale,left=cx-w/(2*scale),span=w/scale;
  const lineY=x=>tapeY(m,x);
  const gs=m.track.gap_start_mm,ge=gs+m.track.gap_mm,tape=Math.max(2,m.track.tape_mm*scale);
  const tapePart=(a,b)=>{const pts=[];for(let x=a;x<b;x+=2)pts.push([sx(x),sy(lineY(x))]);pts.push([sx(b),sy(lineY(b))]);ctx.lineCap='butt';stroke(ctx,pts,'#090c0d',tape);};
  if(left<gs)tapePart(left,Math.min(left+span,gs));if(ge<left+span)tapePart(Math.max(left,ge),left+span);
  ctx.font='13px Segoe UI';ctx.fillStyle='#eff3efcc';
  for(const x of [gs,ge])if(sx(x)>0&&sx(x)<w){stroke(ctx,[[sx(x),12],[sx(x),h-15]],'#e7eae777',1.5,[7,8]);ctx.fillText(`${x} mm`,sx(x)+8,h-8);}
  ctx.fillText(`${(m.track.kind||'straight').replaceAll('_',' ').toUpperCase()} / ${m.track.gap_mm} mm gap`,Math.max(18,Math.min(w-260,sx(gs)+16)),23);
  stroke(ctx,visible.filter(p=>p.true_pose).map(p=>[sx(p.true_pose.x_mm),sy(p.true_pose.y_mm)]),'#b4fb39',4);
  stroke(ctx,visible.filter(p=>finitePose(p.estimated_pose)).map(p=>[sx(p.estimated_pose.x_mm),sy(p.estimated_pose.y_mm)]),'#eef4ee',2,[3,6]);
  if (d) d.candidates.forEach((c,k)=>stroke(ctx,c.points.map(p=>[sx(p.x_mm),sy(p.y_mm)]),colors[k],2,[8,6]));
  // Asset anchors map axle and sensor bar to the same world geometry as the C plant.
  ctx.save(); ctx.translate(sx(now.x_mm),sy(now.y_mm)); ctx.rotate(-now.heading_rad);
  const assetScale=m.vehicle.sensor_forward_mm/547*scale;
  if(carImage.complete&&carImage.naturalWidth){
    ctx.shadowColor='#0009';ctx.shadowBlur=10;
    // Chassis and each tire retain their natural aspect ratios; no X/Y stretching.
    ctx.drawImage(carImage,0,285,1374,585,-576*assetScale,(285-580)*assetScale,1374*assetScale,585*assetScale);
    ctx.shadowBlur=0;
    [-1,1].forEach((side,k)=>{const length=m.vehicle.wheel_diameter_mm*scale,width=length/2,y=side*m.vehicle.wheel_track_mm/2*scale;
      // Visible mounting arms connect the cosmetic chassis to the configured axle width.
      ctx.strokeStyle='#151b1d';ctx.lineWidth=12*scale;ctx.beginPath();ctx.moveTo(0,side*23*scale);ctx.lineTo(0,y);ctx.stroke();
      ctx.strokeStyle='#b5bfc2';ctx.lineWidth=7*scale;ctx.stroke();
      ctx.strokeStyle='#69767d';ctx.lineWidth=2*scale;ctx.stroke();
      ctx.fillStyle='#b28d38';ctx.fillRect(-12*scale,y-8*scale,24*scale,16*scale);
      ctx.drawImage(carImage,340,k===0?40:870,480,240,-length/2,y-width/2,length,width);
      ctx.save();ctx.beginPath();ctx.rect(-length/2+2,y-width/2+2,length-4,width-4);ctx.clip();
      const phase=(run.distance[index][k===0?'left':'right']*scale)%(length/5);ctx.strokeStyle='#d2d9dc38';ctx.lineWidth=1.8;
      for(let x=-length;x<length;x+=length/5){ctx.beginPath();ctx.moveTo(x+phase,y-width/2+2);ctx.lineTo(x+phase+width*.35,y-1);ctx.lineTo(x+phase,y+width/2-2);ctx.stroke();}ctx.restore();
    });
  }
  else{ctx.fillStyle='#162021';ctx.fillRect(-40*scale,-32*scale,75*scale,64*scale);}
  const forward=m.vehicle.sensor_forward_mm*scale,pitch=m.vehicle.sensor_pitch_mm*scale;
  ctx.strokeStyle='#394244';ctx.lineWidth=6*scale;ctx.beginPath();ctx.moveTo(forward,-3.4*pitch);ctx.lineTo(forward,3.4*pitch);ctx.stroke();
  t.sensors.forEach((v,k)=>{ctx.fillStyle=v>200?'#b5fa35':'#58605b';ctx.shadowColor=v>200?'#b5fa35':'transparent';ctx.shadowBlur=v>200?8:0;ctx.beginPath();ctx.arc(forward,(k-3)*pitch,2.3*scale,0,Math.PI*2);ctx.fill();});
  ctx.shadowBlur=0;
  ctx.restore();
  const bar = $('sensors'); bar.replaceChildren();
  t.sensors.forEach((v,k)=>{ const cell=document.createElement('span');cell.className='sensor';const lamp=document.createElement('i');lamp.style.background=v>200?'#b4fb39':'#455254';lamp.style.opacity=.4+.6*v/1000;if(v>200)lamp.style.boxShadow=`0 0 ${8+v/100}px #b4fb3950`;const label=document.createElement('span');label.textContent=`S${k+1}`;const value=document.createElement('b');value.textContent=v;cell.append(lamp,label,value);bar.append(cell); });
  const frontX=now.x_mm+m.vehicle.sensor_forward_mm*Math.cos(now.heading_rad);
  put('pose', `Axle x ${now.x_mm.toFixed(0)} · front sensor x ${frontX.toFixed(0)} mm · ${t.line_visible?'tape detected':'no tape'}${t.reacquired_ticks!==undefined?' · confirm '+Math.min(8,run.meta.simulation_version===4?t.metric.aligned_postgap_samples:t.reacquired_ticks)+'/8':''}`);
}
function signals(t) {
  const ctx=$('signals-canvas').getContext('2d'),w=ctx.canvas.width,h=ctx.canvas.height;
  ctx.fillStyle='#10181b';ctx.fillRect(0,0,w,h);ctx.font='12px Segoe UI';
  const max=run.ticks.at(-1).time_ms || 1, x=ms=>66+ms/max*(w-85);
  for(let row=0;row<9;row++) {const y=29+row*32;ctx.fillStyle='#b9c7c6';ctx.fillText(row<7?`S${row+1}`:row===7?'Left':'Right',10,y);stroke(ctx,[[66,y],[w-18,y]],'#344246',1);stroke(ctx,run.ticks.filter(p=>row<7||run.meta.simulation_version!==5||p.command_applied).map(p=>[x(p.time_ms),y-(row<7?p.sensors[row]/1000:p.motor_commands[row===7?'left':'right']/1000)*20]),row<7?'#36ddd4':'#b4fb39',1.8);}
  stroke(ctx,[[x(t.time_ms),6],[x(t.time_ms),h-10]],'#eef4ee',1.5,[4,4]);
}
function resultText(r) { return r ? `ID ${r.input_id} · ${names[r.winner] || 'invalid winner'} · [${(r.scores || []).join(', ')}]` : 'Pending / no result in this replay'; }
function parity(d) {
  if(!d?.fpga_result) return 'Pending / no FPGA result';
  const a=d.arm_result,b=d.fpga_result;
  const valid=r=>r && Number.isInteger(r.input_id) && Number.isInteger(r.winner) && r.winner>=0 && r.winner<3 && Array.isArray(r.scores) && r.scores.length===3 && r.scores.every(v=>typeof v==='string' && /^\d+$/.test(v));
  if(!valid(a)||!valid(b))return 'MISMATCH / invalid result';
  return a.input_id===d.input_id && b.input_id===d.input_id && a.winner===b.winner && a.scores.every((v,k)=>BigInt(v)===BigInt(b.scores[k]))?'PASS / same ID, scores, winner':'MISMATCH / stop and inspect';
}
function draw() {
  if(!run)return;
  const t=run.ticks[index],d=run.decisions.get(t.tick);
  const confirmed=run.meta.simulation_version===4?RefinedReplay.recoveryConfirmed(t):run.events.some(e=>e.event==='reacquired'&&e.time_ms<=t.time_ms);
  const state=index===run.ticks.length-1 && run.outcome?.success===false?'timeout':t.mode==='recovering'?'recovering':t.mode==='lost'?'lost':(run.meta.simulation_version!==4&&t.mode==='reacquired')||(confirmed&&t.line_visible)?'reacquired':'tracking';
  put('state', {timeout:'Timed out',recovering:'Recovering',lost:'Line lost',reacquired:'Reacquired',tracking:'Following'}[state]);
  $('state').style.color=state==='timeout'?'#ff9292':'#b4fb39';
  put('outcome',index===run.ticks.length-1&&run.outcome?(run.outcome.success?'✓ Run completed':'× Run failed'):'');
  document.querySelectorAll('#states li').forEach(el=>el.classList.toggle('active',el.dataset.state===state));
  put('clock',`t = ${(t.time_ms/1000).toFixed(2)} s / tick ${t.tick}`);put('wheels',`L ${t.motor_commands.left} / R ${t.motor_commands.right}`);
  put('input-id',d?`INPUT ${d.input_id}`:'NO SCORING INPUT');
  put('decision-note',d?`Applied steering: ${d.chosen_action}. Candidate costs recorded at this tick.`:t.mode==='recovering'?(t.line_visible?`Tape signal returned. Confirming ${Math.min(8,t.reacquired_ticks||0)}/8 aligned frames before reacquisition.`:'No reliable initial tape observation; no motion scoring at this tick.'):'Tracking from the sensors. No recovery scoring decision at this tick.');
  const rd=run.rlDecisions.get(t.tick),sd=run.searchDecisions.get(t.tick),history=rd?.memory??rd?.trend;$('choices').replaceChildren();
  if(sd){document.querySelector('#decision thead tr').innerHTML='<th>Command owner</th><th>Phase</th><th>Applied PWM</th>';const tr=document.createElement('tr');['Programmed search',['tracking','circle','advance','latched stop'][sd.search_phase],`L ${t.motor_commands.left} / R ${t.motor_commands.right}`].forEach(v=>{const td=document.createElement('td');td.textContent=v;tr.append(td);});$('choices').append(tr);put('input-id','PROGRAMMED SEARCH OVERRIDE');put('decision-note','The programmed supervisor owns this command. Q proposals are not applied steering at this tick.');}
  else if(rd?.gate_q_milli){document.querySelector('#decision thead tr').innerHTML='<th>Learned expert / yaw</th><th>Gate Q</th><th>Chosen</th>';rd.gate_q_milli.forEach((q,k)=>{const tr=document.createElement('tr');tr.classList.toggle('selected',rd.gate_choice===k);[`${k===0?'Prior policy':'Memory policy'} / ${[-.85,-.42,0,.42,.85][rd.expert_actions[k]]}`, (q/1000).toFixed(3),rd.gate_choice===k?'Selected':'—'].forEach(v=>{const td=document.createElement('td');td.textContent=v;tr.append(td);});$('choices').append(tr);});put('input-id',`GATE STATE ${rd.state}`);put('decision-note','Q-learning chooses between two frozen learned steering policies using sensor history.');}
  else if(rd){document.querySelector('#decision thead tr').innerHTML='<th>Turn / rad/s</th><th>Learned Q</th><th>Chosen</th>';[-.85,-.42,0,.42,.85].forEach((yaw,a)=>{const tr=document.createElement('tr');tr.classList.toggle('selected',rd.action===a);[yaw,(rd.q_milli[a]/1000).toFixed(3),rd.action===a?'●':'○'].forEach(v=>{const td=document.createElement('td');td.textContent=v;tr.append(td);});$('choices').append(tr);});put('input-id',`Q STATE ${rd.state}`);put('decision-note','Q-learning chooses the highest learned Q value; no hand-written steering fallback.');}
  else{document.querySelector('#decision thead tr').innerHTML='<th>Move</th><th>Score</th><th>Decision</th>';names.forEach(name=>{const c=d?.candidates.find(c=>c.name===name);const tr=document.createElement('tr');tr.classList.toggle('selected',d?.chosen_action===name);[name.charAt(0).toUpperCase()+name.slice(1),c?.score??'—',d?.chosen_action===name?'●':'○'].forEach(value=>{const td=document.createElement('td');td.textContent=value;tr.append(td);});$('choices').append(tr);});}
  put('cpu-label',`${run.meta.execution_arch || 'UNREPORTED ARCH'} / ${run.meta.scorer_backend || 'C REFERENCE'}`);
  put('cpu-result',resultText(d?.arm_result));put('fpga-result',resultText(d?.fpga_result));
  put('cpu-time','Execution timing not shown / use the board benchmark report');put('fpga-time','Launch / wait / readback timing requires the board benchmark');
  if(model){const s=model.heldout_test;put('training-status',run.meta.controller==='learned'?'Trained detector active':'Trained detector available');put('training-detail',`Synthetic held-out: ${(s.accuracy*100).toFixed(1)}% accuracy · ${(s.false_positive_rate*100).toFixed(1)}% false positives. ${run.meta.controller==='learned'?`Current margin ${t.ml_margin??'not recorded'}; confirmation ${Math.min(8,t.reacquired_ticks||0)}/8.`:'Choose Learned in Run setup.'} Steering uses the separate motion model.`);}
  const sum=t.sensors.reduce((a,b)=>a+b,0),centroid=sum?t.sensors.reduce((a,v,k)=>a+(3-k)*run.meta.vehicle.sensor_pitch_mm*v,0)/sum:0;
  put('sensor-proof',`Simulated readings [${t.sensors.join(', ')}]. ${t.sensor_positions?'Ideal tape response ['+t.sensor_positions.map(s=>s.ideal_reflectance).join(', ')+']; difference is the seeded noise.':'Legacy trace: individual world sensor positions not recorded.'}`);
  put('detector-proof',rd?`Active detector: current sensor sum>300 (${sum}). The Q-learning table chooses steering; the separate logistic detector is not executed in this trace.`:run.meta.controller==='learned'?`Trained linear score ${t.ml_margin}; sign ${t.ml_line_visible?'positive':'negative'}, current-signal guard sum=${sum}>300 is ${sum>300?'true':'false'}. Both must pass after 2 warm-up frames. Confirm ${Math.min(8,t.reacquired_ticks||0)}/8.`:`Active detector: ordinary sum>300 (${sum}). The logistic model is ${t.ml_line_visible?'positive':'negative'} with margin ${t.ml_margin??'not recorded'}, but it is NOT controlling tape presence in this mode.`);
  put('steering-proof',rd?`${rd.gate_q_milli?'LEARNED EXPERT SELECTOR':'TRAINED Q POLICY'}: sensor/history state ${rd.state} → action ${rd.action}, yaw ${rd.omega_rad_s} rad/s → PWM L=${t.motor_commands.left}, R=${t.motor_commands.right}. ${history?`Memory: pre-gap turn ${(run.policy?.states===3780?['strong negative','medium negative','slight negative','straight','slight positive','medium positive','strong positive']:['negative yaw','straight','positive yaw'])[history.entry_turn7??history.entry_turn]}, loss-age bucket ${history.age}, previous action ${history.previous_action}. `:''}Policy ${run.policy?.policy_id?.slice(0,12)}. No map or future frame is an input.`:d?`HAND-WRITTEN RECOVERY: extrapolate the last observed local line; simulate 3 short moves, compute recorded integer costs, choose ${d.chosen_action}. The learned detector does not pick this turn.`:`HAND-WRITTEN TRACKING: sensor centroid ${centroid.toFixed(2)} mm → proportional correction → PWM L=${t.motor_commands.left}, R=${t.motor_commands.right}. This part is not trained.`);
  put('training-proof',rd?`${run.meta.controller==='rl_candidate'?'Sandbox Q-learning candidate; see its recorded training and evaluation below':`Q-learning: ${rlReport?.episodes??900} randomized training episodes`}; frozen table during playback. Training reward can see simulated truth; this policy can only see sensors/history.`:'Detector: 7,200 synthetic labeled frames, 60 training passes. Weights were fitted offline, then frozen. Replay does not train or change the model. The simulation has no physical IR sensor attached.');
  if(rd&&run.policy?.states===3780)put('training-proof',`Q-learning with a 20-action history and seven pre-gap turn bins. ${run.policy.training_episodes} randomized training episodes; ${run.policy.variant==='averaged_q'?'arithmetic average of recorded Q tables':'final learned Q table'}. Sensors and past commands only; no map or future truth enters this policy. Frozen replay; physical transfer untested.`);
  if(rd&&run.policy?.algorithm==='demonstration_initialized_q_learning')put('training-proof',`Imitation learning initializes steering from simulated programmed-controller demonstrations, followed by ${run.policy.training_episodes} episodes of Q-learning. This five-action table is frozen during replay. No programmed steering fallback runs in this candidate; physical transfer is untested.`);
  if(rd?.gate_q_milli)put('training-proof',`Hierarchical reinforcement learning: a two-choice Q table selects between two frozen learned steering policies. ${run.policy?.training_episodes} training episodes. Five exported action values are a compiled lookup, not five learned Q scores. Replay is frozen; physical transfer remains untested.`);
  if(rd){put('training-status','Trained steering policy active');put('training-detail',`Q-learning policy ${run.policy?.policy_id?.slice(0,12)}. ${run.meta.controller==='rl_candidate'?'Separate sandbox candidate: use its matched evaluation below. Frozen firmware policy was not replaced.':'Historical held-out: 53/120, versus 71/120 model-based. Experimental, not superior.'}`);put('parity','Q policy / no FPGA scorer called');}
  put('parity',rd?'Q policy / no FPGA scorer called':d?parity(d):'No decision at this tick');$('parity').style.color=d?.fpga_result?(parity(d).startsWith('PASS')?'#b4fb39':'#ff9292'):'#36ddd4';
  $('v3-telemetry').hidden=run.meta.simulation_version!==3;
  if(run.meta.simulation_version===3){
    const v=t.v3,phases=['tracking','circle','advance','latched stop'],stops=['none','search time bound','modeled distance bound','estimated circle budget','clock fault','configuration fault'];
    const diagnostic=run.v3Diagnostics.get(t.tick);
    put('v3-telemetry',`EXPERIMENTAL V3 · ${run.meta.horizon_s}s horizon · phase ${phases[v.search_phase]} · stop reason ${stops[v.stop_reason]} · estimated circles ${v.estimated_circle_count} · evaluator-only truth rotations ${diagnostic?.truth_circle_count_total??'unrecorded'}. ${v.search_enabled?'Search enabled.':'Shadow search estimates do not control this baseline.'} Estimated net turn ${v.estimated_net_turn_rad.toFixed(2)} rad; modeled travel ${v.modeled_travel_mm.toFixed(0)} mm. Estimates use previous applied commands; truth counters never enter control. Completed rotations are not spatial loop closure. A command stop does not end the trace or instantly stop moving wheels. Task metric: post_gap_aligned_v3.`);
    if(index===run.ticks.length-1&&run.outcome){const reason=`${run.outcome.reason} at ${run.outcome.terminal_time_s}s / ${run.meta.horizon_s}s horizon`;put('outcome',`${run.outcome.success?'✓':'×'} V3 ${reason}`);$('v3-telemetry').textContent+=` Evaluator outcome: ${reason}.`;}
    put('detector-proof',`Current sensor sum ${sum}>300 is ${sum>300?'true':'false'}. Control uses current sensors and applied-command history. Ideal tape and post-gap truth are evaluator diagnostics, not control inputs.`);
    put('training-proof',`Frozen d50 Q policy ${run.policy?.policy_id?.slice(0,12)}; no training during replay. The circle/advance/stop supervisor is programmed. V3 uses a separate post-gap task metric and matched ${run.meta.horizon_s}s horizon; no performance comparison is established by this replay.`);
    put('training-status',sd?'Programmed search owns steering':rd?'Frozen Q owns steering':'Programmed baseline owns steering');
    put('training-detail',`Experimental V3 · ${run.meta.controller} · assumed dynamics · physical transfer untested.`);
    if(sd){put('steering-proof',`PROGRAMMED SEARCH: ${phases[sd.search_phase]} (${sd.reason}); applied PWM L=${sd.motor_commands.left}, R=${sd.motor_commands.right}. Q proposal ${v.q_proposed_action} is not the applied action. Estimated circles ${v.estimated_circle_count}; stop reason ${stops[v.stop_reason]}. No truth pose or map enters the supervisor.`);put('parity','Programmed search / no FPGA execution');}
    else if(rd)put('decision-note','Frozen Q owns this tick: highest learned Q value supplies the recorded PWM. In search mode the programmed supervisor may own other ticks.');
    else put('steering-proof',`PROGRAMMED V3 BASELINE: ${d?'recorded recovery scorer decision':'existing programmed tracking/recovery pilot'}, applied PWM L=${t.motor_commands.left}, R=${t.motor_commands.right}. Shadow search estimates do not change this command.`);
    if(v.search_enabled&&v.stop_reason)put('state','Search stopped');
  }
  if(run.meta.simulation_version===4){
    $('v3-telemetry').hidden=false;
    put('v3-telemetry',`REFINED DYNAMICS v1 · uncalibrated replay · ${run.meta.horizon_s}s horizon · 8 × 2.5 ms plant substeps / 20 ms sensors. Post-gap aligned samples ${t.metric.aligned_postgap_samples}/108. Exact integrated wheel travel drives wheel animation. Legacy benchmark rates do not apply.`);
    put('training-status','Frozen d50 · no learning');put('training-detail','Unchanged legacy-trained policy. No refined-model training, benchmark or physical calibration has occurred.');
    put('training-proof',`Frozen d50 ${run.policy.policy_id}. Same sensor/history observer, greedy action and applied-command history. No V5 recovery table, map or future pose is an input. New plant version; old performance statistics are not transfer evidence.`);
    put('decision-note',t.command_applied?'Frozen d50 command applied over the following 20 ms interval; eight internal plant steps do not add sensor/history updates.':'Terminal observation: displayed command is proposed only, NOT applied over another interval.');
    put('steering-proof',`Frozen d50 state ${rd.state} → action ${rd.action}. ${t.command_applied?'Applied':'Terminal proposed, not applied'} PWM L=${t.motor_commands.left}, R=${t.motor_commands.right}. Refined wheel travel is a plant output; true pose and ideal tape remain evaluator-only.`);
    if(!t.command_applied)put('wheels',`Proposed L ${t.motor_commands.left} / R ${t.motor_commands.right} · not applied`);
  }
  if(run.meta.simulation_version===5)drawRecovery500(t);
  track(t,d);signals(t);$('timeline').value=index;
}
function drawRecovery500(t){
  const v=t.r500,terminal=!t.command_applied,label=terminal?'Terminal observation':v.owner===1?'Frozen d50 TRACK':t.line_visible?'Learned CAPTURE':'Learned BLIND';
  put('state',label);put('input-id',terminal?'NO TERMINAL ACTION':v.owner===1?'FROZEN d50 LANE':`RECOVERY Q STATE ${v.state}`);
  $('choices').replaceChildren();document.querySelector('#decision thead tr').innerHTML='<th>Speed / yaw</th><th>Frozen Q</th><th>Applied</th>';
  if(v.owner===0)v.q.forEach((q,a)=>{const tr=document.createElement('tr');tr.classList.toggle('selected',a===v.action);[`${a<5?65:155} mm/s / ${[-.85,-.42,0,.42,.85][a%5]} rad/s`,q.toPrecision(7),a===v.action?'●':'○'].forEach(value=>{const td=document.createElement('td');td.textContent=value;tr.append(td);});$('choices').append(tr);});
  else{const tr=document.createElement('tr');[label,'Not a recovery Q decision',terminal?'None':`Action ${v.action}`].forEach(value=>{const td=document.createElement('td');td.textContent=value;tr.append(td);});$('choices').append(tr);}
  put('wheels',terminal?'Terminal PWM unavailable · no command applied':`L ${t.motor_commands.left} / R ${t.motor_commands.right}`);
  put('decision-note',`${label}. Recorded saved trace; no new episode. ${terminal?'No command is invented for the terminal frame.':'Action/PWM belong to the following recorded 20 ms interval.'}`);
  put('sensor-proof',`Recorded normalized sensors [${t.sensors.join(', ')}]. Ideal SUM ${t.metric.ideal_sum} is evaluator-only; individual ideal sensor readings unavailable.`);
  put('detector-proof',`Raw visibility uses sensor sum>300. Strict post-gap qualified streak ${t.metric.aligned_postgap_samples}/108 is evaluator-only, separate from capture release32.`);
  put('steering-proof',terminal?'Terminal state/history and command were not recorded; shown unavailable.':`${label} owns action ${v.action}, PWM L=${t.motor_commands.left}, R=${t.motor_commands.right}. Age ${v.age}; command-intent phase ${v.phase} µrad (not measured wheel rotation). Pose/map/ideal tape never enter learned features.`);
  put('training-status','Saved experimental frozen candidate');put('training-detail',`${run.meta.evidence_scope} example · candidate ${run.policy.candidate} · checkpoint ${run.policy.checkpoint_episodes} episodes · no promotion or physical claim.`);
  put('training-proof',`Ten-action single-Q recovery/capture table ${run.policy.policy_id}. Frozen d50 supplies released tracking; no learning during playback. This one example does not establish the final acceptance gate.`);
  put('parity','Saved native trace · no FPGA execution');put('cpu-result','Saved evidence only');put('fpga-result','No FPGA result');
  $('v3-telemetry').hidden=false;put('v3-telemetry',`SAVED RECOVERY500 · ${run.meta.evidence_scope} · ${label} · strict streak ${t.metric.aligned_postgap_samples}/108. Uncalibrated refined plant. Estimated pose / integrated wheel travel / terminal command-history unavailable; wheels use static texture.`);
}
function step() { if(!run)return;index=Math.min(index+1,run.ticks.length-1);draw();if(index===run.ticks.length-1)pause(); }
$('play').onclick=()=>{if(playing){pause();return;}if(!run)return;if(index===run.ticks.length-1)index=0;put('play','Ⅱ Pause');playing=setInterval(step,run.meta.step_ms || 20);};
$('step').onclick=()=>{pause();step();};$('reset').onclick=()=>{pause();index=0;draw();};$('timeline').oninput=()=>{pause();index=Number($('timeline').value);draw();};
$('fixture').onchange=async()=>{await fixture($('fixture').value);location.hash='run';};
function openSettings(){location.hash='settings'; $('settings').open=true;$('settings').scrollIntoView({behavior:'smooth',block:'start'}); }
$('new-run').onclick=()=>$('run-form').requestSubmit();
$('camera-mode').onchange=()=>{scenarioDescription();draw();};
$('controller').addEventListener('change',updateV3Controls);
$('dynamics-model').addEventListener('change',updateModelControls);
document.querySelectorAll('nav a').forEach(a=>a.addEventListener('click',()=>{document.querySelectorAll('nav a').forEach(n=>n.classList.toggle('active',n===a));if(a.getAttribute('href')==='#settings')openSettings();}));
$('preset').onchange=()=>{const k=$('preset').value;$('track-kind').value=['left_curve','right_curve','s_curve'].includes(k)?k:'straight';$('gap').value=k==='failure'?5000:k==='straight'?180:100;$('noise').value=k==='noisy'?120:10;$('offset').value=k==='right_curve'?-6:4;$('heading').value=k==='right_curve'?-3:k==='left_curve'?3:0;$('bias').value=k==='right_curve'?-.025:.012;};
document.querySelectorAll('[data-preset]').forEach(b=>b.onclick=()=>{if($('run-c').disabled)return;$('preset').value=b.dataset.preset;$('preset').dispatchEvent(new Event('change'));$('run-form').requestSubmit();});
$('run-form').onsubmit=async event=>{
  event.preventDefault();pause();$('run-c').disabled=true;message('Compiling and running the C simulator in WSL…');
  if($('random-seed').checked)$('seed').value=crypto.getRandomValues(new Uint32Array(1))[0];
  try {const refined=$('dynamics-model').value==='refined',experimental=!refined&&$('controller').value.startsWith('v3_');const options={simulation_version:refined?4:experimental?3:2,seed:Number($('seed').value),gap_mm:Number($('gap').value),controller:$('controller').value,track_kind:$('track-kind').value,offset_mm:Number($('offset').value),heading_deg:Number($('heading').value),motor_bias:Number($('bias').value),noise:Number($('noise').value)};if(experimental)options.horizon_s=Number($('v3-horizon').value);if(refined){options.plant_model_id=RefinedReplay.MODEL;options.horizon_s=Number($('refined-horizon').value);}const response=await fetch('/api/run',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(options)});if(!response.ok)throw Error((await response.json()).error);load(await response.text());$('settings').open=false;location.hash='run';message('');$('play').click();}
  catch(e){message(e.message);}finally{$('run-c').disabled=false;}
};
$('import').onchange=async()=>{const file=$('import').files[0];if(!file)return;try{if(file.size>25*1024*1024)throw Error('Replay exceeds 25 MB.');load(await file.text());location.hash='run';message(`Imported ${file.name}. Source and CPU labels come from its metadata.`);}catch(e){message(e.message);}finally{$('import').value='';}};
$('download').onclick=()=>{if(!run)return;const url=URL.createObjectURL(new Blob([raw],{type:'application/x-ndjson'}));const a=document.createElement('a');a.href=url;a.download='race-engineer-replay.jsonl';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
async function trials(){try{const r=await fetch('/api/experiments');if(!r.ok)throw Error('V2 experiment results not generated.');const s=await r.json();experimentSummary=s;put('trial-summary',`${s.trials.length} recorded V2 simulations · success requires 2s tracking after confirmation · not physical car tests`);$('trial-rows').replaceChildren();document.querySelector('#trials thead tr').replaceChildren();for(const title of ['Track / test','Controller','Result']){const th=document.createElement('th');th.textContent=title;document.querySelector('#trials thead tr').append(th);}for(const p of s.trials){const tr=document.createElement('tr');[`${p.track} / ${p.gap_mm} mm`,p.controller,p.success?'Pass':'Timeout'].forEach(v=>{const td=document.createElement('td');td.textContent=v;tr.append(td);});$('trial-rows').append(tr);}}catch(e){put('trial-summary',e.message);}}
function learningReport(report,candidate=false){
  const curve=report.training_curve||[],ctx=$('training-chart').getContext('2d'),w=ctx.canvas.width,h=ctx.canvas.height;ctx.fillStyle='#10181b';ctx.fillRect(0,0,w,h);ctx.font='12px Segoe UI';ctx.fillStyle='#c5d2d1';ctx.fillText(`Mean return per 50 episodes / ${report.episodes} episodes, ${report.transitions.toLocaleString()} transitions${candidate?' / CANDIDATE':' / loaded policy'}`,15,22);
  if(curve.length){const lo=Math.min(...curve.map(p=>p.mean_reward)),hi=Math.max(...curve.map(p=>p.mean_reward));stroke(ctx,curve.map(p=>[55+p.episode/report.episodes*(w-80),h-30-(p.mean_reward-lo)/Math.max(1,hi-lo)*(h-75)]),'#b5fa35',3);ctx.fillText(lo.toFixed(0),8,h-28);ctx.fillText(hi.toFixed(0),8,50);ctx.fillText('0',55,h-8);ctx.fillText(String(report.episodes),w-60,h-8);}
  $('rl-results').replaceChildren();for(const [key,name] of [['untrained_straight','Untrained / straight'],['trained_rl','Trained Q-learning'],['model_based_v2','Hand-written model-based']]){const s=report.heldout_summary[key],tr=document.createElement('tr');[name,s.trial_count,`${s.success_count}/${s.trial_count}`,(s.mean_reward??s.mean_return??0).toFixed(1)].forEach(v=>{const td=document.createElement('td');td.textContent=v;tr.append(td);});$('rl-results').append(tr);}
  put('training-job-status',candidate?'Candidate training finished; saved separately. Loaded policy has not changed.':`Historical baseline: ${report.episodes} episodes; no training job running. RL has lower held-out success than model-based control.`);
}
async function pollTraining(){try{const r=await fetch('/api/training'),state=await r.json();if(state.status==='running'){put('training-job-status',`Training candidate: ${state.episode}/${state.episodes} episodes. Evaluation follows.`);trainingPoll=setTimeout(pollTraining,1000);}else{$('train-rl').disabled=false;if(state.status==='complete')learningReport(state.report,true);else if(state.status==='failed')put('training-job-status',state.error);}}catch(e){$('train-rl').disabled=false;put('training-job-status',e.message);}}
$('train-rl').onclick=async()=>{const episodes=Number($('train-episodes').value);if(!Number.isInteger(episodes)||episodes<600||episodes>2000){put('training-job-status','Choose 600–2000 episodes.');return;}$('train-rl').disabled=true;try{const r=await fetch('/api/train',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({episodes})});if(!r.ok)throw Error((await r.json()).error);await pollTraining();}catch(e){$('train-rl').disabled=false;put('training-job-status',e.message);}};
async function init(){try{model=await(await fetch('/api/model')).json();rlReport=await(await fetch('/api/rl-report')).json();learningReport(rlReport);}catch{}await fixture('continuation');trials();}
init();
