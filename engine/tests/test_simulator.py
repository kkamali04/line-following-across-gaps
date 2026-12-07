"""Host integration checks, using only the standard library."""
import json
import pathlib
import struct
import subprocess
import tempfile

ROOT = pathlib.Path(__file__).resolve().parents[1]
EXE = ROOT / "build/lf_sim"

def run(*args):
    return subprocess.check_output([str(EXE), "--profile", "profiles/default.cfg", *args], cwd=ROOT)

def records(data):
    return [json.loads(line) for line in data.splitlines()]

a = run()
assert a == run(), "same-seed output changed"
success = records(a)
assert success[-1]["success"] is True
assert success[-1]["reacquired_ticks"] >= 8
assert {r["event"] for r in success if r["type"] == "event"} == {"line_lost", "line_found"}
assert all(r["fpga_result"] is None and r["parity"] is None for r in success if r["type"] == "decision")
assert any(r["true_pose"] != r["estimated_pose"] for r in success if r["type"] == "tick")
failure = records(run("--gap-mm", "5000", "--run-id", "failure"))
assert failure[-1]["success"] is False
assert any(r.get("event") == "timeout" for r in failure)
assert records(run("--straight-only"))[-1]["controller"] == "straight_only"
assert run("--seed", "455") != a
# The observation and configuration types cannot carry truth or gap geometry.
source = (ROOT / "src/simulator.c").read_text()
observation = source.split("} Observation;")[0].split("typedef struct {")[-1]
assert "sensors[7]" in observation and "previous_left" in observation
assert not any(word in observation for word in ["truth", "gap", "Pose", "track"])
with tempfile.TemporaryDirectory() as d:
    inp, out = pathlib.Path(d)/"in.bin", pathlib.Path(d)/"out.bin"
    data = records(run("--inputs", str(inp), "--expected", str(out)))
    ib, ob = inp.read_bytes(), out.read_bytes()
    decisions = [r for r in data if r["type"] == "decision"]
    assert len(ib) == len(decisions)*400 and len(ob) == len(decisions)*32
    for n, decision in enumerate(decisions):
        block = ib[n*400:(n+1)*400]
        input_id, *effort = struct.unpack_from("<4I", block)
        scores = [effort[c]+sum(v*v for v in struct.unpack_from("<64h",block,16+c*128)) for c in range(3)]
        expected = struct.unpack_from("<II3Q",ob,n*32)
        assert expected == (input_id, min(range(3),key=lambda c:scores[c]), *scores), (input_id, scores, expected)
        assert list(map(str,scores)) == decision["arm_result"]["scores"]
print("PASS: deterministic success/failure, sensor loss/reacquisition, baseline, seed variation, controller boundary, explicit ABI arithmetic")
