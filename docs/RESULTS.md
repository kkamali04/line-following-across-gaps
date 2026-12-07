# Results and what the live demo means

## DE10-Nano: measured hardware comparison

The ARM simulates the vehicle and forecasts three candidate recovery paths. A fixed-point scorer starts each candidate with a uint32 effort term, widened to uint64, and adds 64 squared signed 16 lateral offsets. The minimum score wins, with the lowest candidate index breaking ties. Input records are 400 bytes; outputs are 32 bytes. The FPGA implements this scoring/transport, not the whole simulator.

At 4,096 records, warmup plus 31 timed calls, optimized cached C compiled with -O2, CLOCK_MONOTONIC:

| Implementation | Full scorer-call median (ms) |
|---|---:|
| Cached ARM C |6.34852|
| Original FPGA transport |203.73669|
| Aligned 32-bit FPGA transport |108.531239999|
| Burst FPGA transport |59.57012|

The burst path improved 3.42× over the original FPGA path but remained 9.38× slower than cached C. Positive FPGA-over-C acceleration was not achieved. Timings include input copy, launch/wait/readback; bitstream setup is outside the measurement. The separately timed input-copy component was 34.63804 ms and launch/readback 24.91201 ms. Component medians must not be summed to claim an observed full-call median.

Whole-validation harness medians over 31 timed pairs were 88.95734 ms C and 91.29411 ms FPGA, about 2.63% longer. That harness includes process startup, JSON I/O and shared C checks. It is not a pure scorer or production-throughput measurement. No browser speed or playback rate is a DE10 benchmark.

## Physical A-Cute: separate DE0 implementation

The physical car uses seven sensors, deterministic visible-line steering and a frozen Q-learning table during eligible blanks. The selected revision 17 has 90 s total allowance and 1.5 s blank-gap allowance. Earlier unit descriptions were corrected: 10 cm means 100 mm, not 10 mm. Repeated 150 mm straight crossings and 200 mm failures were reported, with changing track geometry and no fixed trial denominator. A later video was reported to show two laps. No controlled 9/10 maximum-gap qualification, 150 mm curved limit, measured yaw or 500 mm recovery is established.

The car uses a 10 ms control loop and provisional physical PWM mappings. This browser model uses 20 ms steps and the legacy simulated dynamics. The same frozen policy identity does not make these two plants equal. A simulation success cannot certify a physical gap length or a causal AI advantage without matched trials.

## Browser compilation and validation

The browser runs compiled C/WebAssembly, not a video or canned trajectory. The policy has 3,780 states and five discrete actions, from the selected d50 continuation (60,000 episodes, 24,661,516 transitions, 100 averaged Q snapshots). There are no online Q updates. World geometry and true pose only support the plant/renderer. They are not policy observations.

The adapter exposes source model telemetry and the original strict post-gap qualification: the legacy success flag plus pre-step x past the gap end. The UI distinguishes early contact/tracking from qualified recovery. Twelve directed digital cases compare native C with WASM across all four shapes and three controller modes, plus every frozen policy action and invalid-control rejection. These are compilation/portability checks, not a fresh scientific campaign. Source hashes record exactly which model and Q table were copied.

The final original DE10 environment was restored to stock. Downloaded source alone does not establish current hardware readiness. Custom Quartus/HPS integration and actual performance reproduction require the prescribed Ubuntu 22.04 / Quartus 22.1std/course DE10 environment and board procedure. Nothing on this static site programs either board.
