#!/bin/bash
# Run every test directory of ghdl-yosys-plugin's testsuite on its own
# (testsuite.sh stops at the first failure) and count pass, fail and skip.
# Usage: run-plugin-tests.sh NAME
# Env: GHDL, YOSYS (as testenv.sh expects them), TEST_TIMEOUT (s, default 300),
#      PLUGIN (plugin checkout, default the Yosys submodule)
# Results in build/plugin-runs/NAME: one log per test, summary.txt.
set -u
name=$1
root=/work
PLUGIN=${PLUGIN:-$root/yosys/frontends/ghdl/lib}
R=$root/build/plugin-runs/$name
rm -rf "$R"; mkdir -p "$R"
# The tests also use the plugin's examples/ and library/: copy the tree.
tar -C "$PLUGIN" --exclude=.git -cf - . | tar -C "$R" -xf -
cd "$R/testsuite"
: "${GHDL:?}" "${YOSYS:?}"
export GHDL YOSYS
pass=0 fail=0 skip=0
: > ../results.txt
for d in */*/; do
  d=${d%/}
  [ -f "$d/testsuite.sh" ] || continue
  log=../$(echo "$d" | tr / _).log
  start=$(date +%s%N)
  (cd "$d" && timeout "${TEST_TIMEOUT:-300}" ./testsuite.sh) > "$log" 2>&1
  st=$?
  t=$(( ($(date +%s%N) - start) / 1000000 ))
  if [ $st = 0 ] && grep -q 'sby unavailable' "$log"; then res=skip; skip=$((skip+1))
  elif [ $st = 0 ]; then res=pass; pass=$((pass+1))
  else res=fail; fail=$((fail+1)); fi
  printf '%s %s %d.%03d\n' "$res" "$d" $((t / 1000)) $((t % 1000)) >> ../results.txt
done
{
  echo "pass $pass fail $fail skip $skip (of $((pass+fail+skip)))"
  grep -v '^pass' ../results.txt
} | tee ../summary.txt
