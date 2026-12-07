from pathlib import Path
import json, hashlib, re
root=Path(__file__).resolve().parents[1]
manifest=json.loads((root/'SOURCE_PROVENANCE.json').read_text())
for f in manifest['files']:
    p=root/f['path']
    assert p.stat().st_size==f['bytes'] and hashlib.sha256(p.read_bytes()).hexdigest()==f['sha256'],f['path']
policy=json.loads((root/'engine/rl/revision_rtl/selected-policy.json').read_text())
rows=[list(map(int,m.split(','))) for m in re.findall(r'\{(-?\d+,-?\d+,-?\d+,-?\d+,-?\d+)\}',(root/'engine/rl/revision_rtl/selected_table.h').read_text())]
assert len(rows)==3780 and rows==policy['q']
assert policy['policy_id']=='d50fa77a9647713748ee08dd354bf89bb0da3bf7eb0acc78d6b82145c173b35f'
print(f'PASS: {len(manifest["files"])} exact original source copies; all3780 frozen Q rows match JSON')
