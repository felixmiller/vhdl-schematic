#!/bin/bash
# Test-only variant of the WASI Yosys: the same link as build/yosys-wasi/yosys
# plus wasi-glue/test/wasi-start-in-pwd.c, output build/yosys-wasi/yosys-pwd.wasm.
# Used with scripts/yosys-node in WASI_ROOT mode (host "/" preopened, PWD
# set), for tests that use paths above their directory. Runs in ghdl-wasi:33.
set -e
SDK=${WASI_SDK:-/work/ext/wasi-sdk/wasi-sdk-33.0-x86_64-linux}
B=/work/build/yosys-wasi
cd $B
$SDK/bin/clang --target=wasm32-wasip1 -O2 -Wall -c \
  /work/wasi-glue/test/wasi-start-in-pwd.c -o wasi-start-in-pwd.o
cmd=$(ninja -t commands yosys | tail -1)
case "$cmd" in *" -o yosys "*) ;; *) echo "unexpected link command"; exit 1 ;; esac
eval "${cmd/ -o yosys / -o yosys-pwd.wasm wasi-start-in-pwd.o }"
ls -la yosys yosys-pwd.wasm
