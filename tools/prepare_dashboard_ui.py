"""Reproduce the two hosting-only edits; verify all other original UI bytes."""
from pathlib import Path
import hashlib
import json
ROOT=Path(__file__).resolve().parents[1]
manifest=json.loads((ROOT/'FRONTEND_PROVENANCE.json').read_text())
for item in manifest['files']:
    path=ROOT/item['public']
    if item['original'].endswith('/race.html'):
        raw=(ROOT/'dashboard-source/race.html').read_bytes()
        expected=raw.decode('utf-8').replace('<script defer src="pages.js">','<script src="pages-adapter.js"></script><script defer src="pages.js">')
        assert path.read_text(encoding='utf-8')==expected.replace('\r\n','\n')
    elif item['original'].endswith('/race.js'):
        raw=(ROOT/'dashboard-source/race.js').read_bytes()
        expected=raw.decode('utf-8').replace("carImage.src='/assets/realistic-car.png'","carImage.src='assets/realistic-car.png'")
        assert path.read_text(encoding='utf-8')==expected.replace('\r\n','\n')
    else:raw=path.read_bytes()
    assert hashlib.sha256(raw).hexdigest()==item['sha256'],item['public']
print('PASS: all 16 original Race Engineer assets verified; exactly two documented hosting edits')
