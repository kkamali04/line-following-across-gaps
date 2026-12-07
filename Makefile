CC ?= cc
EMCC ?= emcc
CFLAGS = -std=c99 -O2 -Wall -Wextra -Werror
EXPORTS = '["_demo_reset","_demo_step","_demo_scalar","_demo_policy_action"]'
ENGINE_INPUTS = engine/browser_api.c $(wildcard engine/src/*.c engine/include/*.h engine/ml/*.h engine/rl/*.c engine/rl/*.h engine/rl/revision_rtl/*.h)

all: build/demo_cli
verify-sources:
	python3 tests/check_sources.py
build/demo_cli: $(ENGINE_INPUTS) | verify-sources
	mkdir -p build
	$(CC) $(CFLAGS) -Iengine/include -DDEMO_NATIVE_CLI engine/browser_api.c engine/src/scoring.c -lm -o $@
wasm: verify-sources
	$(EMCC) $(CFLAGS) -Iengine/include engine/browser_api.c engine/src/scoring.c -lm --no-entry -sMODULARIZE=1 -sEXPORT_ES6=1 -sSINGLE_FILE=1 -sALLOW_MEMORY_GROWTH=1 -sENVIRONMENT=web,worker,node -sEXPORTED_FUNCTIONS=$(EXPORTS) -o web/engine.mjs
test: all
	$(MAKE) -C engine test
	python3 tests/check_sources.py
	python3 tests/compare_native_wasm.py
dashboard:
	python3 tools/prepare_dashboard_ui.py
	python3 tools/build_dashboard.py
dashboard-test: all
	node tests/dashboard_parity.mjs
serve:
	python3 -m http.server 4178 --directory web --bind 127.0.0.1
.PHONY: all verify-sources wasm test dashboard dashboard-test serve
