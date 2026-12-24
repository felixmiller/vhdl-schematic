#!/bin/bash
# Build docs/index.html (the GitHub Pages site): one self-contained HTML file with
# yosys.wasm (built-in ghdl), the VHDL libraries, the worker, netlistsvg and a
# sources archive, all embedded as gzip + base64.
# Needs: a WASI Yosys build with GHDL (YOSYS_BUILD, default the reduced
# build/yosys-wasi-small: no ABC, only the components the page uses), its
# optional wasm-opt output (YOSYS_WASM, default YOSYS_BUILD/yosys), the WASI
# GHDL install (build/wasi/install), node, and the npm packages in
# schematic/tools (npm ci there).
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
S=$root/schematic
T=$root/build/schematic
SDK=$root/ext/wasi-sdk/wasi-sdk-33.0-x86_64-linux
YOSYS_BUILD=${YOSYS_BUILD:-$root/build/yosys-wasi-small}
# The FPGA targets: a second Yosys build with ABC (see SOURCES.md), served
# as separate files next to the page and loaded on demand.
TARGETS_BUILD=${TARGETS_BUILD:-$root/build/yosys-wasi-targets}
TARGET_DIRS="ice40 lattice gowin gatemate xilinx"
# Simulation: GHDL for the browser (scripts/wasm-build.sh link_web), and the
# waveform viewer Surfer (scripts/surfer-web-build.sh); both served next to
# the page and loaded on demand.
SIM_BUILD=${SIM_BUILD:-$root/build/wasm/web}
SURFER_BUILD=${SURFER_BUILD:-$root/build/surfer-web}
# Verilog simulation: Icarus Verilog for the browser (scripts/iverilog-wasm-build.sh).
IVERILOG_BUILD=${IVERILOG_BUILD:-$root/build/iverilog-wasm}
YOSYS_WASM=${YOSYS_WASM:-$YOSYS_BUILD/yosys}
OUT=${OUT:-$root/docs/index.html}
rm -rf "$T"; mkdir -p "$T" "$(dirname "$OUT")"
gz() { gzip -9 -n -c "$1" > "$2"; }

# Worker: worker.js with browser_wasi_shim, one classic script.
"$S/tools/node_modules/.bin/esbuild" "$S/worker.js" --bundle --format=iife \
  --minify --log-level=warning --outfile="$T/worker.js"
gz "$T/worker.js" "$T/worker.js.gz"
# The simulation worker (the page puts the emscripten glue in front).
"$S/tools/node_modules/.bin/esbuild" "$S/sim-worker.js" --minify --log-level=warning --outfile="$T/sim-worker.js"
gz "$T/sim-worker.js" "$T/sim-worker.js.gz"
# The Verilog simulation worker (Icarus Verilog, a module worker).
"$S/tools/node_modules/.bin/esbuild" "$S/vsim-worker.js" --minify --log-level=warning --outfile="$T/vsim-worker.js"
gz "$T/vsim-worker.js" "$T/vsim-worker.js.gz"
# FST and VCD readers and waveform panel.
for f in fst vcd wave; do
  "$S/tools/node_modules/.bin/esbuild" "$S/$f.js" --minify --log-level=warning --outfile="$T/$f.js"
  gz "$T/$f.js" "$T/$f.js.gz"
done

# Editor: editor.js with CodeMirror 6 (VHDL mode, line numbers, lint marks).
NODE_PATH="$S/tools/node_modules" "$S/tools/node_modules/.bin/esbuild" "$S/editor.js" --bundle --format=iife \
  --global-name=VhdlEditor --minify --log-level=warning --outfile="$T/editor.js"
gz "$T/editor.js" "$T/editor.js.gz"

# netlistsvg (the package's browser bundle) and the ELK layout engine it
# expects as the global ELK (elkjs's browser bundle, loaded first).
gz "$S/tools/node_modules/netlistsvg/built/netlistsvg.bundle.js" "$T/netlistsvg.js.gz"
gz "$S/tools/node_modules/elkjs/lib/elk.bundled.js" "$T/elk.js.gz"

# Standard cell libraries (stripped Liberty files, see liberty/update.sh)
# and Yosys's example library; their cell table for the page and the skin.
LIBS="sky130_fd_sc_hd__=$S/liberty/sky130_fd_sc_hd__tt_025C_1v80.lib
gf180mcu_fd_sc_mcu7t5v0__=$S/liberty/gf180mcu_fd_sc_mcu7t5v0__tt_025C_5v00.lib
sg13g2_=$S/liberty/sg13g2_stdcell_typ_1p20V_25C.lib
=$root/yosys/examples/cmos/cmos_cells.lib"
python3 -I "$S/liberty/liberty.py" cells "$T/stdcells.json" $LIBS

