/* Live sandbox telemetry is separate from replay and the frozen loaded policy. */
(() => {
  'use strict';
  const el = id => document.getElementById(id);
  const cards = new Map(), histories = new Map();
  let jobIdentity = null;
  let latest = null, reportKey = '', reportSnapshot = null, posting = false, polling = false;
  const finite = v => typeof v === 'number' && Number.isFinite(v);
  const shown = v => v === undefined || v === null ? 'Not reported' : typeof v === 'object' ? JSON.stringify(v) : String(v);
  function text(node, value) { node.textContent = shown(value); }
  const isTrend = algorithm => ['tabular_q_learning_observable_trend','tabular_q_learning_champion_continuation','single_vs_double_q_continuation'].includes(algorithm);
  const activeStatuses = ['starting','running','training','evaluating','stopping','demonstrations'];
  function interval(value) { return Array.isArray(value)&&value.length===2&&value.every(finite)?`${(value[0]*100).toFixed(1)}–${(value[1]*100).toFixed(1)}%`:shown(value); }
  function validation(value) { if(value&&typeof value==='object'&&value.trials!==undefined&&value.successes!==undefined)return `${value.successes}/${value.trials} successful · 95% ${interval(value.wilson95)}`;return shown(value); }
  function metric(value) { return finite(value) ? value.toLocaleString(undefined, {maximumFractionDigits: 2}) : shown(value); }
  function placeholder(canvas, caption) {
    const c=canvas.getContext('2d');c.clearRect(0,0,canvas.width,canvas.height);c.fillStyle='#8da79b';c.font='11px Segoe UI';c.fillText(caption,12,23);
  }
  function path(canvas, points) {
    const c=canvas.getContext('2d'),w=canvas.width,h=canvas.height;
    c.clearRect(0,0,w,h);c.fillStyle='#10191b';c.fillRect(0,0,w,h);
    const valid=Array.isArray(points)?points.filter(p=>finite(p.x_mm)&&finite(p.y_mm)):[];
    if(!valid.length){placeholder(canvas,'Waiting for recorded world positions');return;}
    const xs=valid.map(p=>p.x_mm),ys=valid.map(p=>p.y_mm),xmin=Math.min(...xs),xmax=Math.max(...xs),ymin=Math.min(...ys),ymax=Math.max(...ys);
    const scale=Math.min((w-40)/Math.max(100,xmax-xmin),(h-45)/Math.max(60,ymax-ymin));
    const sx=x=>w/2+(x-(xmin+xmax)/2)*scale,sy=y=>h/2-(y-(ymin+ymax)/2)*scale;
    c.strokeStyle='#263b34';c.lineWidth=1;
    for(let x=20;x<w;x+=40){c.beginPath();c.moveTo(x,0);c.lineTo(x,h);c.stroke();}
    for(let y=20;y<h;y+=40){c.beginPath();c.moveTo(0,y);c.lineTo(w,y);c.stroke();}
    c.strokeStyle='#b5fa35';c.lineWidth=2;c.beginPath();valid.forEach((p,i)=>i?c.lineTo(sx(p.x_mm),sy(p.y_mm)):c.moveTo(sx(p.x_mm),sy(p.y_mm)));c.stroke();
    const last=valid[valid.length-1];c.fillStyle='#25e5da';c.beginPath();c.arc(sx(last.x_mm),sy(last.y_mm),4,0,Math.PI*2);c.fill();
    c.fillStyle='#a5bdb0';c.font='10px Segoe UI';c.fillText(`x ${last.x_mm.toFixed(1)} / y ${last.y_mm.toFixed(1)} mm`,12,h-9);
  }
  function curve(canvas, samples) {
    if(!samples.length){placeholder(canvas,'Waiting for episode return telemetry');return;}
    const c=canvas.getContext('2d'),w=canvas.width,h=canvas.height;c.clearRect(0,0,w,h);
    const low=Math.min(...samples.map(p=>p.value)),high=Math.max(...samples.map(p=>p.value)),end=Math.max(1,...samples.map(p=>p.episode));
    c.strokeStyle='#36ddd4';c.lineWidth=1.8;c.beginPath();samples.forEach((p,i)=>{const x=38+p.episode/end*(w-50),y=h-20-(p.value-low)/Math.max(1,high-low)*(h-40);i?c.lineTo(x,y):c.moveTo(x,y);});c.stroke();
    c.fillStyle='#8da99b';c.font='9px Segoe UI';c.fillText(metric(high),4,15);c.fillText(metric(low),4,h-20);c.fillText(`Episode ${end}`,w-85,h-5);
  }
  function card(worker) {
    const key=String(worker.id);if(cards.has(key))return cards.get(key);
    const node=document.createElement('article');node.className='sandbox-worker';
    node.innerHTML='<div class="worker-heading"><h3></h3><span class="worker-state"></span></div><div class="worker-identity"><span class="worker-pid"></span><span class="worker-episode"></span></div><canvas class="worker-world" width="440" height="170" aria-label="Actual worker simulated trajectory"></canvas><div class="worker-readout"><span class="worker-transitions"></span><strong class="worker-action"></strong><span class="worker-return"></span><span class="worker-success"></span><span class="worker-sensors"></span></div><div class="worker-progress"><i></i></div><canvas class="worker-curve" width="440" height="100" aria-label="Observed worker episode returns"></canvas><p class="worker-caption">Observed episode returns · telemetry sampled every second</p>';
    const get=s=>node.querySelector(s);const refs={node,get};cards.set(key,refs);el('sandbox-worker-grid').append(node);return refs;
  }
  function drawWorkers(workers) {
    const grid=el('sandbox-worker-grid');
    if(!workers.length){if(!cards.size){grid.replaceChildren();const p=document.createElement('div');p.className='sandbox-empty';p.textContent='Start a sandbox to see independent worker worlds, process IDs, sensor readings and learning progress.';grid.append(p);}return;}
    grid.querySelector('.sandbox-empty')?.remove();
    const seen=new Set();
    workers.forEach(worker=>{
      const key=String(worker.id),r=card(worker);seen.add(key);text(r.get('h3'),`Worker ${key}`);text(r.get('.worker-state'),worker.status);
      text(r.get('.worker-pid'),`PID ${shown(worker.pid)}`);text(r.get('.worker-episode'),`Episode ${shown(worker.episode)} / ${shown(worker.episodes)}`);
      text(r.get('.worker-transitions'),`${metric(worker.transitions)} transitions`);text(r.get('.worker-action'),`Last applied action ${shown(worker.action)}`);
      text(r.get('.worker-return'),`Episode return ${metric(worker.return)}`);text(r.get('.worker-success'),worker.success===true?'Episode success':worker.success===false?'Episode incomplete / failed':'Episode outcome pending');
      text(r.get('.worker-sensors'),Array.isArray(worker.sensors)?`Sensors [${worker.sensors.map(shown).join(', ')}]`:'Sensors not reported');
      const percentage=finite(worker.episode)&&finite(worker.episodes)&&worker.episodes>0?Math.max(0,Math.min(100,worker.episode/worker.episodes*100)):0;
      r.get('.worker-progress i').style.width=percentage+'%';path(r.get('.worker-world'),worker.trajectory);
      let history=histories.get(key)||[];
      if(history.length&&finite(worker.episode)&&worker.episode<history[history.length-1].episode)history=[];
      if(finite(worker.episode)&&finite(worker.return)&&(!history.length||history[history.length-1].episode!==worker.episode)){history.push({episode:worker.episode,value:worker.return});history=history.slice(-1000);histories.set(key,history);}
      curve(r.get('.worker-curve'),history);
    });
    for(const [key,r] of cards)if(!seen.has(key)){r.node.remove();cards.delete(key);}
  }
  function row(body,values){const tr=document.createElement('tr');values.forEach(value=>{const td=document.createElement('td');if(value instanceof Node)td.append(value);else text(td,value);tr.append(td);});body.append(tr);}
  function previewButton(candidate){const b=document.createElement('button');b.type='button';b.className='worker-preview';b.textContent='Preview candidate';b.onclick=()=>{el('sandbox-policy-selected').value=String(candidate);preview(candidate,b);};return b;}
  function drawReport(report) {
    if(!report||typeof report!=='object')return;
    const key=JSON.stringify(report);if(key===reportKey)return;reportKey=key;reportSnapshot=report;
    for(const [id,samples] of Object.entries(report.training_curves||{})){
      const points=samples.filter(p=>finite(p.episode)&&finite(p.mean_common_return??p.mean_return)).map(p=>({episode:p.episode,value:p.mean_common_return??p.mean_return}));
      histories.set(id,points);const worker=cards.get(id);if(worker){curve(worker.get('.worker-curve'),points);text(worker.get('.worker-caption'),'Recorded mean return per training window · complete history');}
    }
    el('sandbox-report').hidden=false;text(el('sandbox-report-json'),JSON.stringify(report,null,2));el('sandbox-validation').replaceChildren();el('sandbox-comparison').replaceChildren();el('sandbox-envelope').replaceChildren();text(el('sandbox-selected-candidate'),report.selected_worker_id===undefined?'No candidate selected in this report.':`Validation-selected candidate: ${report.selected_candidate_id??('worker '+report.selected_worker_id)}. Selection does not replace the frozen policy.`);el('sandbox-policy-selected').replaceChildren();
    const candidates=Array.isArray(report.candidates)?report.candidates:Array.isArray(report.workers)?report.workers:[];
    candidates.forEach(candidate=>{
      const id=candidate.candidate_id??candidate.worker_id??candidate.id??candidate.candidate_id;
      if(id!==undefined){const option=document.createElement('option');option.value=String(id);option.textContent=`Candidate ${id}`;el('sandbox-policy-selected').append(option);}
      const states=candidate.state_count??candidate.spec?.states??(isTrend(report.algorithm)?3780:['q_learning_expert_gate','demonstration_initialized_q_learning'].includes(report.algorithm)?1620:report.state_count);
      row(el('sandbox-validation'),[id??'Candidate',shown(candidate.architecture??(isTrend(report.algorithm)?(candidate.spec?.update_method==='double_q'?'Double Q-learning':'Turn-history Q-learning'):report.algorithm==='q_learning_expert_gate'?'Learned expert selector':report.algorithm==='demonstration_initialized_q_learning'?'Demonstrations + Q-learning':states===1620?'Q-learning with memory':states===360?'Q-learning':report.architecture)),shown(states),shown(candidate.reward_mode??candidate.spec?.reward_mode??report.reward_mode),validation(candidate.validation??candidate.validation_status),validation(candidate.heldout_summary??candidate.heldout??candidate.evaluation??(id===(report.selected_candidate_id??report.selected_worker_id)?report.heldout_summary?.selected_candidate:undefined)),id===undefined?'Preview unavailable':previewButton(id)]);
    });
    if(report.selected_worker_id!==undefined)el('sandbox-policy-selected').value=String(report.selected_candidate_id??report.selected_worker_id);
    el('sandbox-preview').disabled=!el('sandbox-policy-selected').options.length;
    if(!candidates.length)row(el('sandbox-validation'),['Report received',shown(report.architecture),shown(report.state_count),shown(report.reward_mode),'See recorded report evidence','Schema-specific details retained below','—']);
    const summary=report.heldout_summary??report.comparison;
    if(summary&&typeof summary==='object'){
      const entries=Array.isArray(summary)?summary.map((s,i)=>[s.policy??s.name??String(i),s]):Object.entries(summary);
      entries.forEach(([name,s])=>{if(s&&typeof s==='object')row(el('sandbox-comparison'),[name,s.trial_count??s.trials,s.success_count??s.successes,interval(s.wilson95??s.success_ci95??s.success_rate_ci95??s.success_ci),metric(s.mean_reward??s.mean_return),shown(s.return_ci95??s.mean_return_ci95??s.return_ci)]);});
    }else row(el('sandbox-comparison'),['Comparison not reported','—','—','—','—','—']);
    const envelope=report.gap_envelope??report.envelope;
    const rows=Array.isArray(envelope)?envelope:envelope&&Array.isArray(envelope.rows)?envelope.rows:[];
    rows.forEach(s=>row(el('sandbox-envelope'),[`${s.controller??s.policy??s.name??s.candidate} / ${s.track??'all tracks'}`,s.gap_mm,s.trial_count??s.trials,s.success_count??s.successes,interval(s.wilson95??s.success_ci95??[s.ci_low,s.ci_high])]));
    if(!rows.length)row(el('sandbox-envelope'),['Envelope not reported','—','—','—','—']);
  }
  async function responseError(response){let reason=`Request failed (${response.status})`;try{const json=await response.json();reason=json.error||reason;}catch{}return Error(reason);}
  function configuration(){return{simulation_version:2,seed:Number(el('seed').value),gap_mm:Number(el('gap').value),controller:'rl',track_kind:el('track-kind').value,offset_mm:Number(el('offset').value),heading_deg:Number(el('heading').value),motor_bias:Number(el('bias').value),noise:Number(el('noise').value),new_run:false};}
  async function preview(worker,b){
    b.disabled=true;text(el('sandbox-status'),`Generating a separate replay for candidate ${worker}…`);
    try{const response=await fetch('/api/sandbox/replay',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...configuration(),...(String(worker).startsWith('worker-')?{candidate_id:String(worker)}:{worker_id:Number(worker)})})});if(!response.ok)throw await responseError(response);
      const data=await response.text();if(typeof load!=='function')throw Error('Replay loader is unavailable.');load(data);location.hash='run';el('run').scrollIntoView({behavior:'smooth',block:'start'});text(el('sandbox-status'),`Candidate ${worker} preview loaded. Frozen policy unchanged.`);
    }catch(error){text(el('sandbox-status'),error.message);}finally{b.disabled=false;}
  }
  function render(state){
    const identity=state.job_id??state.run_id??state.started_at;
    if(identity!==undefined&&jobIdentity!==null&&String(identity)!==jobIdentity){histories.clear();cards.forEach(r=>r.node.remove());cards.clear();}
    if(identity!==undefined)jobIdentity=String(identity);
    latest=state;const status=state.status||'unknown';
    const workers=Array.isArray(state.workers)?state.workers:[];drawWorkers(workers);
    const names={demonstrations:`Collecting programmed-controller demonstrations: ${shown(state.episode)} / ${shown(state.episodes)} episodes. No learning workers yet.`,starting:'Starting independent worker processes…',training:'Workers are training in independent worlds.',evaluating:'Evaluating candidates on validation and held-out worlds.',stopping:'Stopping workers safely; waiting for process completion.',cancelled:'Sandbox cancelled · collected telemetry retained.',idle:'Idle · no sandbox workers running.',running:`Running ${workers.length} independent worker${workers.length===1?'':'s'} · episodes per worker ${shown(state.episodes??workers[0]?.episodes)}.`,validation_failed:'Validation did not improve recovery; new test set was not used.',validation_failed:'Validation did not improve recovery; new test set was not used.',complete:'Training and evaluation complete · candidate reports retained separately.',failed:`Sandbox failed: ${shown(state.error)}`};
    text(el('sandbox-status'),names[status]||`Sandbox status: ${status}`);el('sandbox-start').disabled=posting||activeStatuses.includes(status);el('sandbox-stop').disabled=!activeStatuses.includes(status);
    if(state.report)drawReport(state.report);
  }
  async function poll(){if(polling)return;polling=true;try{const response=await fetch('/api/sandbox',{cache:'no-store'});if(!response.ok)throw await responseError(response);render(await response.json());}catch(error){text(el('sandbox-status'),`Telemetry unavailable: ${error.message}`);}finally{polling=false;setTimeout(poll,1000);}}
  el('sandbox-strategy').onchange=()=>{const strategy=el('sandbox-strategy').value,memory=['memory','demonstration'].includes(strategy);el('sandbox-episodes').max=strategy==='trend'?'30000':memory?'18000':'10000';el('sandbox-episodes').value=strategy==='trend'?'30000':memory?'15000':'1500';};
  el('sandbox-start').onclick=async()=>{
    const strategy=el('sandbox-strategy').value,workers=Number(el('sandbox-workers').value),episodes=Number(el('sandbox-episodes').value),maximum=strategy==='trend'?30000:['memory','demonstration'].includes(strategy)?18000:10000;
    if(!Number.isInteger(workers)||workers<1||workers>4||!Number.isInteger(episodes)||episodes<100||episodes>maximum||!['baseline','memory','gate','demonstration','trend'].includes(strategy)){text(el('sandbox-status'),`Choose 1–4 workers and 100–${maximum} episodes per worker.`);return;}
    posting=true;el('sandbox-start').disabled=true;text(el('sandbox-status'),'Starting independent C training workers…');
    try{const response=await fetch('/api/sandbox',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({workers,episodes,strategy})});if(!response.ok)throw await responseError(response);
      histories.clear();cards.forEach(r=>r.node.remove());cards.clear();render(await response.json());
    }catch(error){text(el('sandbox-status'),error.message);}finally{posting=false;el('sandbox-start').disabled=activeStatuses.includes(latest?.status);}
  };
  el('sandbox-preview').onclick=()=>{const selected=el('sandbox-policy-selected').value;if(selected)preview(selected,el('sandbox-preview'));};
  el('sandbox-stop').onclick=async()=>{el('sandbox-stop').disabled=true;try{const response=await fetch('/api/sandbox/stop',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});if(!response.ok)throw await responseError(response);text(el('sandbox-status'),'Stop requested; waiting for workers to finish safely.');}catch(error){text(el('sandbox-status'),error.message);}};
  el('sandbox-export').onclick=event=>{event.preventDefault();if(!reportSnapshot)return;const url=URL.createObjectURL(new Blob([JSON.stringify(reportSnapshot,null,2)+'\n'],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='sandbox-report-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
  poll();
})();
