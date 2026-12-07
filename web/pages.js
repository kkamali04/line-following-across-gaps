/* Views preserve one replay and policy; navigation never runs or trains a car. */
(() => {
  'use strict';
  const main=document.querySelector('main'), get=id=>document.getElementById(id);
  // Reveal only the horizontal navigation strip; never scroll the page or panels.
  function revealInStrip(item){
    if(!item || !item.getClientRects().length)return;
    const strip=item.parentElement;
    if(strip.scrollWidth<=strip.clientWidth)return;
    const bounds=strip.getBoundingClientRect(),selected=item.getBoundingClientRect();
    const delta=selected.left<bounds.left?selected.left-bounds.left:selected.right>bounds.right?selected.right-bounds.right:0;
    if(delta)strip.scrollLeft+=delta;
  }
  function revealNavigation(){requestAnimationFrame(()=>{
    revealInStrip(document.querySelector('aside nav a[aria-current="page"]'));
    document.querySelectorAll('.app-page:not([hidden]) .page-tabs [aria-selected="true"]').forEach(revealInStrip);
  });}
  function refreshSessionMode(){
    const mode=document.querySelector('.session-mode');if(!mode)return;
    const training=document.querySelector('.app-page[data-page="sandbox"]'),validation=get('pane-v5-validation');
    mode.textContent=pages.get('analysis')&&!pages.get('analysis').hidden?'ANALYSIS · recorded replay':training&&!training.hidden?(validation&&!validation.hidden?'VALIDATION · read-only results':'TRAINING · explicit candidate jobs'):'FROZEN REPLAY · not learning';
  }
  const pages=new Map();
  function page(id,label){const node=document.createElement('section');node.className='app-page';node.dataset.page=id;node.setAttribute('aria-label',label);node.hidden=true;main.append(node);pages.set(id,node);return node;}
  const runPage=page('run','Run view'), signalPage=page('signals','Sensor signals and decisions'), comparePage=page('compare','Benchmarks'), trialPage=page('trials','Recorded trials'), trainingPage=page('sandbox','Training experiments'), settingsPage=page('settings','Run setup'), analysisPage=page('analysis','Recorded replay analysis');
  const workspace=document.createElement('div');workspace.className='run-workspace';
  const replayColumn=document.createElement('div');replayColumn.className='run-replay-column';
  replayColumn.append(get('run'),document.querySelector('.timeline'));
  const setup=get('settings');setup.open=true;setup.classList.add('run-controls');
  // The existing form and its real controls move together; no duplicate inputs.
  setup.addEventListener('toggle',()=>{if(!setup.open)setup.open=true;});
  const setupTitle=document.createElement('h2');setupTitle.textContent='Next simulation';setupTitle.id='run-setup-title';
  const setupIntro=document.createElement('p');setupIntro.className='run-help';setupIntro.textContent='Change the next run here. The displayed replay keeps its recorded settings until you run or import another replay. No learning happens on this page.';
  setup.querySelector('.settings-body').prepend(setupTitle,setupIntro);
  const help=(id,text)=>{const note=document.createElement('small');note.id=id+'-help';note.textContent=text;get(id).closest('label').append(note);get(id).setAttribute('aria-describedby',note.id);return note;};
  const modelHelp=help('dynamics-model','');
  get('dynamics-model').options[0].textContent='Legacy · historical motion';
  get('dynamics-model').options[1].textContent='Refined · wheel lag (uncalibrated)';
  help('controller','Frozen steering or programmed recovery. Refined replay currently uses frozen d50 only.');
  help('gap','Missing tape span along the world x-axis, 1–5000 mm. Curved travel can be longer. A larger input is not a proven recovery range.');
  help('seed','Repeat the same seed and settings for comparison; untick “New seed each run” for repeatability.');
  help('v3-horizon','Maximum simulated time for this experimental search. A longer budget does not guarantee a complete circle or recovery.');
  help('refined-horizon','Maximum simulated time. Refined wheel response is detailed but not calibrated to the real car.');
  const searchSetup=document.createElement('button');searchSetup.type='button';searchSetup.className='search-setup';searchSetup.textContent='Set up circle search · 60 s';
  searchSetup.onclick=()=>{get('dynamics-model').value='legacy';get('dynamics-model').dispatchEvent(new Event('change'));get('controller').value='v3_search';get('controller').dispatchEvent(new Event('change'));get('v3-horizon').value='60';location.hash='run';get('v3-horizon').focus();};
  const searchNote=document.createElement('p');searchNote.className='run-help';searchNote.textContent='Circle setup selects experimental legacy V3 search, not a learned policy. Turn and circle estimates come from commands and can drift; its historical benchmark failed.';
  const testHelp=document.createElement('details');testHelp.className='run-test-help';
  const testSummary=document.createElement('summary');testSummary.textContent='How to test continued search and recovery';
  const testText=document.createElement('p');testText.textContent='For a 500 mm test, enter 500 above, choose the track and controller, and keep a fixed seed. Use circle setup for the V3 60 s search budget, or choose 12/60 s with refined dynamics. Legacy V2 uses its fixed backend timeout. Run, then inspect the timeline, search telemetry and terminal stop reason: a guard or exhausted horizon can end search. Tape contact is only a sensor event; sustained, aligned post-gap tracking is required for task success. A completed heading revolution is separate from spatial loop closure; inspect Analysis when supported. Replay, Pause and Step only view the recorded run.';
  testHelp.append(testSummary,testText);
  const form=get('run-form');
  ['dynamics-model','controller','gap','track-kind','preset','v3-horizon','refined-horizon','seed','offset','heading','bias','noise'].forEach(id=>form.append(get(id).closest('label')));
  form.prepend(get('run-c'));form.after(searchSetup,searchNote,testHelp);
  const refreshSetupHelp=()=>{modelHelp.textContent=get('dynamics-model').value==='refined'?'Refined: integrated wheel travel and response lag; geometry, motors and sensors remain uncalibrated assumptions. Historical legacy results do not validate this model.':'Legacy: older historical motion model used by existing training and benchmark records. Run uses frozen weights; it does not train.';};
  get('dynamics-model').addEventListener('change',refreshSetupHelp);
  window.addEventListener('dashboard:replay-changed',()=>queueMicrotask(refreshSetupHelp));refreshSetupHelp();
  workspace.append(replayColumn,setup);
  runPage.append(document.querySelector('.scenario-switcher'),workspace);
  signalPage.append(document.querySelector('.columns'));
  trialPage.append(get('trials'));
  const setupLink=document.createElement('a');setupLink.href='#run';setupLink.textContent='Run setup is beside the simulation on Run.';settingsPage.append(setupLink);
  function tabs(parent,groups){const bar=document.createElement('div');bar.className='page-tabs';bar.setAttribute('role','tablist');parent.append(bar);const items=[];for(const [id,label,nodes]of groups){const button=document.createElement('button');button.type='button';button.textContent=label;button.setAttribute('role','tab');button.id='tab-'+id;const pane=document.createElement('section');pane.className='page-pane';pane.id='pane-'+id;pane.setAttribute('role','tabpanel');pane.setAttribute('aria-labelledby',button.id);button.setAttribute('aria-controls',pane.id);nodes.forEach(node=>pane.append(node));bar.append(button);parent.append(pane);const choose=()=>{items.forEach(item=>{item.pane.hidden=item.id!==id;item.button.setAttribute('aria-selected',String(item.id===id));item.button.tabIndex=item.id===id?0:-1;});if(parent===comparePage){get('benchmark-model-scope').hidden=id==='refined-study';get('refined-study-model-scope').hidden=id!=='refined-study';}revealNavigation();refreshSessionMode();};button.onclick=choose;button.onkeydown=event=>{if(!['ArrowRight','ArrowLeft','Home','End'].includes(event.key))return;event.preventDefault();const at=items.findIndex(x=>x.id===id),next=event.key==='Home'?0:event.key==='End'?items.length-1:(at+(event.key==='ArrowRight'?1:-1)+items.length)%items.length;items[next].button.click();items[next].button.focus();};items.push({id,button,pane});}items[0].button.click();return id=>items.find(x=>x.id===id)?.button.click();}
  function modelScope(parent,id,text){const note=document.createElement('p');note.id=id;note.style.cssText='flex:none;margin:0;padding:4px 6px;border-left:2px solid #36ddd4;color:#cbd6d7;font-size:clamp(9px,1vw,11px);line-height:1.3';note.textContent=text;note.title='Legacy C dynamics model family: src/simulator_v2.c. Exact source revisions belong to each recorded experiment; this note does not bind every historical wave to one source hash. Refined replay uses a separate uncalibrated SI dynamics model.';parent.append(note);}
  modelScope(comparePage,'benchmark-model-scope','Historical legacy C dynamics (simulator_v2.c, 20 ms): these results do not evaluate opt-in refined-v4 dynamics. V2 and V3 task metrics remain separate.');
  modelScope(trainingPage,'training-model-scope','Training and V5 results use historical legacy C dynamics (simulator_v2.c, 20 ms). They do not evaluate opt-in refined-v4 dynamics.');
  modelScope(comparePage,'refined-study-model-scope','Refined dynamics: uncalibrated, assumed settings; frozen d50. Descriptive designed cases, paired/correlated horizons, not IID. No physical performance, recovery probability, policy improvement or legacy-model comparison claim.');
  get('refined-study-model-scope').hidden=true;get('refined-study-model-scope').title='refined_dynamics_si_v1_uncalibrated · fixed descriptive grid · no execution or learning from this tab';
  const refinedStudy=document.createElement('section');refinedStudy.className='panel';refinedStudy.id='refined-characterization';
  const bench=get('benchmark-results'),tables=[...bench.querySelectorAll(':scope > .table-scroll')], filters=bench.querySelector('.benchmark-filters');
  const summary=document.createElement('section');summary.className='panel benchmark-summary';summary.id='benchmark-results';
  summary.append(bench.querySelector('.section-title'),get('benchmark-status'),get('benchmark-champion'),tables[0],get('benchmark-paired'));
  const byGap=document.createElement('section');byGap.className='panel benchmark-detail';const title=document.createElement('h2');title.textContent='Track and gap results';byGap.append(title,filters,tables[1]);
  const compute=document.createElement('section');compute.className='panel benchmark-compute';compute.append(bench.querySelector('h3'),tables[2],get('benchmark-host-scope'));[...bench.children].filter(x=>x.tagName==='P').forEach(x=>compute.append(x));bench.remove();
  const v3Panel=document.createElement('section');v3Panel.className='panel';v3Panel.style.overflow='auto';const v3Title=document.createElement('h2');v3Title.textContent='V3 circle search: rejected';const v3Note=document.createElement('p');v3Note.className='muted';v3Note.textContent='8,800 matched cases / 26,400 episodes. Frozen Q versus programmed baseline versus immediate circle search, at equal time budgets. Assumed vehicle, separate V3 metric; no physical validation or training in this comparison. The published Q policy is unchanged.';v3Panel.append(v3Title,v3Note);
  fetch('/api/v3-benchmark').then(r=>{if(!r.ok)throw Error('V3 results unavailable');return r.json();}).then(data=>{const wrap=document.createElement('div');wrap.className='table-scroll';const table=document.createElement('table'),head=document.createElement('tr');['Dataset / horizon','Frozen Q','Programmed','Circle search','Search minus Q / simultaneous 95% interval','Search minus programmed / simultaneous 95% interval'].forEach(label=>{const th=document.createElement('th');th.textContent=label;head.append(th);});table.append(head);for(const set of data.sets){const row=document.createElement('tr'),n=set.controllers.q.n;const vals=[set.dataset,...['q','programmed','search'].map(k=>`${set.controllers[k].successes}/${n}`),...['q','programmed'].map(base=>{const pair=set.comparisons[base];return `${(100*pair.difference).toFixed(2)} pp [${pair.simultaneous95_bonferroni8.map(x=>(100*x).toFixed(2)).join(', ')}]`;})];vals.forEach(value=>{const cell=document.createElement('td');cell.textContent=value;row.append(cell);});table.append(row);}wrap.append(table);v3Panel.append(wrap);const details=document.createElement('p');details.className='muted';details.textContent='Recommendation gate failed. All eight paired contrasts use multiplicity-adjusted intervals; horizons stay separate. One checkpoint I/O interruption was preserved and resumed without repeating completed cases. Full raw data, independent audits and failed strategy are retained in the repository.';v3Panel.append(details);}).catch(error=>{const note=document.createElement('p');note.textContent=error.message;v3Panel.append(note);});
  const compareTab=tabs(comparePage,[['recovery','Recovery results',[summary]],['gap','Track & gap',[byGap]],['compute','CPU & FPGA',[get('compare'),compute]],['v3','V3 search test',[v3Panel]],['refined-study','Refined study',[refinedStudy]]]);
  const sandbox=get('sandbox'),report=get('sandbox-report');const reportShell=document.createElement('section');reportShell.className='panel report-shell';const reportNote=document.createElement('p');reportNote.className='muted';reportNote.textContent='Completed experiment results. Preview changes the displayed replay, never the published policy.';reportShell.append(reportNote,report);
  sandbox.querySelector('.learning-intro').textContent='Training is explicit: each worker changes its own candidate Q values over many simulated episodes. Run and Replay use frozen weights and do not learn. These separate experiments cannot automatically replace the verified champion.';
  const v5Learning=document.createElement('section');v5Learning.className='panel';v5Learning.id='v5-learning';
  const v5Validation=document.createElement('section');v5Validation.className='panel';v5Validation.id='v5-validation';
  const trainingTab=tabs(trainingPage,[['worlds','Training worlds',[sandbox]],['evaluations','Evaluation report',[reportShell]],['baseline','Historical baseline',[get('learning')]],['v5-learning','V5 learning',[v5Learning]],['v5-validation','V5 validation',[v5Validation]]]);
  const footer=main.querySelector('footer');footer.hidden=true;
  const mode=document.createElement('span');mode.className='session-mode';mode.textContent='FROZEN REPLAY · not learning';mode.title='New run simulates another episode with fixed weights. Only explicit training jobs update candidate weights.';main.querySelector('.run-meta').append(mode);
  const routeMap={run:'run',signals:'signals',decision:'signals',compare:'compare','refined-study':'compare','benchmark-results':'compare',trials:'trials',sandbox:'sandbox',learning:'sandbox','v5-learning':'sandbox','v5-validation':'sandbox',settings:'run',analysis:'analysis'};
  function show(hash){const route=routeMap[hash]||'run';pages.forEach((node,id)=>node.hidden=id!==route);document.querySelectorAll('aside nav a').forEach(a=>{const active=routeMap[a.hash.slice(1)]===route&&(route!=='run'||a.hash===(hash==='settings'?'#settings':'#run'));a.classList.toggle('active',active);if(active)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');});if(route==='settings')get('settings').open=true;if(hash==='benchmark-results')compareTab('recovery');if(hash==='refined-study')compareTab('refined-study');if(hash==='learning')trainingTab('baseline');if(hash==='v5-learning')trainingTab('v5-learning');if(hash==='v5-validation')trainingTab('v5-validation');refreshSessionMode();window.dispatchEvent(new Event('dashboard:view'));revealNavigation();}
  window.addEventListener('hashchange',()=>show(location.hash.slice(1)));
  window.addEventListener('dashboard:run-loaded',()=>{if(location.hash!=='#run')location.hash='run';});
  function layout(){const header=document.querySelector('header').getBoundingClientRect().height,mobile=matchMedia('(max-width:720px)').matches;document.documentElement.style.setProperty('--app-header',header+'px');document.documentElement.style.setProperty('--app-top',(header+(mobile?58:0))+'px');revealNavigation();}
  new ResizeObserver(layout).observe(document.querySelector('header'));window.addEventListener('resize',layout);layout();show(location.hash.slice(1));
})();
