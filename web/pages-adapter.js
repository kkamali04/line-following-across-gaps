/* Hosting adapter only: the existing Race Engineer UI remains in its own files. */
(() => {
  'use strict';
  const base = new URL('.', document.currentScript.src), nativeFetch = window.fetch.bind(window);
  const registry = nativeFetch(new URL('recorded/index.json',base)).then(r=>r.json());
  const cached = new Map(); let busy = false;
  const response = (body,status=200,type='application/json') => new Response(typeof body==='string'?body:JSON.stringify(body),{status,headers:{'Content-Type':type}});
  const fail = text => response({error:text},409);
  async function recorded(path) {
    const index=await registry, item=index.routes[path];
    if(!item)return response({error:'No recorded publication for this route.'},404);
    if(!cached.has(path))cached.set(path,nativeFetch(new URL(item.file,base)).then(async r=>({text:await r.text(),status:item.status})));
    const result=await cached.get(path);return response(result.text,result.status,path.includes('fixture')?'application/x-ndjson':'application/json');
  }
  async function simulate(options) {
    if(busy)return fail('One browser simulation is already running.');
    busy=true;
    try {
      return await new Promise(resolve=>{
        const worker=new Worker(new URL('dashboard-worker.mjs',base),{type:'module'});
        let settled=false;
        const finish=result=>{if(settled)return;settled=true;clearTimeout(timer);worker.terminate();resolve(result);};
        const timer=setTimeout(()=>finish(fail('Browser simulation exceeded its 30-second wall-time allowance.')),30000);
        worker.onmessage=e=>finish(e.data.error?fail(e.data.error):response(e.data.text,200,'application/x-ndjson'));
        worker.onerror=e=>finish(fail('Browser C engine failed: '+e.message));
        worker.postMessage(options);
      });
    } finally {busy=false;}
  }
  window.fetch = async (input,init={}) => {
    const raw=typeof input==='string'?input:input instanceof URL?input.href:input.url;
    const url=new URL(raw,location.href);
    const path=url.pathname.startsWith('/api/')?url.pathname:null;
    if(!path)return nativeFetch(input,init);
    const method=(init.method||'GET').toUpperCase();
    if(method==='GET')return recorded(path);
    if(path==='/api/run') {
      try{return await simulate(JSON.parse(init.body));}catch(e){return fail(e.message);}
    }
    return fail('This control requires the local Python server. GitHub Pages runs simulations and displays recorded results; it does not start training workers or server-side diagnostics.');
  };
  document.addEventListener('DOMContentLoaded',()=>{
    const edition=document.querySelector('.edition');
    if(edition){edition.textContent='06 Race Engineer · public demo';edition.title='Original localhost interface. C/WASM runs locally in this browser; training/result cards are recorded snapshots.';}
    const notice=document.createElement('p');notice.className='run-help';notice.id='pages-hosting-note';
    notice.textContent='Public browser edition · same Race Engineer interface. Run uses compiled C in your browser. Training and benchmark cards show recorded localhost evidence; no workers are running here.';
    document.querySelector('[data-page="run"] .settings-body')?.prepend(notice);
    registry.then(index=>{
      for(const page of ['sandbox','compare']){
        const pane=document.querySelector(`[data-page="${page}"]`);if(!pane)continue;
        const caption=document.createElement('p');caption.className='run-help';
        caption.textContent='Recorded localhost evidence · captured '+index.captured_at_utc.slice(0,10)+'. Worker IDs, curves and timings below are historical; no training workers run on this public site.';
        pane.prepend(caption);
      }
    });
    for(const id of ['train-rl','sandbox-start','sandbox-stop','analysis-start']){
      const button=document.getElementById(id);if(!button)continue;
      button.disabled=true;button.title='Requires the local Python server; unavailable on GitHub Pages.';
      button.addEventListener('click',e=>{e.preventDefault();e.stopImmediatePropagation();},true);
      new MutationObserver(()=>{if(!button.disabled)button.disabled=true;}).observe(button,{attributes:true,attributeFilter:['disabled']});
    }
    const start=document.getElementById('analysis-state');if(start)start.textContent='Server-side trajectory analysis is available in the local app; refined replay, signals and raw data remain available here.';
    for(const id of ['sandbox-status','v5-status','v5-validation-status']){
      const node=document.getElementById(id);if(node)node.title='Recorded snapshot, not current live workers.';
    }
  });
})();
