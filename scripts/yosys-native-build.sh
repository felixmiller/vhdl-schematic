#!/bin/bash
# Yosys handoff, milestone 1: static Yosys 0.72 with the built-in GHDL
# frontend, linked with the native libghdl.a (runs in yosys-native:24.04).
# Slang off, ABC as the vendored yosys-abc executable (as in the handoff).
set -e
B=/work/build/yosys-native
cmake -S /work/yosys -B $B -G Ninja \
  -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF \
  -DYOSYS_WITHOUT_SLANG=ON -DYOSYS_ENABLE_UNIT_TESTS=OFF \
  -DYOSYS_GHDL_DIR=${GHDL_DIR:-/work/build/native/install} \
  -DCMAKE_INSTALL_PREFIX=$B/install
cmake --build $B -j${JOBS:-2}
cmake --install $B
$B/install/bin/yosys -V
