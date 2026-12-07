CC ?= cc
CFLAGS ?= -std=c99 -O2 -Wall -Wextra -Werror
CPPFLAGS += -Iinclude
LDLIBS += -lm

all: build/lf_sim
experiments: build/lf_sim_v2
build/lf_sim_v2: src/simulator_v2.c src/simulator.c src/scoring.c include/scoring.h ml/model.h rl/policy.h rl/policy_table.h
	mkdir -p build
	$(CC) $(CPPFLAGS) $(CFLAGS) src/simulator_v2.c src/scoring.c $(LDLIBS) -o $@
build/lf_sim: src/simulator.c src/scoring.c include/scoring.h
	mkdir -p build
	$(CC) $(CPPFLAGS) $(CFLAGS) src/simulator.c src/scoring.c $(LDLIBS) -o $@
fixtures: build/lf_sim
	./build/lf_sim --profile profiles/default.cfg --run-id success --output fixtures/success.jsonl --inputs fixtures/recovery_inputs.bin --expected fixtures/recovery_expected.bin
	./build/lf_sim --profile profiles/default.cfg --gap-mm 5000 --run-id failure --output fixtures/failure.jsonl
	./build/lf_sim --profile profiles/default.cfg --straight-only --run-id baseline --output fixtures/baseline.jsonl
build/test_scorer_failure: tests/test_scorer_failure.c src/simulator.c src/scoring.c include/scoring.h
	mkdir -p build
	$(CC) $(CPPFLAGS) $(CFLAGS) tests/test_scorer_failure.c src/scoring.c $(LDLIBS) -o $@
test: all build/test_scorer_failure
	python3 tests/test_simulator.py
	./build/test_scorer_failure
clean:
	rm -f build/lf_sim build/test_scorer_failure
.PHONY: all fixtures test clean experiments
