/* Pure version4 decoder. Legacy decoders and frozen traces are untouched. */
((root) => {
  'use strict';
  const MODEL='refined_dynamics_si_v1_uncalibrated', POLICY='d50fa77a9647713748ee08dd354bf89bb0da3bf7eb0acc78d6b82145c173b35f', POLICY_SHA='ea05f4e43082d63d18f0907b62a3565ad456ccc10b23960fb1802cdbb19d92d3';
  const need=(ok,message)=>{if(!ok)throw Error(`Refined replay: ${message}`);};
  const integer=(v,lo,hi)=>Number.isInteger(v)&&v>=lo&&v<=hi;
  const finite=(v,lo=-1e7,hi=1e7)=>typeof v==='number'&&Number.isFinite(v)&&v>=lo&&v<=hi;
  const close=(a,b)=>finite(a)&&finite(b)&&Math.abs(a-b)<=1e-7;
  const sha=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
  const exact=(a,b)=>a&&Object.keys(a).length===Object.keys(b).length&&Object.entries(b).every(([k,v])=>a[k]===v);
  const sameCommands=(a,b)=>a&&b&&['left','right'].every(k=>a[k]===b[k]);
  class History {
    constructor(){this.last=4;this.lost=0;this.previous=2;this.entry=3;this.ring=[];}
    mean(){if(!this.ring.length)return 3;const sum=this.ring.reduce((a,b)=>a+b,0);for(const [i,limit]of[-600,-250,-50,50,250,600].entries())if(sum<limit*this.ring.length)return i;return 6;}
    observe(sensors){const total=sensors.reduce((a,b)=>a+b,0);let bin;
      if(total>300){this.last=Math.max(0,Math.min(8,Math.trunc(4*sensors.reduce((a,v,i)=>a+(3-i)*v,0)/(3*total))+4));this.lost=0;this.entry=this.mean();bin=this.last;}
      else{if(!this.lost)this.entry=this.mean();this.lost=Math.min(10000,this.lost+1);bin=9+this.last;}
      const age=this.lost===0?0:this.lost<10?1:this.lost<40?2:this.lost<80?3:this.lost<150?4:5;
      return ((bin*6+age)*5+this.previous)*7+this.entry;
    }
    record(action){this.previous=action;this.ring.push([-850,-420,0,420,850][action]);if(this.ring.length>20)this.ring.shift();}
  }
  function validate(records) {
    need(Array.isArray(records)&&records.length<=10000,'record limit exceeded');
    need(records.every(r=>r&&r.schema_version===1&&['metadata','policy','tick','rl_decision','event','outcome'].includes(r.type)),'unsupported record type/schema');
    const get=type=>records.filter(r=>r.type===type);
    need(['metadata','policy','outcome'].every(k=>get(k).length===1),'exactly one header/policy/outcome required');
    const meta=get('metadata')[0],policy=get('policy')[0],outcome=get('outcome')[0],ticks=get('tick'),decisions=get('rl_decision');
    need(records[0]===meta&&records[1]===policy&&records.at(-1)===outcome,'header/outcome ordering differs');
    need(typeof meta.run_id==='string'&&meta.run_id.length>0&&meta.run_id.length<=100&&records.every(r=>r.run_id===meta.run_id),'mixed run identities');
    need(meta.simulation_version===4&&meta.replay_schema==='linefollowing_refined_replay_v1'&&meta.plant_model_id===MODEL&&meta.controller==='frozen_d50'&&meta.source==='simulation'&&meta.taskmetric_version==='post_gap_aligned_v3','unsupported model/controller/metric');
    need(exact(meta.units,{pose:'mm',wheel_speeds:'mm/s',wheel_travel:'mm',heading:'rad',time:'ms'})&&meta.step_ms===20&&[12,60].includes(meta.horizon_s),'units/timing mismatch');
    need([meta.source_manifest_sha256,meta.build_manifest_id,meta.binary_sha256].every(sha),'missing frozen build identity');
    need(exact(meta.integration,{kernel_units:'SI',substeps:8,substep_s:.0025,travel:'integrated_first_order_wheels'}),'unsupported integration');
    need(meta.benchmark_scope==='replay_only_no_refined_model_performance_claim'&&meta.command_semantics==='proposed_at_tick_for_next_interval; terminal_not_applied','evidence scope differs');
    const vehicle=meta.vehicle,track=meta.track;
    need(vehicle&&track&&vehicle.calibration==='assumed'&&Object.entries({wheel_track_mm:140,wheel_diameter_mm:66,sensor_forward_mm:55,sensor_pitch_mm:8,max_speed_mm_s:300,motor_lag_s:.12,left_target_max_mm_s:300}).every(([k,v])=>vehicle[k]===v),'nominal geometry differs');
    const bias=vehicle.right_motor_bias;
    need(finite(bias,-.3,.3)&&close(vehicle.right_target_max_mm_s,300*(1+bias)),'motor bias mismatch');
    need(['straight','left_curve','right_curve','s_curve'].includes(track.kind)&&finite(track.gap_mm,1,5000)&&track.gap_start_mm===240&&track.tape_mm===18,'invalid track');
    need(integer(meta.seed,0,4294967295)&&integer(meta.sensor_noise,0,200)&&finite(meta.initial_offset_mm,-40,40)&&finite(meta.initial_heading_deg,-30,30),'invalid nuisance settings');
    need(policy.policy_id===POLICY&&policy.policy_file_sha256===POLICY_SHA&&policy.states===3780&&policy.observation_schema==='sensor_history_trend7_ring20_v1','frozen d50 identity differs');
    need(ticks.length>=1&&ticks.length<=3001&&decisions.length===ticks.length,'tick/decision count differs');
    const decisionByTick=new Map(decisions.map(d=>[d.tick,d]));need(decisionByTick.size===ticks.length,'duplicate decisions');
    const history=new History();let sawLoss=false,streak=0,previous=null;
    ticks.forEach((t,i)=>{
      need(t.tick===i&&integer(t.tick,0,3000)&&t.time_ms===i*20,'clock order differs');
      for(const key of ['true_pose','estimated_pose'])need(t[key]&&['x_mm','y_mm','heading_rad'].every(k=>finite(t[key][k])),'invalid pose');
      need(Array.isArray(t.sensors)&&t.sensors.length===7&&t.sensors.every(v=>integer(v,0,1000)),'invalid sensors');
      need(Array.isArray(t.sensor_positions)&&t.sensor_positions.length===7,'invalid sensor positions');
      const pose=t.true_pose,h=pose.heading_rad;
      t.sensor_positions.forEach((p,j)=>need(p&&close(p.x_mm,pose.x_mm+55*Math.cos(h)-(3-j)*8*Math.sin(h))&&close(p.y_mm,pose.y_mm+55*Math.sin(h)+(3-j)*8*Math.cos(h))&&integer(p.ideal_reflectance,0,1000),'sensor coordinate/units mismatch'));
      const total=t.sensors.reduce((a,b)=>a+b,0),weighted=t.sensors.reduce((a,v,j)=>a+(3-j)*8*v,0);
      need(t.line_visible===(total>300)&&t.command_applied===(i<ticks.length-1),'visibility or terminal command differs');
      need(t.mode===(t.line_visible?'tracking':'recovering'),'producer mode differs from detector');
      need(t.motor_commands&&['left','right'].every(k=>integer(t.motor_commands[k],-1000,1000)),'invalid PWM');
      const d=decisionByTick.get(i);need(d&&d.time_ms===t.time_ms&&d.owner==='frozen_q'&&d.command_applied===t.command_applied&&sameCommands(d.motor_commands,t.motor_commands),'decision ownership differs');
      need(d.state===history.observe(t.sensors)&&Array.isArray(d.q_milli)&&d.q_milli.length===5&&d.q_milli.every(v=>integer(v,-2147483648,2147483647)),'frozen history/Q evidence differs');
      let action=2;for(const a of [2,0,1,3,4])if(d.q_milli[a]>d.q_milli[action])action=a;
      const omega=[-.85,-.42,0,.42,.85][action];need(d.action===action&&t.motor_commands.left===Math.round((155-omega*70)/.3)&&t.motor_commands.right===Math.round((155+omega*70)/.3),'greedy action/PWM differs');
      for(const key of ['wheel_speeds','wheel_travel_mm','previous_interval_travel_mm'])need(t[key]&&['left','right'].every(k=>finite(t[key][k])),'invalid wheel units');
      need(sameCommands(t.previous_applied_commands,previous?.motor_commands||{left:0,right:0}),'previous applied history differs');
      for(const side of ['left','right']){
        if(!previous)need(t.wheel_travel_mm[side]===0&&t.previous_interval_travel_mm[side]===0&&t.wheel_speeds[side]===0,'initial travel/speed differs');
        else{const target=previous.motor_commands[side]*.3*(side==='right'?1+bias:1),old=previous.wheel_speeds[side],a=-Math.expm1(-.02/.12);
          need(close(t.wheel_travel_mm[side]-previous.wheel_travel_mm[side],t.previous_interval_travel_mm[side]),'cumulative travel differs');
          need(close(t.wheel_speeds[side],old+(target-old)*a)&&close(t.previous_interval_travel_mm[side],target*.02+(old-target)*.12*a),'exact travel/speed or bias differs');}
      }
      if(total<=300)sawLoss=true;
      const ideal=t.sensor_positions.reduce((a,p)=>a+p.ideal_reflectance,0),qualified=sawLoss&&total>300&&Math.abs(weighted/total)<=12&&ideal>300&&pose.x_mm>=240+track.gap_mm;
      streak=qualified?streak+1:0;
      need(t.metric&&t.metric.saw_loss===sawLoss&&t.metric.aligned_postgap_samples===streak&&t.metric.ideal_sum===ideal,'evaluator-only qualification differs');
      need(i===ticks.length-1||streak<108,'trace continues beyond success');
      if(t.command_applied)history.record(action);previous=t;
    });
    need(outcome.plant_model_id===MODEL&&outcome.taskmetric_version==='post_gap_aligned_v3'&&outcome.horizon_s===meta.horizon_s&&outcome.success===(streak>=108),'outcome identity/qualification differs');
    need(close(outcome.terminal_time_s,ticks.at(-1).time_ms/1000)&&close(outcome.terminal_pre_step_x_mm,ticks.at(-1).true_pose.x_mm)&&outcome.terminal_time_s<=meta.horizon_s&&(outcome.success||outcome.terminal_time_s===meta.horizon_s),'incomplete or mismatched terminal outcome');
    need(outcome.reason===(outcome.success?'post_gap_confirmed_and_two_seconds_aligned':'horizon'),'outcome reason differs');
    const expected=[];let visible=true;for(const t of ticks){if(t.line_visible!==visible)expected.push([t.tick,t.line_visible?'line_found':'line_lost']);visible=t.line_visible;}
    const events=get('event');need(events.every(e=>integer(e.tick,0,ticks.length-1)&&e.time_ms===e.tick*20)&&JSON.stringify(events.map(e=>[e.tick,e.event]))===JSON.stringify(expected),'visibility events differ');
    return true;
  }
  const recoveryConfirmed=t=>t.metric?.saw_loss===true&&Number.isInteger(t.metric.aligned_postgap_samples)&&t.metric.aligned_postgap_samples>=8;
  root.RefinedReplay={validate,recoveryConfirmed,MODEL,POLICY,POLICY_SHA};
})(typeof window==='undefined'?globalThis:window);
