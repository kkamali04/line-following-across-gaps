# Line Following Across Gaps — Race Engineer

**[Open the original Race Engineer dashboard](https://kkamali04.github.io/line-following-across-gaps/#run)** · [Download source ZIP](https://github.com/kkamali04/line-following-across-gaps/archive/refs/heads/main.zip)

ENEB454 final project by Kian Kamali. This publishes the existing localhost Race Engineer application: the same graphite/lime interface, car illustration, navigation, controls, telemetry and replay views. It replaces the earlier separate presentation-page design.

## Use the live dashboard

- **Run View:** replay the saved champion run, or change the conditions beside the car and choose **Run simulation**. Track shape, gap, starting offset/heading, motor bias, integer sensor noise and seed affect the next run. Untick **New seed each run** for repeatable comparisons.
- **Controllers:** selected frozen d50 Q-learning, programmed recovery, straight-only, learned detector and original Q baseline use legacy dynamics. Experimental V3 offers frozen Q, programmed search and programmed recovery with 12/60-second horizons. Refined dynamics uses the original integrated-wheel C model with frozen d50 and 12/60-second horizons.
- **Replay:** pause, step, reset, scrub, import and export the actual complete JSONL trace. Camera controls, seven sensors, candidate paths, wheel commands and decision evidence remain in the original interface.
- **Signals, Benchmarks, Trials and Training:** original pages and published evidence are retained. Result/worker cards are **recorded localhost snapshots**, dated in the interface. They are not current processes or newly measured results.
- **Analysis and training launches:** these require the local Python server. Their server-dependent launch controls are disabled explicitly on Pages; the public site never trains, starts workers, promotes a policy or controls a board. Analysis navigation and its explanatory view remain available.

The initial view loads the original saved right-curve 300 mm replay. Clicking Run computes a new trajectory; it is not a canned success. A failed or timed-out recovery remains a failure.

## What actually executes

The unchanged C sources compile with Emscripten 3.1.64 to WebAssembly. The browser worker executes the original legacy C CLI, V3 search CLI or refined C CLI. The selected legacy d50 lane uses the unchanged C trend environment, exact 3,780-state policy and an adapter that emits the existing dashboard trace format. JavaScript supplies the original rendering/controls and hosting bridge, not replacement vehicle dynamics.

GitHub Actions compiles and tests before publishing the static `web/` folder. Visitors execute precompiled C; Pages does not run Python, GCC or Quartus per visitor. No private localhost connection, account or board is needed.

The model is uncalibrated simulation. Legacy/refined distinctions and task metrics remain unchanged. The physical DE0 car has its separate 10 ms firmware; legacy simulation uses 20 ms steps. Same policy identity does not establish physical transfer or an AI advantage. No new training or physical trials were performed for this publication.

## Source organization

```text
web/                         original Race Engineer UI and browser hosting adapter
web/recorded/                dated read-only evidence, fixtures and frozen policy
web/*-runner.mjs             compiled original C runners
web/dashboard-worker.mjs     worker dispatch and existing JSONL format adapter
dashboard-source/            exact original HTML/JS before two hosting edits
engine/src/, engine/rl/      original simulator, scorer and frozen policy
engine/physics_v1/           original refined dynamics/replay sources
engine/rtl/, engine/parity/  custom scorer RTL and parity sources; separate board target
tools/                      reproducible browser builds and UI identity checks
tests/                      source, policy, native/WASM and dashboard parity checks
docs/RESULTS.md               measured DE10 results and physical/model limits
SOURCE_PROVENANCE.json        byte identities for all 27 copied C/model/policy inputs
FRONTEND_PROVENANCE.json      identities for the original 16 UI assets
.github/workflows/pages.yml  compilation, validation and GitHub Pages deployment
```

All original CSS and view/navigation code are retained. The two documented edits to original files are loading a separate hosting adapter from HTML and making the car-image URL relative to the project URL. `tools/prepare_dashboard_ui.py` verifies those exact transformations and unchanged remaining assets. New host capability notices identify recorded/server-only work without changing the visual design.

## Native C build

Use C99/GNU Make, Python 3 and Node.js 18+ on Linux/macOS/WSL:

```sh
git clone https://github.com/kkamali04/line-following-across-gaps.git
cd line-following-across-gaps
git config core.hooksPath .githooks
git config pull.ff only
git config pull.rebase false
make
make -C engine test
python3 tests/check_sources.py
```

`./build/demo_cli 454 0 180 4 0 0.012 10 0` writes the selected d50 model telemetry. Arguments are seed, track 0..3, gap mm, offset mm, heading degrees, motor bias, noise and controller 0..2. The original CLI remains available with `make -C engine experiments`; its `--rl` option uses the historical 360-state table. The dashboard candidate lane explicitly selects d50.

## Rebuild the public dashboard

Install the official [Emscripten SDK](https://emscripten.org/docs/getting_started/downloads.html), pinned to 3.1.64:

```sh
git clone --depth 1 --branch 3.1.64 https://github.com/emscripten-core/emsdk.git
cd emsdk
./emsdk install 3.1.64
./emsdk activate 3.1.64
source ./emsdk_env.sh
cd /path/to/line-following-across-gaps
make wasm
make dashboard
make test
make dashboard-test
make serve
```

Open http://127.0.0.1:4178/#run. Use HTTP rather than double-clicking HTML, because module workers require it. This static server requires no Python packages or local application backend. `make dashboard` also builds the corresponding native CLI runners for parity checking.

The workflow checks the same sources and UI, rebuilds all modules, runs native/WASM checks and deploys only on success. Digital checks include all frozen policy actions; the dashboard suite covers 36 directed controller/shape combinations and eight invalid requests. These verify portability, not recovery probabilities or robot performance. Integers are exact; floating telemetry allows a declared 1e-5 relative/absolute floor for the full CLI suite (including decimal formatting). Full receipts are uploaded by Actions.

## Measured FPGA result

At 4,096 records on the DE10, cached ARM C took **6.34852 ms** and burst FPGA transport took **59.57012 ms**. Burst improved **3.42× over the old FPGA path**, but remained **9.38× slower than cached C**. Whole-validation medians were 88.95734 ms C and 91.29411 ms FPGA. Browser playback is not a board benchmark. See [results and limits](docs/RESULTS.md).

The custom scorer RTL is included for inspection. Full native FPGA reproduction needs the prescribed Ubuntu 22.04 / Quartus 22.1std course environment and vendor board integration. The site neither compiles Quartus nor programs either board. Private coursework history, course PDFs, vendor SDKs, VM disks, credentials, private videos and large run archives are not distributed.
