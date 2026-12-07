from pathlib import Path
import subprocess,json,itertools
root=Path(__file__).resolve().parents[1]
cases=[]
for track,mode in itertools.product(range(4),range(3)):
    args=[454,track,180,4,0,.012,10,mode]
    text=subprocess.check_output([str(root/'build/demo_cli'),*map(str,args)],text=True)
    cases.append({'args':args,'frames':[json.loads(line)for line in text.splitlines()]})
path=root/'build/native_cases.json'
path.write_text(json.dumps(cases))
subprocess.run(['node','tests/wasm_parity.mjs',str(path)],cwd=root,check=True)
