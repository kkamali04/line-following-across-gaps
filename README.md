# Line Following Across Gaps

**[Open the live C / WebAssembly simulation](https://kkamali04.github.io/line-following-across-gaps/)**

ENEB454 final project by Kian Kamali. Explore frozen learned recovery across missing tape, then inspect the source and the separate ARM-versus-FPGA performance result.

## Try the demo

Choose straight, left, right or S-shaped tape. Change gap length, starting offset/heading, sensor noise or motor bias beside the animation. Select the frozen d50 Q-learning policy, model-based C scoring or straight-only baseline, then click **Run simulation**. Play/pause, scrub, replay and download the complete run data. Runs are bounded to 12 simulated seconds. No server, board, account, training job or local compiler is needed to view the built page.

**The browser executes C compiled to WebAssembly.** Emscripten compiles the existing C plant, sensor geometry, motor dynamics and observation encoder. JavaScript provides controls and visualization. It does not replace the physics/controller with a cosmetic JavaScript reimplementation or fetch a pre-recorded success.

The model is uncalibrated legacy simulation, not a hardware emulator. The physical DE0 A-Cute controller has a different timing/authority envelope. See [results and limitations](docs/RESULTS.md). The original ten-trial/9-of-10 proposal criterion and later 500 mm stretch goal are not satisfied by the interactive demo.

## Project layout

```text
engine/src/                  original C simulator and exact fixed-point scorer
engine/include/              frozen scorer ABI
engine/rl/                   original C environment/encoder and frozen Q table
engine/browser_api.c         small bounded browser/native adapter
engine/rtl/                  project-owned FPGA scorer core (separate target)
engine/parity/               original scorer parity testbench/vector generator
web/                         static UI, worker and compiled engine.mjs
tests/                       source identity, native/WASM and policy checks
docs/RESULTS.md               measured results and scope limitations
SOURCE_PROVENANCE.json        hashes and original project-relative source paths
.github/workflows/            native tests, WASM build and Pages deployment
```

Original source copies remain byte-identical and are checked before builds. The older 360-state table is retained only because the unchanged environment header references it. The live adapter explicitly uses `revision_rtl/selected_table.h`: the 3,780-state d50 policy, verified against its matching policy JSON. It never trains or selects a new model.

## Build and run natively

Use a C99 compiler, GNU Make and Python 3 on Linux, macOS or WSL. Full native/WASM comparison also needs Node.js 18 or newer. No Python third-party packages are needed.

```sh
git clone https://github.com/kkamali04/line-following-across-gaps.git
cd line-following-across-gaps
git config core.hooksPath .githooks
git config pull.ff only
git config pull.rebase false
make
./build/demo_cli 454 0 180 4 0 0.012 10 0
make -C engine test
python3 tests/check_sources.py
```

The native adapter writes 22-field JSON arrays per state. Arguments are seed, track 0..3, gap mm, offset mm, heading degrees, motor bias, noise 0..200 and controller 0..2. The original C CLI is also available:

```sh
make -C engine experiments
./engine/build/lf_sim_v2 --track left_curve --gap-mm 180 --duration-s 12
```

That original CLI's `--rl` option is historical 360-state behavior. For the selected d50 policy use `demo_cli` or the web adapter, not that option.

## Compile the browser version

Install the official [Emscripten SDK](https://emscripten.org/docs/getting_started/downloads.html), version 3.1.64, then activate its environment:

```sh
git clone --depth 1 --branch 3.1.64 https://github.com/emscripten-core/emsdk.git
cd emsdk
./emsdk install 3.1.64
./emsdk activate 3.1.64
source ./emsdk_env.sh
cd /path/to/line-following-across-gaps
make wasm
make test
make serve
```

Open http://127.0.0.1:4178. Do not double-click index.html: module workers need HTTP(S). `web/engine.mjs` contains the built WASM binary as a single-file module, so GitHub Pages only serves static files. Visitors execute the precompiled module; GitHub Actions compiles it before deployment. GitHub Pages itself does not run GCC, Python or Quartus per visitor.

## Validation and deployment

The workflow compiles/tests native C, installs the pinned official SDK, rebuilds WASM, checks 12 directed native/WASM traces (all four shapes/three modes), all 3,780 frozen actions and 8 invalid resets, then deploys `web/` to Pages. Floating telemetry uses a declared 1e-7 relative/absolute floor tolerance for different native/WASM math libraries; integer states/sensors/actions must match exactly. This is digital portability testing, not recovery probability or physical validation.

The site works offline after being downloaded/served locally, without any private local API. Public hosting contains project-owned simulation/scorer code, small frozen policy artifacts and a results summary. Vendor SDKs, course SD images, private repository history, credentials, VM disks and large run archives are not distributed here.

## FPGA performance

On the real DE10, burst transport took 59.57012ms versus 6.34852ms cached C at 4,096 scoring records. It improved 3.42× over the old FPGA path, but remained 9.38× slower than optimized C. **No positive FPGA-over-C speedup is claimed.** Browser playback does not measure board speed. Native FPGA compilation needs the course toolchain and board integration; the custom RTL source here is not a standalone replacement for the vendor board support package.

This repository is a presentation/demo and source-reproduction companion, not a claim of TA approval or submission.
