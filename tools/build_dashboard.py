"""Build the existing Race Engineer C runners for static browser hosting."""
from pathlib import Path
import hashlib
import json
import subprocess
import shutil

ROOT = Path(__file__).resolve().parents[1]
def sha(p): return hashlib.sha256(p.read_bytes()).hexdigest()
def canonical(v): return json.dumps(v, sort_keys=True, separators=(',', ':')).encode()

def main():
    subprocess.run(['python3', 'tests/check_sources.py'], cwd=ROOT, check=True)
    generated = ROOT/'build/dashboard-generated'
    generated.mkdir(parents=True, exist_ok=True)
    raw = ROOT/'engine/rl/revision_rtl/refined-policy.json'
    policy = json.loads(raw.read_text())
    shutil.copyfile(ROOT/'engine/rl/revision_rtl/selected-policy.json', ROOT/'web/recorded/frozen-policy.json')
    assert policy['policy_id'] == 'd50fa77a9647713748ee08dd354bf89bb0da3bf7eb0acc78d6b82145c173b35f'
    rows = ',\n'.join('{'+','.join(map(str,row))+'}' for row in policy['q'])
    for name, prefix, array in [('refined_q.h','REFINED','refined_q'),('search_q.h','V3','v3_q')]:
        text = f'#define {prefix}_POLICY_ID "{policy["policy_id"]}"\n#define {prefix}_POLICY_SHA "{sha(raw)}"\n'
        if prefix == 'V3': text += '#define V3_Q_STATES 3780\n'
        text += f'static const int32_t {array}[3780][5]={{\n{rows}\n}};\n'
        (generated/name).write_text(text, encoding='ascii')
    hashes = {p.relative_to(ROOT).as_posix():sha(p) for p in sorted((ROOT/'engine').rglob('*'))
              if p.is_file() and 'build' not in p.relative_to(ROOT).parts}
    hashes.update({p.relative_to(ROOT).as_posix():sha(p) for p in generated.glob('*.h')})
    source_id = hashlib.sha256(canonical(hashes)).hexdigest()
    common = ['-std=c99','-O2','-Wall','-Wextra','-Iengine/include','-Ibuild/dashboard-generated']
    targets = {
        'legacy': (['engine/src/simulator_v2.c','engine/src/scoring.c'], ['--embed-file','engine/profiles/default.cfg@/profiles/default.cfg']),
        'search': (['engine/rl/search_env.c','engine/src/scoring.c'], ['-DLF_SEARCH_Q_HEADER="search_q.h"']),
        'refined': (['engine/physics_v1/replay/replay.c','engine/physics_v1/replay/plant_bridge.c','engine/physics_v1/dynamics_v1.c','engine/src/scoring.c'], [f'-DREFINED_SOURCE_ID="{source_id}"'])
    }
    outputs = {}
    for name, (sources, flags) in targets.items():
        out = 'web/'+name+'-runner.mjs'
        command = ['emcc',*common,*flags,*sources,'-lm','-sMODULARIZE=1','-sEXPORT_ES6=1',
                   '-sSINGLE_FILE=1','-sALLOW_MEMORY_GROWTH=1','-sENVIRONMENT=web,worker,node',
                   '-sINVOKE_RUN=0','-sEXIT_RUNTIME=0','-sEXPORTED_RUNTIME_METHODS=["callMain","FS"]','-o',out]
        subprocess.run(command,cwd=ROOT,check=True)
        outputs[name] = {'file':name+'-runner.mjs','sha256':sha(ROOT/out)}
        subprocess.run(['cc',*common,*[f for f in flags if f not in ('--embed-file','engine/profiles/default.cfg@/profiles/default.cfg')],*sources,'-lm','-o','build/'+name+'-runner'],cwd=ROOT,check=True)
    manifest = {'schema':'race_engineer_browser_build_v1','source_manifest_sha256':source_id,'sources_sha256':hashes,'modules':outputs,
                'policy_id':policy['policy_id'],'policy_file_sha256':sha(raw),'scope':'Browser replay compilation; not ARM hardware timing or new training'}
    manifest['manifest_id'] = hashlib.sha256(canonical(manifest)).hexdigest()
    (ROOT/'web/dashboard-build.json').write_text(json.dumps(manifest,indent=2),encoding='utf-8')
    print('PASS: compiled original legacy, V3 search and refined C runners for Race Engineer')

if __name__ == '__main__': main()