# Colour schemes for netlistsvg: Okabe-Ito tints (default) and minimal.
# FPGA primitives, Yosys's internal cells and standard cells are coloured
# by kind.
TS=$TARGETS_BUILD/share
python3 -I "$S/make-skins.py" "$S/tools/node_modules/netlistsvg/lib/default.svg" "$T/skins" \
  --cells "$T/stdcells.json" "$root/yosys/techlibs/common/simcells.v" "$TS"/ice40/cells_sim.v "$TS"/lattice/cells_*ecp5.v "$TS"/gowin/cells_*.v \
  "$TS"/gatemate/cells_*.v "$TS"/xilinx/cells_*.v
gz "$T/skins/okabe-ito.svg" "$T/skin-colour.svg.gz"
gz "$T/skins/minimal.svg" "$T/skin-minimal.svg.gz"

# yosys.wasm without DWARF and name section.
"$SDK/bin/llvm-strip" --strip-all "$YOSYS_WASM" -o "$T/yosys.wasm"
gz "$T/yosys.wasm" "$T/yosys.wasm.gz"

# Data: GHDL's std and ieee libraries with their sources (the .cf files refer
# to them) at ghdl/lib/ghdl, Yosys's top-level data files at share.
mkdir -p "$T/data/ghdl/lib/ghdl" "$T/data/share"
cp -r "$root"/build/wasi/install/lib/ghdl/{std,ieee,src} "$T/data/ghdl/lib/ghdl/"
find "$YOSYS_BUILD/share" -maxdepth 1 -type f -exec cp {} "$T/data/share/" \;
tar --format=ustar --owner=0 --group=0 --sort=name --mtime=@0 -cf "$T/data.tar" -C "$T/data" ghdl share
gz "$T/data.tar" "$T/data.tar.gz"

