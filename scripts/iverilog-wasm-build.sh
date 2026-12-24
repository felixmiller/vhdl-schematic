#!/bin/bash
# Icarus Verilog (ivlpp, ivl, vvp) compiled to WebAssembly for the page's
# Verilog simulation, with the build recipe of noslacklabs/engine-recipe
# (pinned commit below; its port patch is adapted from the GPL fork
# AlexMercer12138/iverilog). Output in build/iverilog-wasm, then compared
# with the hashes the recipe publishes.
# Run: MEM=3000m CPUS=4 scripts/docker-run.sh iverilog-wasm:6.0.6 bash scripts/iverilog-wasm-build.sh
set -euo pipefail
RECIPE_REPO=https://github.com/noslacklabs/engine-recipe
RECIPE_COMMIT=e68aceb5a65f3ab6b15419590add1c6661235728
R=/work/ext/engine-recipe
[ -d "$R" ] || git clone -q "$RECIPE_REPO" "$R"
git -C "$R" checkout -q "$RECIPE_COMMIT"
"$R/verify.sh" --check-patch
export EMSDK=${EMSDK:-/home/ubuntu/emsdk} WORK=/work/build/iverilog-work
OUT=/work/build/iverilog-wasm
"$R/build/build-iverilog-wasm.sh" "$OUT"
# Reproducibility: same bytes as the files the recipe's site serves?
(cd "$OUT" && sha256sum -c "$R/expected.sha256") || echo "note: differs from the published hashes (see above)"
