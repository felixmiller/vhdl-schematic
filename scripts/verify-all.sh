#!/bin/bash
# Rebuild native and wasm, run gna on both (run on the host).
cd "$(dirname "$0")/.."
echo "== native build"
MEM=1500m CPUS=2 scripts/docker-run.sh ghdl-native:24.04 bash scripts/native-build.sh > logs/native-rebuild.log 2>&1
echo "exit=$?"
MEM=2g CPUS=4 scripts/docker-run.sh ghdl-native:24.04 env JOBS=4 \
  bash scripts/run-gna.sh native-jit-patched /work/build/native/install/bin/ghdl | head -1
MEM=2g CPUS=4 scripts/docker-run.sh ghdl-native:24.04 env JOBS=4 \
  REAL_GHDL=/work/build/native/install/bin/ghdl GHDL_RUN_TIMEOUT=25 \
  bash scripts/run-gna.sh native-interp-patched /work/scripts/ghdl-interp
echo "== wasm build"
MEM=2500m CPUS=2 scripts/docker-run.sh ghdl-wasm:16.1.5 env JOBS=2 \
  /work/scripts/wasm-build.sh gen c ada link
rm -f build/runs/wasm-runs.txt
MEM=3g CPUS=4 scripts/docker-run.sh ghdl-wasm:16.1.5 env JOBS=4 \
  GHDL_RUN_TIMEOUT=60 GHDL_RUN_LOG=/work/build/runs/wasm-runs.txt \
  bash scripts/run-gna.sh wasm-node /work/scripts/ghdl-node
