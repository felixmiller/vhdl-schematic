#!/bin/bash
# Milestone 2 (Yosys handoff): run every case of bin/mixed-VARIANT-OPT.wasm
# in its own node process. NODE selects node (default: node on PATH).
# Usage: run.sh [O1 O0 O2]     VARIANT=glue by default
set -u
cd "$(dirname "$0")"
NODE=${NODE:-node}
RUN="$NODE --experimental-wasm-exnref --no-warnings ../scripts/wasi-run.mjs"
variant=${VARIANT:-glue}

# Expected outcome per case: pass, or trap for a documented limitation.
expect() {
  case $1 in
    x_cxx_through_ada_handler) echo trap ;;
    *) echo pass ;;
  esac
}

echo "node $($NODE --version)"
rc=0
for opt in ${*:-O1}; do
  wasm=bin/mixed-$variant-$opt.wasm
  [ -f "$wasm" ] || { echo "missing $wasm"; rc=1; continue; }
  echo "== $variant $opt ($(stat -c %s "$wasm") bytes)"
  out=run/$variant-$opt; rm -rf "$out"; mkdir -p "$out"
  for c in $($RUN "$wasm"); do
    $RUN "$wasm" "$c" > "$out/$c.log" 2>&1
    st=$?
    if grep -qx "PASS $c" "$out/$c.log" && [ $st = 0 ]; then res=pass
    elif grep -q 'RuntimeError' "$out/$c.log"; then res=trap
    else res=fail; fi
    if [ $c = textio ] && [ $res = pass ]; then
      got=$(grep -E '^(c[0-9]|ada )' "$out/$c.log" | tr '\n' ' ')
      [ "$got" = "c1 ada 2 c3 ada 4 c5 " ] || res="fail(order: $got)"
    fi
    exp=$(expect $c)
    if [ "$res" = "$exp" ]; then v=ok; elif [ "$exp" = trap ]; then v=BAD; else v=BAD; fi
    [ $exp = trap ] && [ $res = trap ] && v=known
    printf '   %-5s %-28s status=%-3s %s\n' $v $c $st "$res"
    grep -E '^  (info|FAIL)' "$out/$c.log" | sed 's/^/          /'
    if [ $v = BAD ] || [ $v = known ]; then
      grep -E 'RuntimeError|Error|at ' "$out/$c.log" | head -6 | sed 's/^/          | /'
      [ $v = BAD ] && rc=1
    fi
  done
done
exit $rc
