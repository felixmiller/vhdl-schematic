#!/bin/bash
# Yosys handoff: rebuild and check everything after the native GHDL and
# Yosys builds, one heavy job at a time (laptop memory). Steps can be chosen:
#   verify-part2.sh [native-tests] [wasi-lib] [wasi-driver] [wasi-yosys]
#                   [wasi-equiv] [wasi-tests] [wasi-pwd-link] [wasi-pwd-tests]
# wasi-pwd-*: test variant yosys-pwd.wasm (starts in $PWD, host "/" as "/"),
# for tests that use paths above their directory.
# Logs in logs/verify-part2-STEP.log.
set -u
root=$(cd "$(dirname "$0")/.." && pwd)
cd "$root"
run=scripts/docker-run.sh
OSS="-v /opt/oss-cad-suite/2026-11-07:/opt/oss-cad-suite:ro"
TESTENV='export PATH=/work/build/yosys-native/install/bin:$PATH:/opt/oss-cad-suite/bin \
  GHDL=/work/build/native/install/bin/ghdl TEST_TIMEOUT=1200 YOSYS=/work/scripts/yosys-dump'

step() {
  local name=$1; shift
  echo "== $name $(date +%H:%M)"
  "$@" > logs/verify-part2-$name.log 2>&1
  echo "   exit $?"
  tail -${TAIL:-3} logs/verify-part2-$name.log | sed 's/^/   /'
}

for s in ${*:-native-tests wasi-lib wasi-driver wasi-yosys wasi-equiv wasi-tests}; do
  case $s in
    native-tests)
      TAIL=4 step $s env EXTRA_MOUNTS="$OSS" MEM=3g CPUS=3 $run yosys-native:24.04 bash -c "$TESTENV;
        rm -rf /work/build/rtlil/native
        YOSYS_REAL=/work/build/yosys-native/install/bin/yosys RTLIL_DUMP_DIR=/work/build/rtlil/native \
          bash scripts/run-plugin-tests.sh native-dump" ;;
    wasi-lib)
      step $s env MEM=2500m CPUS=3 $run ghdl-wasi:33 env JOBS=3 \
        bash scripts/wasi-libghdl-build.sh ada lib install ;;
    wasi-driver)
      TAIL=5 step $s env MEM=1500m $run ghdl-wasi:33 bash libghdl-check/run.sh wasi ;;
    wasi-yosys)
      step $s env MEM=3500m CPUS=4 $run ghdl-wasi:33 env JOBS=4 \
        bash scripts/yosys-wasi-build.sh yosys-wasi /work/build/wasi/install ;;
    wasi-equiv)
      step $s env MEM=2500m $run yosys-native:24.04 env GHDL=/work/build/native/install/bin/ghdl \
        YOSYS=/work/scripts/yosys-node bash scripts/equiv-check.sh wasi ;;
    wasi-tests)
      TAIL=12 step $s env EXTRA_MOUNTS="$OSS" MEM=3g CPUS=3 $run yosys-native:24.04 bash -c "$TESTENV;
        rm -rf /work/build/rtlil/wasi
        YOSYS_REAL=/work/scripts/yosys-node RTLIL_DUMP_DIR=/work/build/rtlil/wasi \
          bash scripts/run-plugin-tests.sh wasi-dump" ;;
    wasi-pwd-link)
      step $s env MEM=3g CPUS=2 $run ghdl-wasi:33 bash scripts/yosys-wasi-test-link.sh ;;
    wasi-pwd-tests)
      TAIL=12 step $s env EXTRA_MOUNTS="$OSS" MEM=3g CPUS=3 $run yosys-native:24.04 bash -c "$TESTENV;
        rm -rf /work/build/rtlil/wasi-pwd
        WASI_ROOT=1 YOSYS_WASM=/work/build/yosys-wasi/yosys-pwd.wasm \
        YOSYS_REAL=/work/scripts/yosys-node RTLIL_DUMP_DIR=/work/build/rtlil/wasi-pwd \
          bash scripts/run-plugin-tests.sh wasi-pwd-dump" ;;
    *) echo "unknown step $s"; exit 2 ;;
  esac
done
