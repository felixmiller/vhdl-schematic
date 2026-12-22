#!/bin/bash
# Assemble the browser demo in demo/site (static files, serve with any web
# server that sends .wasm as application/wasm).
# Needs: build/yosys-wasi/yosys (with GHDL), build/wasi/install, patches/.
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
D=$root/demo
S=$D/site
rm -rf "$S"; mkdir -p "$S/vendor/browser_wasi_shim" "$S/LICENSES" "$S/patches"
cp "$D/index.html" "$D/main.js" "$D/worker.js" "$S/"
cp -r "$D/designs" "$S/"
shim=$root/ext/browser_wasi_shim-0.4.2/package
cp "$shim"/dist/*.js "$S/vendor/browser_wasi_shim/"
# Without DWARF and name section: 53 MiB instead of 80 (16 MiB gzipped).
"$root/ext/wasi-sdk/wasi-sdk-33.0-x86_64-linux/bin/llvm-strip" --strip-all \
  "$root/build/yosys-wasi/yosys" -o "$S/yosys.wasm"
# GHDL's VHDL libraries (with their sources, which the .cf files refer to).
tar --format=ustar --owner=0 --group=0 --sort=name \
  -cf "$S/ghdl-libs.tar" -C "$root/build/wasi/install/lib/ghdl" .
# Yosys's data files (it looks for them in /share on WASI): the top-level
# files and the iCE40 library, which is all the demo's synth_ice40 needs.
share=$root/build/yosys-wasi/share
tar --format=ustar --owner=0 --group=0 --sort=name -cf "$S/yosys-share.tar" -C "$share" \
  $(cd "$share" && find . -maxdepth 1 -type f | sort) ./ice40
cp "$root"/patches/*.patch "$S/patches/"
cp "$root/ghdl/COPYING.md" "$S/LICENSES/GHDL-GPL-2.0.md"
cp "$root/yosys/frontends/ghdl/lib/LICENSE" "$S/LICENSES/ghdl-yosys-plugin-GPL-3.0.txt"
cp "$root/yosys/COPYING" "$S/LICENSES/Yosys-ISC.txt"
cp "$root/yosys/abc/copyright.txt" "$S/LICENSES/ABC-copyright.txt"
# GNAT runtime: GPL-3.0 with the GCC Runtime Library Exception (stated in
# each runtime source file).
cp "$root/ext/gnat-llvm-16.1.5-COPYING3" "$S/LICENSES/GNAT-runtime-GPL-3.0.txt"
cp "$shim/LICENSE-MIT" "$S/LICENSES/browser_wasi_shim-MIT.txt"
cp "$shim/LICENSE-APACHE" "$S/LICENSES/browser_wasi_shim-Apache-2.0.txt"
cp "$D/SOURCES.md" "$S/"
mkdir -p "$S/build/wasi-glue"
cp "$root"/wasi-glue/*.c "$S/build/wasi-glue/"
cp "$root"/scripts/wasi-libghdl-build.sh "$root"/scripts/yosys-wasi-build.sh \
   "$root"/docker/wasi.Dockerfile \
   "$root"/docker/wasm.Dockerfile "$root"/docker/alire-setup.sh "$S/build/"
ls -la "$S" | awk 'NR > 1 {print $5, $9}'
