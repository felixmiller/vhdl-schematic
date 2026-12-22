#!/bin/bash
# Yosys handoff, milestones 4 and 5: Yosys 0.72 for wasm32-wasip1 as in
# Yosys's wasi-build CI job (wasi-sdk 33, wasi-sdk-p1.cmake, Release), runs in
# ghdl-wasi:33. Slang off (as in the handoff's native builds), LTO off.
# Linked with -Wl,--fatal-warnings: a signature mismatch is a trap at run
# time, wasm-ld only warns about it.
# Usage: yosys-wasi-build.sh NAME [GHDL_DIR]
#   NAME: build directory under build/ (e.g. yosys-wasi, yosys-wasi-ghdl)
#   GHDL_DIR: WASI GHDL install for the built-in ghdl command (milestone 5)
# Env: JOBS, EXTRA_CMAKE (more -D options, e.g. YOSYS_COMPONENTS for a
#      reduced build), BUILD_TYPE (default Release).
set -e
name=$1; ghdl_dir=${2:-}
SDK=${WASI_SDK:-/work/ext/wasi-sdk/wasi-sdk-33.0-x86_64-linux}
B=/work/build/$name
export PATH=$SDK/bin:/opt/flex/bin:$PATH
cmake -S /work/yosys -B $B -G Ninja \
  -DCMAKE_TOOLCHAIN_FILE=$SDK/share/cmake/wasi-sdk-p1.cmake \
  -DWASI_SDK_PREFIX=$SDK \
  -DCMAKE_BUILD_TYPE=${BUILD_TYPE:-Release} \
  -DYOSYS_WITHOUT_SLANG=ON -DYOSYS_ENABLE_UNIT_TESTS=OFF \
  -DCMAKE_EXE_LINKER_FLAGS=-Wl,--fatal-warnings \
  ${ghdl_dir:+-DYOSYS_GHDL_DIR=$ghdl_dir} ${EXTRA_CMAKE:-}
cmake --build $B -j${JOBS:-2}
ls -la $B/yosys* | grep -v '\.d$' || true
