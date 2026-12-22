#!/bin/bash
# Milestone 4: analyse and run the benchmarks with one GHDL, keep outputs.
# Usage: m4-run.sh NAME CMD...   e.g. m4-run.sh wasm node /work/build/wasm/ghdl.js
# Native: m4-run.sh native /work/build/native/install/bin/ghdl --interp-flag
set -u
name=$1; shift
G=("$@")
R=/work/build/m4/$name
rm -rf "$R"; mkdir -p "$R"; cd "$R"
step() {
  local tag=$1; shift
  local s=$(date +%s.%N)
  "${G[@]}" "$@" > "$tag.out" 2> "$tag.err"
  echo $? > "$tag.status"
  local e=$(date +%s.%N)
  printf '%-14s status=%s  %.2f s\n' "$tag" "$(cat $tag.status)" "$(echo "$e - $s" | bc 2>/dev/null || python3 -c "print($e-$s)")"
}
step analyse   -a --std=08 /work/bench/fsm_tb.vhd /work/bench/loop_tb.vhd
step fsm_tb    --elab-run --std=08 ${RUN_FLAGS:-} fsm_tb
step loop_tb   --elab-run --std=08 ${RUN_FLAGS:-} loop_tb
step fsm_fst   --elab-run --std=08 ${RUN_FLAGS:-} fsm_tb --fst=fsm.fst --stop-time=2us
# Library index without the analysis time stamps, for comparison.
sed -E 's/"[0-9]{14}\.[0-9]{3}"/"T"/' work-obj08.cf > cf.txt
