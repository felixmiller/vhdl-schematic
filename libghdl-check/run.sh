#!/bin/bash
# Milestone 3 (Yosys handoff): build driver.cpp against an installed
# libghdl and run it on counter.vhd and broken.vhd.
# Usage: run.sh native   (in yosys-native:24.04)
#        run.sh wasi     (in ghdl-wasi:33)
set -u
cd "$(dirname "$0")"
mode=$1
out=out-$mode; rm -rf $out; mkdir -p $out
case $mode in
  native)
    I=/work/build/native/install
    g++ -std=c++17 -O1 -g -I$I/include driver.cpp $I/lib/libghdl.a \
      $(cat $I/lib/libghdl.link) -ldl -o $out/driver > $out/build.log 2>&1 ||
      { cat $out/build.log; exit 1; }
    run() { "$out/driver" "$@"; }
    ;;
  wasi)
    I=/work/build/wasi/install
    SDK=/work/ext/wasi-sdk/wasi-sdk-33.0-x86_64-linux
    EH="-fwasm-exceptions -mllvm -wasm-use-legacy-eh=false"
    $SDK/bin/clang++ --target=wasm32-wasip1 $EH -O1 -g -I$I/include \
      driver.cpp $I/lib/libghdl.a $(cat $I/lib/libghdl.link) \
      -Wl,--fatal-warnings -Wl,--stack-first,-z,stack-size=8388608 \
      -o $out/driver.wasm > $out/build.log 2>&1 ||
      { grep -v '^\s*$' $out/build.log | head -40; exit 1; }
    ls -la $out/driver.wasm | awk '{print "driver.wasm", $5, "bytes"}'
    export GHDL_PREFIX=$I/lib/ghdl WASI_DIRS=/work
    run() { node --experimental-wasm-exnref --no-warnings ../scripts/wasi-run.mjs \
              "$out/driver.wasm" "$@"; }
    ;;
  *) echo "usage: run.sh native|wasi"; exit 2 ;;
esac
for t in "counter:--std=08 counter.vhd -e counter" \
         "counter_g4:--std=08 -gwidth=4 counter.vhd -e counter" \
         "wide:--std=08 wide.vhd -e wide" \
         "broken:--std=08 broken.vhd -e broken"; do
  name=${t%%:*}; args=${t#*:}
  run $args > $out/$name.out 2> $out/$name.err
  echo "$? $name: $(tail -1 $out/$name.out) $(grep -c . $out/$name.err) stderr lines"
done
