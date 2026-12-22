#!/bin/bash
# Time the benchmarks with a native GHDL, JIT and --interp (3 runs each, best).
set -e
G=${GHDL:-/work/build/native/install/bin/ghdl}
W=/work/build/bench-native; rm -rf $W; mkdir -p $W; cd $W
$G -a --std=08 /work/bench/fsm_tb.vhd /work/bench/loop_tb.vhd
best() { local b=; for i in 1 2 3; do
  s=$(date +%s.%N); "$@" > out.txt 2>&1; e=$(date +%s.%N)
  t=$(echo "$e - $s" | bc 2>/dev/null || python3 -c "print($e-$s)")
  [ -z "$b" ] && b=$t || b=$(python3 -c "print(min($b,$t))"); done; printf '%.2f s  %s\n' "$b" "$(grep -o 'done.*' out.txt)"; }
for tb in fsm_tb loop_tb; do
  printf '%-8s jit    ' $tb; best $G --elab-run --std=08 $tb
  printf '%-8s interp ' $tb; best $G --elab-run --std=08 --interp $tb
done