# Sources archive: patches, build scripts and glue, this page, licences.
A=$T/sources/vhdl-schematic-sources
mkdir -p "$A"/{patches,build/wasi-glue,schematic,LICENSES}
cp "$S/SOURCES.md" "$A/"
cp "$root"/patches/*.patch "$A/patches/"
cp "$root"/wasi-glue/*.c "$A/build/wasi-glue/"
cp "$root"/scripts/wasi-libghdl-build.sh "$root"/scripts/yosys-wasi-build.sh \
   "$root"/docker/wasi.Dockerfile "$root"/docker/wasm.Dockerfile \
   "$root"/docker/alire-setup.sh "$A/build/"
cp "$S"/page.html "$S"/page.js "$S"/worker.js "$S"/editor.js "$S"/build.sh "$S"/assemble.py \
   "$S"/make-skins.py "$S"/sim-worker.js "$S"/vsim-worker.js "$S"/surfer.html "$S"/fst.js "$S"/vcd.js \
   "$S"/wave.js "$A/schematic/"
cp "$root"/scripts/wasm-build.sh "$root"/scripts/surfer-web-build.sh "$root"/docker/surfer.Dockerfile \
   "$root"/scripts/iverilog-wasm-build.sh "$root"/docker/iverilog.Dockerfile "$A/build/"
# Icarus Verilog: the port patch and build script of the recipe used, and
# what the build recorded (upstream commit, emscripten, patch hash).
mkdir -p "$A/build/iverilog"
cp "$root"/ext/engine-recipe/build/patches/iverilog-wasm-port.patch "$root"/ext/engine-recipe/build/build-iverilog-wasm.sh \
   "$root"/ext/engine-recipe/README.md "$IVERILOG_BUILD/BUILD-INFO.txt" "$A/build/iverilog/"
cp -r "$S/examples" "$S/liberty" "$A/schematic/"
cp "$root/ghdl/COPYING.md" "$A/LICENSES/GHDL-GPL-2.0.md"
cp "$root/build/iverilog-work/iverilog/COPYING" "$A/LICENSES/IcarusVerilog-GPL-2.0.txt"
cp "$root/yosys/frontends/ghdl/lib/LICENSE" "$A/LICENSES/ghdl-yosys-plugin-GPL-3.0.txt"
cp "$root/yosys/COPYING" "$A/LICENSES/Yosys-ISC.txt"
cp "$root/ext/gnat-llvm-16.1.5-COPYING3" "$A/LICENSES/GNAT-runtime-GPL-3.0.txt"
cp "$root/yosys/abc/copyright.txt" "$A/LICENSES/ABC-copyright.txt"
shim=$root/ext/browser_wasi_shim-0.4.2/package
cp "$shim/LICENSE-MIT" "$A/LICENSES/browser_wasi_shim-MIT.txt"
cp "$shim/LICENSE-APACHE" "$A/LICENSES/browser_wasi_shim-Apache-2.0.txt"
cp "$shim/LICENSE-APACHE" "$A/LICENSES/PDK-standard-cells-Apache-2.0.txt"
cp "$root/ext/surfer/LICENSE-EUPL-1.2.txt" "$A/LICENSES/Surfer-EUPL-1.2.txt"
cp "$S/tools/node_modules/netlistsvg/LICENSE" "$A/LICENSES/netlistsvg-MIT.txt"
cp "$S/tools/node_modules/codemirror/LICENSE" "$A/LICENSES/CodeMirror-MIT.txt"
cp "$S/tools/node_modules/elkjs/LICENSE.md" "$A/LICENSES/elkjs-EPL-1.0.md" 2>/dev/null ||
  cp "$S"/tools/node_modules/elkjs/LICENSE* "$A/LICENSES/elkjs-EPL-1.0.txt"
tar --format=ustar --owner=0 --group=0 --sort=name --mtime=@0 -cf "$T/sources.tar" -C "$T/sources" vhdl-schematic-sources
gz "$T/sources.tar" "$T/sources.tar.gz"

python3 -I "$S/assemble.py" "$S/page.html" "$S/page.js" "$T" "$OUT" "$S/examples"

# Files loaded on demand (next to the page, in targets/).
TD=$(dirname "$OUT")/targets
mkdir -p "$TD"
"$SDK/bin/llvm-strip" --strip-all "$TARGETS_BUILD/yosys" -o "$T/yosys-targets.wasm"
gz "$T/yosys-targets.wasm" "$TD/yosys-targets.wasm.gz"
mkdir -p "$T/tdata/share"
for d in $TARGET_DIRS; do cp -r "$TARGETS_BUILD/share/$d" "$T/tdata/share/"; done
mkdir -p "$T/tdata/share/liberty"
for l in $LIBS; do cp "${l#*=}" "$T/tdata/share/liberty/"; done
gz "$T/stdcells.json" "$TD/stdcells.json.gz"

# Simulator (sim/) and waveform viewer (surfer/), loaded on demand.
SD=$(dirname "$OUT")/sim
mkdir -p "$SD"
gz "$SIM_BUILD/ghdl-web.js" "$SD/ghdl-sim.js.gz"
gz "$SIM_BUILD/ghdl-web.wasm" "$SD/ghdl-sim.wasm.gz"
mkdir -p "$SD/iverilog"
for p in ivlpp ivl vvp; do
  gz "$IVERILOG_BUILD/$p.mjs" "$SD/iverilog/$p.mjs.gz"
  gz "$IVERILOG_BUILD/$p.wasm" "$SD/iverilog/$p.wasm.gz"
done
VD=$(dirname "$OUT")/surfer
rm -rf "$VD"; mkdir -p "$VD"
cp "$S/surfer.html" "$VD/index.html"
cp "$SURFER_BUILD/surfer.js" "$VD/"
gz "$SURFER_BUILD/surfer_bg.wasm" "$VD/surfer_bg.wasm.gz"
cp "$root/ext/surfer/LICENSE-EUPL-1.2.txt" "$VD/LICENSE-EUPL-1.2.txt"
cp "$SURFER_BUILD/THIRD-PARTY-LICENSES.html" "$VD/"
ls -la "$SD" "$VD" | awk '$5 ~ /^[0-9]+$/ && $9 !~ /^\./ {printf "  %-28s %9d\n", $9, $5}'
tar --format=ustar --owner=0 --group=0 --sort=name --mtime=@0 -cf "$T/targets-data.tar" -C "$T/tdata" share
gz "$T/targets-data.tar" "$TD/targets-data.tar.gz"
ls -la "$TD" | awk 'NR > 3 {printf "  targets/%-24s %9d\n", $9, $5}'
ls -la "$T"/*.gz | awk '{printf "  %-22s %9d\n", $9, $5}' | sed "s#$T/##"
ls -la "$OUT" | awk -v f="$OUT" '{print "  " f, $5}'
